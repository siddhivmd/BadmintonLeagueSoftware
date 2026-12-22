import { DEFAULT_INCREMENTS } from '../auctions/rules.js';
import { bidBlocker, currentTurn, firstGrade, maxBid, nextBidAmount, purseReserve, splitPrice, wheelTeams, type EngineConfig } from './engine.js';

const cfg: EngineConfig = { maxPlayersPerOwner: 11, maxElitePerOwner: 1, batchAPerOwner: 4, enforcePurseReserve: true, normalBasePrice: 2000, maxPairsPerOwner: 5 };
const empty = { players: 0, elite: 0, batchA: 0 };
const normalA = { category: 'NORMAL', batch: 'A' } as const;
const normalB = { category: 'NORMAL', batch: 'B' } as const;

describe('firstGrade', () => {
  const p = (id: number, grade: 'A_PLUS' | 'A' | 'B' | null) => ({ id, grade });
  it('draws A+ first, then A, then B, then ungraded players', () => {
    const pool = [p(1, null), p(2, 'B'), p(3, 'A'), p(4, 'A_PLUS'), p(5, 'A')];
    expect(firstGrade(pool).map((x) => x.id)).toEqual([4]);
    expect(firstGrade(pool.filter((x) => x.id !== 4)).map((x) => x.id)).toEqual([3, 5]);
    expect(firstGrade(pool.slice(0, 2)).map((x) => x.id)).toEqual([2]);
    expect(firstGrade(pool.slice(0, 1)).map((x) => x.id)).toEqual([1]);
    expect(firstGrade([])).toEqual([]);
  });
});

describe('wheelTeams', () => {
  it('leaves out teams that have their Elite player or a full squad', () => {
    const squads: Record<string, typeof empty> = { a: empty, b: { players: 1, elite: 1, batchA: 0 }, c: { players: 11, elite: 0, batchA: 0 } };
    expect(wheelTeams(cfg, [{ id: 'a' }, { id: 'b' }, { id: 'c' }], (id) => squads[id])).toEqual([{ id: 'a' }]);
  });
});

describe('nextBidAmount', () => {
  it('opens at the base price, then steps by tier', () => {
    expect(nextBidAmount({ currentBid: null, basePrice: 2000 }, DEFAULT_INCREMENTS)).toBe(2000);
    expect(nextBidAmount({ currentBid: 2000, basePrice: 2000 }, DEFAULT_INCREMENTS)).toBe(2500);
    expect(nextBidAmount({ currentBid: 9500, basePrice: 2000 }, DEFAULT_INCREMENTS)).toBe(10000);
    expect(nextBidAmount({ currentBid: 10000, basePrice: 2000 }, DEFAULT_INCREMENTS)).toBe(11000);
  });
});

describe('purse reserve', () => {
  it('keeps the normal base price for every place still to fill after this one', () => {
    expect(purseReserve(cfg, empty)).toBe(20000);
    expect(maxBid(cfg, 100000, empty)).toBe(80000);
    expect(purseReserve(cfg, { players: 10, elite: 1, batchA: 4 })).toBe(0);
    expect(purseReserve({ ...cfg, enforcePurseReserve: false }, empty)).toBe(0);
  });

  it('never goes below zero', () => {
    expect(maxBid(cfg, 5000, empty)).toBe(0);
  });
});

