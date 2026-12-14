/**
 * Pacing simulation. Imports the shipped economy module so simulated and
 * shipped numbers cannot diverge. Greedy buyer: shortest payback first,
 * across generators and upgrades. Personas: active (clicks ~2/s early,
 * 0.5/s later), idle (stops clicking after the first generator, buys every
 * 60s), casual (buys every 300s). Cycles average 1.0x and Warp is excluded,
 * per SPEC.md section 2.
 */
import { Decimal } from '../src/core/decimal';
import {
  GENERATORS, UPGRADES, bulkCost, modifiersFromState, productionPerSecond,
  tickValue, upgradeUnlocked,
} from '../src/core/economy';
import { initialState, type GameState } from '../src/core/state';

interface Persona { name: string; clickRate: (t: number, generators: number) => number; buyEvery: number }

const PERSONAS: Persona[] = [
  { name: 'active', clickRate: (t) => (t < 600 ? 2 : 0.5), buyEvery: 1 },
  { name: 'idle', clickRate: (_t, gens) => (gens === 0 ? 2 : 0), buyEvery: 60 },
  { name: 'casual', clickRate: (_t, gens) => (gens === 0 ? 2 : 0), buyEvery: 300 },
];

const MILESTONES: Array<[string, number]> = [
  ['1m', 60], ['1h', 3_600], ['1d', 86_400], ['7d', 604_800],
  ['30d', 2_592_000], ['1y', 31_536_000],
];

function earn(state: GameState, amount: Decimal): void {
  state.balance = state.balance.add(amount);
  state.runTotalEarned = state.runTotalEarned.add(amount);
  state.lifetimeTotalEarned = state.lifetimeTotalEarned.add(amount);
}

function simulate(persona: Persona, setup?: (state: GameState) => void): Map<string, number> {
  const state = initialState();
  setup?.(state);
  const reached = new Map<string, number>();
  for (let t = 1; t <= 200_000 && state.runTotalEarned.toNumber() < 31_536_000; t += 1) {
    const production = productionPerSecond(state);
    const gens = state.generators.reduce((a, b) => a + b, 0);
    const clicks = persona.clickRate(t, gens);
    const clickGain = tickValue(production, modifiersFromState(state).clickMultiplier).mul(clicks);
    earn(state, production.add(clickGain));
    for (const [label, threshold] of MILESTONES) {
      if (state.runTotalEarned.toNumber() >= threshold && !reached.has(label)) reached.set(label, t);
    }
    if (t % persona.buyEvery !== 0) continue;
    for (;;) {
      const balance = state.balance.toNumber();
      const currentRate = productionPerSecond(state).toNumber()
        + clicks * tickValue(productionPerSecond(state), modifiersFromState(state).clickMultiplier).toNumber();
      let bestPayback = Infinity;
      let buy: (() => void) | null = null;
      GENERATORS.forEach((tier, i) => {
        const cost = bulkCost(tier, state.generators[i] ?? 0, 1).toNumber();
        if (cost > balance) return;
        const trial = structuredClone(state) as GameState;
        trial.balance = Decimal.from(state.balance.toNumber());
        trial.runTotalEarned = Decimal.from(state.runTotalEarned.toNumber());
        trial.lifetimeTotalEarned = Decimal.from(state.lifetimeTotalEarned.toNumber());
        trial.generators[i] = (trial.generators[i] ?? 0) + 1;
        const delta = productionPerSecond(trial).toNumber() - productionPerSecond(state).toNumber();
        const payback = cost / Math.max(delta, 1e-9);
        if (payback < bestPayback) {
          bestPayback = payback;
          buy = () => {
            state.balance = state.balance.sub(Decimal.from(cost));
            state.generators[i] = (state.generators[i] ?? 0) + 1;
          };
        }
      });
      for (const upgrade of UPGRADES) {
        if (state.upgrades.includes(upgrade.id) || upgrade.cost > balance) continue;
        if (!upgradeUnlocked(upgrade, state)) continue;
        const trial = structuredClone(state) as GameState;
        trial.balance = Decimal.from(state.balance.toNumber());
        trial.runTotalEarned = Decimal.from(state.runTotalEarned.toNumber());
        trial.lifetimeTotalEarned = Decimal.from(state.lifetimeTotalEarned.toNumber());
        trial.upgrades = [...state.upgrades, upgrade.id];
        const trialRate = productionPerSecond(trial).toNumber()
          + clicks * tickValue(productionPerSecond(trial), modifiersFromState(trial).clickMultiplier).toNumber();
        const delta = trialRate - currentRate;
        if (delta <= 0) continue;
        const payback = upgrade.cost / delta;
        if (payback < bestPayback) {
          bestPayback = payback;
          buy = () => {
            state.balance = state.balance.sub(Decimal.from(upgrade.cost));
            state.upgrades.push(upgrade.id);
          };
        }
      }
      if (!buy) break;
      (buy as () => void)();
    }
  }
  return reached;
}

for (const persona of PERSONAS) {
  const reached = simulate(persona);
  const cells = MILESTONES.map(([label]) => {
    const t = reached.get(label);
    return `${label}: ${t === undefined ? 'not reached' : `${(t / 60).toFixed(1)} min`}`;
  });
  console.log(`${persona.name.padEnd(7)} ${cells.join('  ')}`);
}

// Run two after a 1y Rewind: 5 Paradox unspent (+50% production),
// unlocks already visible. Exit criterion: reaches 1d faster than run one.
for (const persona of PERSONAS) {
  const reached = simulate(persona, (state) => {
    state.paradox = { total: 5, spent: [] };
    state.seenUnlocks = ['rate-line', 'upgrades', 'buy-x10', 'cycles', 'warp', 'rewind-preview'];
    state.rewinds = 1;
  });
  const cells = MILESTONES.map(([label]) => {
    const t = reached.get(label);
    return `${label}: ${t === undefined ? 'not reached' : `${(t / 60).toFixed(1)} min`}`;
  });
  console.log(`${(persona.name + ' r2').padEnd(7)} ${cells.join('  ')}`);
}
