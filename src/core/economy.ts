import { Decimal } from './decimal';
import type { GameState } from './state';

/**
 * Pure economy functions. No DOM, no timers, no randomness.
 * The pacing simulator (tools/sim.ts) imports this module, so shipped
 * numbers and simulated numbers can never silently diverge.
 * Starting values are from SPEC.md section 3.
 */

export interface GeneratorTier {
  id: string;
  name: string;
  baseCost: number; // seconds of Time
  baseProduction: number; // seconds of Time per real second
}

export const GENERATORS: GeneratorTier[] = [
  { id: 'pendulum', name: 'Pendulum', baseCost: 15, baseProduction: 1 },
  { id: 'hourglass', name: 'Hourglass', baseCost: 600, baseProduction: 8 },
  { id: 'clock-tower', name: 'Clock Tower', baseCost: 6_600, baseProduction: 110 },
  { id: 'calendar', name: 'Calendar', baseCost: 72_000, baseProduction: 1_500 },
  { id: 'observatory', name: 'Observatory', baseCost: 780_000, baseProduction: 20_000 },
  { id: 'orrery', name: 'Orrery', baseCost: 8_400_000, baseProduction: 260_000 },
  { id: 'glacier', name: 'Glacier', baseCost: 120_000_000, baseProduction: 4_000_000 },
];

export const COST_GROWTH = 1.15;
export const RESONANCE_EVERY = 10;
export const RESONANCE_MULTIPLIER = 1.5;
export const YEAR_SECONDS = 31_536_000;
export const CYCLE_PERIOD_SECONDS = 240;
export const CYCLE_AMPLITUDE = 0.3;
export const CYCLE_AMPLITUDE_TIDAL = 0.45;
export const CYCLES_UNLOCK_SECONDS = 86_400; // 1d total earned
export const WARP_UNLOCK_SECONDS = 604_800; // 7d total earned
export const WARP_CAP = 10;
export const WARP_ONLINE_SECONDS_PER_CHARGE = 60;
export const WARP_OFFLINE_SECONDS_PER_CHARGE = 600;
export const WARP_GRANT_SECONDS = 120;

export function unitCost(tier: GeneratorTier, owned: number): Decimal {
  return Decimal.from(tier.baseCost * COST_GROWTH ** owned);
}

/** Geometric series: cost of buying n more when `owned` are already held. */
export function bulkCost(tier: GeneratorTier, owned: number, n: number): Decimal {
  const first = tier.baseCost * COST_GROWTH ** owned;
  return Decimal.from((first * (COST_GROWTH ** n - 1)) / (COST_GROWTH - 1));
}

/** Largest n affordable with `balance`, solved by logarithm. */
export function maxAffordable(tier: GeneratorTier, owned: number, balance: Decimal): number {
  const first = tier.baseCost * COST_GROWTH ** owned;
  const ratio = (balance.toNumber() * (COST_GROWTH - 1)) / first + 1;
  if (ratio <= 1) return 0;
  return Math.floor(Math.log(ratio) / Math.log(COST_GROWTH));
}

export function resonanceMultiplier(owned: number, every = RESONANCE_EVERY): number {
  return RESONANCE_MULTIPLIER ** Math.floor(owned / every);
}

export interface ProductionModifiers {
  globalMultiplier?: number;
  tierMultipliers?: number[];
  cycleMultiplier?: number;
}

export function tierProduction(
  tier: GeneratorTier,
  owned: number,
  tierMultiplier = 1,
): Decimal {
  return Decimal.from(
    tier.baseProduction * owned * resonanceMultiplier(owned) * tierMultiplier,
  );
}

export function productionPerSecond(state: GameState, mods: ProductionModifiers = {}): Decimal {
  const base = modifiersFromState(state);
  let total = Decimal.zero();
  GENERATORS.forEach((tier, i) => {
    const owned = state.generators[i] ?? 0;
    if (owned > 0) {
      total = total.add(
        tierProduction(tier, owned, (base.tierMultipliers[i] ?? 1) * (mods.tierMultipliers?.[i] ?? 1)),
      );
    }
  });
  return total.mul(base.globalMultiplier * (mods.globalMultiplier ?? 1) * (mods.cycleMultiplier ?? 1));
}

/** Clicking scales at 1% of production: never pointless, never required. */
export function tickValue(production: Decimal, clickMultiplier = 1, scaling = 0.01): Decimal {
  return Decimal.from(1).add(production.mul(scaling)).mul(clickMultiplier);
}

export function cycleMultiplier(phaseSeconds: number, amplitude = CYCLE_AMPLITUDE): number {
  return 1 + amplitude * Math.sin((2 * Math.PI * phaseSeconds) / CYCLE_PERIOD_SECONDS);
}

export function cyclesUnlocked(state: GameState): boolean {
  return state.seenUnlocks.includes('cycles') || state.runTotalEarned.toNumber() >= CYCLES_UNLOCK_SECONDS;
}

export function warpUnlocked(state: GameState): boolean {
  return state.seenUnlocks.includes('warp') || state.runTotalEarned.toNumber() >= WARP_UNLOCK_SECONDS;
}

