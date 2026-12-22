/**
 * Pure live-auction rules (no I/O), shared by the bid endpoint, the sale and the live snapshot.
 */
import type { Auction, PlayerBatch, PlayerCategory, PlayerGrade } from '../generated/prisma/client.js';
import { incrementFor, type IncrementTier } from '../auctions/rules.js';

export type EngineConfig = Pick<
  Auction,
  'maxPlayersPerOwner' | 'maxElitePerOwner' | 'batchAPerOwner' | 'enforcePurseReserve' | 'normalBasePrice' | 'maxPairsPerOwner'
>;

/** What an owner has already bought. */
export interface Squad {
  players: number;
  elite: number;
  batchA: number;
  /** Doubles pairs the team has (checked only for pair lots). */
  pairs?: number;
}

export interface Blocker {
  code: string;
  message: string;
}

/** The only amount that can be bid next: the base price for the first bid, then one increment up. */
export function nextBidAmount(lot: { currentBid: number | null; basePrice: number }, tiers: IncrementTier[]): number {
  return lot.currentBid === null ? lot.basePrice : lot.currentBid + incrementFor(lot.currentBid, tiers);
}

type LotPlayer = { category: PlayerCategory; batch: PlayerBatch };

/** Money that must stay in the purse to fill the squad places left after this lot (`slots` players) at the Normal base price. */
export function purseReserve(cfg: EngineConfig, squad: Squad, slots = 1): number {
  if (!cfg.enforcePurseReserve) return 0;
  return Math.max(0, cfg.maxPlayersPerOwner - squad.players - slots) * cfg.normalBasePrice;
}

/** Highest amount the owner could pay for the next lot of `slots` players. */
export function maxBid(cfg: EngineConfig, balance: number, squad: Squad, slots = 1): number {
  return Math.max(0, balance - purseReserve(cfg, squad, slots));
}

/**
 * Why the owner may not buy this lot at this price, or null when they may. A lot is one
 * player, or two players sold together (a pair lot), which also takes one of the team's
 * doubles-pair places.
 */
export function bidBlocker(cfg: EngineConfig, squad: Squad, balance: number, lot: LotPlayer | LotPlayer[], amount: number): Blocker | null {
  const players = Array.isArray(lot) ? lot : [lot];
  const n = players.length;
  if (squad.players + n > cfg.maxPlayersPerOwner) {
    return squad.players >= cfg.maxPlayersPerOwner
      ? { code: 'SQUAD_FULL', message: `Squad is full (${cfg.maxPlayersPerOwner} players)` }
      : { code: 'SQUAD_FULL', message: `Only ${cfg.maxPlayersPerOwner - squad.players} squad place left` };
  }
  if (n > 1 && (squad.pairs ?? 0) >= cfg.maxPairsPerOwner) {
    return { code: 'PAIR_LIMIT', message: `Already has ${cfg.maxPairsPerOwner} doubles pairs` };
  }
  const elite = players.filter((p) => p.category === 'ELITE').length;
  if (elite > 0 && squad.elite + elite > cfg.maxElitePerOwner) {
    return { code: 'ELITE_LIMIT', message: `Already has ${cfg.maxElitePerOwner} Elite player${cfg.maxElitePerOwner === 1 ? '' : 's'}` };
  }
  const batchA = players.filter((p) => p.batch === 'A').length;
  // 0 = the auction has no Batch A rule.
  if (cfg.batchAPerOwner > 0 && batchA > 0 && squad.batchA + batchA > cfg.batchAPerOwner) {
    return { code: 'BATCH_A_LIMIT', message: `Already has ${cfg.batchAPerOwner} Batch A players` };
  }
  // Places left after this lot must still fit the Batch A players the team is required to buy.
  const neededA = Math.max(0, cfg.batchAPerOwner - squad.batchA - batchA);
  if (batchA < n && cfg.maxPlayersPerOwner - squad.players - n < neededA) {
    return { code: 'BATCH_A_NEEDED', message: `Remaining places are needed for ${neededA} more Batch A player${neededA === 1 ? '' : 's'}` };
  }
  if (amount > balance) {
    return { code: 'PURSE_EXCEEDED', message: `Not enough purse left (${balance})` };
  }
  const limit = maxBid(cfg, balance, squad, n);
  if (amount > limit) {
    return { code: 'PURSE_RESERVE', message: `Must keep ${purseReserve(cfg, squad, n)} for the remaining squad places (max bid ${limit})` };
  }
  return null;
}

/**
 * OWNERS_CHOOSE: whose turn it is. Owners are in a fixed order; starting from `turnIndex`, the
 * first owner who can still buy anyone. Returns the index into `owners`, or null if nobody can.
 */
export function currentTurn(owners: { players: number }[], turnIndex: number, maxPlayers: number): number | null {
  const n = owners.length;
  for (let k = 0; k < n; k++) {
    const i = (turnIndex + k) % n;
    if (owners[i].players < maxPlayers) return i;
  }
  return null;
}

const GRADE_ORDER: (PlayerGrade | null)[] = ['A_PLUS', 'A', 'B', null];

/** Main round: only the first grade that still has players is drawn from (A+, then A, then B, then ungraded). */
export function firstGrade<T extends { grade: PlayerGrade | null }>(pool: T[]): T[] {
  const grade = GRADE_ORDER.find((g) => pool.some((p) => p.grade === g));
  return grade === undefined ? [] : pool.filter((p) => p.grade === grade);
}

/** Teams that can still take a player from the Elite wheel. */
export function wheelTeams<T extends { id: string }>(cfg: EngineConfig, owners: T[], squadOf: (id: string) => Squad): T[] {
  return owners.filter((o) => squadOf(o.id).elite < cfg.maxElitePerOwner && squadOf(o.id).players < cfg.maxPlayersPerOwner);
}

/** Splits a pair lot's price across its two players (first gets the odd rupee), so squad totals add up. */
export function splitPrice(price: number): [number, number] {
  const second = Math.floor(price / 2);
  return [price - second, second];
}
