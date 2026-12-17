import { BALANCE } from '../config/balance';
import type { SimContext } from '../core/context';
import type { Customer, Employee, GameState, Order, Vec } from '../core/state';
import { reputationStars } from '../core/state';
import { weightedPick } from '../core/rng';
import { CUSTOMER_VARIANTS } from '../data/content';
import { EMPLOYEE_TEMPLATE_BY_ID } from '../data/employees';
import { RECIPE_BY_ID, RECIPES, type RecipeDef } from '../data/recipes';
import { earn, legacyMultiplier } from './economy';
import { center, findPath, moveAlong } from './pathfinding';
import type { Seat, Station } from './layout';

/* =====================================================================================
 * Customer flow:  entering → waitingForTable → walkingToSeat → seated → ordering →
 *                 waitingForFood → eating → paying → leaving → gone
 * Order flow:     queued → cooking (chef + station reserved) → ready (on the pass) →
 *                 delivering (waiter reserved) → served → paid   | cancelled at any point
 * Every reservation is explicit (seatReservations, stationReservations, order.chefId,
 * order.waiterId) so two employees can never work on the same order.
 * ===================================================================================== */

const ORDERING_MS = 700;

export function getOrder(state: GameState, id: number | null): Order | undefined {
  return id == null ? undefined : state.restaurant.orders.find((o) => o.id === id);
}
export function getCustomer(state: GameState, id: number | null): Customer | undefined {
  return id == null ? undefined : state.restaurant.customers.find((c) => c.id === id);
}
export function getEmployee(state: GameState, id: number | null): Employee | undefined {
  return id == null ? undefined : state.restaurant.employees.find((e) => e.id === id);
}
function seatById(ctx: SimContext, id: number | null): Seat | undefined {
  return id == null ? undefined : ctx.layout.seats.find((s) => s.id === id);
}
function stationById(ctx: SimContext, id: number | null): Station | undefined {
  return id == null ? undefined : ctx.layout.stations.find((s) => s.id === id);
}
const nextId = (state: GameState) => state.restaurant.nextId++;

/* ------------------------------------------------------------------ derived values */

export function availableRecipes(ctx: SimContext): RecipeDef[] {
  const types = new Set(ctx.layout.stations.map((s) => s.type));
  return RECIPES.filter((r) => ctx.state.recipes.unlocked.includes(r.id) && types.has(r.station));
}

export function lunchRushActive(state: GameState): boolean {
  return state.events.active.some((e) => e.eventId === 'lunchRush');
}

export function spawnIntervalMs(state: GameState): number {
  const R = BALANCE.restaurant;
  const marketing = 1 + 0.15 * (state.upgrades.restaurant['marketing-flyers'] ?? 0);
  const rep = 1 + R.spawnBonusPerStar * reputationStars(state);
  const rush = lunchRushActive(state) ? BALANCE.events.lunchRush.spawnMultiplier : 1;
  return Math.max(R.minSpawnIntervalMs, R.baseSpawnIntervalMs / (marketing * rep * rush));
}

export function dishPrice(state: GameState, recipe: RecipeDef): number {
  return recipe.salePrice * (1 + 0.08 * (state.upgrades.restaurant['fresh-ingredients'] ?? 0)) * legacyMultiplier(state);
}

function managerBonus(state: GameState): number {
  const henk = state.restaurant.employees.find((e) => e.role === 'manager');
  return henk && henk.napMs <= 0 ? 1.15 : 1;
}

export function employeeWorkRate(state: GameState, e: Employee): number {
  const t = EMPLOYEE_TEMPLATE_BY_ID[e.templateId];
  let rate = (t?.efficiency ?? 1) * (1 + BALANCE.staff.efficiencyPerLevel * (e.level - 1));
  rate *= 1 + 0.08 * (state.upgrades.restaurant['service-bell'] ?? 0);
  rate *= managerBonus(state);
  if (e.role === 'owner') rate *= BALANCE.restaurant.ownerEfficiency;
  if (e.personality === 'perfectionist') rate *= 0.9;
  return rate;
}

