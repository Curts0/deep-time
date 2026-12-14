import { Decimal } from '../core/decimal';
import {
  GENERATORS,
  PARADOX_NODES,
  WARP_ONLINE_SECONDS_PER_CHARGE,
  UPGRADES,
  bulkCost,
  currentCycleMultiplier,
  cyclesUnlocked,
  effectiveProduction,
  maxAffordable,
  modifiersFromState,
  nextParadoxAt,
  paradoxGain,
  paradoxNodeAvailable,
  productionPerSecond,
  resonanceEvery,
  resonanceMultiplier,
  rewindUnlocked,
  secondsToNoon,
  unspentParadox,
  upgradeUnlocked,
  warpCap,
  warpGrantSeconds,
  warpUnlocked,
  type Upgrade,
} from '../core/economy';
import type { GameState } from '../core/state';
import { buyAmountUnlocked, isUnlocked, tierRevealed, type BuyAmount } from '../core/unlocks';
import { drawCycle } from './canvas';
import { formatDuration, formatPerSecond, formatRate } from './format';
import type { OfflineSummary } from '../core/actions';

export interface UiCallbacks {
  onTick: () => void;
  onBuy: (tier: number, count: number) => void;
  onBuyUpgrade: (upgradeId: string) => void;
  onSetBuyAmount: (amount: BuyAmount) => void;
  onWarp: () => void;
  onRewind: () => void;
  onBuyParadox: (nodeId: string) => void;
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
  cyclePanel: HTMLElement;
  cycleCanvas: HTMLCanvasElement;
  cycleText: HTMLElement;
  warpPanel: HTMLElement;
  warpText: HTMLElement;
  warpButton: HTMLButtonElement;
  rewindPanel: HTMLElement;
  rewindText: HTMLElement;
  rewindButton: HTMLButtonElement;
  rewindConfirm: HTMLElement;
  paradoxText: HTMLElement;
  paradoxRowsEl: HTMLElement;
  paradoxRowEls: Map<string, RowRefs>;
  offlineDialog: HTMLDialogElement;
  offlineText: HTMLElement;
  upgradeRowsEl: HTMLElement;
  upgradeNote: HTMLElement;
  generatorRowEls: Map<string, RowRefs>;
  upgradeRowEls: Map<string, RowRefs>;
  lastBuyAmounts?: string;
}

interface RowRefs {
  root: HTMLDivElement;
  info: HTMLSpanElement;
  button: HTMLButtonElement | null;
  lastInfoHtml?: string;
  currentOnClick?: (() => void) | undefined;
}

interface RowItem {
  key: string;
  infoHtml: string;
  locked?: boolean;
  buttonLabel?: string;
  disabled?: boolean;
  onClick?: () => void;
}

/**
 * Sync rows by updating persistent DOM nodes in place.
 *
 * Rebuilding rows via innerHTML whenever any text changed (the ETA
 * countdown changes every second) destroyed buttons between mousedown
 * and mouseup, so clicks were lost and buying felt like it needed a
 * double click. Buttons now live for the whole session; only their
 * label/disabled state and the info text update.
 */