describe('bidBlocker', () => {
  it('allows a normal bid', () => {
    expect(bidBlocker(cfg, empty, 100000, normalA, 2000)).toBeNull();
  });
  it('blocks a full squad', () => {
    expect(bidBlocker(cfg, { players: 11, elite: 1, batchA: 4 }, 100000, normalB, 2000)?.code).toBe('SQUAD_FULL');
  });
  it('blocks a second Elite player', () => {
    expect(bidBlocker(cfg, { players: 1, elite: 1, batchA: 0 }, 100000, { category: 'ELITE', batch: 'B' }, 10000)?.code).toBe('ELITE_LIMIT');
  });
  it('blocks a fifth Batch A player', () => {
    expect(bidBlocker(cfg, { players: 4, elite: 0, batchA: 4 }, 100000, normalA, 2000)?.code).toBe('BATCH_A_LIMIT');
  });
  it('has no Batch A limit when the rule is 0', () => {
    const none = { ...cfg, batchAPerOwner: 0 };
    expect(bidBlocker(none, empty, 100_000, { category: 'ELITE', batch: 'A' }, 15_000)).toBeNull();
    expect(bidBlocker(none, { players: 5, elite: 1, batchA: 5 }, 100_000, normalA, 2000)).toBeNull();
    expect(bidBlocker(none, { players: 10, elite: 1, batchA: 0 }, 100_000, normalB, 2000)).toBeNull();
  });

  it('keeps places free for the Batch A players still needed', () => {
    // 7 bought, none from Batch A: 4 places left and all 4 are needed for Batch A.
    expect(bidBlocker(cfg, { players: 7, elite: 0, batchA: 0 }, 100000, normalB, 2000)?.code).toBe('BATCH_A_NEEDED');
    expect(bidBlocker(cfg, { players: 6, elite: 0, batchA: 0 }, 100000, normalB, 2000)).toBeNull();
  });
  it('blocks bids above the balance or the reserve limit', () => {
    expect(bidBlocker(cfg, empty, 1000, normalA, 2000)?.code).toBe('PURSE_EXCEEDED');
    expect(bidBlocker(cfg, empty, 100000, normalA, 80500)?.code).toBe('PURSE_RESERVE');
    expect(bidBlocker(cfg, empty, 100000, normalA, 80000)).toBeNull();
  });
});

describe('pair lots', () => {
  const elite = { category: 'ELITE', batch: 'A' } as const;
  it('need room for both players and a free pair place', () => {
    expect(bidBlocker(cfg, { players: 10, elite: 0, batchA: 4 }, 100000, [normalB, normalB], 4000)?.code).toBe('SQUAD_FULL');
    expect(bidBlocker(cfg, { players: 2, elite: 0, batchA: 0, pairs: 5 }, 100000, [normalA, normalB], 4000)?.code).toBe('PAIR_LIMIT');
    expect(bidBlocker(cfg, { players: 2, elite: 0, batchA: 0, pairs: 4 }, 100000, [normalA, normalB], 4000)).toBeNull();
  });
  it('count Elite and Batch A for both players', () => {
    expect(bidBlocker(cfg, empty, 100000, [elite, elite], 20000)?.code).toBe('ELITE_LIMIT');
    expect(bidBlocker(cfg, { players: 3, elite: 0, batchA: 3 }, 100000, [normalA, normalA], 4000)?.code).toBe('BATCH_A_LIMIT');
    // 2 places left after the pair, 3 Batch A players still needed.
    expect(bidBlocker(cfg, { players: 7, elite: 0, batchA: 1 }, 100000, [normalB, normalB], 4000)?.code).toBe('BATCH_A_NEEDED');
  });
  it('keep the purse reserve for the places left after both players', () => {
    expect(purseReserve(cfg, empty, 2)).toBe(9 * 2000);
    expect(maxBid(cfg, 100000, empty, 2)).toBe(82000);
    expect(bidBlocker(cfg, empty, 100000, [normalA, normalB], 82500)?.code).toBe('PURSE_RESERVE');
    expect(bidBlocker(cfg, empty, 100000, [normalA, normalB], 82000)).toBeNull();
  });
  it('split the price across the two players', () => {
    expect(splitPrice(5000)).toEqual([2500, 2500]);
    expect(splitPrice(5001)).toEqual([2501, 2500]);
  });
});

describe('currentTurn', () => {
  const owners = [{ players: 11 }, { players: 3 }, { players: 11 }, { players: 5 }];
  it('starts at the turn index and skips full squads', () => {
    expect(currentTurn(owners, 0, 11)).toBe(1);
    expect(currentTurn(owners, 2, 11)).toBe(3);
    expect(currentTurn(owners, 4, 11)).toBe(1);
    expect(currentTurn(owners.map(() => ({ players: 11 })), 0, 11)).toBeNull();
  });
});
