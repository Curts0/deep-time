// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { Decimal } from '../src/core/decimal';
import { initialState } from '../src/core/state';
import { buildUi, render, type UiCallbacks } from '../src/ui/render';

function callbacks(overrides: Partial<UiCallbacks> = {}): UiCallbacks {
  return {
    onTick: vi.fn(),
    onBuy: vi.fn(),
    onBuyUpgrade: vi.fn(),
    onSetBuyAmount: vi.fn(),
    onWarp: vi.fn(),
    onRewind: vi.fn(),
    onBuyParadox: vi.fn(),
    onExport: vi.fn(() => 'export-string'),
    onImport: vi.fn(() => true),
    onReset: vi.fn(),
    ...overrides,
  };
}

describe('generator buy button', () => {
  it('survives repeated renders and fires onBuy when clicked', () => {
    const root = document.createElement('main');
    root.id = 'app';
    document.body.append(root);
    const cb = callbacks();
    const refs = buildUi(root, cb);
    const state = initialState();
    state.balance = Decimal.from(21);
    state.runTotalEarned = Decimal.from(21);
    render(state, refs);
    const button = root.querySelector<HTMLButtonElement>('button[data-key="tier-0"]');
    expect(button).not.toBeNull();
    expect(button?.disabled).toBe(false);
    for (let i = 0; i < 120; i += 1) render(state, refs);
    expect(root.querySelector('button[data-key="tier-0"]')).toBe(button);
    button?.click();
    expect(cb.onBuy).toHaveBeenCalledWith(0, 1);
  });

  it('keeps the same button node while ETA text changes every render', () => {
    // Regression: rows rebuilt via innerHTML when the affordable-in
    // countdown changed, destroying buttons between mousedown and
    // mouseup so buying seemed to need a double click.
    const root = document.createElement('main');
    root.id = 'app';
    document.body.append(root);
    const cb = callbacks();
    const refs = buildUi(root, cb);
    const state = initialState();
    state.generators[0] = 5;
    state.runTotalEarned = Decimal.from(500);
    state.balance = Decimal.from(10);
    render(state, refs);
    const button = root.querySelector<HTMLButtonElement>('button[data-key="tier-0"]');
    expect(button).not.toBeNull();
    for (let i = 0; i < 60; i += 1) {
      state.balance = Decimal.from(10 + i); // ETA + label change each render
      render(state, refs);
    }
    expect(root.querySelector('button[data-key="tier-0"]')).toBe(button);
    button?.click();
    expect(cb.onBuy).toHaveBeenCalledWith(0, 1);
  });

  it('shows upgrades after 100s total and fires onBuyUpgrade', () => {
    const root = document.createElement('main');
    root.id = 'app';
    document.body.append(root);
    const cb = callbacks();
    const refs = buildUi(root, cb);
    const state = initialState();
    state.balance = Decimal.from(500);
    state.runTotalEarned = Decimal.from(500);
    render(state, refs);
    const button = root.querySelector<HTMLButtonElement>('button[data-key="reinforced-tick"]');
    expect(button).not.toBeNull();
    button?.click();
    expect(cb.onBuyUpgrade).toHaveBeenCalledWith('reinforced-tick');
  });

  it('reset requires typing RESET', () => {
    const root = document.createElement('main');
    root.id = 'app';
    document.body.append(root);
    const cb = callbacks();
    buildUi(root, cb);
    root.querySelector<HTMLButtonElement>('#reset')?.click();
    root.querySelector<HTMLButtonElement>('#reset-yes')?.click();
    expect(cb.onReset).not.toHaveBeenCalled();
    const input = root.querySelector<HTMLInputElement>('#reset-input');
    if (input) input.value = 'RESET';
    root.querySelector<HTMLButtonElement>('#reset-yes')?.click();
    expect(cb.onReset).toHaveBeenCalledOnce();
  });
});

import { clockStages } from '../src/ui/canvas';

describe('evolving clock stages', () => {
  it('shows one layer per tier owned, none at start', () => {
    expect(clockStages([0, 0, 0, 0, 0, 0, 0])).toEqual([false, false, false, false, false, false, false]);
    expect(clockStages([39, 15, 9, 1, 0, 0, 0])).toEqual([true, true, true, true, false, false, false]);
    expect(clockStages([1, 1, 1, 1, 1, 1, 1]).every(Boolean)).toBe(true);
  });
});
