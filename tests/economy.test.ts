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

import { buyParadoxNode, rewind, tick } from '../src/core/actions';
import { productionPerSecond as prodPerSec, unspentParadox as unspent } from '../src/core/economy';

describe('M3 rewind and paradox', () => {
  function runState(total: number) {
    const state = initialState();
    state.balance = Decimal.from(total / 2);
    state.runTotalEarned = Decimal.from(total);
    state.lifetimeTotalEarned = Decimal.from(total);
    state.generators = [40, 20, 10, 2, 0, 0, 0];
    state.upgrades = ['reinforced-tick'];
    state.warpCharges = 4;
    state.seenUnlocks = ['cycles', 'warp', 'rewind-preview'];
    return state;
  }

  it('rewind grants paradox, resets run, persists warp/unlocks, refunds spent', () => {
    const state = runState(31_536_000); // 1y -> 5 paradox
    state.paradox = { total: 3, spent: ['A1', 'P1'] }; // spent 2, unspent 1
    expect(rewind(state)).toBe(5);
    expect(state.paradox.total).toBe(8);
    expect(state.paradox.spent).toEqual([]);
    expect(unspent(state)).toBe(8);
    expect(state.balance.toNumber()).toBe(0);
    expect(state.runTotalEarned.toNumber()).toBe(0);
    expect(state.generators.every((n) => n === 0)).toBe(true);
    expect(state.upgrades).toEqual([]);
    expect(state.warpCharges).toBe(4);
    expect(state.seenUnlocks).toContain('warp');
    expect(state.rewinds).toBe(1);
    expect(state.lifetimeTotalEarned.toNumber()).toBe(31_536_000);
  });

  it('rewind below 30d does nothing', () => {
    const state = runState(1_000_000);
    expect(rewind(state)).toBeNull();
    expect(state.rewinds).toBe(0);
  });

  it('unspent paradox boosts production 10% each, cost-weighted', () => {
    const state = runState(31_536_000);
    state.paradox = { total: 5, spent: [] };
    const boosted = prodPerSec(state).toNumber();
    state.paradox = { total: 5, spent: ['A1', 'A2'] }; // spent 3, unspent 2
    const less = prodPerSec(state).toNumber();
    expect(boosted / less).toBeCloseTo(1.5 / 1.2, 6);
  });

  it('nodes require branch order and enough unspent paradox', () => {
    const state = runState(31_536_000);
    state.paradox = { total: 2, spent: [] };
    expect(buyParadoxNode(state, 'A2')).toBe(false); // A1 first
    expect(buyParadoxNode(state, 'A1')).toBe(true);
    expect(buyParadoxNode(state, 'A2')).toBe(false); // only 1 unspent left
    expect(unspent(state)).toBe(1);
  });

  it('P3 grants starting generators once per run, including after rewind', () => {
    const state = runState(31_536_000);
    state.paradox = { total: 3, spent: ['P1'] };
    expect(buyParadoxNode(state, 'P2')).toBe(true);
    state.paradox.total = 10;
    expect(buyParadoxNode(state, 'P3')).toBe(true);
    expect(state.generators[0]).toBe(50);
    expect(state.generators[1]).toBe(22);
    rewind(state);
    expect(state.generators[0]).toBe(10);
    expect(state.generators[1]).toBe(2);
    // Rebuying P3 in the new run does not double-grant.
    buyParadoxNode(state, 'P1'); buyParadoxNode(state, 'P2'); buyParadoxNode(state, 'P3');
    expect(state.generators[0]).toBe(10);
  });

  it('A2 crit ticks and A1 scaling apply', () => {
    const state = runState(31_536_000);
    state.paradox = { total: 3, spent: ['A1', 'A2'] };
    const production = prodPerSec(state).toNumber();
    const before = state.balance.toNumber();
    tick(state, () => 0.01); // crit
    const gained = state.balance.toNumber() - before;
    // tick = (1 + 2% production) * 2 (reinforced) * 10 (crit), cycle at phase 0 = x1
    expect(gained).toBeCloseTo((1 + production * 0.02) * 2 * 10, 4);
  });

  it('C1 auto-buys cheapest generator, C3 resonance every 9', () => {
    const state = runState(31_536_000);
    state.paradox = { total: 5, spent: ['C1', 'C2', 'C3'] };
    state.balance = Decimal.from(100_000);
    state.generators = [9, 0, 0, 0, 0, 0, 0];
    // 9 pendulums with C3: 9 * 1 * 1.5 resonance, plus unspent 0
    expect(prodPerSec(state).toNumber()).toBeCloseTo(13.5, 6);
    advance(state, 0.1);
    expect(state.generators.reduce((a, b) => a + b, 0)).toBeGreaterThan(9);
  });

  it('offline P1/P2/P4 rates and caps apply', () => {
    const state = runState(31_536_000);
    state.paradox = { total: 6, spent: ['P1', 'P2', 'P4'] };
    const production = prodPerSec(state).toNumber();
    const summary = applyOffline(state, 0, 24 * 3600 * 1000, true);
    expect(summary?.creditedSeconds).toBe(16 * 3600);
    expect(summary?.granted.toNumber()).toBeCloseTo(production * 16 * 3600 * 0.75 * 1.5, 4);
  });
});
