import { Injectable, NotFoundException } from '@nestjs/common';
import type { Auction } from '../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../common/auth/types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AwardPrizeDto, CreatePrizeDto, UpdatePrizeDto } from './prizes.dto.js';

const WINNER = { owner: { select: { id: true, teamName: true, logoUrl: true } } } as const;

/** Prizes go to teams. Visible to everyone in the auction; only admins change them. */
@Injectable()
export class PrizesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(auctionId: string) {
    return this.prisma.prize.findMany({ where: { auctionId }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], include: WINNER });
  }

  async create(actor: AuthUser, auction: Auction, dto: CreatePrizeDto) {
    return this.prisma.$transaction(async (tx) => {
      const last = await tx.prize.aggregate({ where: { auctionId: auction.id }, _max: { position: true } });
      const prize = await tx.prize.create({
        data: {
          auctionId: auction.id,
          title: dto.title,
          position: dto.position ?? (last._max.position ?? 0) + 1,
          amount: dto.amount ?? null,
          description: dto.description ?? null,
        },
        include: WINNER,
      });
      await this.audit.log(tx, { auctionId: auction.id, actorId: actor.id, action: 'prize.create', entityType: 'prize', entityId: prize.id, metadata: { title: prize.title, amount: prize.amount } });
      return prize;
    });
  }

  async update(actor: AuthUser, auction: Auction, prizeId: string, dto: UpdatePrizeDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.find(tx, auction.id, prizeId);
      const prize = await tx.prize.update({
        where: { id: prizeId },
        data: { title: dto.title, position: dto.position, amount: dto.amount, description: dto.description },
        include: WINNER,
      });
      await this.audit.log(tx, { auctionId: auction.id, actorId: actor.id, action: 'prize.update', entityType: 'prize', entityId: prizeId, metadata: { fields: Object.keys(dto) } });
      return prize;
    });
  }

  async award(actor: AuthUser, auction: Auction, prizeId: string, dto: AwardPrizeDto) {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.find(tx, auction.id, prizeId);
      let teamName: string | null = null;
      if (dto.ownerId) {
        const owner = await tx.owner.findFirst({ where: { id: dto.ownerId, auctionId: auction.id } });
        if (!owner) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Team not found in this auction' });
        teamName = owner.teamName;
      }
      const prize = await tx.prize.update({
        where: { id: prizeId },
        data: { ownerId: dto.ownerId, awardedAt: dto.ownerId ? new Date() : null },
        include: WINNER,
      });
      await this.audit.log(tx, {
        auctionId: auction.id,
        actorId: actor.id,
        action: dto.ownerId ? 'prize.award' : 'prize.unaward',
        entityType: 'prize',
        entityId: prizeId,
        metadata: { title: current.title, teamName },
      });
      return prize;
    });
  }

  async remove(actor: AuthUser, auction: Auction, prizeId: string) {
    return this.prisma.$transaction(async (tx) => {
      const prize = await this.find(tx, auction.id, prizeId);
      await tx.prize.delete({ where: { id: prizeId } });
      await this.audit.log(tx, { auctionId: auction.id, actorId: actor.id, action: 'prize.remove', entityType: 'prize', entityId: prizeId, metadata: { title: prize.title } });
      return { ok: true };
    });
  }

  private async find(db: Pick<PrismaService, 'prize'>, auctionId: string, id: string) {
    const prize = await db.prize.findFirst({ where: { id, auctionId } });
    if (!prize) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Prize not found' });
    return prize;
  }
}
