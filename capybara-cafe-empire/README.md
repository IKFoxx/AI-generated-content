# Capybara Café Empire

A cozy hybrid of a clicker game and a restaurant tycoon. Boop a capybara in a riverside hot spring for coins, then spend them on a café where guests walk in, sit down, order, eat, pay and leave. Staff cook and serve on their own.

This is the **Phase 1–3 vertical slice**: both views are fully playable and share one simulation. See [docs/STATUS.md](docs/STATUS.md) for exactly what is implemented, tested, partial and pending.

## Requirements

- Node.js 20 or newer (built and tested with Node 22)
- A modern desktop or mobile browser with WebGL (Canvas fallback is automatic)

## Commands

```bash
npm install          # install dependencies
npm run dev          # start the dev server (http://localhost:5173)
npm run build        # type-check, then build a static site into dist/
npm run preview      # serve the built dist/ on http://localhost:4173
npm run test         # Vitest unit and integration tests (30 tests)
npm run test:e2e     # Playwright smoke tests in a real browser (builds first)
npm run sim          # headless economy simulator: 4 player profiles × 5 min / 30 min / 2 h / 8 h
npm run sim -- --long  # also 24 h, plus a 7-day idle run
```

`npm run test:e2e` uses a system Chrome at `/usr/bin/google-chrome` (or Chromium) when one exists. Otherwise run `npx playwright install chromium` once.

`dist/` is a fully static site with relative paths, so you can host it anywhere or open it through any static server.

## How to play

- **Clicker**: click, tap, or focus the capybara and press Space/Enter. Fast boops build a combo (up to +49%). Some boops are critical (×5).
- **Restaurant**: guests arrive on their own. At first you (the owner, with the orange on your head) cook and serve slowly. Hire Bram the chef and Kees the waiter to automate. Tap a busy oven or counter (or press **H**) to help cook.
- **Shared wallet**: boop coins fund the café, and café progress unlocks boop upgrades (Lucky Capybara needs café level 2, Double Tap needs 15 paid orders, Happy Capybara scales with Reputation Stars).
- **Split view**: on screens 1100 px or wider, show both views side by side (HUD button or Settings).
- Keys: `1` clicker, `2` restaurant, `H` help the kitchen, `Esc` closes dialogs and the panel on small screens.

## Project layout

```
src/
  main.ts                    boot: load save → Simulation → Phaser → UI; the single frame driver
  game/
    config/balance.ts        every tunable economy number
    core/                    state (plain JSON), Simulation (fixed 100 ms steps), RNG, numbers, event bus
    systems/                 click, economy, restaurant (customers/orders/staff), layout, pathfinding,
                             progression (achievements, events, offline, prestige), save (IndexedDB)
    data/                    recipes, upgrades, staff, achievements, locations, customer variants
    scenes/                  Boot, Preload, Clicker, Restaurant (render only)
    art/textures.ts          all original art, generated procedurally at boot
    audio/AudioSystem.ts     synthesised SFX and music (Web Audio, no files)
  ui/                        DOM HUD, navigation, panels, toasts, modals, tutorial
tests/unit                   Vitest
tests/e2e                    Playwright
scripts/simulate-economy.ts  balancing simulator
docs/                        design, save schema, status, simulator output
```

## Documentation

- [docs/DESIGN.md](docs/DESIGN.md): game design, architecture and the key technical decisions
- [docs/SAVE_SCHEMA.md](docs/SAVE_SCHEMA.md): save format, migration and recovery
- [docs/STATUS.md](docs/STATUS.md): feature status, test coverage, balancing results and known limitations
- [docs/economy-simulation-output.txt](docs/economy-simulation-output.txt): latest `npm run sim` output

## Assets and licences

All visuals are drawn in code at startup (`src/game/art/textures.ts`, `ClickerScene.ts`, `RestaurantScene.ts`). All audio is synthesised (`AudioSystem.ts`). No third-party art or sound is used. The UI font is Fredoka (SIL Open Font License), bundled via `@fontsource-variable/fredoka`. Phaser is MIT-licensed.
