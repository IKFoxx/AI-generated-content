import Phaser from 'phaser';
import { PALETTE, TH, TW, staffAccessory } from '../art/textures';
import { formatNumber } from '../core/numbers';
import type { Vec } from '../core/state';
import { variantParts } from '../data/content';
import { EMPLOYEE_TEMPLATE_BY_ID } from '../data/employees';
import { RECIPE_BY_ID } from '../data/recipes';
import { GRID_H, GRID_W, type Layout } from '../systems/layout';
import { getOrder } from '../systems/restaurant';
import { services, type Viewport } from '../services';

const FONT = '"Fredoka Variable", "Fredoka", system-ui, sans-serif';
const WALL = 46; // extra wall height drawn above row 0
const ROOM_W = GRID_W * TW;
const ROOM_H = GRID_H * TH + WALL;

const sx = (x: number) => x * TW;
const sy = (y: number) => y * TH + WALL;

/** A pooled character view: figure (body + outfit + tray) and indicators. */
interface CharView {
  root: Phaser.GameObjects.Container;
  figure: Phaser.GameObjects.Container;
  body: Phaser.GameObjects.Image;
  accessory: Phaser.GameObjects.Image;
  tray: Phaser.GameObjects.Container;
  trayDish: Phaser.GameObjects.Image;
  bubble: Phaser.GameObjects.Container;
  bubbleIcon: Phaser.GameObjects.Image;
  mood: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  zzz: Phaser.GameObjects.Text;
  dish: Phaser.GameObjects.Image;
  lastX: number;
  lastY: number;
  facing: 1 | -1;
  phase: number;
}

/**
 * Restaurant view. Reads the simulation every frame and moves pooled sprites toward the simulated
 * positions. It never changes economy state except through explicit player actions (help-cook taps).
 */
export class RestaurantScene extends Phaser.Scene {
  private vp: Viewport = { x: 0, y: 0, w: 800, h: 600, visible: false };
  private room!: Phaser.GameObjects.Container;
  private fairyLights: Phaser.GameObjects.Arc[] = [];
  private signature = '';
  private customers = new Map<number, CharView>();
  private staff = new Map<number, CharView>();
  private pool: CharView[] = [];
  private stationBars = new Map<number, { bar: Phaser.GameObjects.Graphics; zone: Phaser.GameObjects.Zone; steamT: number }>();
  private passPlates: Phaser.GameObjects.Image[] = [];
  private textPool: Phaser.GameObjects.Text[] = [];
  private steamPool: Phaser.GameObjects.Image[] = [];
  private disposers: Array<() => void> = [];

  constructor() {
    super('Restaurant');
  }

