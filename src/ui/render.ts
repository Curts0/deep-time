import { Decimal } from '../core/decimal';
import {
  GENERATORS,
  RESONANCE_EVERY,
  UPGRADES,
  bulkCost,
  maxAffordable,
  modifiersFromState,
  productionPerSecond,
  resonanceMultiplier,
  upgradeUnlocked,
  type Upgrade,
} from '../core/economy';
import type { GameState } from '../core/state';
import { buyAmountUnlocked, isUnlocked, tierRevealed, type BuyAmount } from '../core/unlocks';
import { formatDuration, formatPerSecond, formatRate } from './format';

export interface UiCallbacks {
  onTick: () => void;
  onBuy: (tier: number, count: number) => void;
  onBuyUpgrade: (upgradeId: string) => void;
  onSetBuyAmount: (amount: BuyAmount) => void;
  onExport: () => string;
  onImport: (text: string) => boolean;
  onReset: () => void;
}

export interface UiRefs {
  counter: HTMLElement;
  rate: HTMLElement;
  tickButton: HTMLButtonElement;
  buyAmounts: HTMLElement;
  generators: HTMLElement;
  upgrades: HTMLElement;
  canvas: HTMLCanvasElement;
  callbacks: UiCallbacks;
  lastGeneratorRows?: string;
  lastUpgradeRows?: string;
  lastBuyAmounts?: string;
}

const BUY_AMOUNTS: BuyAmount[] = [1, 10, 100, 'max'];

function upgradeEffectText(upgrade: Upgrade): string {
  switch (upgrade.kind) {
    case 'click':
      return `Tick value x${upgrade.multiplier}`;
    case 'global':
      return `All production x${upgrade.multiplier}`;
    case 'cycle':
      return 'Cycle amplitude 30% to 45% (deeper troughs, higher peaks)';
    case 'tier': {
      const tier = GENERATORS[upgrade.tierIndex ?? 0];
      return `${tier?.name ?? 'Tier'} output x${upgrade.multiplier}`;
    }
  }
}

