/** Minimal-instrument clock visual. Later stages: calendar, orbit, timeline. */
export function drawClock(canvas: HTMLCanvasElement, totalSeconds: number): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) / 2 - 8;
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = '#ffffff'; // canvas does not resolve currentColor reliably
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  const hands: Array<[number, number]> = [
    [totalSeconds / 60, 0.85], // minute hand: one turn per hour of game time
    [totalSeconds / 3600, 0.6], // hour hand: one turn per 12 hours... scaled for display
  ];
  for (const [turns, length] of hands) {
    const angle = (turns % 1) * Math.PI * 2 - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * radius * length, cy + Math.sin(angle) * radius * length);
    ctx.stroke();
  }
}
