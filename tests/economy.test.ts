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

import { advance, applyOffline, spendWarp } from '../src/core/actions';

describe('M2 cycles, warp, offline', () => {
  function richState() {
    const state = initialState();
    state.generators[0] = 10; // 10 * 1 * 1.5 resonance = 15/s base
    state.runTotalEarned = Decimal.from(700_000); // cycles + warp unlocked
    state.seenUnlocks = ['cycles', 'warp'];
    return state;
  }

  it('advance applies the cycle multiplier at noon', () => {
    const state = richState();
    state.cyclePhaseSeconds = 60; // noon, x1.3
    const before = state.balance.toNumber();
    advance(state, 10);
    // 15/s base * 1.3 noon * 10s = 195 (multiplier sampled at step start;
    // the game steps at 100ms, so this is exact enough in play).
    const gained = state.balance.toNumber() - before;
    expect(gained).toBeCloseTo(195, 6);
  });

  it('phase does not run before Cycles unlock', () => {
    const state = initialState();
    state.generators[0] = 1;
    advance(state, 30);
    expect(state.cyclePhaseSeconds).toBe(0);
    expect(state.balance.toNumber()).toBe(30);
  });

  it('warp charges earn online, cap at 10, and spend for 120s production', () => {
    const state = richState();
    advance(state, 130);
    expect(state.warpCharges).toBe(2);
    state.warpCharges = 10;
    advance(state, 600);
    expect(state.warpCharges).toBe(10);
    expect(state.warpProgressSeconds).toBe(0);
    const before = state.balance.toNumber();
    const granted = spendWarp(state);
    expect(state.warpCharges).toBe(9);
    expect(granted?.toNumber()).toBeGreaterThan(0);
    expect(state.balance.toNumber() - before).toBeCloseTo(granted?.toNumber() ?? 0, 6);
  });

  it('offline grant is 50% capped at 8h, plus warp charges', () => {
    const state = richState();
    const summary = applyOffline(state, 0, 24 * 3600 * 1000);
    expect(summary?.capped).toBe(true);
    expect(summary?.creditedSeconds).toBe(8 * 3600);
    expect(summary?.granted.toNumber()).toBe(15 * 8 * 3600 * 0.5);
    expect(summary?.warpChargesGained).toBe(10); // capped
    expect(state.warpCharges).toBe(10);
  });

  it('offline ignores trivial absences and clock rollback', () => {
    const state = richState();
    expect(applyOffline(state, 1000, 3000)).toBeNull();
    expect(applyOffline(state, 10_000, 0)).toBeNull();
  });
});