export function employeeMoveSpeed(state: GameState, e: Employee): number {
  const t = EMPLOYEE_TEMPLATE_BY_ID[e.templateId];
  let speed = BALANCE.restaurant.employeeSpeed * (t?.speed ?? 1);
  speed *= 1 + 0.08 * (state.upgrades.restaurant['service-bell'] ?? 0);
  if (e.personality === 'speedy' && !(t && !t.repeatable)) speed *= 1.3; // named staff already have it baked in
  return speed;
}

export function seatCount(ctx: SimContext): number {
  return ctx.layout.seats.length;
}

/* ------------------------------------------------------------------ reservations */

function releaseSeat(ctx: SimContext, c: Customer): void {
  if (c.seatId != null && ctx.state.restaurant.seatReservations[c.seatId] === c.id) {
    delete ctx.state.restaurant.seatReservations[c.seatId];
  }
}

function releaseStation(ctx: SimContext, order: Order): void {
  if (order.stationId != null && ctx.state.restaurant.stationReservations[order.stationId] === order.id) {
    delete ctx.state.restaurant.stationReservations[order.stationId];
  }
  order.stationId = null;
}

function clearEmployeeTask(e: Employee): void {
  e.task = null;
  e.path = [];
  e.activity = 'idle';
}

/** Cancel an order wherever it is in the pipeline and free everyone working on it. No payment is ever made. */
export function cancelOrder(ctx: SimContext, order: Order): void {
  const { state } = ctx;
  releaseStation(ctx, order);
  for (const e of state.restaurant.employees) {
    if (e.task && e.task.orderId === order.id) clearEmployeeTask(e);
  }
  order.state = 'cancelled';
  order.chefId = null;
  order.waiterId = null;
  state.restaurant.orders = state.restaurant.orders.filter((o) => o.id !== order.id);
}

/* ------------------------------------------------------------------ customers */

function pathTo(ctx: SimContext, from: Vec, tile: Vec): Vec[] | null {
  return findPath(ctx.layout, from, tile);
}

function spawnCustomer(ctx: SimContext): void {
  const { state, layout } = ctx;
  const id = nextId(state);
  const start = center(layout.door);
  const c: Customer = {
    id,
    variant: Math.floor(ctx.random() * CUSTOMER_VARIANTS),
    state: 'entering',
    pos: { ...start },
    path: [],
    seatId: null,
    orderId: null,
    waitedMs: 0,
    stateMs: 0,
    totalWaitMs: 0,
    satisfaction: 70,
    mood: 'happy',
    walkedOut: false,
  };
  state.restaurant.customers.push(c);
}

function waitingLine(state: GameState): Customer[] {
  return state.restaurant.customers
    .filter((c) => c.state === 'entering' || c.state === 'waitingForTable')
    .sort((a, b) => a.id - b.id);
}

function setState(c: Customer, s: Customer['state']): void {
  c.state = s;
  c.stateMs = 0;
}

function walkOut(ctx: SimContext, c: Customer): void {
  const { state } = ctx;
  const order = getOrder(state, c.orderId);
  if (order) cancelOrder(ctx, order);
  c.orderId = null;
  releaseSeat(ctx, c);
  c.seatId = null;
  c.walkedOut = true;
  c.mood = 'unhappy';
  c.satisfaction = 0;
  c.path = pathTo(ctx, c.pos, ctx.layout.door) ?? [];
  setState(c, 'leaving');
  state.stats.customersLost++;
  state.currencies.reputation = Math.max(0, state.currencies.reputation - BALANCE.restaurant.reputationLossOnWalkout);
  ctx.bus.emit('customerWalkout', { customerId: c.id });
}

