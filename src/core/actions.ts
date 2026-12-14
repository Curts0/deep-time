import { Decimal } from './decimal';
import {
  GENERATORS, UPGRADES, WARP_CAP, WARP_GRANT_SECONDS, WARP_OFFLINE_SECONDS_PER_CHARGE,
  WARP_ONLINE_SECONDS_PER_CHARGE, bulkCost, cyclesUnlocked, effectiveProduction,
  modifiersFromState, offlineGrant, productionPerSecond, tickValue, upgradeUnlocked,
  warpUnlocked,
} from './economy';
import type { GameState } from './state';

function earn(state: GameState, amount: Decimal): void {
  state.balance = state.balance.add(amount);
  state.runTotalEarned = state.runTotalEarned.add(amount);
  state.lifetimeTotalEarned = state.lifetimeTotalEarned.add(amount);
}

export function tick(state: GameState): Decimal {
  const value = tickValue(effectiveProduction(state), modifiersFromState(state).clickMultiplier);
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
    if (state.warpCharges >= WARP_CAP) {
      state.warpProgressSeconds = 0; // no banking progress past the cap
    } else {
      state.warpProgressSeconds += seconds;
      while (state.warpProgressSeconds >= WARP_ONLINE_SECONDS_PER_CHARGE && state.warpCharges < WARP_CAP) {
        state.warpCharges += 1;
        state.warpProgressSeconds -= WARP_ONLINE_SECONDS_PER_CHARGE;
      }
      if (state.warpCharges >= WARP_CAP) state.warpProgressSeconds = 0;
    }
  }
}

/** Spend one Warp charge for 120s of current production, cycle included. */
export function spendWarp(state: GameState): Decimal | null {
  if (!warpUnlocked(state) || state.warpCharges <= 0) return null;
  const granted = effectiveProduction(state).mul(WARP_GRANT_SECONDS);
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
export function applyOffline(state: GameState, savedAtMs: number, nowMs: number): OfflineSummary | null {
  const grant = offlineGrant(savedAtMs, nowMs, productionPerSecond(state));
  if (grant.elapsedSeconds <= 5) return null;
  let warpChargesGained = 0;
  if (warpUnlocked(state)) {
    const earned = Math.floor(grant.elapsedSeconds / WARP_OFFLINE_SECONDS_PER_CHARGE);
    warpChargesGained = Math.min(earned, WARP_CAP - state.warpCharges);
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