function syncRows(container: HTMLElement, cache: Map<string, RowRefs>, items: RowItem[]): void {
  const wanted = new Set(items.map((item) => item.key));
  for (const [key, row] of cache) {
    if (!wanted.has(key)) {
      row.root.remove();
      cache.delete(key);
    }
  }
  items.forEach((item, index) => {
    let row = cache.get(item.key);
    if (!row) {
      const root = document.createElement('div');
      root.className = 'row';
      const info = document.createElement('span');
      root.append(info);
      row = { root, info, button: null };
      cache.set(item.key, row);
    }
    row.root.className = item.locked ? 'row locked' : 'row';
    if (row.lastInfoHtml !== item.infoHtml) {
      row.info.innerHTML = item.infoHtml;
      row.lastInfoHtml = item.infoHtml;
    }
    if (item.buttonLabel !== undefined) {
      if (!row.button) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.key = item.key;
        button.addEventListener('click', () => row?.currentOnClick?.());
        row.root.append(button);
        row.button = button;
      }
      if (row.button.textContent !== item.buttonLabel) row.button.textContent = item.buttonLabel;
      row.button.disabled = item.disabled ?? false;
      row.currentOnClick = item.onClick;
    } else if (row.button) {
      row.button.remove();
      row.button = null;
    }
    // Only touch placement when order is actually wrong; re-inserting a
    // node mid-click would lose the click the same way rebuilding did.
    if (container.children[index] !== row.root) {
      container.insertBefore(row.root, container.children[index] ?? null);
    }
  });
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
      <div id="cycle" class="cycle" hidden>
        <canvas id="cycle-canvas" width="220" height="80" aria-hidden="true"></canvas>
        <div id="cycle-text" class="muted"></div>
      </div>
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
      <section class="panel" id="warp" aria-label="Warp" hidden>
        <h2>Warp</h2>
        <div class="row">
          <span id="warp-text"></span>
          <button id="warp-button" type="button">Warp</button>
        </div>
      </section>
      <section class="panel" id="rewind" aria-label="Rewind and Paradox" hidden>
        <h2>Rewind</h2>
        <p id="rewind-text" class="muted"></p>
        <button id="rewind-button" type="button">Rewind</button>
        <div id="rewind-confirm" hidden>
          <p>Reset Time, generators, and upgrades? Paradox, Warp charges, and unlocks persist. Spent Paradox is refunded.</p>
          <button id="rewind-yes" type="button">Rewind now</button>
          <button id="rewind-no" type="button">Cancel</button>
        </div>
        <h2 class="paradox-heading">Paradox</h2>
        <p id="paradox-text" class="muted"></p>
        <div id="paradox-rows"></div>
      </section>
      <section class="panel" id="upgrades" aria-label="Upgrades">
        <h2>Upgrades</h2>
        <div id="upgrade-rows"></div>
        <p id="upgrade-note" class="muted"></p>
      </section>
    </div>
    <dialog id="offline-dialog" aria-labelledby="offline-title">
      <h2 id="offline-title">While you were away</h2>
      <p id="offline-text"></p>
      <button id="offline-collect" type="button">Collect</button>
    </dialog>
  `;
  const tickButton = root.querySelector<HTMLButtonElement>('#tick');
  const counter = root.querySelector<HTMLElement>('#counter');
  const rate = root.querySelector<HTMLElement>('#rate');
  const buyAmounts = root.querySelector<HTMLElement>('#buy-amounts');
  const generators = root.querySelector<HTMLElement>('#generators');
  const upgrades = root.querySelector<HTMLElement>('#upgrades');
  const cyclePanel = root.querySelector<HTMLElement>('#cycle');
  const cycleCanvas = root.querySelector<HTMLCanvasElement>('#cycle-canvas');
  const cycleText = root.querySelector<HTMLElement>('#cycle-text');
  const warpPanel = root.querySelector<HTMLElement>('#warp');
  const warpText = root.querySelector<HTMLElement>('#warp-text');
  const warpButton = root.querySelector<HTMLButtonElement>('#warp-button');
  const rewindPanel = root.querySelector<HTMLElement>('#rewind');
  const rewindText = root.querySelector<HTMLElement>('#rewind-text');
  const rewindButton = root.querySelector<HTMLButtonElement>('#rewind-button');
  const rewindConfirm = root.querySelector<HTMLElement>('#rewind-confirm');
  const paradoxText = root.querySelector<HTMLElement>('#paradox-text');
  const paradoxRowsEl = root.querySelector<HTMLElement>('#paradox-rows');
  const offlineDialog = root.querySelector<HTMLDialogElement>('#offline-dialog');
  const offlineText = root.querySelector<HTMLElement>('#offline-text');
  const upgradeRowsEl = root.querySelector<HTMLElement>('#upgrade-rows');
  const upgradeNote = root.querySelector<HTMLElement>('#upgrade-note');
  const canvas = root.querySelector<HTMLCanvasElement>('#clock');
  if (!tickButton || !counter || !rate || !buyAmounts || !generators || !upgrades || !upgradeRowsEl || !upgradeNote || !canvas || !cyclePanel || !cycleCanvas || !cycleText || !warpPanel || !warpText || !warpButton || !offlineDialog || !offlineText || !rewindPanel || !rewindText || !rewindButton || !rewindConfirm || !paradoxText || !paradoxRowsEl) {
    throw new Error('UI failed to build');
  }
  tickButton.addEventListener('click', callbacks.onTick);
  warpButton.addEventListener('click', callbacks.onWarp);
  rewindButton.addEventListener('click', () => { rewindConfirm.hidden = false; });
  root.querySelector('#rewind-no')?.addEventListener('click', () => { rewindConfirm.hidden = true; });
  root.querySelector('#rewind-yes')?.addEventListener('click', () => {
    rewindConfirm.hidden = true;
    callbacks.onRewind();
  });
  root.querySelector('#offline-collect')?.addEventListener('click', () => offlineDialog.close());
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

  return {
    counter, rate, tickButton, buyAmounts, generators, upgrades, canvas, callbacks,
    cyclePanel, cycleCanvas, cycleText, warpPanel, warpText, warpButton,
    rewindPanel, rewindText, rewindButton, rewindConfirm, paradoxText, paradoxRowsEl,
    paradoxRowEls: new Map(),
    offlineDialog, offlineText, upgradeRowsEl, upgradeNote,
    generatorRowEls: new Map(), upgradeRowEls: new Map(),
  };
}

export function render(state: GameState, refs: UiRefs): void {
  refs.counter.textContent = formatDuration(state.balance);
  const production = productionPerSecond(state);
  const effective = effectiveProduction(state);
  const cycleMult = currentCycleMultiplier(state);
  refs.rate.textContent =
    production.toNumber() > 0
      ? formatRate(effective) + (cyclesUnlocked(state) ? ` (cycle x${cycleMult.toFixed(2)})` : '')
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
  const generatorItems: RowItem[] = [];
  GENERATORS.forEach((tier, i) => {
    const revealTotal = state.lifetimeTotalEarned.toNumber() > state.runTotalEarned.toNumber()
      ? state.lifetimeTotalEarned : state.runTotalEarned;
    if (!tierRevealed(i, revealTotal)) {
      if (teasedNextTier) return;
      teasedNextTier = true;
      generatorItems.push({
        key: `locked-${i}`,
        locked: true,
        infoHtml: `???<br><small>Reveals at ${formatDuration(Decimal.from(tier.baseCost * 0.1))} total earned</small>`,
      });
      return;
    }
    const owned = state.generators[i] ?? 0;
    const count = amount === 'max' ? Math.max(1, maxAffordable(tier, owned, state.balance)) : amount;
    const cost = bulkCost(tier, owned, count);
    const affordable = state.balance.gte(cost);
    // Effective rate includes Resonance and tier upgrades; base rate alone
    // understates what each unit actually produces once milestones land.
    const effectiveEach =
      tier.baseProduction * resonanceMultiplier(owned, resonanceEvery(state)) * (modifiers.tierMultipliers[i] ?? 1);
    const tierTotal = effectiveEach * owned;
    const share = production.toNumber() > 0 ? Math.round((tierTotal / production.toNumber()) * 100) : 0;
    const rateLine =
      owned > 0
        ? `${formatPerSecond(Decimal.from(effectiveEach))} each, ${formatPerSecond(Decimal.from(tierTotal))} total (${share}%)`
        : `${formatPerSecond(Decimal.from(tier.baseProduction))} each`;
    const every = resonanceEvery(state);
    const nextResonance = (Math.floor(owned / every) + 1) * every;
    const resonanceLine =
      owned > 0
        ? `<br><small>Resonance ${owned}/${nextResonance} \u2192 x1.5</small>
           <span class="progress"><span style="width:${((owned % every) / every) * 100}%"></span></span>`
        : '';
    const eta =
      !affordable && effective.toNumber() > 0
        ? `<br><small>Affordable in ${formatDuration(Decimal.from((cost.toNumber() - state.balance.toNumber()) / effective.toNumber()))}</small>`
        : '';
    generatorItems.push({
      key: `tier-${i}`,
      infoHtml: `${tier.name} <strong>${owned}</strong><br><small>${rateLine}</small>${resonanceLine}${eta}`,
      buttonLabel: `${affordable ? 'Buy' : 'Need'} ${count > 1 ? `${count} - ` : ''}${formatDuration(cost)}`,
      disabled: !affordable,
      onClick: () => refs.callbacks.onBuy(i, count),
    });
  });
  syncRows(refs.generators, refs.generatorRowEls, generatorItems);

  // Cycles panel (1d total): sun arc, current multiplier, noon countdown.
  const showCycles = cyclesUnlocked(state);
  refs.cyclePanel.hidden = !showCycles;
  if (showCycles) {
    drawCycle(refs.cycleCanvas, state.cyclePhaseSeconds);
    const noon = Math.ceil(secondsToNoon(state.cyclePhaseSeconds));
    const text = `Cycle x${cycleMult.toFixed(2)} - ${noon === 0 ? 'noon now' : `noon in ${noon}s`}`;
    if (refs.cycleText.textContent !== text) refs.cycleText.textContent = text;
  }

  // Warp panel (7d total): charges, next-charge countdown, spend button.
  const showWarp = warpUnlocked(state);
  refs.warpPanel.hidden = !showWarp;
  if (showWarp) {
    const nextIn = Math.ceil(WARP_ONLINE_SECONDS_PER_CHARGE - state.warpProgressSeconds);
    const cap = warpCap(state);
    const pips = '●'.repeat(state.warpCharges) + '○'.repeat(Math.max(0, cap - state.warpCharges));
    const text = `${pips} ${state.warpCharges}/${cap} charges` +
      (state.warpCharges >= cap ? ' - full' : ` - next in ${nextIn}s`);
    if (refs.warpText.textContent !== text) refs.warpText.textContent = text;
    const grant = effective.mul(warpGrantSeconds(state));
    const label = `Warp +${formatDuration(grant)}`;
    if (refs.warpButton.textContent !== label) refs.warpButton.textContent = label;
    refs.warpButton.disabled = state.warpCharges <= 0;
  }

  // Rewind preview + Paradox tree (30d total, or once Paradox exists).
  const showRewind = rewindUnlocked(state);
  refs.rewindPanel.hidden = !showRewind;
  if (showRewind) {
    const gain = paradoxGain(state.runTotalEarned);
    const nextAt = nextParadoxAt(state.runTotalEarned);
    const recommended = state.runTotalEarned.toNumber() >= 31_536_000;
    const text = gain >= 1
      ? `Rewinding now grants ${gain} Paradox. Next point at ${formatDuration(Decimal.from(nextAt))} total this run.` +
        (recommended ? ' Recommended point reached.' : '')
      : `Earn ${formatDuration(Decimal.from(nextAt))} total this run to gain your first Paradox.`;
    if (refs.rewindText.textContent !== text) refs.rewindText.textContent = text;
    const label = gain >= 1 ? `Rewind for ${gain} Paradox` : 'Rewind (locked)';
    if (refs.rewindButton.textContent !== label) refs.rewindButton.textContent = label;
    refs.rewindButton.disabled = gain < 1;
    const unspent = unspentParadox(state);
    const pText = `${unspent} unspent / ${state.paradox.total} total Paradox. ` +
      `Unspent Paradox: +${unspent * 10}% production. Spent Paradox refunds on Rewind.`;
    if (refs.paradoxText.textContent !== pText) refs.paradoxText.textContent = pText;
    syncRows(refs.paradoxRowsEl, refs.paradoxRowEls, PARADOX_NODES.map((node) => {
      const owned = state.paradox.spent.includes(node.id);
      const available = paradoxNodeAvailable(state, node);
      const affordable = unspent >= node.cost;
      return {
        key: node.id,
        infoHtml: `${node.branch} ${node.id} - ${node.name}<br><small>${node.description}</small>`,
        buttonLabel: owned ? 'Owned' : available ? `Buy ${node.cost} Paradox` : 'Locked',
        disabled: owned || !available || !affordable,
        onClick: () => refs.callbacks.onBuyParadox(node.id),
      };
    }));
  }

  if (!isUnlocked('upgrades', state.runTotalEarned, state.seenUnlocks)) {
    refs.upgrades.style.display = 'none';
    return;
  }
  refs.upgrades.style.display = '';
  const available = UPGRADES.filter(
    (u) => !state.upgrades.includes(u.id) && upgradeUnlocked(u, state),
  );
  const boughtCount = state.upgrades.length;
  syncRows(
    refs.upgradeRowsEl,
    refs.upgradeRowEls,
    available.map((upgrade) => {
      const cost = Decimal.from(upgrade.cost);
      const affordable = state.balance.gte(cost);
      return {
        key: upgrade.id,
        infoHtml: `${upgrade.name}<br><small>${upgradeEffectText(upgrade)}</small>`,
        buttonLabel: `${affordable ? 'Buy' : 'Need'} ${formatDuration(cost)}`,
        disabled: !affordable,
        onClick: () => refs.callbacks.onBuyUpgrade(upgrade.id),
      };
    }),
  );
  const note =
    available.length === 0
      ? 'No upgrades available right now.'
      : boughtCount > 0
        ? `${boughtCount} upgrade${boughtCount === 1 ? '' : 's'} bought.`
        : '';
  if (refs.upgradeNote.textContent !== note) refs.upgradeNote.textContent = note;
}

/** Offline summary dialog: what was earned, at what rate, any cap hit. */
export function showOfflineSummary(refs: UiRefs, summary: OfflineSummary): void {
  const away = formatDuration(Decimal.from(summary.elapsedSeconds));
  const parts = [`You were away ${away} and earned ${formatDuration(summary.granted)}`];
  parts.push(
    summary.capped
      ? `(50% rate, capped at ${formatDuration(Decimal.from(summary.creditedSeconds))} credited).`
      : '(50% of your production rate).',
  );
  if (summary.warpChargesGained > 0) {
    parts.push(`+${summary.warpChargesGained} Warp charge${summary.warpChargesGained === 1 ? '' : 's'}.`);
  }
  refs.offlineText.textContent = parts.join(' ');
  if (typeof refs.offlineDialog.showModal === 'function' && !refs.offlineDialog.open) {
    refs.offlineDialog.showModal();
  }
}