function computeSatisfaction(ctx: SimContext, c: Customer, order: Order): number {
  const { state } = ctx;
  const lv = state.upgrades.restaurant;
  const recipe = RECIPE_BY_ID[order.recipeId];
  let s = 52;
  s += recipe?.quality ?? 0;
  s += 3 * (lv['fresh-ingredients'] ?? 0);
  s += 6 * (lv['cozy-cushions'] ?? 0);
  s += 4 * (lv['potted-plants'] ?? 0) + 5 * (lv['fairy-lights'] ?? 0);
  const waiter = getEmployee(state, order.waiterId);
  if (waiter?.personality === 'friendly') s += 5;
  if (waiter?.personality === 'perfectionist') s += 6;
  if (recipe?.station === 'drinks' && state.restaurant.employees.some((e) => e.templateId === 'pip')) s += 5;
  // waiting penalty: the first 10 s are free, then −1 per second (max −45)
  s -= Math.min(45, Math.max(0, (c.totalWaitMs - 10_000) / 1000));
  return Math.max(0, Math.min(100, Math.round(s)));
}

function moodFromWait(waited: number, patience: number): Customer['mood'] {
  const f = waited / patience;
  return f < 0.45 ? 'happy' : f < 0.8 ? 'neutral' : 'unhappy';
}

function payForOrder(ctx: SimContext, c: Customer): void {
  const { state } = ctx;
  const order = getOrder(state, c.orderId);
  // Invariant: a payment exists only for a served order that belongs to this customer.
  if (!order || order.state !== 'served' || order.customerId !== c.id) return;
  const recipe = RECIPE_BY_ID[order.recipeId];
  if (!recipe) return;
  const price = dishPrice(state, recipe);
  const R = BALANCE.restaurant;
  let tipFraction = c.satisfaction > 60 ? ((c.satisfaction - 60) / 40) * R.tipMaxFraction : 0;
  tipFraction *= 1 + 0.04 * (state.upgrades.restaurant['fairy-lights'] ?? 0);
  if (lunchRushActive(state)) tipFraction += BALANCE.events.lunchRush.tipBonus * (tipFraction > 0 ? 1 : 0);
  let tip = price * tipFraction;
  const waiter = getEmployee(state, order.waiterId);
  if (waiter?.personality === 'lucky' && ctx.random() < 0.1) tip *= 2;

  order.state = 'paid';
  state.restaurant.orders = state.restaurant.orders.filter((o) => o.id !== order.id);
  c.orderId = null;

  const credited = earn(ctx, price + tip, 'restaurant', c.seatId ?? undefined);
  state.stats.restaurantRevenue += credited;
  state.stats.tipsEarned += tip;
  state.stats.ordersPaid++;
  state.stats.customersServed++;
  state.currencies.reputation = Math.max(0, state.currencies.reputation + R.reputationPerOrder * ((c.satisfaction - 50) / 50) * 2);

  // restaurant XP and level
  state.restaurant.xp += recipe.xp;
  while (state.restaurant.xp >= BALANCE.levels.xpForLevel(state.restaurant.level)) {
    state.restaurant.xp -= BALANCE.levels.xpForLevel(state.restaurant.level);
    state.restaurant.level++;
    ctx.bus.emit('levelUp', { level: state.restaurant.level });
  }
  ctx.bus.emit('orderPaid', { orderId: order.id, customerId: c.id, seatId: c.seatId ?? -1, amount: price, tip, satisfaction: c.satisfaction });
}

