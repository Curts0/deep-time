import './style.css';
import { advance, applyOffline, buyGenerator, buyParadoxNode, buyUpgrade, rewind, spendWarp, tick } from './core/actions';
import { initialState, type GameState } from './core/state';
import { updateSeenUnlocks } from './core/unlocks';
import {
  BACKUP_KEY,
  SAVE_KEY,
  exportSave,
  importSave,
  loadFromStorage,
  saveToStorage,
} from './persistence/save';
import { effectiveProduction } from './core/economy';
import { drawClock } from './ui/canvas';
import { buildUi, render, showOfflineSummary } from './ui/render';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('#app not found');

let resetting = false;
const loaded = loadFromStorage(window.localStorage);
let state: GameState = loaded?.state ?? initialState();
updateSeenUnlocks(state);
// Offline progress for time away since the last save (50% rate, 8h cap).
const offlineSummary = loaded ? applyOffline(state, loaded.savedAt, Date.now()) : null;
updateSeenUnlocks(state);

const refs = buildUi(root, {
  onTick: () => {
    tick(state);
    updateSeenUnlocks(state);
    render(state, refs);
  },
  onBuy: (tier, count) => {
    buyGenerator(state, tier, count);
    render(state, refs);
  },
  onBuyUpgrade: (upgradeId) => {
    buyUpgrade(state, upgradeId);
    render(state, refs);
  },
  onWarp: () => {
    spendWarp(state);
    updateSeenUnlocks(state);
    render(state, refs);
  },
  onRewind: () => {
    if (rewind(state) !== null) {
      updateSeenUnlocks(state);
      saveToStorage(state, window.localStorage);
      render(state, refs);
    }
  },
  onBuyParadox: (nodeId) => {
    buyParadoxNode(state, nodeId);
    render(state, refs);
  },
  onSetBuyAmount: (amount) => {
    state.settings.buyAmount = amount;
    render(state, refs);
  },
  onExport: () => exportSave(state),
  onImport: (text) => {
    const imported = importSave(text);
    if (!imported) return false;
    state = imported.state;
    updateSeenUnlocks(state);
    saveToStorage(state, window.localStorage);
    render(state, refs);
    return true;
  },
  onReset: () => {
    // Suppress autosave first: reload fires beforeunload, which would
    // otherwise re-save the state we are trying to delete.
    resetting = true;
    window.localStorage.removeItem(SAVE_KEY);
    window.localStorage.removeItem(BACKUP_KEY);
    window.location.reload();
  },
});

// Fixed 100ms logic timestep through an accumulator: production is
// identical at 30Hz and 144Hz. Frame delta clamped to 1s; longer gaps
// belong to the offline-progress path, not tick-by-tick simulation.
const STEP_MS = 100;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let last = performance.now();
let accumulator = 0;
let sinceSave = 0;

function frame(now: number): void {
  accumulator += Math.min(now - last, 1000);
  last = now;
  while (accumulator >= STEP_MS) {
    advance(state, STEP_MS / 1000);
    accumulator -= STEP_MS;
    sinceSave += STEP_MS;
  }
  updateSeenUnlocks(state);
  render(state, refs);
  drawClock(refs.canvas, {
    balanceSeconds: state.balance.toNumber(),
    generators: state.generators,
    cyclePhaseSeconds: state.cyclePhaseSeconds,
    productionPerSecond: effectiveProduction(state).toNumber(),
    nowSeconds: reducedMotion ? 0 : now / 1000,
  });
  if (sinceSave >= 15_000 && !resetting) {
    saveToStorage(state, window.localStorage);
    sinceSave = 0;
  }
  requestAnimationFrame(frame);
}

render(state, refs);
if (offlineSummary && offlineSummary.elapsedSeconds >= 60) {
  showOfflineSummary(refs, offlineSummary);
  saveToStorage(state, window.localStorage);
}
requestAnimationFrame(frame);

// Hidden-tab time over 5s earns at the offline rate, same as closing
// the tab: rAF stops while hidden, so grant it on return.
let hiddenAt: number | null = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    if (!resetting) saveToStorage(state, window.localStorage);
  } else if (hiddenAt !== null) {
    const summary = applyOffline(state, hiddenAt, Date.now(), true);
    hiddenAt = null;
    updateSeenUnlocks(state);
    render(state, refs);
    if (summary && summary.elapsedSeconds >= 60) showOfflineSummary(refs, summary);
    if (summary) saveToStorage(state, window.localStorage);
  }
});
window.addEventListener('beforeunload', () => {
  if (!resetting) saveToStorage(state, window.localStorage);
});