  create(): void {
    const { sim, ui, audio } = services();
    this.room = this.add.container(0, 0).setDepth(0);
    this.rebuildRoom(sim.layout);
    this.disposers.push(
      ui.on('viewports', (v) => this.applyViewport(v.restaurant)),
      sim.bus.on('layoutChanged', () => this.rebuildRoom(services().sim.layout)),
      sim.bus.on('stateReplaced', () => this.clearCharacters()),
      sim.bus.on('orderPaid', (e) => {
        const seat = sim.layout.seats.find((s) => s.id === e.seatId);
        if (!seat || !this.vp.visible) return;
        const x = sx(seat.tile.x + 0.5);
        const y = sy(seat.tile.y) - 30;
        this.floatText(x, y, `+${formatNumber(e.amount + e.tip)}`, '#4a2e1c', 20);
        if (e.tip > 0) this.floatText(x, y - 22, `tip ${formatNumber(e.tip)}`, '#5e7b52', 14);
        audio.play('coin');
      }),
      sim.bus.on('customerWalkout', (e) => {
        const view = this.customers.get(e.customerId);
        if (view && this.vp.visible) this.floatText(view.root.x, view.root.y - 70, 'walked out', '#c0392b', 14);
      }),
      sim.bus.on('orderReady', () => audio.play('serve')),
    );
    this.input.keyboard?.on('keydown-H', () => this.helpOldest());
    const vps = services().currentViewports();
    if (vps) this.applyViewport(vps.restaurant);
    this.events.once(Phaser.Scenes.Events.CREATE, () => this.syncSleep());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.dispose());
    this.events.once(Phaser.Scenes.Events.DESTROY, () => this.dispose());
  }

  /** Sleep while hidden (no update/render cost); only legal once the scene is running. */
  private syncSleep(): void {
    const status = this.sys.settings.status;
    if (this.vp.visible && status === Phaser.Scenes.SLEEPING) this.sys.wake();
    else if (!this.vp.visible && status === Phaser.Scenes.RUNNING) this.sys.sleep();
  }

  private dispose(): void {
    this.disposers.forEach((d) => d());
    this.disposers = [];
  }

  private applyViewport(v: Viewport): void {
    this.vp = v;
    const cam = this.cameras.main;
    cam.setViewport(v.x, v.y, Math.max(1, v.w), Math.max(1, v.h));
    const zoom = Math.min(v.w / (ROOM_W + 24), v.h / (ROOM_H + 24));
    cam.setZoom(Math.max(0.2, zoom));
    cam.centerOn(ROOM_W / 2, ROOM_H / 2);
    this.syncSleep();
  }

  /* ------------------------------------------------------------------ static room */

  private rebuildRoom(layout: Layout): void {
    if (layout.signature === this.signature) return;
    this.signature = layout.signature;
    this.room.removeAll(true);
    this.fairyLights = [];
    this.stationBars.forEach((s) => {
      s.bar.destroy();
      s.zone.destroy();
    });
    this.stationBars.clear();

    const g = this.add.graphics();
    this.room.add(g);
    // back wall with windows onto the river
    g.fillStyle(PALETTE.cream).fillRect(0, 0, ROOM_W, sy(2));
    g.fillStyle(PALETTE.sage).fillRect(0, sy(2) - 26, ROOM_W, 26);
    g.fillStyle(PALETTE.sageDark).fillRect(0, sy(2) - 28, ROOM_W, 3);
    for (const wx of [1.4, 12.2]) {
      const x = sx(wx);
      g.fillStyle(PALETTE.woodDark).fillRoundedRect(x - 4, 10, TW * 2.4 + 8, 62, 8);
      g.fillStyle(PALETTE.sky).fillRoundedRect(x, 14, TW * 2.4, 54, 6);
      g.fillStyle(PALETTE.water).fillRect(x, 48, TW * 2.4, 20);
      g.fillStyle(PALETTE.sage).fillEllipse(x + 30, 48, 60, 18);
      g.lineStyle(3, PALETTE.woodDark).lineBetween(x + TW * 1.2, 14, x + TW * 1.2, 68);
    }
    // sign
    const sign = this.add.text(sx(8), 30, 'Riverside Café', { fontFamily: FONT, fontSize: '22px', color: '#4a2e1c', fontStyle: '600' }).setOrigin(0.5);
    g.fillStyle(PALETTE.butter).fillRoundedRect(sx(8) - 92, 14, 184, 34, 10);
    this.room.add(sign);

    // floors
    for (let y = 2; y < GRID_H - 1; y++)
      for (let x = 1; x < GRID_W - 1; x++) {
        const key = y <= 3 ? 'floor-kitchen' : 'floor-wood';
        this.room.add(this.add.image(sx(x), sy(y), key).setOrigin(0, 0));
      }
    // side + front walls
    g.fillStyle(PALETTE.creamDark).fillRect(0, sy(2), TW, sy(GRID_H) - sy(2)).fillRect(ROOM_W - TW, sy(2), TW, sy(GRID_H) - sy(2));
    const front = this.add.graphics().setDepth(sy(GRID_H) + 10);
    front.fillStyle(PALETTE.woodDark).fillRect(0, sy(GRID_H - 1) + 14, ROOM_W, TH - 14);
    front.fillStyle(PALETTE.wood).fillRect(0, sy(GRID_H - 1) + 10, ROOM_W, 8);
    front.fillStyle(PALETTE.woodLight).fillRect(sx(layout.door.x), sy(GRID_H - 1) + 10, TW, TH);
    this.room.add(front);
    this.room.add(this.add.image(sx(layout.door.x), sy(layout.door.y - 1) + 6, 'doormat').setOrigin(0, 0).setDepth(1));

    // counter row with the pass
    for (let x = 1; x <= 12; x++) {
      const isPass = x === layout.passTile.x;
      this.room.add(this.add.image(sx(x), sy(4) + TH, isPass ? 'pass' : 'counter').setOrigin(0, 1).setDepth(sy(4) + TH));
    }
    // stations
    for (const st of layout.stations) {
      const img = this.add.image(sx(st.tile.x), sy(st.tile.y) + TH, st.type === 'oven' ? 'oven' : 'drinks').setOrigin(0, 1).setDepth(sy(st.tile.y) + TH);
      this.room.add(img);
      const bar = this.add.graphics().setDepth(5000);
      const zone = this.add.zone(sx(st.tile.x), sy(st.tile.y) - 30, TW, TH * 2).setOrigin(0, 0).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', () => this.helpAt(st.id));
      this.stationBars.set(st.id, { bar, zone, steamT: 0 });
    }
    // empty slots hint where new stations will go
    const cushions = (services().sim.state.upgrades.restaurant['cozy-cushions'] ?? 0) > 0;
    for (const t of layout.tables) {
      this.room.add(this.add.image(sx(t.tile.x), sy(t.tile.y) + TH, 'table').setOrigin(0, 1).setDepth(sy(t.tile.y) + TH - 2));
    }
    for (const seat of layout.seats) {
      const chair = this.add.image(sx(seat.tile.x), sy(seat.tile.y) + 6, 'chair').setOrigin(0, 0).setDepth(sy(seat.tile.y) + 8).setFlipX(seat.facing < 0);
      this.room.add(chair);
      if (cushions) this.room.add(this.add.image(sx(seat.tile.x), sy(seat.tile.y) + 6, 'cushion').setOrigin(0, 0).setDepth(sy(seat.tile.y) + 9));
    }
    for (const d of layout.decor) {
      this.room.add(this.add.image(sx(d.tile.x), sy(d.tile.y) + TH, 'plant').setOrigin(0, 1).setDepth(sy(d.tile.y) + TH));
    }
    // fairy lights along the wall
    const lights = services().sim.state.upgrades.restaurant['fairy-lights'] ?? 0;
    if (lights > 0) {
      const colors = [PALETTE.yuzu, PALETTE.blossom, PALETTE.butter, PALETTE.sky];
      for (let i = 0; i < 26; i++) {
        const x = 20 + i * ((ROOM_W - 40) / 25);
        const y = 8 + Math.sin(i * 0.9) * 5 + (i % 2) * 4;
        const dot = this.add.circle(x, y, 4 + lights, colors[i % colors.length]).setDepth(2);
        this.fairyLights.push(dot);
        this.room.add(dot);
      }
    }
    this.passPlates.forEach((p) => p.destroy());
    this.passPlates = [];
  }

  /* ------------------------------------------------------------------ characters */

  private makeView(): CharView {
    const pooled = this.pool.pop();
    if (pooled) {
      pooled.root.setVisible(true).setActive(true);
      return pooled;
    }
    const body = this.add.image(0, 0, 'capy-0').setOrigin(0.5, 0.95);
    const accessory = this.add.image(0, 0, 'acc-beret').setOrigin(0.5, 0.95);
    const trayImg = this.add.image(12, -40, 'tray');
    const trayDish = this.add.image(12, -50, 'icon-lemonade').setScale(0.8);
    const tray = this.add.container(0, 0, [trayImg, trayDish]);
    const figure = this.add.container(0, 0, [body, accessory, tray]);
    const bubbleImg = this.add.image(0, 0, 'bubble').setOrigin(0.5, 1);
    const bubbleIcon = this.add.image(0, -22, 'icon-lemonade').setScale(0.75);
    const bubble = this.add.container(0, -50, [bubbleImg, bubbleIcon]);
    const mood = this.add.image(20, -56, 'mood-happy');
    const label = this.add.text(0, 6, '', { fontFamily: FONT, fontSize: '11px', color: '#4a2e1c', backgroundColor: '#fbf3e2', padding: { x: 4, y: 1 } }).setOrigin(0.5, 0);
    const zzz = this.add.text(18, -62, 'z z', { fontFamily: FONT, fontSize: '14px', color: '#5e7b52', fontStyle: '700' }).setOrigin(0.5);
    const dish = this.add.image(0, 0, 'icon-lemonade').setScale(0.7).setVisible(false);
    const root = this.add.container(0, 0, [figure, bubble, mood, label, zzz]);
    return { root, figure, body, accessory, tray, trayDish, bubble, bubbleIcon, mood, label, zzz, dish, lastX: 0, lastY: 0, facing: 1, phase: Math.random() * 10 };
  }

  private release(view: CharView): void {
    view.root.setVisible(false).setActive(false);
    view.dish.setVisible(false);
    this.pool.push(view);
  }

  private clearCharacters(): void {
    this.customers.forEach((v) => this.release(v));
    this.staff.forEach((v) => this.release(v));
    this.customers.clear();
    this.staff.clear();
  }

  private placeView(view: CharView, pos: Vec, dt: number, snap: boolean): { moving: boolean } {
    const tx = pos.x * TW;
    const ty = pos.y * TH + WALL + TH * 0.35;
    if (snap || Math.hypot(view.root.x - tx, view.root.y - ty) > TW * 3) view.root.setPosition(tx, ty);
    else {
      const k = Math.min(1, dt * 0.014);
      view.root.setPosition(view.root.x + (tx - view.root.x) * k, view.root.y + (ty - view.root.y) * k);
    }
    const dx = view.root.x - view.lastX;
    const dy = view.root.y - view.lastY;
    const moving = Math.hypot(dx, dy) > 0.15;
    if (Math.abs(dx) > 0.2) view.facing = dx > 0 ? 1 : -1;
    view.lastX = view.root.x;
    view.lastY = view.root.y;
    view.root.setDepth(view.root.y + 4);
    return { moving };
  }

  private syncCustomers(dt: number, time: number): void {
    const { sim } = services();
    const seen = new Set<number>();
    const reduced = services().reducedMotion();
    for (const c of sim.state.restaurant.customers) {
      seen.add(c.id);
      let v = this.customers.get(c.id);
      const fresh = !v;
      if (!v) {
        v = this.makeView();
        const parts = variantParts(c.variant);
        v.body.setTexture(`capy-${parts.furIndex}`);
        v.accessory.setVisible(parts.accessory !== 'none');
        if (parts.accessory !== 'none') v.accessory.setTexture(`acc-${parts.accessory}`);
        v.label.setVisible(false);
        v.tray.setVisible(false);
        this.customers.set(c.id, v);
      }
      const seated = ['seated', 'ordering', 'waitingForFood', 'eating', 'paying'].includes(c.state);
      const seat = seated ? sim.layout.seats.find((s) => s.id === c.seatId) : undefined;
      const { moving } = this.placeView(v, seat ? { x: seat.tile.x + 0.5, y: seat.tile.y + 0.5 } : c.pos, dt, fresh);
      if (seat) v.facing = seat.facing;
      this.animateFigure(v, moving, time, reduced, seated ? 'sit' : 'stand', c.state === 'eating');

      // indicators: order bubble while waiting for food, mood icon while waiting, dish while eating
      const order = getOrder(sim.state, c.orderId);
      const recipe = order ? RECIPE_BY_ID[order.recipeId] : undefined;
      v.bubble.setVisible((c.state === 'waitingForFood' || c.state === 'ordering') && !!recipe);
      if (recipe) v.bubbleIcon.setTexture(recipe.asset);
      const waiting = c.state === 'waitingForTable' || c.state === 'entering' || c.state === 'waitingForFood';
      const showMood = waiting ? c.mood !== 'happy' || c.state === 'waitingForTable' : c.state === 'eating' || c.state === 'paying' || c.walkedOut;
      v.mood.setVisible(showMood).setTexture(`mood-${c.walkedOut ? 'unhappy' : c.mood}`);
      v.zzz.setVisible(false);
      if (c.state === 'eating' && recipe && seat) {
        const table = sim.layout.tables.find((t) => t.id === seat.tableId)!;
        v.dish.setTexture(recipe.asset).setVisible(true).setPosition(sx(table.tile.x + 0.5) - seat.facing * 10, sy(table.tile.y) + 12).setDepth(sy(table.tile.y) + TH + 1);
      } else v.dish.setVisible(false);
    }
    for (const [id, v] of this.customers) {
      if (!seen.has(id)) {
        this.release(v);
        this.customers.delete(id);
      }
    }
  }

  private syncStaff(dt: number, time: number): void {
    const { sim } = services();
    const seen = new Set<number>();
    const reduced = services().reducedMotion();
    for (const e of sim.state.restaurant.employees) {
      seen.add(e.id);
      let v = this.staff.get(e.id);
      const fresh = !v;
      if (!v) {
        v = this.makeView();
        const t = EMPLOYEE_TEMPLATE_BY_ID[e.templateId];
        v.body.setTexture(e.role === 'owner' ? 'capy-owner' : 'capy-staff');
        const acc = staffAccessory(t?.look ?? 'chef');
        v.accessory.setVisible(!!acc);
        if (acc) v.accessory.setTexture(acc);
        v.bubble.setVisible(false);
        v.mood.setVisible(false);
        v.label.setVisible(true);
        this.staff.set(e.id, v);
      }
      v.label.setText(e.role === 'owner' ? 'You' : `${e.name} · Lv ${e.level}`);
      const { moving } = this.placeView(v, e.pos, dt, fresh);
      if (e.activity === 'cooking') v.facing = 1;
      this.animateFigure(v, moving, time, reduced, 'stand', e.activity === 'cooking');
      const order = e.task ? getOrder(sim.state, e.task.orderId) : undefined;
      const carrying = e.activity === 'carrying' && order;
      v.tray.setVisible(!!carrying);
      if (carrying) v.trayDish.setTexture(RECIPE_BY_ID[order!.recipeId]?.asset ?? 'icon-lemonade');
      v.zzz.setVisible(e.activity === 'napping');
      if (e.activity === 'napping') {
        v.zzz.setY(-62 + Math.sin(time / 300) * 3);
        v.figure.setAngle(reduced ? 0 : -6);
      }
    }
    for (const [id, v] of this.staff) {
      if (!seen.has(id)) {
        this.release(v);
        this.staff.delete(id);
      }
    }
  }

  private animateFigure(v: CharView, moving: boolean, time: number, reduced: boolean, pose: 'sit' | 'stand', busy: boolean): void {
    v.figure.setScale(v.facing, pose === 'sit' ? 0.92 : 1);
    v.figure.setAngle(0);
    let bob = 0;
    if (!reduced) {
      if (moving) bob = -Math.abs(Math.sin(time / 70 + v.phase)) * 4;
      else if (busy) bob = Math.sin(time / 110 + v.phase) * 1.5;
      else bob = Math.sin(time / 600 + v.phase) * 0.8; // breathing
    }
    v.figure.setY(bob + (pose === 'sit' ? -4 : 0));
  }

  /* ------------------------------------------------------------------ stations, pass, feedback */

  private syncStations(dt: number): void {
    const { sim } = services();
    const reduced = services().reducedMotion();
    for (const st of sim.layout.stations) {
      const ui = this.stationBars.get(st.id);
      if (!ui) continue;
      const orderId = sim.state.restaurant.stationReservations[st.id];
      const order = getOrder(sim.state, orderId ?? null);
      ui.bar.clear();
      if (order && order.state === 'cooking') {
        const f = Math.min(1, order.progressMs / order.cookMs);
        const x = sx(st.tile.x) + 4;
        const y = sy(st.tile.y) - 22;
        ui.bar.fillStyle(0xffffff, 0.9).fillRoundedRect(x - 2, y - 2, TW - 4, 10, 5);
        ui.bar.fillStyle(PALETTE.sageDark).fillRoundedRect(x, y, Math.max(6, (TW - 8) * f), 6, 3);
        ui.steamT += dt;
        if (!reduced && f > 0 && ui.steamT > 260) {
          ui.steamT = 0;
          let p = this.steamPool.pop();
          if (!p) p = this.add.image(0, 0, 'steam').setDepth(4000);
          p.setPosition(sx(st.tile.x) + TW / 2 + (Math.random() - 0.5) * 16, sy(st.tile.y) - 4).setAlpha(0.6).setScale(0.6).setVisible(true);
          this.tweens.add({ targets: p, y: p.y - 34, alpha: 0, scale: 1.2, duration: 900, onComplete: () => this.steamPool.push(p!.setVisible(false)) });
        }
      }
    }
    // ready plates on the pass
    const ready = sim.state.restaurant.orders.filter((o) => o.state === 'ready');
    while (this.passPlates.length < Math.min(4, ready.length)) this.passPlates.push(this.add.image(0, 0, 'icon-lemonade').setScale(0.7));
    this.passPlates.forEach((img, i) => {
      const o = ready[i];
      img.setVisible(!!o);
      if (o) img.setTexture(RECIPE_BY_ID[o.recipeId]?.asset ?? 'icon-lemonade').setPosition(sx(sim.layout.passTile.x) + 10 + i * 9, sy(4) + 16 - (i % 2) * 4).setDepth(sy(4) + TH + 2);
    });
    // twinkle
    if (!reduced) this.fairyLights.forEach((l, i) => l.setAlpha(0.65 + 0.35 * Math.sin(this.time.now / 400 + i)));
  }

  private helpAt(stationId: number): void {
    const { sim, audio } = services();
    audio.unlock();
    const orderId = sim.state.restaurant.stationReservations[stationId];
    if (orderId != null && sim.helpCook(orderId)) {
      audio.play('cook');
      const st = sim.layout.stations.find((s) => s.id === stationId);
      if (st) this.floatText(sx(st.tile.x) + TW / 2, sy(st.tile.y) - 30, 'chop!', '#5e7b52', 14);
    }
  }

  /** Keyboard shortcut H: help the oldest dish being cooked. */
  helpOldest(): void {
    const { sim } = services();
    const cooking = sim.state.restaurant.orders.filter((o) => o.state === 'cooking' && o.stationId != null).sort((a, b) => a.id - b.id)[0];
    if (cooking) this.helpAt(cooking.stationId!);
  }

  private floatText(x: number, y: number, text: string, color: string, size: number): void {
    let t = this.textPool.pop();
    if (!t) t = this.add.text(0, 0, '', { fontFamily: FONT, fontStyle: '700', stroke: '#fbf3e2', strokeThickness: 4 }).setOrigin(0.5);
    t.setText(text).setColor(color).setFontSize(size).setPosition(x, y).setAlpha(1).setVisible(true).setDepth(6000);
    this.tweens.add({ targets: t, y: y - 40, alpha: 0, duration: 1100, ease: 'Cubic.easeOut', onComplete: () => this.textPool.push(t!.setVisible(false)) });
  }

  override update(time: number, delta: number): void {
    this.syncCustomers(delta, time);
    this.syncStaff(delta, time);
    this.syncStations(delta);
  }

  /** debug/QA helper: customers currently rendered */
  renderedCounts(): { customers: number; staff: number } {
    return { customers: this.customers.size, staff: this.staff.size };
  }
}
