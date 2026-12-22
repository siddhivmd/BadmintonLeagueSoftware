import { Injectable, NotFoundException } from '@nestjs/common';
import type { Auction, Prisma } from '../generated/prisma/client.js';
import type { IncrementTier } from '../auctions/rules.js';
import { PrismaService, type Tx } from '../prisma/prisma.service.js';
import { bidBlocker, currentTurn, firstGrade, maxBid, nextBidAmount, wheelTeams, type Squad } from './engine.js';

/** Player fields that are safe to show to everyone in the auction (no mobile number). */
export const PUBLIC_PLAYER = {
  id: true,
  number: true,
  name: true,
  photoUrl: true,
  category: true,
  batch: true,
  grade: true,
  gender: true,
  skillLevel: true,
  city: true,
  profile: true,
} as const satisfies Prisma.PlayerSelect;

/**
 * Which players the current stage draws from. In OWNERS_CHOOSE mode the main round (stored as
 * NORMAL) holds every available player; the chosen pool narrows it per lot.
 */
export function poolWhere(auctionId: string, stage: string, mode: string = 'CLASSIC'): Prisma.PlayerWhereInput | null {
  if (mode === 'OWNERS_CHOOSE' && stage === 'NORMAL') return { auctionId, status: 'AVAILABLE' };
  switch (stage) {
    case 'ELITE':
      return { auctionId, category: 'ELITE', status: 'AVAILABLE' };
    case 'NORMAL':
      return { auctionId, category: 'NORMAL', status: 'AVAILABLE' };
    case 'UNSOLD_ROUND':
      // Each unsold player gets one more turn: skip those already sold or passed in this round.
      return { auctionId, status: 'UNSOLD', lots: { none: { stage: 'UNSOLD_ROUND', result: { in: ['SOLD', 'UNSOLD'] } } } };
    default:
      return null;
  }
}

export async function loadSquads(db: Tx | PrismaService, auctionId: string) {
  const rows = await db.player.groupBy({
    by: ['soldToOwnerId', 'category', 'batch'],
    where: { auctionId, status: 'SOLD' },
    _count: true,
    _sum: { soldPrice: true },
  });
  const squads = new Map<string, Squad & { spent: number }>();
  for (const r of rows) {
    if (!r.soldToOwnerId) continue;
    const s = squads.get(r.soldToOwnerId) ?? { players: 0, elite: 0, batchA: 0, spent: 0 };
    s.players += r._count;
    if (r.category === 'ELITE') s.elite += r._count;
    if (r.batch === 'A') s.batchA += r._count;
    s.spent += r._sum.soldPrice ?? 0;
    squads.set(r.soldToOwnerId, s);
  }
  const pairs = await db.pairEntry.groupBy({ by: ['ownerId'], where: { auctionId }, _count: true });
  for (const p of pairs) {
    const s = squads.get(p.ownerId) ?? { players: 0, elite: 0, batchA: 0, spent: 0 };
    s.pairs = p._count;
    squads.set(p.ownerId, s);
  }
  return (ownerId: string): Squad & { spent: number } => {
    const s = squads.get(ownerId);
    return s ? { ...s, pairs: s.pairs ?? 0 } : { players: 0, elite: 0, batchA: 0, spent: 0, pairs: 0 };
  };
}

/**
 * The next Elite wheel draw: players who own a team first (they go straight to it), then by
 * number. `ownerIds` are the teams on the wheel. null when this round has no wheel.
 */
export async function loadWheel(db: Tx | PrismaService, a: Auction) {
  if (!a.eliteWheel || a.mode !== 'CLASSIC' || a.stage !== 'ELITE') return null;
  const [players, owners, squadOf] = await Promise.all([
    db.player.findMany({ where: poolWhere(a.id, 'ELITE')!, orderBy: { number: 'asc' }, select: { ...PUBLIC_PLAYER, ownTeamId: true } }),
    db.owner.findMany({ where: { auctionId: a.id }, orderBy: { createdAt: 'asc' }, select: { id: true } }),
    loadSquads(db, a.id),
  ]);
  const next = players.find((p) => p.ownTeamId) ?? players[0] ?? null;
  return { next, ownerIds: next?.ownTeamId ? [] : wheelTeams(a, owners, squadOf).map((o) => o.id), remaining: players.length };
}

/**
 * Builds the public live view of an auction. The same snapshot goes to staff, owners and
 * (later) the big screen, so it holds nothing private: no mobiles, no ledger rows.
 */
@Injectable()
export class LiveStateService {
  constructor(private readonly prisma: PrismaService) {}