function tickCustomers(ctx: SimContext, dt: number): void {
  const { state, layout } = ctx;
  const R = BALANCE.restaurant;

  // arrivals
  state.restaurant.spawnTimerMs -= dt;
  if (state.restaurant.spawnTimerMs <= 0) {
    state.restaurant.spawnTimerMs = spawnIntervalMs(state) * (0.75 + ctx.random() * 0.5);
    if (waitingLine(state).length < R.maxQueue && availableRecipes(ctx).length > 0) spawnCustomer(ctx);
  }

  const line = waitingLine(state);
  for (const c of state.restaurant.customers) {
    c.stateMs += dt;
    const step = (R.customerSpeed * dt) / 1000;
    switch (c.state) {
      case 'entering':
      case 'waitingForTable': {
        c.waitedMs += dt;
        c.totalWaitMs += dt;
        // keep walking toward our place in the queue (which shifts as people get seated)
        const spot = layout.queueSpots[Math.min(line.indexOf(c), layout.queueSpots.length - 1)] ?? layout.queueSpots[0];
        const target = center(spot);
        const last = c.path[c.path.length - 1];
        if ((!last || last.x !== target.x || last.y !== target.y) && (Math.abs(c.pos.x - target.x) > 0.01 || Math.abs(c.pos.y - target.y) > 0.01)) {
          c.path = pathTo(ctx, c.pos, spot) ?? [];
        }
        if (moveAlong(c.pos, c.path, step) && c.state === 'entering') setState(c, 'waitingForTable');
        c.mood = moodFromWait(c.waitedMs, R.patienceWaitTableMs);
        if (c.waitedMs > R.patienceWaitTableMs) walkOut(ctx, c);
        break;
      }
      case 'walkingToSeat':
        if (moveAlong(c.pos, c.path, step)) setState(c, 'seated');
        break;
      case 'seated':
        if (c.stateMs >= R.seatThinkMs) setState(c, 'ordering');
        break;
      case 'ordering':
        if (c.stateMs >= ORDERING_MS) {
          const menu = availableRecipes(ctx);
          if (menu.length === 0) {
            walkOut(ctx, c);
            break;
          }
          const recipe = weightedPick(state, menu, (r) => r.popularity);
          const order: Order = {
            id: nextId(state),
            customerId: c.id,
            recipeId: recipe.id,
            state: 'queued',
            chefId: null,
            waiterId: null,
            stationId: null,
            progressMs: 0,
            cookMs: recipe.prepMs,
            createdSimMs: state.time.simMs,
          };
          state.restaurant.orders.push(order);
          c.orderId = order.id;
          c.waitedMs = 0;
          setState(c, 'waitingForFood');
          ctx.bus.emit('orderCreated', { orderId: order.id, customerId: c.id, recipeId: recipe.id });
        }
        break;
      case 'waitingForFood':
        c.waitedMs += dt;
        c.totalWaitMs += dt;
        c.mood = moodFromWait(c.waitedMs, R.patienceFoodMs);
        if (c.waitedMs > R.patienceFoodMs) walkOut(ctx, c);
        break;
      case 'eating':
        if (c.stateMs >= R.eatMs) setState(c, 'paying');
        break;
      case 'paying':
        if (c.stateMs >= R.payMs) {
          payForOrder(ctx, c);
          releaseSeat(ctx, c);
          c.seatId = null;
          c.path = pathTo(ctx, c.pos, layout.door) ?? [];
          setState(c, 'leaving');
        }
        break;
      case 'leaving':
        if (moveAlong(c.pos, c.path, step)) setState(c, 'gone');
        break;
      case 'gone':
        break;
    }
  }
  state.restaurant.customers = state.restaurant.customers.filter((c) => c.state !== 'gone');

  // seat assignment, first come first served
  const freeSeats = layout.seats.filter((s) => state.restaurant.seatReservations[s.id] == null);
  for (const c of waitingLine(state)) {
    if (!freeSeats.length) break;
    // nearest free seat to the door-side queue
    freeSeats.sort((a, b) => Math.hypot(a.tile.x - c.pos.x, a.tile.y - c.pos.y) - Math.hypot(b.tile.x - c.pos.x, b.tile.y - c.pos.y));
    const seat = freeSeats[0];
    const path = pathTo(ctx, c.pos, seat.tile);
    if (!path) continue; // fallback: stay in line, patience will eventually resolve it
    freeSeats.shift();
    state.restaurant.seatReservations[seat.id] = c.id;
    c.seatId = seat.id;
    c.path = path;
    c.waitedMs = 0;
    c.mood = 'happy';
    setState(c, 'walkingToSeat');
  }
}

/* ------------------------------------------------------------------ employees */

const canCook = (e: Employee) => e.role === 'chef' || e.role === 'owner' || e.role === 'barista';
const canDeliver = (e: Employee) => e.role === 'waiter' || e.role === 'owner';