/** Tidal Lock deepens the cycle: higher peaks, lower troughs, same average. */
export function cycleAmplitude(state: GameState): number {
  return state.upgrades.includes('tidal-lock') ? CYCLE_AMPLITUDE_TIDAL : CYCLE_AMPLITUDE;
}

/** Current cycle multiplier, or 1 before Cycles unlock. */
export function currentCycleMultiplier(state: GameState): number {
  return cyclesUnlocked(state)
    ? cycleMultiplier(state.cyclePhaseSeconds, cycleAmplitude(state))
    : 1;
}

/** Production including the cycle wave. Offline grants use the base rate. */
export function effectiveProduction(state: GameState): Decimal {
  return productionPerSecond(state, { cycleMultiplier: currentCycleMultiplier(state) });
}

/** Seconds until the cycle peaks (phase 60s of 240s). */
export function secondsToNoon(phaseSeconds: number): number {
  return (60 - (phaseSeconds % CYCLE_PERIOD_SECONDS) + CYCLE_PERIOD_SECONDS) % CYCLE_PERIOD_SECONDS;
}

/** floor(5 * sqrt(runTotal / 1 year)): 30d -> 1, 1y -> 5, 4y -> 10. */
export function paradoxGain(runTotalEarned: Decimal): number {
  return Math.floor(5 * Math.sqrt(runTotalEarned.toNumber() / YEAR_SECONDS) + 1e-9);
}

export interface OfflineGrant {
  elapsedSeconds: number;
  creditedSeconds: number;
  granted: Decimal;
}

export function offlineGrant(
  savedAtMs: number,
  nowMs: number,
  productionAtSave: Decimal,
  rate = 0.5,
  capHours = 8,
): OfflineGrant {
  const elapsedSeconds = Math.max(0, (nowMs - savedAtMs) / 1000);
  const creditedSeconds = Math.min(elapsedSeconds, capHours * 3600);
  return {
    elapsedSeconds,
    creditedSeconds,
    granted: productionAtSave.mul(creditedSeconds * rate),
  };
}

export interface Upgrade {
  id: string;
  name: string;
  cost: number;
  /** Unlock: total earned this run, and/or owned count of a tier. */
  unlockTotal?: number;
  unlockTier?: number;
  unlockOwned?: number;
  kind: 'click' | 'tier' | 'global' | 'cycle';
  tierIndex?: number;
  multiplier: number;
}

/** 14 upgrades in v1 (SPEC.md section 4). Tidal Lock changes cycle shape, not average production. */
export const UPGRADES: Upgrade[] = [
  { id: 'reinforced-tick', name: 'Reinforced Tick', cost: 200, unlockTotal: 100, kind: 'click', multiplier: 2 },
  ...GENERATORS.map((tier, i): Upgrade => ({
    id: `${tier.id}-stage-1`, name: `${tier.name} x2`, cost: 40 * tier.baseCost,
    unlockTier: i, unlockOwned: 10, kind: 'tier', tierIndex: i, multiplier: 2,
  })),
  ...GENERATORS.slice(0, 3).map((tier, i): Upgrade => ({
    id: `${tier.id}-stage-2`, name: `${tier.name} x2 II`, cost: 1_000 * tier.baseCost,
    unlockTier: i, unlockOwned: 25, kind: 'tier', tierIndex: i, multiplier: 2,
  })),
  { id: 'dilation-1', name: 'Dilation I', cost: 50_000, unlockTotal: 86_400, kind: 'global', multiplier: 1.5 },
  { id: 'dilation-2', name: 'Dilation II', cost: 2_000_000, unlockTotal: 2_592_000, kind: 'global', multiplier: 1.5 },
  { id: 'tidal-lock', name: 'Tidal Lock', cost: 250_000, unlockTotal: 86_400, kind: 'cycle', multiplier: 1 },
];

export function upgradeUnlocked(upgrade: Upgrade, state: GameState): boolean {
  if (upgrade.unlockTotal !== undefined && state.runTotalEarned.toNumber() < upgrade.unlockTotal) return false;
  if (upgrade.unlockTier !== undefined && (state.generators[upgrade.unlockTier] ?? 0) < (upgrade.unlockOwned ?? 0)) return false;
  return true;
}

export function modifiersFromState(state: GameState): Required<ProductionModifiers> & { clickMultiplier: number } {
  const tierMultipliers = GENERATORS.map(() => 1);
  let globalMultiplier = 1 + 0.1 * Math.max(0, state.paradox.total - state.paradox.spent.length);
  let clickMultiplier = 1;
  for (const id of state.upgrades) {
    const upgrade = UPGRADES.find((u) => u.id === id);
    if (!upgrade) continue;
    if (upgrade.kind === 'global') globalMultiplier *= upgrade.multiplier;
    else if (upgrade.kind === 'click') clickMultiplier *= upgrade.multiplier;
    else if (upgrade.kind === 'tier' && upgrade.tierIndex !== undefined) {
      tierMultipliers[upgrade.tierIndex] = (tierMultipliers[upgrade.tierIndex] ?? 1) * upgrade.multiplier;
    }
  }
  return { globalMultiplier, tierMultipliers, cycleMultiplier: 1, clickMultiplier };
}
