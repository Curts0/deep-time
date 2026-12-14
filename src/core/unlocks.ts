import { Decimal } from './decimal';
import { GENERATORS } from './economy';

/**
 * Progressive disclosure thresholds, in total Time earned this run
 * (spending never hides a feature again). See SPEC.md section 1.
 */
export const UNLOCKS = [
  { id: 'rate-line', atSeconds: 60, label: 'Rate and totals line' },
  { id: 'upgrades', atSeconds: 100, label: 'Upgrades panel' },
  { id: 'buy-x10', atSeconds: 3_600, label: 'Buy x10 toggle' },
  { id: 'cycles', atSeconds: 86_400, label: 'Cycles' },
  { id: 'warp', atSeconds: 604_800, label: 'Warp' },
  { id: 'rewind-preview', atSeconds: 2_592_000, label: 'Rewind preview and buy x100' },
  { id: 'rewind', atSeconds: 31_536_000, label: 'Rewind' },
] as const;

export function isUnlocked(id: string, runTotalEarned: Decimal, seen: string[]): boolean {
  if (seen.includes(id)) return true;
  const unlock = UNLOCKS.find((u) => u.id === id);
  return unlock !== undefined && runTotalEarned.gte(Decimal.from(unlock.atSeconds));
}

/** A generator row appears at 10% of its base cost, as a goal to save for. */
export function tierRevealed(tierIndex: number, runTotalEarned: Decimal): boolean {
  const tier = GENERATORS[tierIndex];
  if (!tier) return false;
  return runTotalEarned.gte(Decimal.from(tier.baseCost * 0.1));
}