function tryAssignDelivery(ctx: SimContext, e: Employee): boolean {
  const { state, layout } = ctx;
  const ready = state.restaurant.orders.filter((o) => o.state === 'ready' && o.waiterId == null).sort((a, b) => a.id - b.id);
  for (const o of ready) {
    const path = findPath(layout, e.pos, layout.passDiningSide);
    if (!path) {
      e.retryMs = 1000;
      return false;
    }
    o.waiterId = e.id;
    e.task = { kind: 'deliver', orderId: o.id, phase: 'toPass' };
    e.path = path;
    e.activity = 'walking';
    return true;
  }
  return false;
}

function tryAssignCooking(ctx: SimContext, e: Employee): boolean {
  const { state, layout } = ctx;
  const queued = state.restaurant.orders.filter((o) => o.state === 'queued').sort((a, b) => a.id - b.id);
  for (const o of queued) {
    const recipe = RECIPE_BY_ID[o.recipeId];
    if (!recipe) continue;
    if (e.role === 'barista' && recipe.station !== 'drinks') continue;
    const free = layout.stations
      .filter((s) => s.type === recipe.station && state.restaurant.stationReservations[s.id] == null)
      .sort((a, b) => Math.hypot(a.workTile.x - e.pos.x, a.workTile.y - e.pos.y) - Math.hypot(b.workTile.x - e.pos.x, b.workTile.y - e.pos.y));
    for (const st of free) {
      const path = findPath(layout, e.pos, st.workTile);
      if (!path) continue;
      state.restaurant.stationReservations[st.id] = o.id;
      o.state = 'cooking';
      o.chefId = e.id;
      o.stationId = st.id;
      e.task = { kind: 'cook', orderId: o.id, stationId: st.id, phase: 'toStation' };
      e.path = path;
      e.activity = 'walking';
      return true;
    }
  }
  return false;
}

function grantStaffXp(ctx: SimContext, e: Employee): void {
  e.tasksDone++;
  if (e.level >= BALANCE.staff.maxLevel) return;
  e.xp += BALANCE.staff.xpPerTask;
  while (e.level < BALANCE.staff.maxLevel && e.xp >= BALANCE.staff.xpForLevel(e.level)) {
    e.xp -= BALANCE.staff.xpForLevel(e.level);
    e.level++;
    ctx.bus.emit('staffLevelUp', { employeeId: e.id, name: e.name, level: e.level });
  }
}

function progressTask(ctx: SimContext, e: Employee, dt: number): void {
  const { state, layout } = ctx;
  const task = e.task!;
  const order = getOrder(state, task.orderId);
  if (!order) {
    clearEmployeeTask(e);
    return;
  }
  const step = (employeeMoveSpeed(state, e) * dt) / 1000;

  if (task.kind === 'cook') {
    if (order.chefId !== e.id) return clearEmployeeTask(e);
    if (task.phase === 'toStation') {
      e.activity = 'walking';
      if (moveAlong(e.pos, e.path, step)) task.phase = 'cooking';
    } else if (task.phase === 'cooking') {
      e.activity = 'cooking';
      order.progressMs += dt * employeeWorkRate(state, e);
      if (order.progressMs >= order.cookMs) {
        order.progressMs = order.cookMs;
        releaseStation(ctx, order);
        grantStaffXp(ctx, e);
        if (e.role === 'owner') {
          // the owner plates it and carries it straight to the table
          const customer = getCustomer(state, order.customerId);
          const seat = seatById(ctx, customer?.seatId ?? null);
          const path = seat ? findPath(layout, e.pos, seat.serviceTile) : null;
          order.chefId = null;
          if (seat && path) {
            order.state = 'delivering';
            order.waiterId = e.id;
            e.task = { kind: 'deliver', orderId: order.id, phase: 'toTable' };
            e.path = path;
            e.activity = 'carrying';
          } else {
            order.state = 'ready';
            clearEmployeeTask(e);
            ctx.bus.emit('orderReady', { orderId: order.id });
          }
        } else {
          task.phase = 'toPass';
          e.path = findPath(layout, e.pos, layout.passKitchenSide) ?? [];
        }
      }
    } else {
      e.activity = 'carrying';
      if (moveAlong(e.pos, e.path, step)) {
        order.state = 'ready';
        order.chefId = null;
        clearEmployeeTask(e);
        ctx.bus.emit('orderReady', { orderId: order.id });
      }
    }
    return;
  }

  // delivery
  if (order.waiterId !== e.id) return clearEmployeeTask(e);
  if (task.phase === 'toPass') {
    e.activity = 'walking';
    if (moveAlong(e.pos, e.path, step)) {
      if (order.state !== 'ready') return clearEmployeeTask(e);
      const customer = getCustomer(state, order.customerId);
      const seat = seatById(ctx, customer?.seatId ?? null);
      const path = seat ? findPath(layout, e.pos, seat.serviceTile) : null;
      if (!seat || !path) {
        order.waiterId = null;
        e.retryMs = 1000;
        return clearEmployeeTask(e);
      }
      order.state = 'delivering';
      task.phase = 'toTable';
      e.path = path;
    }
  } else {
    e.activity = 'carrying';
    if (moveAlong(e.pos, e.path, step)) {
      const customer = getCustomer(state, order.customerId);
      if (!customer || customer.state !== 'waitingForFood') {
        // customer left on the way: the dish is wasted, nobody pays
        cancelOrder(ctx, order);
        return;
      }
      order.state = 'served';
      customer.satisfaction = computeSatisfaction(ctx, customer, order);
      customer.mood = customer.satisfaction >= 70 ? 'happy' : customer.satisfaction >= 40 ? 'neutral' : 'unhappy';
      setState(customer, 'eating');
      grantStaffXp(ctx, e);
      clearEmployeeTask(e);
    }
  }
}

