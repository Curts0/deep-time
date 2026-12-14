import './style.css';
import { advance, buyGenerator, buyUpgrade, tick } from './core/actions';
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
import { drawClock } from './ui/canvas';
import { buildUi, render } from './ui/render';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('#app not found');

let resetting = false;
const loaded = loadFromStorage(window.localStorage);
let state: GameState = loaded?.state ?? initialState();
// TODO(M2): offline-progress grant + summary dialog using offlineGrant().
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
  drawClock(refs.canvas, state.balance.toNumber());
  if (sinceSave >= 15_000 && !resetting) {
    saveToStorage(state, window.localStorage);
    sinceSave = 0;
  }
  requestAnimationFrame(frame);
}

render(state, refs);
requestAnimationFrame(frame);

document.addEventListener('visibilitychange', () => {
  if (document.hidden && !resetting) saveToStorage(state, window.localStorage);
});
window.addEventListener('beforeunload', () => {
  if (!resetting) saveToStorage(state, window.localStorage);
});
