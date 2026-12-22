import { DEFAULT_INCREMENTS, effectiveBasePrice, incrementFor, readinessChecks, validateIncrements } from './rules.js';

const CONFIG = {
  expectedOwners: 6,
  expectedPlayers: 66,
  expectedElite: 6,
  expectedNormal: 60,
  expectedBatchA: 36,
  expectedBatchB: 30,
  maxElitePerOwner: 1,
  batchAPerOwner: 4,
  maxPlayersPerOwner: 11,
  maxPairsPerOwner: 5,
  eliteBasePrice: 10000,
  normalBasePrice: 2000,
};
const COUNTS = {
  owners: 6,
  players: 66,
  elite: 6,
  normal: 60,
  batchA: 36,
  batchB: 30,
  playersWithoutPhoto: 0,
  ownersWithoutTshirt: 0,
  minOwnerPurse: 100000,
};
const errors = (checks: ReturnType<typeof readinessChecks>) => checks.filter((c) => c.level === 'error').map((c) => c.key);

describe('bid increments', () => {
  it('validates tiers', () => {
    expect(validateIncrements(DEFAULT_INCREMENTS)).toBeNull();
    expect(validateIncrements([])).not.toBeNull();
    expect(validateIncrements([{ upTo: 5000, step: 100 }])).toMatch(/last tier/);
    expect(validateIncrements([{ upTo: 5000, step: 100 }, { upTo: 4000, step: 200 }, { upTo: null, step: 500 }])).toMatch(/increase/);
    expect(validateIncrements([{ upTo: null, step: 0 }])).toMatch(/positive/);
  });

  it('picks the step for the current bid', () => {
    expect(incrementFor(2000, DEFAULT_INCREMENTS)).toBe(500);
    expect(incrementFor(9999, DEFAULT_INCREMENTS)).toBe(500);
    expect(incrementFor(10000, DEFAULT_INCREMENTS)).toBe(1000);
  });
});

describe('effectiveBasePrice', () => {
  it('uses the player override, else the category default', () => {
    expect(effectiveBasePrice({ basePrice: null, category: 'ELITE' }, CONFIG)).toBe(10000);
    expect(effectiveBasePrice({ basePrice: null, category: 'NORMAL' }, CONFIG)).toBe(2000);
    expect(effectiveBasePrice({ basePrice: 3500, category: 'NORMAL' }, CONFIG)).toBe(3500);
  });
});

describe('readinessChecks', () => {
  it('passes a consistent configuration', () => {
    expect(errors(readinessChecks(CONFIG, COUNTS))).toEqual([]);
  });

  it('flags batch targets that do not add up to the player total (24 + 30 ≠ 66)', () => {
    const checks = readinessChecks({ ...CONFIG, expectedBatchA: 24 }, { ...COUNTS });
    expect(errors(checks)).toEqual(expect.arrayContaining(['config.batches', 'count.batchA']));
  });

  it('flags count mismatches and unsatisfiable rules', () => {
    const checks = readinessChecks(CONFIG, { ...COUNTS, owners: 5, elite: 7, normal: 59, batchA: 18, batchB: 48 });
    expect(errors(checks)).toEqual(
      expect.arrayContaining(['count.owners', 'count.elite', 'count.normal', 'count.batchA', 'count.batchB', 'rule.elite', 'rule.batchA']),
    );
  });

  it('flags a pair limit that a squad cannot hold', () => {
    expect(errors(readinessChecks({ ...CONFIG, maxPairsPerOwner: 6 }, COUNTS))).toContain('rule.pairs');
  });

  it('reports missing photos as a warning, not an error', () => {
    const checks = readinessChecks(CONFIG, { ...COUNTS, playersWithoutPhoto: 3 });
    expect(checks.find((c) => c.key === 'data.photos')?.level).toBe('warning');
    expect(errors(checks)).toEqual([]);
  });
});
