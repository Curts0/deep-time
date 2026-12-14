import { Decimal } from './decimal';
import {
  GENERATORS, PARADOX_NODES, UPGRADES, WARP_OFFLINE_SECONDS_PER_CHARGE,
  WARP_ONLINE_SECONDS_PER_CHARGE, bulkCost, currentCycleMultiplier, cycleAmplitude,
  cyclesUnlocked, effectiveProduction, hasParadoxNode, modifiersFromState, offlineGrant,
  paradoxGain, paradoxNodeAvailable, productionPerSecond, tickValue, unitCost,
  unspentParadox, upgradeUnlocked, warpCap, warpGrantSeconds, warpUnlocked,
} from './economy';
import type { GameState } from './state';

function earn(state: GameState, amount: Decimal): void {
  state.balance = state.balance.add(amount);
  state.runTotalEarned = state.runTotalEarned.add(amount);
  state.lifetimeTotalEarned = state.lifetimeTotalEarned.add(amount);
}

export function tick(state: GameState, rng: () => number = Math.random): Decimal {
  const scaling = hasParadoxNode(state, 'A1') ? 0.02 : 0.01;
  let value = tickValue(effectiveProduction(state), modifiersFromState(state).clickMultiplier, scaling);
  if (hasParadoxNode(state, 'A2') && rng() < 0.05) value = value.mul(10);
  earn(state, value);
  state.stats.ticks += 1;
  return value;
}

export function advance(state: GameState, seconds: number): void {
  earn(state, effectiveProduction(state).mul(seconds));
  state.stats.playSeconds += seconds;
  // Phase only runs once Cycles unlock, so the first noon lands 60s
  // after unlock instead of at an arbitrary point in the wave.
  if (cyclesUnlocked(state)) state.cyclePhaseSeconds += seconds;
  if (warpUnlocked(state)) {
    if (state.warpCharges >= warpCap(state)) {
      state.warpProgressSeconds = 0; // no banking progress past the cap
    } else {
      state.warpProgressSeconds += seconds;
      while (state.warpProgressSeconds >= WARP_ONLINE_SECONDS_PER_CHARGE && state.warpCharges < warpCap(state)) {
        state.warpCharges += 1;
        state.warpProgressSeconds -= WARP_ONLINE_SECONDS_PER_CHARGE;
      }
      if (state.warpCharges >= warpCap(state)) state.warpProgressSeconds = 0;
    }
  }
  runAutomation(state);
}

/** Chronology automation, evaluated each logic step. */
function runAutomation(state: GameState): void {
  // C4: spend a Warp at the cycle peak rather than sitting on a full cap.
  if (
    hasParadoxNode(state, 'C4') && cyclesUnlocked(state)
    && state.warpCharges >= warpCap(state)
    && currentCycleMultiplier(state) >= 1 + cycleAmplitude(state) * 0.99
  ) {
    spendWarp(state);
  }
  // C2 before C1: upgrades are usually the better buy, and auto-buying
  // generators first would drain the balance before upgrades afford.
  if (hasParadoxNode(state, 'C2')) {
    for (let guard = 0; guard < 100; guard += 1) {
      const next = UPGRADES
        .filter((u) => !state.upgrades.includes(u.id) && upgradeUnlocked(u, state))
        .filter((u) => state.balance.gte(Decimal.from(u.cost)))
        .sort((a, b) => a.cost - b.cost)[0];
      if (!next || !buyUpgrade(state, next.id)) break;
    }
  }
  if (hasParadoxNode(state, 'C1')) {
    for (let guard = 0; guard < 1000; guard += 1) {
      let cheapest = -1;
      let cheapestCost = Infinity;
      GENERATORS.forEach((tier, i) => {
        const cost = unitCost(tier, state.generators[i] ?? 0).toNumber();
        if (cost < cheapestCost) { cheapestCost = cost; cheapest = i; }
      });
      if (cheapest < 0 || !buyGenerator(state, cheapest, 1)) break;
    }
  }
}

/** Spend one Warp charge for 120s of current production, cycle included. */
export function spendWarp(state: GameState): Decimal | null {
  if (!warpUnlocked(state) || state.warpCharges <= 0) return null;
  const granted = effectiveProduction(state).mul(warpGrantSeconds(state));
  state.warpCharges -= 1;
  earn(state, granted);
  return granted;
}

