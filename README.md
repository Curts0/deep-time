# Deep Time

A browser idle game about producing time itself. It starts with one number
and one button (**Tick**, +1 second), then layers in generators, day/night
Cycles, bankable Warp, and a prestige reset — **Rewind** — as the player
progresses.

Status: **M3 rewind/paradox**. Counter, Tick, 7 generator tiers with Resonance
progress, 14 upgrades, buy x1/x10/x100/Max on the unlock schedule,
Cycles (day/night production wave with sun arc and noon countdown),
Warp charges, offline progress with summary dialog, Rewind prestige
with a 12-node Paradox tree (free respec each run), autosave, save
export/import, and a typed-confirmation reset under Settings / save.
The full v1 design is in [SPEC.md](SPEC.md); milestones M4–M5
(presentation, playtest) build the rest.

Play (once GitHub Pages is enabled): https://curts0.github.io/deep-time/

## Develop

```sh
npm install
npm run dev        # local dev server
npm test           # unit tests (Vitest)
npm run sim        # pacing simulation against the shipped economy module
npm run build      # typecheck + build static site into docs/
```

## Deploy (GitHub Pages)

The build output goes to `docs/` and is committed to `main`. Pages serves it
directly — no GitHub Actions workflow needed:

1. `npm run build`
2. Commit `docs/` and push to `main`
3. One-time repo setup: Settings → Pages → Deploy from a branch → `main` → `/docs`

Vite's `base` is set to `/deep-time/` in `vite.config.ts` so asset URLs
resolve under the project subpath. Saves live in the browser's local storage
for that origin; export/import strings move a save between browsers.

## Layout

```
src/core/         pure game logic: decimal, state, economy, unlocks, actions
src/persistence/  save serialise / migrate / export / import
src/ui/           duration formatting, DOM render, canvas clock
tools/sim.ts      pacing simulation (imports src/core/economy)
tests/            unit tests
docs/             built site served by GitHub Pages (generated, committed)
```

The load-bearing rule: `src/core/economy.ts` is pure — production is a
function of state, with no DOM and no timers — and the simulator imports the
same module, so shipped numbers and simulated numbers cannot diverge.
