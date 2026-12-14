import { Decimal } from './decimal';
import { GENERATORS, bulkCost, modifiersFromState, productionPerSecond, tickValue } from './economy';
import type { GameState } from './state';

function earn(state: GameState, amount: Decimal): void {
  state.balance = state.balance.add(amount);
  state.runTotalEarned = state.runTotalEarned.add(amount);
  state.lifetimeTotalEarned = state.lifetimeTotalEarned.add(amount);
}

export function tick(state: GameState): Decimal {
  const value = tickValue(productionPerSecond(state), modifiersFromState(state).clickMultiplier);
  earn(state, value);
  state.stats.ticks += 1;
  return value;
}

export function advance(state: GameState, seconds: number): void {
  earn(state, productionPerSecond(state).mul(seconds));
  state.stats.playSeconds += seconds;
  state.cyclePhaseSeconds += seconds;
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