/** M1 UI: counter, Tick, buy amounts, generators, upgrades, settings/reset. */
export function buildUi(root: HTMLElement, callbacks: UiCallbacks): UiRefs {
  root.innerHTML = `
    <section class="panel">
      <canvas id="clock" width="220" height="220" aria-hidden="true"></canvas>
      <div id="counter" class="counter">0s</div>
      <div id="rate" class="rate"></div>
      <button id="tick" type="button">Tick</button>
      <details class="settings">
        <summary>Settings / save</summary>
        <div class="settings-body">
          <label>Export save
            <textarea id="export-text" rows="3" readonly></textarea>
          </label>
          <button id="export" type="button">Generate export string</button>
          <label>Import save
            <textarea id="import-text" rows="3" placeholder="Paste an export string"></textarea>
          </label>
          <button id="import" type="button">Import</button>
          <div id="import-status" role="status"></div>
          <hr>
          <button id="reset" type="button">Reset game</button>
          <div id="reset-confirm" hidden>
            <p>This deletes all progress in this browser. Type RESET to confirm.</p>
            <input id="reset-input" type="text" autocomplete="off" aria-label="Type RESET to confirm">
            <button id="reset-yes" type="button">Delete progress</button>
            <button id="reset-no" type="button">Cancel</button>
          </div>
        </div>
      </details>
    </section>
    <div class="column">
      <section class="panel" aria-label="Generators">
        <div id="buy-amounts" class="buy-amounts" role="radiogroup" aria-label="Buy amount"></div>
        <div id="generators"></div>
      </section>
      <section class="panel" id="upgrades" aria-label="Upgrades"></section>
    </div>
  `;
  const tickButton = root.querySelector<HTMLButtonElement>('#tick');
  const counter = root.querySelector<HTMLElement>('#counter');
  const rate = root.querySelector<HTMLElement>('#rate');
  const buyAmounts = root.querySelector<HTMLElement>('#buy-amounts');
  const generators = root.querySelector<HTMLElement>('#generators');
  const upgrades = root.querySelector<HTMLElement>('#upgrades');
  const canvas = root.querySelector<HTMLCanvasElement>('#clock');
  if (!tickButton || !counter || !rate || !buyAmounts || !generators || !upgrades || !canvas) {
    throw new Error('UI failed to build');
  }
  tickButton.addEventListener('click', callbacks.onTick);
  buyAmounts.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-amount]');
    if (!button || button.disabled) return;
    const raw = button.dataset.amount;
    callbacks.onSetBuyAmount(raw === 'max' ? 'max' : (Number(raw) as BuyAmount));
  });

  const exportText = root.querySelector<HTMLTextAreaElement>('#export-text');
  const importText = root.querySelector<HTMLTextAreaElement>('#import-text');
  const importStatus = root.querySelector<HTMLElement>('#import-status');
  root.querySelector('#export')?.addEventListener('click', () => {
    if (exportText) {
      exportText.value = callbacks.onExport();
      exportText.select();
    }
  });
  root.querySelector('#import')?.addEventListener('click', () => {
    const ok = importText ? callbacks.onImport(importText.value) : false;
    if (importStatus) importStatus.textContent = ok ? 'Save imported.' : 'That import string is not valid.';
  });
  const resetConfirm = root.querySelector<HTMLElement>('#reset-confirm');
  const resetInput = root.querySelector<HTMLInputElement>('#reset-input');
  root.querySelector('#reset')?.addEventListener('click', () => {
    if (resetConfirm) resetConfirm.hidden = false;
    resetInput?.focus();
  });
  root.querySelector('#reset-no')?.addEventListener('click', () => {
    if (resetConfirm) resetConfirm.hidden = true;
    if (resetInput) resetInput.value = '';
  });
  root.querySelector('#reset-yes')?.addEventListener('click', () => {
    if (resetInput?.value.trim() === 'RESET') callbacks.onReset();
    else if (importStatus) importStatus.textContent = 'Type RESET exactly to confirm.';
  });

  return { counter, rate, tickButton, buyAmounts, generators, upgrades, canvas, callbacks };
}