  async snapshot(auctionId: string) {
    const auction = await this.prisma.auction.findUnique({
      where: { id: auctionId },
      include: {
        currentLot: {
          include: {
            player: { select: PUBLIC_PLAYER },
            secondPlayer: { select: PUBLIC_PLAYER },
            pickedBy: { select: { id: true, teamName: true } },
            bids: { orderBy: { amount: 'desc' }, take: 10, include: { owner: { select: { teamName: true } } } },
          },
        },
      },
    });
    if (!auction) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Auction not found' });

    const pool = poolWhere(auctionId, auction.stage, auction.mode);
    const [owners, squadOf, byStatus, poolRemaining, last, availableByCategory, grades, wheel] = await Promise.all([
      this.prisma.owner.findMany({
        where: { auctionId },
        orderBy: { createdAt: 'asc' },
        select: { id: true, teamName: true, logoUrl: true, purse: true, balance: true },
      }),
      loadSquads(this.prisma, auctionId),
      this.prisma.player.groupBy({ by: ['status'], where: { auctionId }, _count: true }),
      pool ? this.prisma.player.count({ where: pool }) : Promise.resolve(0),
      this.prisma.lot.findFirst({
        where: { auctionId, result: { in: ['SOLD', 'UNSOLD'] } },
        orderBy: { closedAt: 'desc' },
        include: {
          player: { select: { id: true, number: true, name: true, photoUrl: true } },
          secondPlayer: { select: { id: true, number: true, name: true, photoUrl: true } },
          winner: { select: { teamName: true } },
        },
      }),
      this.prisma.player.groupBy({ by: ['category'], where: { auctionId, status: 'AVAILABLE' }, _count: true }),
      auction.stage === 'NORMAL' && auction.mode === 'CLASSIC' ? this.prisma.player.findMany({ where: pool!, select: { grade: true } }) : Promise.resolve([]),
      loadWheel(this.prisma, auction),
    ]);
    const group = firstGrade(grades);

    const tiers = auction.bidIncrements as unknown as IncrementTier[];
    const lot = auction.currentLot;
    const nextBid = lot ? nextBidAmount(lot, tiers) : null;
    const started = auction.stage !== 'SETUP';
    const teamName = new Map(owners.map((o) => [o.id, o.teamName]));
    const count = (s: string) => byStatus.find((r) => r.status === s)?._count ?? 0;
    const lotPlayers = lot ? (lot.secondPlayer ? [lot.player, lot.secondPlayer] : [lot.player]) : [];
    // Owners-choose main round with nothing on the block: whose turn it is to choose.
    let turn: { ownerId: string; teamName: string; index: number } | null = null;
    if (auction.mode === 'OWNERS_CHOOSE' && auction.stage === 'NORMAL' && !lot) {
      const i = currentTurn(owners.map((o) => squadOf(o.id)), auction.turnIndex, auction.maxPlayersPerOwner);
      if (i !== null) turn = { ownerId: owners[i].id, teamName: owners[i].teamName, index: i };
    }

    return {
      auctionId: auction.id,
      name: auction.name,
      stage: auction.stage,
      mode: auction.mode,
      turn,
      availableByCategory: {
        elite: availableByCategory.find((r) => r.category === 'ELITE')?._count ?? 0,
        normal: availableByCategory.find((r) => r.category === 'NORMAL')?._count ?? 0,
      },
      version: auction.liveVersion,
      serverTime: new Date().toISOString(),
      roomBidding: auction.roomBidding,
      // Room bidding has no clock, so there is nothing to count down or pause.
      timerEndsAt: auction.roomBidding ? null : auction.timerEndsAt,
      paused: !auction.roomBidding && auction.pausedRemainingMs !== null,
      pausedRemainingMs: auction.roomBidding ? null : auction.pausedRemainingMs,
      countdownSeconds: auction.countdownSeconds,
      extensionSeconds: auction.extensionSeconds,
      poolRemaining,
      /** Main round with graded players: the grade being drawn now. */
      group: group[0]?.grade ? { grade: group[0].grade, remaining: group.length } : null,
      wheel,
      counts: {
        total: byStatus.reduce((n, r) => n + r._count, 0),
        available: count('AVAILABLE'),
        sold: count('SOLD'),
        unsold: count('UNSOLD'),
        withdrawn: count('WITHDRAWN'),
      },
      lot: lot && {
        id: lot.id,
        stage: lot.stage,
        basePrice: lot.basePrice,
        currentBid: lot.currentBid,
        leaderOwnerId: lot.leaderOwnerId,
        leaderTeamName: lot.leaderOwnerId ? (teamName.get(lot.leaderOwnerId) ?? null) : null,
        nextBid,
        openedAt: lot.openedAt,
        player: lot.player,
        secondPlayer: lot.secondPlayer,
        pick: lot.pick,
        pickedByTeamName: lot.pickedBy?.teamName ?? null,
        bids: lot.bids.map((b) => ({ id: b.id, ownerId: b.ownerId, teamName: b.owner.teamName, amount: b.amount, createdAt: b.createdAt })),
      },
      lastResult: last && {
        result: last.result,
        player: last.player,
        secondPlayer: last.secondPlayer,
        teamName: last.winner?.teamName ?? null,
        price: last.finalPrice,
        ownerId: last.winnerOwnerId,
        /** Elite wheel: the teams that were on it ([] = own team). null = sold by bidding. */
        wheelOwnerIds: last.wheelOwnerIds as string[] | null,
        at: last.closedAt,
      },
      teams: owners.map((o) => {
        const squad = squadOf(o.id);
        const balance = started ? o.balance : o.purse;
        const blocker =
          lot && nextBid !== null
            ? lot.leaderOwnerId === o.id
              ? { code: 'LEADING', message: 'Highest bidder' }
              : bidBlocker(auction, squad, balance, lotPlayers, nextBid)
            : null;
        return {
          ownerId: o.id,
          teamName: o.teamName,
          logoUrl: o.logoUrl,
          purse: o.purse,
          balance,
          spent: squad.spent,
          players: squad.players,
          elite: squad.elite,
          batchA: squad.batchA,
          pairs: squad.pairs ?? 0,
          maxBid: maxBid(auction, balance, squad, lotPlayers.length || 1),
          /** Why this team cannot make the next bid on the current player (null = it can). */
          blocker,
        };
      }),
    };
  }

