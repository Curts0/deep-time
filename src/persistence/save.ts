import { Decimal } from '../core/decimal';
import { initialState, type GameState } from '../core/state';

export const SAVE_KEY = 'deep-time-save-v1';
export const BACKUP_KEY = 'deep-time-save-v1-backup';

interface SaveData {
  version: 1;
  savedAt: number;
  balance: string;
  runTotalEarned: string;
  lifetimeTotalEarned: string;
  generators: number[];
  upgrades: string[];
  warpCharges: number;
  warpProgressSeconds?: number;
  cyclePhaseSeconds: number;
  paradox: { total: number; spent: string[] };
  startingGeneratorsGranted?: boolean;
  rewinds: number;
  seenUnlocks: string[];
  settings: GameState['settings'];
  stats: GameState['stats'];
}

export function serialize(state: GameState, savedAt = Date.now()): string {
  const data: SaveData = {
    version: 1,
    savedAt,
    balance: state.balance.toString(),
    runTotalEarned: state.runTotalEarned.toString(),
    lifetimeTotalEarned: state.lifetimeTotalEarned.toString(),
    generators: state.generators,
    upgrades: state.upgrades,
    warpCharges: state.warpCharges,
    warpProgressSeconds: state.warpProgressSeconds,
    cyclePhaseSeconds: state.cyclePhaseSeconds,
    paradox: state.paradox,
    startingGeneratorsGranted: state.startingGeneratorsGranted,
    rewinds: state.rewinds,
    seenUnlocks: state.seenUnlocks,
    settings: state.settings,
    stats: state.stats,
  };
  return JSON.stringify(data);
}

export function deserialize(json: string): { state: GameState; savedAt: number } | null {
  try {
    const data = JSON.parse(json) as Partial<SaveData>;
    if (data.version !== 1 || typeof data.savedAt !== 'number') return null;
    const state = initialState();
    state.balance = Decimal.from(data.balance ?? '0');
    state.runTotalEarned = Decimal.from(data.runTotalEarned ?? '0');
    state.lifetimeTotalEarned = Decimal.from(data.lifetimeTotalEarned ?? '0');
    if (Array.isArray(data.generators)) {
      state.generators = state.generators.map((_, i) => {
        const n = data.generators?.[i];
        return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
      });
    }
    state.upgrades = Array.isArray(data.upgrades) ? data.upgrades.filter((u) => typeof u === 'string') : [];
    state.warpCharges = typeof data.warpCharges === 'number' ? Math.max(0, Math.floor(data.warpCharges)) : 0;
    state.warpProgressSeconds = typeof data.warpProgressSeconds === 'number' && data.warpProgressSeconds >= 0
      ? data.warpProgressSeconds : 0;
    state.cyclePhaseSeconds = typeof data.cyclePhaseSeconds === 'number' ? data.cyclePhaseSeconds : 0;
    if (data.paradox && typeof data.paradox.total === 'number') {
      state.paradox = {
        total: Math.max(0, Math.floor(data.paradox.total)),
        spent: Array.isArray(data.paradox.spent) ? data.paradox.spent.filter((s) => typeof s === 'string') : [],
      };
    }
    state.startingGeneratorsGranted = data.startingGeneratorsGranted === true;
    state.rewinds = typeof data.rewinds === 'number' ? Math.max(0, Math.floor(data.rewinds)) : 0;
    state.seenUnlocks = Array.isArray(data.seenUnlocks) ? data.seenUnlocks.filter((s) => typeof s === 'string') : [];
    if (data.settings) state.settings = { ...state.settings, ...data.settings };
    if (data.stats) state.stats = { ...state.stats, ...data.stats };
    return { state, savedAt: data.savedAt };
  } catch {
    return null;
  }
}

export function saveToStorage(state: GameState, storage: Storage): void {
  const previous = storage.getItem(SAVE_KEY);
  if (previous) storage.setItem(BACKUP_KEY, previous);
  storage.setItem(SAVE_KEY, serialize(state));
}

export function loadFromStorage(storage: Storage): { state: GameState; savedAt: number } | null {
  const primary = storage.getItem(SAVE_KEY);
  if (primary) {
    const loaded = deserialize(primary);
    if (loaded) return loaded;
  }
  const backup = storage.getItem(BACKUP_KEY);
  return backup ? deserialize(backup) : null;
}

/** Export string with a simple checksum so truncated pastes fail loudly. */
export function exportSave(state: GameState): string {
  const json = serialize(state);
  const checksum = [...json].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);
  return `${btoa(json)}.${checksum.toString(36)}`;
}

export function importSave(text: string): { state: GameState; savedAt: number } | null {
  const [payload, checksum] = text.trim().split('.');
  if (!payload || !checksum) return null;
  try {
    const json = atob(payload);
    const expected = [...json].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);
    if (expected.toString(36) !== checksum) return null;
    return deserialize(json);
  } catch {
    return null;
  }
}
