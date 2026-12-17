# Design and architecture

## The hybrid loop

Two views share one wallet and one simulation.

| | Clicker | Restaurant |
|---|---|---|
| Fantasy | A capybara soaking in a riverside hot spring, boop for coins | A three-quarter top-down café where guests and staff live their lives |
| Input | Boops (mouse, touch, Space/Enter), golden capybara catches | Help-cook taps on busy stations, `H` |
| Income | Click coins, combos, crits, auto-boops | Payment for completed orders + tips; wages are an expense |
| Feeds the other | Funds tables, ovens, recipes, staff | Café level, paid orders and Reputation Stars unlock boop upgrades |

The loop: boop → coins → upgrades → first guests (served slowly by the owner) → hire Bram (chef) and Kees (waiter) → automation → decor and recipes → more seats and stations → Henk (manager) → prestige.

Upgrades change the art. Golden Whiskers turn the capybara's whiskers gold, Lucky Capybara adds a clover, and cushions, plants and fairy lights appear in the café.

## Architecture

```
            wall clock (Date.now)                         DOM UI (App)
                    │                                   reads state at 4 Hz,
         Phaser PRE_STEP (registered once)              calls Simulation methods
                    │                                          │
                    ▼                                          ▼
   Simulation.frame(now) ──► gap ≤ 30 s: fixed 100 ms ticks ──► GameState (plain JSON)
                        └──► gap > 30 s: one offline reward        ▲          │
                                                                  │      SimEvents bus
   ClickerScene, RestaurantScene ── read state every frame ───────┘          │
        (never create income)                                    toasts, floaters, sounds
```

- **Simulation is headless.** `src/game/core/simulation.ts` and `src/game/systems/*` contain no Phaser code. The same code runs in Vitest, in the economy simulator and in the game.
- **One driver.** `main.ts` registers a single `PRE_STEP` listener that calls `sim.frame(Date.now())`. Scenes never own timers that pay out. Both scenes are created once at boot and only slept/woken when hidden, so switching views cannot re-register listeners or timers. Scenes keep disposer lists for their bus subscriptions and release them on shutdown.
- **Fixed steps.** Ticks are always 100 ms of simulated time, whatever the frame rate. A 16 ms frame and a 4 s frame produce the same result (tested).
- **Views are camera viewports.** Both scenes render into one canvas. `App.layout()` computes a viewport for each (full width, hidden, or split 42/58) and broadcasts it. Hidden scenes sleep, so they cost nothing.
- **Accessible input.** The clickable capybara is a real `<button>` positioned over the canvas. Mouse, touch and keyboard all go through it. Everything else in the UI is DOM, with focus styles and ARIA labels.

## Restaurant simulation

**Customer state machine:** `entering → waitingForTable → walkingToSeat → seated → ordering → waitingForFood → eating → paying → leaving → gone`. Patience runs out in the two waiting states. A guest who walks out cancels their order wherever it is, and costs reputation.

**Order pipeline:** `queued → cooking → ready (on the pass) → delivering → served → paid`, or `cancelled`. Every step is an explicit reservation:

- `stationReservations[stationId] = orderId`, made when a cook claims the order
- `order.chefId` / `order.waiterId`, each matching exactly one employee whose `task.orderId` points back
- `seatReservations[seatId] = customerId`, made before the guest starts walking

`checkInvariants()` verifies all of this, and the tests run it every simulated minute under maximum crowd. `repairRestaurant()` rebuilds reservations from the entity data after loading, importing or changing the layout.

**Payment rule:** `payForOrder` only pays when the order exists, is `served`, and belongs to that customer. It then removes the order, so it cannot pay twice. Restaurant revenue equals the sum of `orderPaid` events (tested).

**Staff scheduler:** idle staff look for work in order. Waiters take the oldest ready order. Chefs take the oldest queued order that has a free station of the right type, choosing the nearest one. Baristas only make drinks. The owner does both (delivering first) and carries their own dishes straight to the table. Dismissing someone mid-task safely returns the order to the right stage. Sleepy staff nap when idle. Henk gives +15% to all staff while awake and dozes off often.