  /** Every team's bought players and what each still needs. Public within the auction. */
  async squads(auctionId: string) {
    const auction = await this.prisma.auction.findUnique({ where: { id: auctionId } });
    if (!auction) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Auction not found' });
    const [owners, sold] = await Promise.all([
      this.prisma.owner.findMany({
        where: { auctionId },
        orderBy: { createdAt: 'asc' },
        select: { id: true, teamName: true, logoUrl: true, photoUrl: true, purse: true, balance: true, user: { select: { name: true } } },
      }),
      this.prisma.player.findMany({
        where: { auctionId, status: 'SOLD' },
        orderBy: [{ soldPrice: 'desc' }, { number: 'asc' }],
        select: { ...PUBLIC_PLAYER, soldToOwnerId: true, soldPrice: true, soldAt: true },
      }),
    ]);
    const started = auction.stage !== 'SETUP';
    const teams = owners.map((o) => {
      const players = sold.filter((p) => p.soldToOwnerId === o.id).map(({ soldToOwnerId: _owner, soldPrice, ...p }) => ({ ...p, price: soldPrice ?? 0 }));
      const batchA = players.filter((p) => p.batch === 'A').length;
      const elite = players.filter((p) => p.category === 'ELITE').length;
      const spent = players.reduce((n, p) => n + p.price, 0);
      return {
        ownerId: o.id,
        teamName: o.teamName,
        ownerName: o.user.name,
        logoUrl: o.logoUrl,
        photoUrl: o.photoUrl,
        purse: o.purse,
        balance: started ? o.balance : o.purse,
        spent,
        players,
        counts: { players: players.length, elite, batchA, batchB: players.length - batchA },
        needs: {
          places: Math.max(0, auction.maxPlayersPerOwner - players.length),
          batchA: Math.max(0, auction.batchAPerOwner - batchA),
        },
      };
    });
    const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
    const teamOf = new Map(owners.map((o) => [o.id, o.teamName]));
    return {
      stage: auction.stage,
      rules: { maxPlayersPerOwner: auction.maxPlayersPerOwner, batchAPerOwner: auction.batchAPerOwner, maxElitePerOwner: auction.maxElitePerOwner },
      teams,
      summary: {
        sold: sold.length,
        spent: sold.reduce((n, p) => n + (p.soldPrice ?? 0), 0),
        avgElite: avg(sold.filter((p) => p.category === 'ELITE').map((p) => p.soldPrice ?? 0)),
        avgNormal: avg(sold.filter((p) => p.category === 'NORMAL').map((p) => p.soldPrice ?? 0)),
        topBuys: sold.slice(0, 5).map((p) => ({
          playerId: p.id,
          number: p.number,
          name: p.name,
          photoUrl: p.photoUrl,
          category: p.category,
          teamName: p.soldToOwnerId ? (teamOf.get(p.soldToOwnerId) ?? null) : null,
          price: p.soldPrice ?? 0,
        })),
      },
    };
  }
}

export type LiveSnapshot = Awaited<ReturnType<LiveStateService['snapshot']>>;
