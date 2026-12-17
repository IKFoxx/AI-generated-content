# Save schema (version 2)

## Storage

- **IndexedDB** database `capybara-cafe-empire`, object store `saves`, keys `slot1` (main) and `slot1-backup`.
- If IndexedDB is unavailable: `localStorage` (`cce:slot1`, `cce:slot1-backup`), then in-memory.
- **Writes are serialised.** Before each write, the previous main save is copied to the backup slot, but only if it is valid.
- **When the game saves:** every 30 s, 1.5 s after any purchase or settings change, when the tab is hidden, on `pagehide`, and from Settings → Save now.

## Envelope

```json
{
  "format": "capybara-cafe-empire-save",
  "version": 2,
  "savedAt": 1765960000000,
  "checksum": "9f3a01bc",
  "state": { "...": "GameState" }
}
```

`checksum` is the FNV-1a 32-bit hash of `JSON.stringify(state)`. Export/import uses exactly this text.

## GameState (top level)

| Field | Contents |
|---|---|
| `version` | schema version (2) |
| `meta` | `createdAt`, `lastSeenAt` (wall-clock ms, start of offline time), `lastOfflineClaimAt`, `saveCount` |
| `rngState` | deterministic RNG state (mulberry32) |
| `time.simMs` | total simulated ms |
| `currencies` | `coins`, `goldenAcorns`, `reputation` (points; stars = ⌊√points⌋) |
| `click` | combo bookkeeping and rate limiter |
| `upgrades` | `click` and `restaurant`: maps of upgrade id → level |
| `recipes.unlocked` | recipe ids |
| `restaurant` | `level`, `xp`, `nextId`, `spawnTimerMs`, `customers[]`, `orders[]`, `employees[]`, `seatReservations`, `stationReservations`, … (full mid-service snapshot) |
| `events` | next trigger times and active events (with `claimed` flags) |
| `achievements.unlocked` | achievement ids (each granted once) |
| `prestige` | `legacyPoints`, `timesPrestiged`, `runCoins` |
| `tutorial` | `step`, `skipped`, `done` |
| `stats` | lifetime counters, plus `restaurantNetPerSecEma` (used for offline rewards) |
| `ui.view` | `clicker` or `restaurant` |
| `settings` | volumes, mute, reduced motion, high contrast, UI scale, split view |

The authoritative TypeScript definition is `GameState` in `src/game/core/state.ts`.

## Loading pipeline (`deserialize`)

1. Parse JSON. If that fails, the save is rejected.
2. Envelope with matching checksum: accepted. Mismatch: rejected as corrupted or edited. A bare `{ "version": 1, … }` object is accepted as a v1 prototype save.
3. Saves from a newer version are rejected (never downgraded silently).
4. **Migrations** run step by step (`MIGRATIONS[1]`: v1 → v2 maps `coins`, `totalClicks`, `upgrades` and `lastSeenAt` into the v2 shape).
5. **Repair:** the result is deep-merged onto a fresh default state. Missing or wrong-typed fields get defaults, and non-finite numbers are replaced. Damaged customers, orders or employees are dropped. `nextId` is moved past every existing id. Negative currencies are clamped. Recipe and achievement lists are de-duplicated.
6. `new Simulation(state)` runs `repairRestaurant`, which rebuilds every seat and station reservation from the entity data and makes sure the owner exists.

## Recovery

`SaveManager.load()` tries the main slot, then the backup slot, then starts a fresh game. It never throws. When it falls back, the player sees a toast saying so. Import validates first; a bad file leaves the current game untouched.

## Adding a version

1. Bump `SAVE_VERSION` in `state.ts`.
2. Add `MIGRATIONS[oldVersion]` in `save.ts`.
3. Add a fixture test next to the v1 test in `tests/unit/integration.test.ts`.
