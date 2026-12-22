import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Auction } from '../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { resolveOwner } from '../common/auth/owner-scope.js';
import { isStaff, type AuthUser } from '../common/auth/types.js';
import { PUBLIC_PLAYER } from '../live/live-state.service.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import type { AutoPairDto, CreatePairDto } from './pairs.dto.js';

const PAIR_INCLUDE = {
  owner: { select: { id: true, teamName: true, logoUrl: true } },
  members: { include: { player: { select: { ...PUBLIC_PLAYER, soldPrice: true } } } },
} as const;

/** Doubles pairs: any two players bought by the same team, each player in one pair at most. */
@Injectable()
export class PairsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Pairs are public within the auction (like squads). */
  async list(auctionId: string, ownerId?: string) {
    const pairs = await this.prisma.pairEntry.findMany({
      where: { auctionId, ...(ownerId ? { ownerId } : {}) },
      orderBy: { createdAt: 'asc' },
      include: PAIR_INCLUDE,
    });
    return pairs.map(({ members, ...p }) => ({ ...p, players: members.map((m) => m.player).sort((a, b) => a.number - b.number) }));
  }

  async create(actor: AuthUser, auction: Auction, dto: CreatePairDto) {
    this.assertStarted(auction);
    const [first, second] = dto.playerIds;
    if (first === second) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: 'Choose two different players' });
    const pair = await this.prisma.$transaction(async (tx) => {
      const owner = await this.lockOwner(tx, actor, auction.id, dto.ownerId);
      const players = await tx.player.findMany({ where: { id: { in: dto.playerIds }, auctionId: auction.id }, include: { pairMember: true } });
      if (players.length !== 2) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Player not found' });
      for (const p of players) {
        if (p.status !== 'SOLD' || p.soldToOwnerId !== owner.id) {
          throw new ConflictException({ code: 'NOT_IN_SQUAD', message: `${p.name} is not in ${owner.teamName}'s squad` });
        }
        if (p.pairMember) throw new ConflictException({ code: 'ALREADY_PAIRED', message: `${p.name} is already in a pair` });
      }
      await this.assertRoom(tx, auction, owner.id, 1);
      const created = await tx.pairEntry.create({
        data: {
          auctionId: auction.id,
          ownerId: owner.id,
          name: dto.name ?? null,
          createdById: actor.id,
          members: { create: dto.playerIds.map((playerId) => ({ playerId })) },
        },
        include: PAIR_INCLUDE,
      });
      await this.audit.log(tx, {
        auctionId: auction.id,
        actorId: actor.id,
        action: 'pair.create',
        entityType: 'pair',
        entityId: created.id,
        metadata: { teamName: owner.teamName, players: players.map((p) => p.name) },
      });
      return created;
    });
    return { ...pair, members: undefined, players: pair.members.map((m) => m.player) };
  }

  async remove(actor: AuthUser, auction: Auction, pairId: string) {
    return this.prisma.$transaction(async (tx) => {
      const pair = await tx.pairEntry.findFirst({ where: { id: pairId, auctionId: auction.id }, include: { owner: true } });
      if (!pair) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Pair not found' });
      if (!isStaff(actor) && pair.owner.userId !== actor.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You can only manage your own team' });
      await tx.pairEntry.delete({ where: { id: pairId } });
      await this.audit.log(tx, { auctionId: auction.id, actorId: actor.id, action: 'pair.remove', entityType: 'pair', entityId: pairId, metadata: { teamName: pair.owner.teamName } });
      return { ok: true };
    });
  }

  /** Pairs the team's unpaired players by price (highest with next highest), up to the pair limit. */
  async auto(actor: AuthUser, auction: Auction, dto: AutoPairDto) {
    this.assertStarted(auction);
    if (!auction.autoPairing) throw new ConflictException({ code: 'AUTO_PAIRING_OFF', message: 'Automatic pairing is turned off in the rules' });
    return this.prisma.$transaction(async (tx) => {
      const owner = await this.lockOwner(tx, actor, auction.id, dto.ownerId);
      const free = await tx.player.findMany({
        where: { auctionId: auction.id, status: 'SOLD', soldToOwnerId: owner.id, pairMember: null },
        orderBy: [{ soldPrice: 'desc' }, { number: 'asc' }],
      });
      const existing = await tx.pairEntry.count({ where: { ownerId: owner.id } });
      const room = Math.max(0, auction.maxPairsPerOwner - existing);
      const made = Math.min(room, Math.floor(free.length / 2));
      for (let i = 0; i < made; i++) {
        await tx.pairEntry.create({
          data: { auctionId: auction.id, ownerId: owner.id, createdById: actor.id, members: { create: [{ playerId: free[2 * i].id }, { playerId: free[2 * i + 1].id }] } },
        });
      }
      await this.audit.log(tx, { auctionId: auction.id, actorId: actor.id, action: 'pair.auto', entityType: 'owner', entityId: owner.id, metadata: { teamName: owner.teamName, created: made } });
      return { created: made };
    });
  }

  private assertStarted(auction: Auction) {
    if (auction.stage === 'SETUP') throw new ConflictException({ code: 'NOT_STARTED', message: 'Pairs can be made once players are bought' });
  }

  /** Locks the team row so two pair requests for the same team cannot both pass the limit check. */
  private async lockOwner(tx: Tx, actor: AuthUser, auctionId: string, ownerId?: string) {
    const owner = await resolveOwner(tx, actor, auctionId, ownerId);
    await tx.$queryRaw`SELECT id FROM owners WHERE id = ${owner.id}::uuid FOR UPDATE`;
    return owner;
  }

  private async assertRoom(tx: Tx, auction: Auction, ownerId: string, adding: number) {
    const count = await tx.pairEntry.count({ where: { ownerId } });
    if (count + adding > auction.maxPairsPerOwner) {
      throw new ConflictException({ code: 'PAIR_LIMIT', message: `A team can have at most ${auction.maxPairsPerOwner} pairs` });
    }
  }
}
