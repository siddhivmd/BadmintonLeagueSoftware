/**
 * Pure auction rules (no I/O) so they can be unit tested and reused by the live engine.
 */
import type { Auction, PlayerCategory } from '../generated/prisma/client.js';

export interface IncrementTier {
  /** Applies while the current bid is below this amount; null = no upper limit. */
  upTo: number | null;
  step: number;
}

export const DEFAULT_INCREMENTS: IncrementTier[] = [
  { upTo: 10000, step: 500 },
  { upTo: null, step: 1000 },
];

/** Returns an error message, or null when the tiers are valid. */
export function validateIncrements(tiers: IncrementTier[]): string | null {
  if (!tiers.length) return 'Add at least one bid increment tier';
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    if (!Number.isInteger(t.step) || t.step <= 0) return 'Each increment must be a positive whole number';
    const last = i === tiers.length - 1;
    if (last && t.upTo !== null) return 'The last tier must have no upper limit';
    if (!last && (t.upTo === null || !Number.isInteger(t.upTo) || t.upTo <= 0)) return 'Only the last tier may have no upper limit';
    if (!last && i > 0 && t.upTo! <= tiers[i - 1].upTo!) return 'Tier limits must increase';
  }
  return null;
}

export function incrementFor(currentBid: number, tiers: IncrementTier[]): number {
  return (tiers.find((t) => t.upTo === null || currentBid < t.upTo) ?? tiers[tiers.length - 1]).step;
}

type PriceConfig = Pick<Auction, 'eliteBasePrice' | 'normalBasePrice'>;

export function effectiveBasePrice(player: { basePrice: number | null; category: PlayerCategory }, auction: PriceConfig): number {
  return player.basePrice ?? (player.category === 'ELITE' ? auction.eliteBasePrice : auction.normalBasePrice);
}

export interface ReadinessCounts {
  owners: number;
  players: number;
  elite: number;
  normal: number;
  batchA: number;
  batchB: number;
  playersWithoutPhoto: number;
  ownersWithoutTshirt: number;
  minOwnerPurse: number | null;
}

export interface Check {
  key: string;
  level: 'ok' | 'warning' | 'error';
  message: string;
}

type RuleConfig = Pick<
  Auction,
  | 'expectedOwners'
  | 'expectedPlayers'
  | 'expectedElite'
  | 'expectedNormal'
  | 'expectedBatchA'
  | 'expectedBatchB'
  | 'maxElitePerOwner'
  | 'batchAPerOwner'
  | 'maxPlayersPerOwner'
  | 'maxPairsPerOwner'
  | 'eliteBasePrice'
  | 'normalBasePrice'
>;

/**
 * Compares the configuration and the registered data. Inconsistencies are reported,
 * never silently corrected. Errors block the auction from starting; warnings do not.
 */
export function readinessChecks(a: RuleConfig, c: ReadinessCounts): Check[] {
  const checks: Check[] = [];
  /** Each check has its own wording for pass and fail so the list reads correctly either way. */
  const add = (key: string, ok: boolean, okMessage: string, failMessage: string, failLevel: 'warning' | 'error' = 'error') =>
    checks.push({ key, level: ok ? 'ok' : failLevel, message: ok ? okMessage : failMessage });

  // 1. The configured targets must agree with each other.
  add(
    'config.categories',
    a.expectedElite + a.expectedNormal === a.expectedPlayers,
    `Category targets add up: ${a.expectedElite} Elite + ${a.expectedNormal} Normal = ${a.expectedPlayers}`,
    `Expected Elite (${a.expectedElite}) + Normal (${a.expectedNormal}) = ${a.expectedElite + a.expectedNormal}, expected players = ${a.expectedPlayers}`,
  );
  add(
    'config.batches',
    a.expectedBatchA + a.expectedBatchB === a.expectedPlayers,
    `Batch targets add up: ${a.expectedBatchA} A + ${a.expectedBatchB} B = ${a.expectedPlayers}`,
    `Expected Batch A (${a.expectedBatchA}) + Batch B (${a.expectedBatchB}) = ${a.expectedBatchA + a.expectedBatchB}, expected players = ${a.expectedPlayers}`,
  );

  // 2. Registered data must match the targets.
  const match = (key: string, label: string, actual: number, expected: number) =>
    add(key, actual === expected, `${label}: ${actual} registered, as expected`, `${label}: ${actual} registered, ${expected} expected`);
  match('count.owners', 'Owners', c.owners, a.expectedOwners);
  match('count.players', 'Players', c.players, a.expectedPlayers);
  match('count.elite', 'Elite players', c.elite, a.expectedElite);
  match('count.normal', 'Normal players', c.normal, a.expectedNormal);
  match('count.batchA', 'Batch A players', c.batchA, a.expectedBatchA);
  match('count.batchB', 'Batch B players', c.batchB, a.expectedBatchB);

  // 3. The rules must be satisfiable with the registered owners and players.
  if (c.owners > 0) {
    add(
      'rule.elite',
      c.elite <= c.owners * a.maxElitePerOwner,
      `Every Elite player can be bought (max ${a.maxElitePerOwner} per owner)`,
      `${c.elite} Elite players but owners can hold at most ${c.owners * a.maxElitePerOwner} (${a.maxElitePerOwner} each)`,
    );
    add(
      'rule.slots',
      c.players <= c.owners * a.maxPlayersPerOwner,
      `Enough squad places: ${c.owners * a.maxPlayersPerOwner} for ${c.players} players`,
      `${c.players} players but only ${c.owners * a.maxPlayersPerOwner} squad places (${a.maxPlayersPerOwner} per owner); some players can never be sold`,
      'warning',
    );
    const neededA = c.owners * a.batchAPerOwner;
    add(
      'rule.batchA',
      c.batchA >= neededA,
      a.batchAPerOwner > 0 ? `Enough Batch A players for every owner to buy ${a.batchAPerOwner}` : 'No Batch A rule: teams may buy any number',
      `Each owner must buy ${a.batchAPerOwner} Batch A players (${neededA} in total) but only ${c.batchA} are registered`,
    );
    if (a.batchAPerOwner > 0 && c.batchA > neededA) {
      checks.push({
        key: 'rule.batchA.extra',
        level: 'warning',
        message: `${c.batchA - neededA} Batch A players more than owners must buy (${neededA}); the extra ones may go unsold`,
      });
    }
    const minCost = a.eliteBasePrice + (a.maxPlayersPerOwner - 1) * a.normalBasePrice;
    add(
      'rule.purse',
      c.minOwnerPurse === null || c.minOwnerPurse >= minCost,
      `Every purse covers a full squad at base price (${minCost})`,
      `Smallest owner purse (${c.minOwnerPurse ?? 0}) is below the cost of a full squad at base price (${minCost})`,
      'warning',
    );
  }
  add(
    'rule.pairs',
    a.maxPairsPerOwner * 2 <= a.maxPlayersPerOwner,
    `${a.maxPairsPerOwner} doubles pairs fit in a squad of ${a.maxPlayersPerOwner}`,
    `${a.maxPairsPerOwner} doubles pairs need ${a.maxPairsPerOwner * 2} players but a squad holds at most ${a.maxPlayersPerOwner}`,
  );

  // 4. Data completeness (does not block the start).
  add('data.photos', c.playersWithoutPhoto === 0, 'Every player has a photo', `${c.playersWithoutPhoto} players have no photo`, 'warning');
  add('data.tshirts', c.ownersWithoutTshirt === 0, 'Every owner has a T-shirt size', `${c.ownersWithoutTshirt} owners have no T-shirt size`, 'warning');

  return checks;
}