**Pathfinding:** A* on a 16×12 grid, 8-directional with no corner cutting. Characters don't collide with each other (cozy, readable, never deadlocks). If no path exists: customers stay in line and their patience resolves it, and staff back off for a second and retry. `validateReachability()` proves every seat, station, pass side, queue spot and idle spot is reachable for every combination of upgrades (tested exhaustively).

**Satisfaction (0–100):** 52 base + dish quality + Fresh Ingredients + comfort (cushions) + decor (plants, lights) + staff personality bonuses − waiting penalty (the first 10 s are free, then −1/s, at most −45). Tips start above 60 and reach 35% of the price at 100. Reputation moves with satisfaction. **Reputation Stars = floor(√points)**, so stars get progressively harder to earn.

**Layout and building:** slot-based for this slice. Tables, ovens, a second drinks counter and plants appear in predefined spots as you buy them. Free placement with an edit mode is pending.

## Economy

All numbers live in `src/game/config/balance.ts` and `src/game/data/*`. Costs follow `baseCost × growth^level`.

**Numerical strategy:** IEEE-754 doubles, since the game stays far below 1e300. Every amount passes through `sanitizeAmount` (NaN, ±Infinity and negatives become 0; values are clamped to 1e300), so saves never contain Infinity. Display uses K, M, B, T, Qa, Qi, Sx, Sp, Oc, No and Dc, then scientific notation.

**Income display:** the HUD shows balance, total coins per second (measured restaurant net + auto-boops) and coins per boop. Restaurant revenue, tips, wages, boop coins and offline coins are tracked separately (Settings → Statistics).

**Offline progress and tab suspension:**
- Gaps of 30 s or less (short tab switches) are fast-forwarded through the real simulation.
- Longer gaps pay one reward: `(measured restaurant net/s + auto-boop/s) × min(elapsed, 8 h) × 65%`.
- The restaurant counts only if you've hired cooking staff (the owner is away too).
- The rate is the measured moving average of real net income, so being away never pays more than playing.
- `lastSeenAt` moves to *now* in the same step, so a reward can't be claimed twice. Negative elapsed time (clock set back) pays nothing and resyncs.

**Background locations policy** (for when more locations arrive): only the active location is simulated. Previously unlocked locations will earn through the same offline formula using their last measured rate. This is documented now so it can be implemented consistently later.

**Events:** Golden Capybara Visit (every 3–6 min, 13 s, click or "Catch it" for 45 s of income and a 25% chance at a Golden Acorn, claimable once) and Lunch Rush (every 8–12 min once you have 4+ seats, 60 s, 2.5× arrivals and +20% tips).

**Prestige (Capybara Legacy):** unlocks at 2 billion coins earned in the current run. Points = ⌊√(run coins / 2×10⁸)⌋, each worth +10% income. The panel shows the exact gains, resets and keeps before the confirmation dialog. `performPrestige` refuses unless `confirmed === true`.

## Balancing

`npm run sim` plays the real simulation with four scripted profiles (active clicker, idle, balanced, optimizer). Latest results are in `economy-simulation-output.txt`, with a summary in STATUS.md. The first simulator run caught two runaway exploits, which were then fixed:
- Better Paws × Golden Whiskers compounded too quickly.
- Reputation Stars grew linearly and fed Happy Capybara without limit, reaching 2,000+ stars in 8 h. Stars now grow with √ and Happy Capybara counts at most 50.

## Audio and accessibility

- Web Audio context created on the first gesture (autoplay-safe). Master, music and effects sliders plus mute. Rapid-click sounds are throttled. Audio is suspended while the tab is hidden.
- Reduced motion (setting, or the OS preference) removes squash, bobbing, steam, particles and CSS animation. High contrast mode. Interface size 80–140%. Visible focus rings. Modal focus trap with Escape to close.
- Guest mood uses three different *shapes* (heart, dots, exclamation mark), not just colours. Locked items say why in text.
- Keyboard: every control is a real button. Keys `1`, `2`, `H`, and Space/Enter on the capybara.

## Daily reset policy

Quests are not in this slice. When they arrive, dailies will reset at 04:00 local time (not midnight, so late-evening play isn't split across days). Rewards are recorded per quest-and-day key, so each can be claimed at most once.