export interface OfflineSummary {
  elapsedSeconds: number;
  creditedSeconds: number;
  granted: Decimal;
  warpChargesGained: number;
  capped: boolean;
}

/**
 * Offline progress: 50% of base production at save time (cycle excluded),
 * capped at 8h, plus one Warp charge per 10 minutes away. Clock rollback
 * grants nothing. Returns null for trivial absences (<= 5s).
 */
export function applyOffline(
  state: GameState, savedAtMs: number, nowMs: number, hiddenTab = false,
): OfflineSummary | null {
  const rate = (hasParadoxNode(state, 'P1') ? 0.75 : 0.5)
    * (hiddenTab && hasParadoxNode(state, 'P4') ? 1.5 : 1);
  const capHours = hasParadoxNode(state, 'P2') ? 16 : 8;
  const grant = offlineGrant(savedAtMs, nowMs, productionPerSecond(state), rate, capHours);
  if (grant.elapsedSeconds <= 5) return null;
  let warpChargesGained = 0;
  if (warpUnlocked(state)) {
    const earned = Math.floor(grant.elapsedSeconds / WARP_OFFLINE_SECONDS_PER_CHARGE);
    warpChargesGained = Math.min(earned, warpCap(state) - state.warpCharges);
    state.warpCharges += warpChargesGained;
  }
  if (grant.granted.toNumber() > 0) earn(state, grant.granted);
  if (grant.granted.toNumber() <= 0 && warpChargesGained <= 0) return null;
  return {
    elapsedSeconds: grant.elapsedSeconds,
    creditedSeconds: grant.creditedSeconds,
    granted: grant.granted,
    warpChargesGained,
    capped: grant.elapsedSeconds > grant.creditedSeconds,
  };
}

export function buyGenerator(state: GameState, tierIndex: number, count: number): boolean {
  const tier = GENERATORS[tierIndex];
  if (!tier || count <= 0) return false;
  const owned = state.generators[tierIndex] ?? 0;
  const cost = bulkCost(tier, owned, count);
  if (!state.balance.gte(cost)) return false;
  state.balance = state.balance.sub(cost);
  state.generators[tierIndex] = owned + count;
  return true;
}

export function buyUpgrade(state: GameState, upgradeId: string): boolean {
  const upgrade = UPGRADES.find((u) => u.id === upgradeId);
  if (!upgrade || state.upgrades.includes(upgradeId)) return false;
  if (!upgradeUnlocked(upgrade, state)) return false;
  const cost = Decimal.from(upgrade.cost);
  if (!state.balance.gte(cost)) return false;
  state.balance = state.balance.sub(cost);
  state.upgrades.push(upgradeId);
  return true;
}


/** Buy a Paradox node. P3 grants its starting generators immediately. */
export function buyParadoxNode(state: GameState, nodeId: string): boolean {
  const node = PARADOX_NODES.find((n) => n.id === nodeId);
  if (!node || !paradoxNodeAvailable(state, node)) return false;
  if (unspentParadox(state) < node.cost) return false;
  state.paradox.spent.push(nodeId);
  if (nodeId === 'P3' && !state.startingGeneratorsGranted) {
    state.generators[0] = (state.generators[0] ?? 0) + 10;
    state.generators[1] = (state.generators[1] ?? 0) + 2;
    state.startingGeneratorsGranted = true;
  }
  return true;
}

/**
 * Rewind: reset Time/generators/upgrades for Paradox. Paradox, Warp,
 * unlock visibility, settings, and lifetime stats persist. Spent Paradox
 * is refunded, so the tree is a per-run build choice (free respec).
 * Returns Paradox gained, or null if below the 30d threshold.
 */
export function rewind(state: GameState): number | null {
  const gain = paradoxGain(state.runTotalEarned);
  if (gain < 1) return null;
  const hadHeadStart = hasParadoxNode(state, 'P3');
  state.paradox.total += gain;
  state.paradox.spent = [];
  state.balance = Decimal.zero();
  state.runTotalEarned = Decimal.zero();
  state.generators = state.generators.map(() => 0);
  state.upgrades = [];
  state.cyclePhaseSeconds = 0;
  state.rewinds += 1;
  state.startingGeneratorsGranted = false;
  if (hadHeadStart) {
    state.generators[0] = 10;
    state.generators[1] = 2;
    state.startingGeneratorsGranted = true;
  }
  return gain;
}