function tickEmployees(ctx: SimContext, dt: number): void {
  const { state, layout } = ctx;
  const S = BALANCE.staff;
  state.restaurant.employees.forEach((e, index) => {
    if (e.retryMs > 0) e.retryMs -= dt;
    if (e.napMs > 0) {
      e.napMs -= dt;
      e.activity = 'napping';
      return;
    }

    if (e.role === 'manager') {
      const home = center(layout.idleSpots[4]);
      if (!e.path.length && (Math.abs(e.pos.x - home.x) > 0.05 || Math.abs(e.pos.y - home.y) > 0.05)) e.path = findPath(layout, e.pos, layout.idleSpots[4]) ?? [];
      e.activity = moveAlong(e.pos, e.path, (employeeMoveSpeed(state, e) * dt) / 1000) ? 'managing' : 'walking';
      if (e.personality === 'dozing' && ctx.random() < (0.02 * dt) / 1000) e.napMs = S.napDurationMs * 2;
      return;
    }

    if (!e.task && e.retryMs <= 0) {
      const assigned = e.role === 'owner'
        ? tryAssignDelivery(ctx, e) || tryAssignCooking(ctx, e)
        : (canDeliver(e) && tryAssignDelivery(ctx, e)) || (canCook(e) && tryAssignCooking(ctx, e));
      if (!assigned && e.retryMs <= 0) e.retryMs = 250; // light back-off when there is nothing to do
    }

    if (e.task) {
      progressTask(ctx, e, dt);
      return;
    }

    // idle: drift to a home spot, maybe nap
    const spot = layout.idleSpots[index % layout.idleSpots.length];
    const home = center(spot);
    if (!e.path.length && (Math.abs(e.pos.x - home.x) > 0.05 || Math.abs(e.pos.y - home.y) > 0.05)) {
      e.path = findPath(layout, e.pos, spot) ?? [];
    }
    const arrived = moveAlong(e.pos, e.path, (employeeMoveSpeed(state, e) * dt) / 1000);
    e.activity = arrived ? 'idle' : 'walking';
    if (arrived && e.personality === 'sleepy' && ctx.random() < (S.sleepyNapChancePerSec * dt) / 1000 * 4) e.napMs = S.napDurationMs;
  });
}

function tickWages(ctx: SimContext, dt: number): void {
  const { state } = ctx;
  let perMinute = 0;
  for (const e of state.restaurant.employees) perMinute += EMPLOYEE_TEMPLATE_BY_ID[e.templateId]?.wagePerMinute ?? 0;
  if (perMinute <= 0) return;
  const due = (perMinute * dt) / 60_000;
  const paid = Math.min(due, state.currencies.coins);
  state.currencies.coins -= paid;
  state.stats.wagesPaid += paid;
  ctx.runtime.secWages += paid;
}