export function render(state: GameState, refs: UiRefs): void {
  refs.counter.textContent = formatDuration(state.balance);
  const production = productionPerSecond(state);
  refs.rate.textContent =
    production.toNumber() > 0
      ? formatRate(production)
      : state.runTotalEarned.toNumber() >= 2
        ? 'No auto-production yet - buy a Pendulum to start the clock.'
        : '';

  const amount = buyAmountUnlocked(state.settings.buyAmount, state.runTotalEarned, state.seenUnlocks)
    ? state.settings.buyAmount
    : 1;
  const buyAmountsHtml = BUY_AMOUNTS.filter((a) =>
    buyAmountUnlocked(a, state.runTotalEarned, state.seenUnlocks),
  )
    .map(
      (a) =>
        `<button type="button" role="radio" aria-checked="${a === amount}" data-amount="${a}" class="${a === amount ? 'selected' : ''}">x${a === 'max' ? 'Max' : a}</button>`,
    )
    .join('');
  if (refs.lastBuyAmounts !== buyAmountsHtml) {
    refs.buyAmounts.innerHTML = buyAmountsHtml;
    refs.lastBuyAmounts = buyAmountsHtml;
  }

  const modifiers = modifiersFromState(state);
  let teasedNextTier = false;
  const rows = GENERATORS.map((tier, i) => {
    if (!tierRevealed(i, state.runTotalEarned)) {
      if (teasedNextTier) return '';
      teasedNextTier = true;
      return `<div class="row locked"><span>???<br><small>Reveals at ${formatDuration(Decimal.from(tier.baseCost * 0.1))} total earned</small></span></div>`;
    }
    const owned = state.generators[i] ?? 0;
    const count = amount === 'max' ? Math.max(1, maxAffordable(tier, owned, state.balance)) : amount;
    const cost = bulkCost(tier, owned, count);
    const affordable = state.balance.gte(cost);
    // Effective rate includes Resonance and tier upgrades; base rate alone
    // understates what each unit actually produces once milestones land.
    const effectiveEach =
      tier.baseProduction * resonanceMultiplier(owned) * (modifiers.tierMultipliers[i] ?? 1);
    const tierTotal = effectiveEach * owned;
    const share = production.toNumber() > 0 ? Math.round((tierTotal / production.toNumber()) * 100) : 0;
    const rateLine =
      owned > 0
        ? `${formatPerSecond(Decimal.from(effectiveEach))} each - ${formatPerSecond(Decimal.from(tierTotal))} total (${share}%)`
        : `${formatPerSecond(Decimal.from(tier.baseProduction))} each`;
    const nextResonance = (Math.floor(owned / RESONANCE_EVERY) + 1) * RESONANCE_EVERY;
    const resonanceLine =
      owned > 0
        ? `<br><small>Resonance ${owned}/${nextResonance} to next x1.5</small>
           <span class="progress"><span style="width:${((owned % RESONANCE_EVERY) / RESONANCE_EVERY) * 100}%"></span></span>`
        : '';
    const eta =
      !affordable && production.toNumber() > 0
        ? `<br><small>Affordable in ${formatDuration(Decimal.from((cost.toNumber() - state.balance.toNumber()) / production.toNumber()))}</small>`
        : '';
    return `<div class="row">
      <span>${tier.name} <strong>${owned}</strong><br>
      <small>${rateLine}</small>${resonanceLine}${eta}</span>
      <button type="button" data-tier="${i}" data-count="${count}" ${affordable ? '' : 'disabled'}>
        ${affordable ? 'Buy' : 'Need'} ${count > 1 ? `${count} - ` : ''}${formatDuration(cost)}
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
      button.addEventListener('click', () =>
        refs.callbacks.onBuy(Number(button.dataset.tier), Number(button.dataset.count ?? 1)),
      );
    });
  }

  if (!isUnlocked('upgrades', state.runTotalEarned, state.seenUnlocks)) {
    refs.upgrades.style.display = 'none';
    if (refs.lastUpgradeRows !== '') {
      refs.upgrades.innerHTML = '';
      refs.lastUpgradeRows = '';
    }
    return;
  }
  refs.upgrades.style.display = '';
  const available = UPGRADES.filter(
    (u) => !state.upgrades.includes(u.id) && upgradeUnlocked(u, state),
  );
  const boughtCount = state.upgrades.length;
  const upgradeRows =
    `<h2>Upgrades</h2>` +
    (available.length === 0
      ? `<p class="muted">No upgrades available right now.</p>`
      : available
          .map((upgrade) => {
            const cost = Decimal.from(upgrade.cost);
            const affordable = state.balance.gte(cost);
            return `<div class="row">
              <span>${upgrade.name}<br><small>${upgradeEffectText(upgrade)}</small></span>
              <button type="button" data-upgrade="${upgrade.id}" ${affordable ? '' : 'disabled'}>
                ${affordable ? 'Buy' : 'Need'} ${formatDuration(cost)}
              </button>
            </div>`;
          })
          .join('')) +
    (boughtCount > 0
      ? `<p class="muted">${boughtCount} upgrade${boughtCount === 1 ? '' : 's'} bought.</p>`
      : '');
  if (refs.lastUpgradeRows !== upgradeRows) {
    refs.upgrades.innerHTML = upgradeRows;
    refs.lastUpgradeRows = upgradeRows;
    refs.upgrades.querySelectorAll<HTMLButtonElement>('button[data-upgrade]').forEach((button) => {
      button.addEventListener('click', () => {
        if (button.dataset.upgrade) refs.callbacks.onBuyUpgrade(button.dataset.upgrade);
      });
    });
  }
}
