import { Decimal } from './decimal';

export interface GameState {
  version: 1;
  balance: Decimal;
  runTotalEarned: Decimal;
  lifetimeTotalEarned: Decimal;
  generators: number[];
  upgrades: string[];
  warpCharges: number;
  warpProgressSeconds: number;
  cyclePhaseSeconds: number;
  paradox: { total: number; spent: string[] };
  startingGeneratorsGranted: boolean;
  rewinds: number;
  seenUnlocks: string[];
  settings: { buyAmount: 1 | 10 | 100 | 'max'; notation: 'duration' | 'scientific' };
  stats: { ticks: number; playSeconds: number };
}

export function initialState(): GameState {
  return {
    version: 1,
    balance: Decimal.zero(),
    runTotalEarned: Decimal.zero(),
    lifetimeTotalEarned: Decimal.zero(),
    generators: [0, 0, 0, 0, 0, 0, 0],
    upgrades: [],
    warpCharges: 0,
    warpProgressSeconds: 0,
    cyclePhaseSeconds: 0,
    paradox: { total: 0, spent: [] },
    startingGeneratorsGranted: false,
    rewinds: 0,
    seenUnlocks: [],
    settings: { buyAmount: 1, notation: 'duration' },
    stats: { ticks: 0, playSeconds: 0 },
  };
}
