# Build status — vertical slice (phases 1–3, parts of 4–7)

Legend: **Implemented and tested** = automated tests cover it · **Implemented** = works in the game, verified by hand/screenshots only · **Partial** · **Pending** = not in this build.

## Implemented and tested

| Area | What | Tests |
|---|---|---|
| Clicker | click value, combos, crits, 25/s rate limit, auto-boops independent of frame rate | `clicker.test.ts` |
| Upgrades | exact `baseCost × growth^level` deduction, unlock conditions, no charge on refusal | `clicker.test.ts` |
| Numbers | K…Dc suffixes, scientific beyond, NaN/∞/negative sanitising, cost clamping | `clicker.test.ts` |
| Restaurant | full customer state machine, order pipeline, owner-only service, payments only for served orders, revenue = Σ paid orders | `restaurant.test.ts` |
| Robustness | 30 simulated minutes at maximum crowd with invariant checks every minute; nobody stuck; no double-claimed orders; dismissing staff mid-task; walk-outs never pay | `restaurant.test.ts` |
| Layout | reachability of every interaction tile for all 144 upgrade combinations | `restaurant.test.ts` |
| Shared state | identical results with or without view switching/split toggling; clicks and restaurant feed one wallet | `integration.test.ts` |
| Offline / suspension | short gaps simulated, long gaps paid once, 8 h cap, 65% efficiency, negative time ignored, no restaurant offline income without cooks | `integration.test.ts` |
| Save | mid-service round trip continues identically; IndexedDB; checksum tamper detection → backup; garbage → fresh game; v1 → v2 migration; field repair | `integration.test.ts` |
| Achievements / events | granted once; golden capybara claimable once | `integration.test.ts` |
| Prestige | refuses without confirmation; resets exactly the listed fields; keeps acorns, achievements, lifetime stats; legacy bonus applies | `integration.test.ts` |
| End to end | boot with both views, boop earns coins, buy an upgrade, keyboard boop and view switch, restaurant runs while clicker is shown, switching does not pay, reload keeps progress, every nav control opens its panel | `tests/e2e/smoke.spec.ts` (Playwright, real Chrome) |

Totals: 30 Vitest tests, 6 Playwright tests, all passing.

## Implemented (verified in the browser, not automated)

- Phaser scenes Boot, Preload, Clicker, Restaurant; instant view switching; split view on wide screens
- Original procedural art: big animated capybara (breathing, blinking, sleeping after 45 s idle, happy eyes, squash on boop), hot spring with steam, 20 customer variations (5 furs × 4 accessories), staff outfits, furniture, 8 recipe icons, coins, golden capybara
- Restaurant animation: walking bob, sitting, eating with the dish on the table, cooking with steam and progress bars, tray carrying, napping z's, plates on the pass, floating payment and tip numbers, fairy lights
- Upgrades visibly change the capybara (golden whiskers, clover) and the café (tables, ovens, counter, cushions, plants, lights)
- HUD with coins, coins/s, per-boop, Golden Acorns, Reputation Stars and café level, with progress meters; progressive disclosure of navigation
- Panels: capybara menu, shop, staff (hire, train, dismiss with confirmation), recipes, map, collection (achievements), prestige (preview and confirmation), settings
- Tutorial (7 steps, skippable, replayable) and welcome-back summary
- Synthesised audio (10 effects plus a music loop), sliders, mute, autoplay-safe start
- Reduced motion, high contrast, UI scale, keyboard play, focus trap in dialogs, shape-based mood icons
- Export (copy or download) and import (paste or file), save deletion with confirmation, corrupted-save toast

## Partial

| Feature | In this build | Missing for full release |
|---|---|---|
| Content | 6/25 click upgrades, 9/40 restaurant upgrades, 8/40 recipes, 4/7 staff roles (chef, waiter, barista, manager) plus the owner and 2 repeatable trainee types, 20/20 customer variations, 15/50 achievements, 2/12 events | the rest |
| Furniture | slot-based: tables, ovens, drinks counter, plants, cushions, lights | free placement, edit mode with preview, rotate and undo; 50 items |
| Staff | XP, levels, training, personalities, wages, dismissal | cleaner, cashier and entertainer roles; 20 variations |
| Satisfaction | wait, dish quality, comfort, decor, staff | cleanliness (no cleaner role yet) |
| Golden Acorns | earned from achievements and events | acorn shop for permanent upgrades |
| Prestige | points, income bonus, preview, confirmation | the 20 prestige upgrades, cosmetics, unique decor |
| Map | lists all 8 locations with themes, modifiers and unlock conditions | only Riverside Café is playable |
| Pathfinding | A* with static obstacle avoidance and fallbacks | agent-to-agent avoidance (characters may overlap) |
| Scenes | Boot, Preload, Clicker, Restaurant | MainMenu and Map *scenes* (the map is a DOM panel) |

## Pending

- Collectible capybara album (rarity tiers, duplicates, equipping)
- Quests (daily and long-term); the reset policy is documented in DESIGN.md
- Locations 2–8 and background income for unlocked locations
- 10 more events (Happy Hour, Rainy Day, Celebrity Visit, Birthday, Food Festival, …)
- Per-location music
- Sprite atlases and object pooling for characters beyond what's pooled now (floaters, coins, steam and character views are pooled)

## Balancing results (`npm run sim`, see economy-simulation-output.txt)

| Milestone | Target | Balanced profile | Verdict |
|---|---|---|---|
| First upgrade | 1 min | 20 s | ok |
| First employee | 5 min | 2 min 40 s | ok |
| Automation (chef + waiter) | 10 min | 5 min | ok |
| Café expansion (3 tables) | 20 min | 3 min | too early |
| Three recipes | 45 min | 10 min | too early |
| Advanced automation (manager) | 3 h | 1 h | ok (within 3×) |
| First prestige | 10 h | not reached in 8 h (1.43B of 2B), ≈10 h by extrapolation | ok |

Findings to act on in the next balance pass:
- **Active clickers outpace the targets 2–5×.** Boop income still dominates (70–80% of earnings for the active and optimizer profiles), so click upgrades need steeper growth or a soft cap.
- **The idle profile is too slow early.** The owner alone with one table loses many guests (190 walk-outs in 2 h), so the first hire takes about 1 h.
- **Restaurant income plateaus at ~150 net/s after about 2 h** because capacity is capped at 6 tables and 3 ovens. More locations and content will fix this.
- The 24 h and 7-day horizons are supported (`--long`) but were not part of this pass.

## Known limitations

- Performance was measured only in a headless software-rendered (SwiftShader) Chrome, which reached 20–45 FPS there. Real-GPU FPS was **not measured**. The current layout holds at most about 26 characters; the 50+ character target has not been stress-tested.
- Combo timing uses the wall clock (human rhythm); everything else uses simulated time.
- `window.__cce` exposes the simulation for tests and debugging; it's harmless but lets players cheat from the console.
- Setting the system clock forward can earn offline rewards early (capped at 8 h each time). Detecting this reliably needs a server.
- Emoji are used for some UI icons, so their look depends on the OS.
