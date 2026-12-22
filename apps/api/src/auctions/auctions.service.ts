import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Auction } from '../generated/prisma/client.js';
import type { AuthUser } from '../common/auth/types.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuctionSettingsDto, CreateAuctionDto } from './auctions.dto.js';
import { DEFAULT_INCREMENTS, readinessChecks, validateIncrements, type IncrementTier } from './rules.js';

/** Fields that define how bidding works. Frozen once the auction leaves SETUP. */
const RULE_FIELDS = [
  'expectedOwners',
  'expectedPlayers',
  'expectedElite',
  'expectedNormal',
  'expectedBatchA',
  'expectedBatchB',
  'defaultPurse',
  'eliteBasePrice',
  'normalBasePrice',
  'bidIncrements',
  'countdownSeconds',
  'extensionSeconds',
  'maxElitePerOwner',
  'batchAPerOwner',
  'maxPlayersPerOwner',
  'maxPairsPerOwner',
  'enforcePurseReserve',
  'unsoldSecondRound',
  'mode',
  'roomBidding',
  'eliteWheel',
  'autoPairing',
  'registrationFee',
] as const;

export function assertInSetup(auction: Pick<Auction, 'stage'>, what: string) {
  if (auction.stage !== 'SETUP') {
    throw new ConflictException({ code: 'AUCTION_LOCKED', message: `${what} cannot be changed after the auction has started` });
  }
}

@Injectable()
export class AuctionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(user: AuthUser) {
    const where = user.role === 'OWNER' ? { owners: { some: { userId: user.id } } } : {};
    const auctions = await this.prisma.auction.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { owners: true, players: true } } },
    });
    return auctions.map(({ _count, ...a }) => ({ ...a, ownerCount: _count.owners, playerCount: _count.players }));
  }

  async create(actor: AuthUser, dto: CreateAuctionDto) {
    this.assertIncrements(dto.bidIncrements);
    return this.prisma.$transaction(async (tx) => {
      const auction = await tx.auction.create({
        data: {
          // oxlint-disable-next-line typescript/no-misused-spread -- validated DTOs are plain data
          ...dto,
          scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null,
          bidIncrements: (dto.bidIncrements ?? DEFAULT_INCREMENTS) as unknown as Prisma.InputJsonValue,
          createdById: actor.id,
        },
      });
      await this.audit.log(tx, { auctionId: auction.id, actorId: actor.id, action: 'auction.create', entityType: 'auction', entityId: auction.id });
      return auction;
    });
  }

  async update(actor: AuthUser, id: string, dto: AuctionSettingsDto) {
    this.assertIncrements(dto.bidIncrements);
    return this.prisma.$transaction(async (tx) => {
      // Lock the row so a concurrent "start auction" cannot interleave with a rules change.
      await tx.$queryRaw`SELECT id FROM auctions WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.auction.findUnique({ where: { id } });
      if (!current) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Auction not found' });
      const changedRules = RULE_FIELDS.filter((f) => dto[f] !== undefined);
      if (changedRules.length) assertInSetup(current, 'Auction rules');

      const { scheduledAt, bidIncrements, ...rest } = dto;
      const auction = await tx.auction.update({
        where: { id },
        data: {
          ...rest,
          ...(scheduledAt !== undefined ? { scheduledAt: scheduledAt ? new Date(scheduledAt) : null } : {}),
          ...(bidIncrements ? { bidIncrements: bidIncrements as unknown as Prisma.InputJsonValue } : {}),
        },
      });
      await this.audit.log(tx, {
        auctionId: id,
        actorId: actor.id,
        action: 'auction.update',
        entityType: 'auction',
        entityId: id,
        metadata: { fields: Object.keys(dto) },
      });
      return auction;
    });
  }

  async readiness(auction: Auction) {
    const id = auction.id;
    const [owners, byCategory, byBatch, byStatus, eliteByBatch, noPhoto, noTshirt, purse] = await Promise.all([
      this.prisma.owner.count({ where: { auctionId: id } }),
      this.prisma.player.groupBy({ by: ['category'], where: { auctionId: id }, _count: true }),
      this.prisma.player.groupBy({ by: ['batch'], where: { auctionId: id }, _count: true }),
      this.prisma.player.groupBy({ by: ['status'], where: { auctionId: id }, _count: true }),
      this.prisma.player.groupBy({ by: ['batch'], where: { auctionId: id, category: 'ELITE' }, _count: true }),
      this.prisma.player.count({ where: { auctionId: id, photoUrl: null } }),
      this.prisma.owner.count({ where: { auctionId: id, tshirtSize: null } }),
      this.prisma.owner.aggregate({ where: { auctionId: id }, _min: { purse: true }, _sum: { purse: true } }),
    ]);
    const pick = <K extends string>(rows: ({ _count: number } & Record<string, unknown>)[], key: string, value: K) =>
      rows.find((r) => r[key] === value)?._count ?? 0;

    const counts = {
      owners,
      players: byCategory.reduce((n, r) => n + r._count, 0),
      elite: pick(byCategory, 'category', 'ELITE'),
      normal: pick(byCategory, 'category', 'NORMAL'),
      batchA: pick(byBatch, 'batch', 'A'),
      batchB: pick(byBatch, 'batch', 'B'),
      eliteBatchA: pick(eliteByBatch, 'batch', 'A'),
      eliteBatchB: pick(eliteByBatch, 'batch', 'B'),
      available: pick(byStatus, 'status', 'AVAILABLE'),
      sold: pick(byStatus, 'status', 'SOLD'),
      unsold: pick(byStatus, 'status', 'UNSOLD'),
      withdrawn: pick(byStatus, 'status', 'WITHDRAWN'),
      playersWithoutPhoto: noPhoto,
      ownersWithoutTshirt: noTshirt,
      minOwnerPurse: purse._min.purse,
      totalPurse: purse._sum.purse ?? 0,
    };
    const checks = readinessChecks(auction, counts);
    return { counts, checks, ready: checks.every((c) => c.level !== 'error') };
  }

  private assertIncrements(tiers?: IncrementTier[]) {
    if (!tiers) return;
    const err = validateIncrements(tiers);
    if (err) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: err });
  }
}