export function wagesPerMinute(state: GameState): number {
  return state.restaurant.employees.reduce((sum, e) => sum + (EMPLOYEE_TEMPLATE_BY_ID[e.templateId]?.wagePerMinute ?? 0), 0);
}

export function tickRestaurant(ctx: SimContext, dt: number): void {
  if (ctx.state.restaurant.helpCooldownMs > 0) ctx.state.restaurant.helpCooldownMs -= dt;
  tickCustomers(ctx, dt);
  tickEmployees(ctx, dt);
  tickWages(ctx, dt);
}

/* ------------------------------------------------------------------ player actions */

/** Manual help: tap an order being cooked in the restaurant view to add progress. */
export function helpCook(ctx: SimContext, orderId: number): boolean {
  const { state } = ctx;
  if (state.restaurant.helpCooldownMs > 0) return false;
  const order = getOrder(state, orderId);
  if (!order || order.state !== 'cooking') return false;
  const chef = getEmployee(state, order.chefId);
  if (!chef || chef.task?.kind !== 'cook' || chef.task.phase !== 'cooking') return false;
  order.progressMs = Math.min(order.cookMs, order.progressMs + BALANCE.restaurant.helpCookMs);
  state.restaurant.helpCooldownMs = BALANCE.restaurant.helpCookCooldownMs;
  return true;
}

export function createEmployee(ctx: SimContext, templateId: string, name?: string, personality?: Employee['personality']): Employee {
  const t = EMPLOYEE_TEMPLATE_BY_ID[templateId];
  const start = center(templateId === 'owner' ? ctx.layout.idleSpots[0] : ctx.layout.door);
  const e: Employee = {
    id: nextId(ctx.state),
    templateId,
    name: name ?? t.name,
    role: t.role,
    personality: personality ?? t.personality,
    level: 1,
    xp: 0,
    pos: start,
    path: [],
    activity: 'idle',
    task: null,
    napMs: 0,
    retryMs: 0,
    tasksDone: 0,
  };
  ctx.state.restaurant.employees.push(e);
  return e;
}

/** Dismiss an employee mid-task safely: their order goes back into the pipeline. */
export function dismissEmployee(ctx: SimContext, employeeId: number): boolean {
  const { state } = ctx;
  const e = getEmployee(state, employeeId);
  if (!e || e.role === 'owner') return false;
  const order = e.task ? getOrder(state, e.task.orderId) : undefined;
  if (order && e.task) {
    if (e.task.kind === 'cook') {
      releaseStation(ctx, order);
      order.chefId = null;
      // half-cooked food stays half-cooked; carried food lands on the pass
      order.state = e.task.phase === 'toPass' ? 'ready' : 'queued';
    } else {
      order.waiterId = null;
      if (order.state === 'delivering') order.state = 'ready';
    }
  }
  state.restaurant.employees = state.restaurant.employees.filter((x) => x.id !== employeeId);
  return true;
}

/* ------------------------------------------------------------------ consistency */

