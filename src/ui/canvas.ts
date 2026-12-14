/**
 * Evolving clock: cumulative white line-art layers, one per generator
 * tier owned. The picture shows what the player has built; after a
 * Rewind it strips back to the bare dial and rebuilds. Animation is
 * tied to mechanics (pendulum speed to production, hourglass/calendar/
 * moon to cycle phase), never decorative loops. Canvas size is fixed
 * from the first minute so layers appearing never shift layout.
 */

export interface ClockView {
  balanceSeconds: number;
  generators: number[];
  cyclePhaseSeconds: number;
  productionPerSecond: number;
  /** Wall-clock seconds for animation; frozen when reduced motion. */
  nowSeconds: number;
}

/** Which layers show: one per tier with at least one unit owned. */
export function clockStages(generators: number[]): boolean[] {
  return Array.from({ length: 7 }, (_, i) => (generators[i] ?? 0) > 0);
}

type Ctx = CanvasRenderingContext2D;

function line(ctx: Ctx, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function circle(ctx: Ctx, x: number, y: number, r: number, fill = false): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) ctx.fill();
  else ctx.stroke();
}

export function drawClock(canvas: HTMLCanvasElement, view: ClockView): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  const cx = width / 2;
  const cy = height / 2 - 8;
  const dialR = 58;
  const stages = clockStages(view.generators);
  const phase = ((view.cyclePhaseSeconds % 240) + 240) % 240;
  const phaseFrac = phase / 240;

  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = '#ffffff'; // canvas does not resolve currentColor reliably
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 1.5;

  // Glacier (tier 7): strata lines stacking at the base, with cracks.
  if (stages[6]) {
    ctx.strokeStyle = '#9a9a9a';
    const strata = Math.min(6, 2 + Math.floor(Math.log10((view.generators[6] ?? 1) + 1) * 3));
    for (let i = 0; i < strata; i += 1) {
      const y = height - 14 - i * 7;
      const half = 52 + i * 10;
      line(ctx, cx - half, y, cx + half, y);
      // Diagonal crack hatches between strata.
      for (let x = cx - half + 14; x < cx + half - 8; x += 26) {
        line(ctx, x, y, x + 6, y + 5);
      }
    }
    ctx.strokeStyle = '#ffffff';
  }

  // Orrery (tier 6): orbit rings with planets, dimmed behind the dial.
  if (stages[5]) {
    ctx.strokeStyle = '#777777';
    const rings: Array<[number, number, number]> = [
      [86, 0.11, 3],
      [102, -0.07, 4],
      [118, 0.045, 3],
    ];
    for (const [r, speed, planetR] of rings) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, r, r * 0.82, 0, 0, Math.PI * 2);
      ctx.stroke();
      const angle = view.nowSeconds * speed * Math.PI * 2 + r;
      circle(ctx, cx + Math.cos(angle) * r, cy + Math.sin(angle) * r * 0.82, planetR, true);
    }
    ctx.strokeStyle = '#ffffff';
  }

  // Observatory (tier 5): dome arc, stars, moon phase from cycle.
  if (stages[4]) {
    // Dome cap with telescope slit, sitting above the tower roof.
    ctx.beginPath();
    ctx.arc(cx, 52, 40, Math.PI, 0);
    ctx.stroke();
    line(ctx, cx - 46, 52, cx + 46, 52);
    line(ctx, cx + 8, 14, cx + 8, 52);
    const stars: Array<[number, number]> = [[36, 34], [58, 20], [224, 28], [244, 52], [206, 16]];
    for (const [x, y] of stars) {
      line(ctx, x - 3, y, x + 3, y);
      line(ctx, x, y - 3, x, y + 3);
    }
    // Moon: lit fraction follows cycle phase; shadow circle offset.
    const mx = width - 34;
    const my = 36;
    circle(ctx, mx, my, 10);
    ctx.save();
    ctx.beginPath();
    ctx.arc(mx, my, 10, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#000000';
    const offset = Math.cos(phaseFrac * Math.PI * 2) * 12;
    ctx.beginPath();
    ctx.arc(mx + offset, my, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ffffff';
  }

  // Clock Tower (tier 3): tower silhouette behind the dial.
  if (stages[2]) {
    ctx.strokeStyle = '#b5b5b5';
    const half = 74;
    const top = cy - dialR - 26;
    const bottom = height - 44;
    line(ctx, cx - half, bottom, cx - half, top);
    line(ctx, cx + half, bottom, cx + half, top);
    line(ctx, cx - half - 6, top, cx + half + 6, top);
    // Roof peak
    line(ctx, cx - half - 6, top, cx, top - 22);
    line(ctx, cx + half + 6, top, cx, top - 22);
    // Door arch
    ctx.beginPath();
    ctx.arc(cx, bottom, 12, Math.PI, 0);
    ctx.stroke();
    line(ctx, cx - 12, bottom, cx - 12, bottom - 14);
    line(ctx, cx + 12, bottom, cx + 12, bottom - 14);
    ctx.strokeStyle = '#ffffff';
  }

  // Calendar (tier 4): outer ring of 30 day-ticks filling with cycle.
  if (stages[3]) {
    const ringR = dialR + 19;
    const filled = Math.floor(phaseFrac * 30);
    for (let i = 0; i < 30; i += 1) {
      const angle = (i / 30) * Math.PI * 2 - Math.PI / 2;
      const inner = ringR - (i < filled ? 9 : 4);
      ctx.strokeStyle = i < filled ? '#ffffff' : '#666666';
      line(
        ctx,
        cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner,
        cx + Math.cos(angle) * ringR, cy + Math.sin(angle) * ringR,
      );
    }
    ctx.strokeStyle = '#ffffff';
  }

  // Pendulum (tier 1): swings under the dial, speed from production.
  if (stages[0]) {
    const speed = 0.7 + Math.min(2.3, Math.log10(1 + view.productionPerSecond) * 0.45);
    const angle = Math.sin(view.nowSeconds * speed * Math.PI) * 0.42;
    const length = 96;
    const bx = cx + Math.sin(angle) * length;
    const by = cy + Math.cos(angle) * length;
    line(ctx, cx, cy, bx, by);
    circle(ctx, bx, by, 9, true);
  }

  // Hourglass (tier 2): at the side, sand level from cycle phase.
  if (stages[1]) {
    const hx = 34;
    const hy = height - 92;
    const w = 15;
    const h = 24;
    line(ctx, hx - w, hy - h, hx + w, hy - h);
    line(ctx, hx - w, hy + h, hx + w, hy + h);
    line(ctx, hx - w, hy - h, hx + w, hy + h);
    line(ctx, hx + w, hy - h, hx - w, hy + h);
    // Sand: top drains over the cycle, bottom fills.
    const topSand = (1 - phaseFrac) * (h - 4);
    if (topSand > 1) line(ctx, hx - w * (topSand / h), hy - topSand, hx + w * (topSand / h), hy - topSand);
    const bottomSand = phaseFrac * (h - 4);
    if (bottomSand > 1) {
      line(ctx, hx - w * (bottomSand / h), hy + h - bottomSand, hx + w * (bottomSand / h), hy + h - bottomSand);
    }
  }

  // Dial and hands (always).
  circle(ctx, cx, cy, dialR);
  if (stages[2]) {
    // Hour tick marks arrive with the tower.
    for (let i = 0; i < 12; i += 1) {
      const angle = (i / 12) * Math.PI * 2;
      line(
        ctx,
        cx + Math.cos(angle) * (dialR - 7), cy + Math.sin(angle) * (dialR - 7),
        cx + Math.cos(angle) * dialR, cy + Math.sin(angle) * dialR,
      );
    }
  }
  const hands: Array<[number, number]> = [
    [view.balanceSeconds / 60, 0.85],
    [view.balanceSeconds / 3600, 0.6],
  ];
  ctx.lineWidth = 2;
  for (const [turns, length] of hands) {
    const angle = (turns % 1) * Math.PI * 2 - Math.PI / 2;
    line(ctx, cx, cy, cx + Math.cos(angle) * dialR * length, cy + Math.sin(angle) * dialR * length);
  }
  circle(ctx, cx, cy, 3, true);
}

/**
 * Sun arc for Cycles: a half-circle path, sun dot at the current phase
 * (phase 0 = sunrise horizon, 60s = noon peak, 120s = sunset, then the
 * dot travels the lower arc through the night trough at 180s).
 */
export function drawCycle(canvas: HTMLCanvasElement, phaseSeconds: number): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width / 2 - 10, height / 2 - 6);
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  // Horizon
  ctx.beginPath();
  ctx.moveTo(cx - radius - 6, cy);
  ctx.lineTo(cx + radius + 6, cy);
  ctx.stroke();
  // Day arc
  ctx.beginPath();
  ctx.arc(cx, cy, radius, Math.PI, 0);
  ctx.stroke();
  // Sun/moon dot: angle sweeps the full circle over one 240s period.
  const angle = Math.PI - ((phaseSeconds % 240) / 240) * Math.PI * 2;
  const x = cx + Math.cos(angle) * radius;
  const y = cy - Math.sin(angle) * radius;
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fill();
}
