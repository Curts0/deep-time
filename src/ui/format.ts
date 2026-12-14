import type { Decimal } from '../core/decimal';

const UNITS: Array<[number, string]> = [
  [31_536_000_000_000_000, 'Gy'],
  [31_536_000_000_000, 'My'],
  [31_536_000_000, 'ky'],
  [31_536_000, 'y'],
  [86_400, 'd'],
  [3_600, 'h'],
  [60, 'm'],
  [1, 's'],
];

function sig3(value: number): string {
  if (value >= 100) return value.toFixed(0);
  if (value >= 10) return value.toFixed(1);
  return value.toFixed(2);
}

/** Duration ladder: 42s, 10.0m, 1.83h, 9.03d, 3.80y, 12.4ky, 1.02Gy. */
export function formatDuration(seconds: Decimal): string {
  const value = seconds.toNumber();
  if (!Number.isFinite(value)) return `${seconds.mantissa.toFixed(2)}e${seconds.exponent}s`;
  if (value < 60) return `${Math.floor(value)}s`;
  for (const [unitSeconds, suffix] of UNITS) {
    if (value >= unitSeconds) return `${sig3(value / unitSeconds)}${suffix}`;
  }
  return `${Math.floor(value)}s`;
}

export function formatRate(perSecond: Decimal): string {
  const multiple = perSecond.toNumber();
  const multipleText = Number.isFinite(multiple)
    ? `${multiple >= 100 ? Math.round(multiple).toLocaleString('en-US') : sig3(multiple)}x`
    : 'vast';
  return `${formatDuration(perSecond)}/s (${multipleText} real time)`;
}

/** Per-second rate with fractional seconds kept: 3.38s/s, 12.0s/s, 25.0m/s. */
export function formatPerSecond(perSecond: Decimal): string {
  const value = perSecond.toNumber();
  if (Number.isFinite(value) && value < 60) return `${sig3(value)}s/s`;
  return `${formatDuration(perSecond)}/s`;
}