/** Returns human-readable violations. Empty array = healthy. Used by tests and save repair. */
export function checkInvariants(ctx: SimContext): string[] {
  const { state } = ctx;
  const v: string[] = [];
  const r = state.restaurant;
  const orderIds = new Set<number>();
  for (const o of r.orders) {
    if (orderIds.has(o.id)) v.push(`duplicate order ${o.id}`);
    orderIds.add(o.id);
    const c = getCustomer(state, o.customerId);
    if (!c) v.push(`order ${o.id} has no customer`);
    else if (c.orderId !== o.id) v.push(`order ${o.id} not linked from customer ${c.id}`);
    if (o.state === 'cooking') {
      const chef = getEmployee(state, o.chefId);
      if (!chef || chef.task?.orderId !== o.id) v.push(`cooking order ${o.id} has no chef working on it`);
      if (o.stationId != null && r.stationReservations[o.stationId] !== o.id) v.push(`order ${o.id} station not reserved`);
    }
    if (o.state === 'delivering') {
      const w = getEmployee(state, o.waiterId);
      if (!w || w.task?.orderId !== o.id) v.push(`delivering order ${o.id} has no carrier`);
    }
    if (o.state === 'paid' || o.state === 'cancelled') v.push(`finished order ${o.id} still in list`);
  }
  for (const [stationId, orderId] of Object.entries(r.stationReservations)) {
    const o = getOrder(state, orderId);
    if (!o || o.stationId !== Number(stationId)) v.push(`stale station reservation ${stationId}`);
    if (!stationById(ctx, Number(stationId))) v.push(`reservation for missing station ${stationId}`);
  }
  for (const [seatId, customerId] of Object.entries(r.seatReservations)) {
    const c = getCustomer(state, customerId);
    if (!c || c.seatId !== Number(seatId)) v.push(`stale seat reservation ${seatId}`);
  }
  const taskOrders = new Map<number, number>();
  for (const e of r.employees) {
    if (!e.task) continue;
    const prev = taskOrders.get(e.task.orderId);
    if (prev != null) v.push(`order ${e.task.orderId} claimed by employees ${prev} and ${e.id}`);
    taskOrders.set(e.task.orderId, e.id);
  }
  return v;
}

/**
 * Make a loaded/migrated restaurant consistent again (e.g. a save from an older layout, or a corrupted file).
 * Rebuilds reservations from the authoritative entity data and drops anything that can't be repaired.
 */
export function repairRestaurant(ctx: SimContext): void {
  const { state, layout } = ctx;
  const r = state.restaurant;
  const seatIds = new Set(layout.seats.map((s) => s.id));
  const stationIds = new Set(layout.stations.map((s) => s.id));

  r.orders = r.orders.filter((o) => o.state !== 'paid' && o.state !== 'cancelled' && getCustomer(state, o.customerId)?.orderId === o.id);
  r.seatReservations = {};
  for (const c of r.customers) {
    if (c.orderId != null && !getOrder(state, c.orderId)) c.orderId = null;
    if (c.seatId != null && (!seatIds.has(c.seatId) || r.seatReservations[c.seatId] != null)) {
      c.seatId = null;
      if (c.state !== 'leaving') {
        c.state = 'leaving';
        c.path = findPath(layout, c.pos, layout.door) ?? [];
      }
    }
    if (c.seatId != null) r.seatReservations[c.seatId] = c.id;
    if (['seated', 'ordering', 'waitingForFood', 'eating', 'paying'].includes(c.state) && c.seatId == null) c.state = 'leaving';
    if (c.state === 'waitingForFood' && c.orderId == null) c.state = 'leaving';
  }
  r.stationReservations = {};
  const claimed = new Set<number>();
  for (const e of r.employees) {
    const o = e.task ? getOrder(state, e.task.orderId) : undefined;
    if (!e.task || !o || claimed.has(o.id)) {
      if (e.task) clearEmployeeTask(e);
      continue;
    }
    claimed.add(o.id);
    if (e.task.kind === 'cook') {
      if (!stationIds.has(e.task.stationId) || (e.task.phase !== 'toPass' && o.state !== 'cooking')) {
        clearEmployeeTask(e);
        continue;
      }
      o.chefId = e.id;
      if (e.task.phase !== 'toPass') {
        o.stationId = e.task.stationId;
        r.stationReservations[e.task.stationId] = o.id;
      }
    } else {
      o.waiterId = e.id;
    }
  }
  for (const o of r.orders) {
    if (o.state === 'cooking' && !claimed.has(o.id)) {
      o.state = 'queued';
      o.chefId = null;
      o.stationId = null;
    }
    if (o.state === 'delivering' && !claimed.has(o.id)) {
      o.state = 'ready';
      o.waiterId = null;
    }
    if (o.state === 'ready' && o.waiterId != null && !claimed.has(o.id)) o.waiterId = null;
    if (o.state !== 'cooking' && o.stationId != null) o.stationId = null;
  }
  if (!r.employees.some((e) => e.role === 'owner')) createEmployee(ctx, 'owner');
}
