import './style.css';
import { advance, buyGenerator, tick } from './core/actions';
import { initialState } from './core/state';
import { loadFromStorage, saveToStorage } from './persistence/save';
import { drawClock } from './ui/canvas';
import { buildUi, render } from './ui/render';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('#app not found');

const loaded = loadFromStorage(window.localStorage);
const state = loaded?.state ?? initialState();
// TODO(M2): offline-progress grant + summary dialog using offlineGrant().

const refs = buildUi(
  root,
  () => { tick(state); render(state, refs); },
  (tier) => { buyGenerator(state, tier, 1); render(state, refs); },
);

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
  render(state, refs);
  drawClock(refs.canvas, state.balance.toNumber());
  if (sinceSave >= 15_000) {
    saveToStorage(state, window.localStorage);
    sinceSave = 0;
  }
  requestAnimationFrame(frame);
}

render(state, refs);
requestAnimationFrame(frame);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveToStorage(state, window.localStorage);
});
window.addEventListener('beforeunload', () => saveToStorage(state, window.localStorage));
