// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { Decimal } from '../src/core/decimal';
import { initialState } from '../src/core/state';
import { buildUi, render } from '../src/ui/render';

describe('generator buy button', () => {
  it('survives repeated renders and fires onBuy when clicked', () => {
    const root = document.createElement('main');
    document.body.append(root);
    const onBuy = vi.fn();
    const refs = buildUi(root, () => {}, onBuy);
    const state = initialState();
    state.balance = Decimal.from(21);
    state.runTotalEarned = Decimal.from(21);
    render(state, refs);
    const button = root.querySelector<HTMLButtonElement>('button[data-tier="0"]');
    expect(button).not.toBeNull();
    expect(button?.disabled).toBe(false);
    // Simulate many animation frames: the button node must not be replaced.
    for (let i = 0; i < 120; i += 1) render(state, refs);
    expect(root.querySelector('button[data-tier="0"]')).toBe(button);
    button?.click();
    expect(onBuy).toHaveBeenCalledWith(0);
  });
});
