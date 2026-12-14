import { Decimal } from '../core/decimal';
import { GENERATORS, modifiersFromState, productionPerSecond, resonanceMultiplier, unitCost } from '../core/economy';
import type { GameState } from '../core/state';
import { tierRevealed } from '../core/unlocks';
import { formatDuration, formatPerSecond, formatRate } from './format';

let buyHandler: ((tier: number) => void) | null = null;

export interface UiRefs {
  counter: HTMLElement;
  rate: HTMLElement;
  tickButton: HTMLButtonElement;
  generators: HTMLElement;
  canvas: HTMLCanvasElement;
  lastGeneratorRows?: string;
}

/** M0 skeleton UI: counter, Tick button, generator rows as they reveal. */
export function buildUi(root: HTMLElement, onTick: () => void, onBuy: (tier: number) => void): UiRefs {
  root.innerHTML = `
    <section class="panel">
      <canvas id="clock" width="220" height="220" aria-hidden="true"></canvas>
      <div id="counter" class="counter" aria-live="off">0s</div>
      <div id="rate" class="rate"></div>
      <button id="tick" type="button">Tick</button>
    </section>
    <section class="panel" id="generators" aria-label="Generators"></section>
  `;
  const tickButton = root.querySelector<HTMLButtonElement>('#tick');
  const counter = root.querySelector<HTMLElement>('#counter');
  const rate = root.querySelector<HTMLElement>('#rate');
  const generators = root.querySelector<HTMLElement>('#generators');
  const canvas = root.querySelector<HTMLCanvasElement>('#clock');
  if (!tickButton || !counter || !rate || !generators || !canvas) {
    throw new Error('UI failed to build');
  }
  tickButton.addEventListener('click', onTick);
  buyHandler = onBuy;
  return { counter, rate, tickButton, generators, canvas };
}

export function render(state: GameState, refs: UiRefs): void {
  refs.counter.textContent = formatDuration(state.balance);
  const production = productionPerSecond(state);
  refs.rate.textContent = production.toNumber() > 0
    ? formatRate(production)
    : state.runTotalEarned.toNumber() >= 2
      ? 'No auto-production yet - buy a Second Hand to start the clock.'
      : '';
  const modifiers = modifiersFromState(state);
  const rows = GENERATORS.map((tier, i) => {
    if (!tierRevealed(i, state.runTotalEarned)) return '';
    const owned = state.generators[i] ?? 0;
    const cost = unitCost(tier, owned);
    const affordable = state.balance.gte(cost);
    // Effective rate includes Resonance and tier upgrades; base rate alone
    // understates what each unit actually produces once milestones land.
    const effectiveEach = tier.baseProduction * resonanceMultiplier(owned) * (modifiers.tierMultipliers[i] ?? 1);
    const tierTotal = effectiveEach * owned;
    const share = production.toNumber() > 0 ? Math.round((tierTotal / production.toNumber()) * 100) : 0;
    const rateLine = owned > 0
      ? `${formatPerSecond(Decimal.from(effectiveEach))} each - ${formatPerSecond(Decimal.from(tierTotal))} total (${share}%)`
      : `${formatPerSecond(Decimal.from(tier.baseProduction))} each`;
    return `<div class="row">
      <span>${tier.name} <strong>${owned}</strong><br>
      <small>${rateLine}</small></span>
      <button type="button" data-tier="${i}" ${affordable ? '' : 'disabled'}>
        ${affordable ? 'Buy' : 'Need'} ${formatDuration(cost)}
      </button>
    </div>`;
  }).join('');
  // Compare against our own cache, not the DOM: the browser re-serialises
  // innerHTML, so comparing to it never matches and the rows would be
  // rebuilt every frame, destroying buttons mid-click.
  if (refs.lastGeneratorRows !== rows) {
    refs.generators.innerHTML = rows;
    refs.lastGeneratorRows = rows;
    refs.generators.querySelectorAll<HTMLButtonElement>('button[data-tier]').forEach((button) => {
      button.addEventListener('click', () => buyHandler?.(Number(button.dataset.tier)));
    });
  }
}
