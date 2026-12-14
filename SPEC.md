# Deep Time — Technical Specification (v1, draft for review)

A browser idle game about producing time itself. Starts with one number and
one button, then layers in generators, Cycles, Warp, and a prestige reset
(Rewind). v1 proves the whole loop: near-empty start, features arriving one
at a time, first Rewind at roughly 20–30 minutes, and a second run shaped by
the Paradox tree. Deeper layers are out of scope until the first loop is
played and judged.

Design pillars: **simple first** (opening screen is `0s` and a Tick button);
**every unlock adds a decision** (no feature whose only effect is "+10%");
**the display is the progression** (totals auto-convert s → m → h → d → y).

## 1. Unlock schedule

Thresholds are total Time earned this run; spending never re-hides a feature.
Once seen in any run, a feature stays visible in later runs.

| Total earned | Unlock |
|---|---|
| 0 | Tick button, counter |
| 2s | Pendulum row (revealed at 10% of its 15s cost) |
| 1m | Rate and totals line (production as multiple of real time) |
| 100s | Upgrades panel |
| 1h | Buy ×10 toggle |
| 1d | Cycles (day/night production wave) |
| 7d | Warp (bankable instant-production charges) |
| 30d | Rewind preview, buy ×100 |
| 1y | Rewind (recommended point, 5 Paradox) |
| post-Rewind | Paradox tree; Orrery and Glacier in reach |

Generator tiers reveal at 10% of base cost; only one unrevealed tier is
teased at a time. Panels appear in place — nothing on screen moves when a
new panel arrives.

## 2. Pacing targets (simulated)

Greedy-buyer simulation (shortest payback first) over the section 3 economy.
Cycles average 1.0× and Warp is excluded, so times are a floor for players
who spend Warp at cycle peaks. `npm run sim` reproduces the check against
the shipped economy module, upgrades included; simulated active/idle/casual
times to 1y are 19.1 / 15.5 / 30.2 minutes, matching the table within rounding.

| Milestone | Active | Idle check-ins | Casual |
|---|---|---|---|
| 1 minute | 0.3 min | 0.5 min | 0.5 min |
| 1 hour (buy ×10) | 2.3 | 3.8 | 7.6 |
| 1 day (Cycles) | 6.1 | 7.9 | 15.9 |
| 7 days (Warp) | 10.5 | 11.1 | 21.0 |
| 30 days (Rewind preview) | 13.9 | 13.0 | 25.2 |
| 1 year (Rewind) | 19.8 | 15.5 | 30.2 |

DECISION: first Rewind at 20–30 minutes as simulated, or stretch toward 45?

## 3. Core economy

One spendable resource, Time, in seconds, displayed as a duration. Costs are
paid in Time: every purchase is literally spending the thing being made.
Generator tiers are timekeeping devices, not literal units: production grows
~8-14x per tier for pacing, so names carry no unit expectation to violate.

| Tier | Base cost | Base production |
|---|---|---|
| Pendulum | 15s | 1 s/s |
| Hourglass | 600s | 8 s/s |
| Clock Tower | 6,600s | 110 s/s |
| Calendar | 72,000s | 1,500 s/s |
| Observatory | 780,000s | 20,000 s/s |
| Orrery | 8.4M s | 260,000 s/s |
| Glacier | 120M s | 4,000,000 s/s |

Cost growth 1.15× per unit; bulk cost is the geometric series; Max solves by
logarithm. **Resonance:** every 10 owned of a tier multiplies that tier by
1.5, stacking (20 owned = 2.25×). Doubling was simulated and rejected: low
tiers dominated and Observatory+ were never bought.

**Tick:** `tickValue = (1 + 0.01 × productionPerSecond) × clickMultipliers`.
Clicking never becomes pointless and is never required.

## 4. Upgrades, Cycles, Warp

