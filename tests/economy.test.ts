import { describe, expect, it } from 'vitest';
import { Decimal } from '../src/core/decimal';
import {
  GENERATORS, bulkCost, cycleMultiplier, maxAffordable, offlineGrant,
  paradoxGain, resonanceMultiplier, unitCost,
} from '../src/core/economy';
import { formatDuration } from '../src/ui/format';
import { deserialize, exportSave, importSave, serialize } from '../src/persistence/save';
import { initialState } from '../src/core/state';

describe('costs', () => {
  it('grows 15% per unit', () => {
    const tier = GENERATORS[0]!;
    expect(unitCost(tier, 0).toNumber()).toBeCloseTo(15);
    expect(unitCost(tier, 1).toNumber()).toBeCloseTo(17.25);
  });

  it('bulk cost matches summing units', () => {
    const tier = GENERATORS[1]!;
    const bulk = bulkCost(tier, 3, 5).toNumber();
    const summed = [3, 4, 5, 6, 7].reduce((s, n) => s + unitCost(tier, n).toNumber(), 0);
    expect(bulk).toBeCloseTo(summed);
  });

  it('maxAffordable inverts bulkCost', () => {
    const tier = GENERATORS[0]!;
    const balance = bulkCost(tier, 0, 10);
    expect(maxAffordable(tier, 0, balance)).toBe(10);
  });
});

describe('resonance and paradox', () => {
  it('multiplies by 1.5 every 10 owned', () => {
    expect(resonanceMultiplier(9)).toBe(1);
    expect(resonanceMultiplier(10)).toBeCloseTo(1.5);
    expect(resonanceMultiplier(30)).toBeCloseTo(3.375);
  });

  it('paradox gain at spec boundaries', () => {
    expect(paradoxGain(Decimal.from(2_592_000))).toBe(1); // 30 days
    expect(paradoxGain(Decimal.from(31_536_000))).toBe(5); // 1 year
    expect(paradoxGain(Decimal.from(4 * 31_536_000))).toBe(10); // 4 years
  });
});

describe('cycles and offline', () => {
  it('cycle averages 1.0 and peaks at 1.30', () => {
    expect(cycleMultiplier(60)).toBeCloseTo(1.3);
    expect(cycleMultiplier(180)).toBeCloseTo(0.7);
  });

  it('offline grant caps at 8h and clamps clock rollback', () => {
    const production = Decimal.from(100);
    const capped = offlineGrant(0, 24 * 3600 * 1000, production);
    expect(capped.granted.toNumber()).toBeCloseTo(100 * 8 * 3600 * 0.5);
    expect(offlineGrant(1000, 0, production).granted.toNumber()).toBe(0);
  });
});

describe('formatting and saves', () => {
  it('formats the duration ladder', () => {
    expect(formatDuration(Decimal.from(42))).toBe('42s');
    expect(formatDuration(Decimal.from(600))).toBe('10.0m');
    expect(formatDuration(Decimal.from(31_536_000 * 3.8))).toBe('3.80y');
  });

  it('save round-trips and export checksum catches truncation', () => {
    const state = initialState();
    state.balance = Decimal.from(12345);
    state.generators[0] = 7;
    const loaded = deserialize(serialize(state, 123));
    expect(loaded?.state.balance.toNumber()).toBeCloseTo(12345);
    expect(loaded?.state.generators[0]).toBe(7);
    const exported = exportSave(state);
    expect(importSave(exported)?.state.balance.toNumber()).toBeCloseTo(12345);
    expect(importSave(exported.slice(0, -3))).toBeNull();
  });
});

import { formatPerSecond } from '../src/ui/format';
describe('per-second formatting', () => {
  it('keeps fractional seconds for effective rates', () => {
    expect(formatPerSecond(Decimal.from(3.375))).toBe('3.38s/s');
    expect(formatPerSecond(Decimal.from(12))).toBe('12.0s/s');
    expect(formatPerSecond(Decimal.from(1500))).toBe('25.0m/s');
  });
});