14 upgrades in v1. Tier upgrades: stage I costs 40× base (unlock 10 owned),
stage II 1,000× (25 owned), stage III 25,000× (50 owned); each doubles its
tier. Plus Reinforced Tick (200s, Tick ×2), Dilation I/II (all production
×1.5), and Tidal Lock (cycle amplitude 30% → 45%: deeper troughs, higher
peaks — a bet on the player's timing, the template for upgrade design).

**Cycles** (unlock 1d): `multiplier = 1 + 0.30 × sin(2π × phase / 240s)`,
range 0.70×–1.30×, averages exactly 1.0. UI shows sun arc, current
multiplier, countdown to noon. Phase advances with online time, not
wall-clock.

**Warp** (unlock 7d): +1 charge per 60s online (1 per 10 min offline), cap
10. Spending a charge grants 120s of current production instantly, including
cycle multiplier. Charges persist through Rewind.

## 5. Rewind and the Paradox tree

Available at 30d total, recommended at 1y.
`paradoxGain = floor(5 × sqrt(runTotalEarned / 31,536,000))` — 30d → 1,
1y → 5, 4y → 10. On Rewind: Time, generators, upgrades reset; Paradox, Warp,
unlock visibility, lifetime stats persist. Spent Paradox is refunded at
Rewind (per-run build choice). Unspent Paradox: +10% production each.

Branches (nodes in order, cost in Paradox):

- **Acceleration** (active): A1 Tick scaling 1%→2% (1); A2 critical Ticks,
  5% for ×10 (2); A3 Warp grants 180s, cap +5 (2); A4 flattened cycle peak (3).
- **Patience** (idle/offline): P1 offline 50%→75% (1); P2 offline cap
  8h→16h (2); P3 start with 10 Pendulums + 2 Hourglasses (2);
  P4 +50% while tab hidden (3).
- **Chronology** (automation): C1 auto-buy cheapest generator (1);
  C2 auto-buy upgrades (2); C3 Resonance threshold 10→9 (2);
  C4 auto-Warp at cycle peak when at cap (3).

DECISION: free respec at every Rewind, or persistent branch identity?

**Offline progress:** elapsed real time credited at 50% of production at
save time, capped at 8h; cycle multiplier excluded; summary dialog always
shown; clock rollback clamped to zero. Hidden-tab time over 5s uses the same
rule.

## 6. Interface

One column on mobile, two on desktop (counter/rate/Tick/cycle arc left;
generators, upgrades, Warp, Rewind right). Central visual escalates: digital
counter → analog clock → calendar → orbital diagram → logarithmic timeline,
all on one canvas, no image assets. DECISION: minimal instrument vs cosmic
visual direction (scaffold uses minimal instrument).

Duration formatting: `42s`, `10.0m`, `1.83h`, `9.03d`, `3.80y`, `12.4ky`,
`1.02Gy`. Rates show duration/s plus multiple of reality. Balance and total
earned always labelled distinctly. Accessibility: real buttons, radio groups
for toggles, 44px touch targets, 360px layout, reduced-motion respected,
colour never the only signal, no hover-only information. Sound out of v1.

## 7. Architecture

Static page, no server, no accounts, no network after load. TypeScript
strict; Vite build; vanilla DOM + one canvas; Decimal (mantissa + exponent)
from day one; bundle under 150 KB gzipped, no web fonts or images.

`src/core/economy.ts` is pure and shared with `tools/sim.ts`. Logic advances
on a fixed 100ms timestep through an accumulator; frame delta clamped to 1s;
longer gaps go through offline progress. Autosave every 15s, on hide, on
unload. Deployment: build to `docs/`, commit to `main`, GitHub Pages serves
`main` `/docs` (see README).

## 8. Saves, testing

localStorage, versioned key plus backup slot; export is base64 + checksum;
import validates before touching the current game; migration chain per
version; newer-version saves refused, never partially loaded; hard reset
behind typed confirmation from the first minute.

Testing: Vitest unit tests (costs, bulk/Max, Resonance, Paradox boundaries,
offline cap/rollback, formatting ladder, save migration/corruption);
simulation personas asserted in ranges so balance changes that break pacing
fail loudly; Playwright smoke (load, tick, buy, reload, seeded near-Rewind
save, Rewind, keyboard-only path). No anti-cheat and no analytics in v1 —
single-player, local save.

## 9. Build plan and open decisions

| Milestone | Contents | Exit criterion |
|---|---|---|
| M0 Skeleton | Loop, counter, Tick, save/load | Progress survives reload; frame-rate independent |
| M1 Economy | 7 tiers, Resonance, upgrades, buy amounts, reveals | Sim personas hit section 2 ranges on shipped code |
| M2 Time mechanics | Cycles, Warp, offline dialog | Warp at peak beats trough by spec margin |
| M3 Rewind | Paradox, tree, respec, run-two state | Seeded save Rewinds; run two reaches 1d faster |
| M4 Presentation | Canvas stages, formatting, a11y, mobile | Keyboard-only playthrough; 360px; reduced motion |
| M5 Ship/playtest | Static deploy, export/import, hard reset | Fresh player reaches Rewind unaided |

Out of v1: Star tier + seasonal cycle, Entropy softcap, Chronology rules
beyond fixed auto-buy, Heat Death meta-reset, achievements, sound, PWA.

Risks: low-tier dominance (sim assertions; Resonance is first tuning lever);
cycle-trough frustration (frame around peak countdown; fallback 0.85×–1.15×);
save loss (backup slot, export, reminder after Rewind); scope creep (the
out-of-scope list is part of the spec).

Open decisions: (1) run-one length 20–30 vs ~45 min; (2) minimal instrument
vs cosmic visuals; (3) free respec vs persistent branch identity; (4) is
"Deep Time" the final name; (5) private playtest vs public page first.
