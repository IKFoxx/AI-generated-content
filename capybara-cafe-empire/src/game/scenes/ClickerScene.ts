import Phaser from 'phaser';
import { PALETTE, shade } from '../art/textures';
import { formatNumber } from '../core/numbers';
import { services, type Viewport } from '../services';

const FONT = '"Fredoka Variable", "Fredoka", system-ui, sans-serif';
const FUR = 0xa8703f;

/**
 * Clicker view. Pure presentation: every coin comes from Simulation.click(), triggered by the
 * accessible DOM "boop" button that the UI lays over the capybara.
 */
export class ClickerScene extends Phaser.Scene {
  private vp: Viewport = { x: 0, y: 0, w: 800, h: 600, visible: true };
  private bg!: Phaser.GameObjects.Graphics;
  private waterFront!: Phaser.GameObjects.Graphics;
  private capy!: Phaser.GameObjects.Container;
  private body!: Phaser.GameObjects.Container;
  private head!: Phaser.GameObjects.Container;
  private eyesOpen!: Phaser.GameObjects.Graphics;
  private eyesClosed!: Phaser.GameObjects.Graphics;
  private eyesHappy!: Phaser.GameObjects.Graphics;
  private whiskers!: Phaser.GameObjects.Graphics;
  private clover!: Phaser.GameObjects.Graphics;
  private cheeks!: Phaser.GameObjects.Graphics;
  private comboText!: Phaser.GameObjects.Text;
  private textPool: Phaser.GameObjects.Text[] = [];
  private coinPool: Phaser.GameObjects.Image[] = [];
  private steamPool: Phaser.GameObjects.Image[] = [];
  private golden: { sprite: Phaser.GameObjects.Image; instanceId: number } | null = null;
  private disposers: Array<() => void> = [];
  private cx = 0;
  private cy = 0;
  private s = 1;
  private nextBlink = 0;
  private blinkUntil = 0;
  private happyUntil = 0;
  private lastBoopAt = 0;
  private autoAccum = 0;
  private autoTimer = 0;
  private steamTimer = 0;
  private zTimer = 0;
  private lastCosmetic = '';

  constructor() {
    super('Clicker');
  }

  create(): void {
    const { sim, ui } = services();
    this.bg = this.add.graphics().setDepth(0);
    this.buildCapybara();
    this.waterFront = this.add.graphics().setDepth(20);
    this.comboText = this.add.text(0, 0, '', { fontFamily: FONT, fontSize: '28px', color: '#4a2e1c', fontStyle: '600' }).setOrigin(0.5).setDepth(40).setAlpha(0);

    this.disposers.push(
      ui.on('viewports', (v) => this.applyViewport(v.clicker)),
      ui.on('boop', (e) => this.onBoop(e.clientX, e.clientY, e.keyboard)),
      sim.bus.on('coins', (e) => {
        if (e.source === 'auto') this.autoAccum += e.amount;
      }),
      sim.bus.on('eventStarted', ({ event }) => {
        if (event.eventId === 'goldenCapybara') this.spawnGolden(event.instanceId, event.endsSimMs - event.startedSimMs);
      }),
      sim.bus.on('goldenCaught', () => this.removeGolden(true)),
      sim.bus.on('eventEnded', ({ event }) => {
        if (this.golden && event.instanceId === this.golden.instanceId) this.removeGolden(false);
      }),
      sim.bus.on('stateReplaced', () => this.removeGolden(false)),
    );
    const vps = services().currentViewports();
    if (vps) this.applyViewport(vps.clicker);
    this.events.once(Phaser.Scenes.Events.CREATE, () => this.syncSleep());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.dispose());
    this.events.once(Phaser.Scenes.Events.DESTROY, () => this.dispose());
    this.lastBoopAt = this.time.now;
    // a golden capybara that is already active (e.g. after load) still shows up
    const active = sim.state.events.active.find((a) => a.eventId === 'goldenCapybara');
    if (active) this.spawnGolden(active.instanceId, Math.max(3000, active.endsSimMs - sim.state.time.simMs));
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

  /* ------------------------------------------------------------------ layout */

  private applyViewport(v: Viewport): void {
    this.vp = v;
    const cam = this.cameras.main;
    cam.setViewport(v.x, v.y, Math.max(1, v.w), Math.max(1, v.h));
    cam.setScroll(0, 0);
    this.syncSleep();
    this.layout();
  }

  private layout(): void {
    const { w, h } = this.vp;
    this.s = Math.max(0.35, Math.min(w / 760, h / 640));
    this.cx = w * 0.5 - 30 * this.s;
    this.cy = h * 0.6;
    this.capy.setPosition(this.cx, this.cy).setScale(this.s);
    this.drawBackground();
    this.drawWaterFront();
    const r = { x: this.vp.x + this.cx - 190 * this.s, y: this.vp.y + this.cy - 210 * this.s, w: 470 * this.s, h: 300 * this.s };
    services().ui.emit('capyRect', r);
  }

  private drawBackground(): void {
    const { w, h } = this.vp;
    const g = this.bg.clear();
    // sky bands (renderer-agnostic soft gradient)
    const bands = [0xd6ecf1, 0xdcefef, 0xe4f1ea, 0xece9d8, 0xf4ecd9];
    const skyH = h * 0.52;
    bands.forEach((c, i) => g.fillStyle(c).fillRect(0, (skyH / bands.length) * i, w, skyH / bands.length + 1));
    // sun
    g.fillStyle(0xfff4cf, 0.9).fillCircle(w * 0.82, h * 0.16, 46 * this.s);
    // distant hills
    g.fillStyle(PALETTE.sageLight);
    for (let i = 0; i < 6; i++) g.fillEllipse(w * (i / 5), skyH + 10, w * 0.5, h * 0.28);
    g.fillStyle(PALETTE.sage);
    for (let i = 0; i < 5; i++) g.fillEllipse(w * (i / 4) + 60, skyH + 40, w * 0.45, h * 0.22);
    // riverbank
    g.fillStyle(0xd9c79a).fillRect(0, skyH + 30, w, h - skyH - 30);
    g.fillStyle(PALETTE.water).fillRect(0, skyH + 52, w, 26 * this.s + 10);
    g.fillStyle(0xbfe0e4, 0.8).fillRect(0, skyH + 58, w, 3);
    // willow on the left
    const wx = w * 0.1;
    g.fillStyle(PALETTE.woodDark).fillRoundedRect(wx - 10 * this.s, skyH - 120 * this.s, 22 * this.s, 190 * this.s, 6);
    g.fillStyle(PALETTE.sageDark, 0.95);
    for (let i = -3; i <= 3; i++) g.fillEllipse(wx + i * 26 * this.s, skyH - 110 * this.s + Math.abs(i) * 18 * this.s, 70 * this.s, 160 * this.s);
    // reeds on the right
    g.fillStyle(PALETTE.sageDark);
    for (let i = 0; i < 9; i++) {
      const x = w * 0.86 + i * 9 * this.s;
      g.fillRoundedRect(x, h * 0.62 - (i % 3) * 20 * this.s, 4 * this.s, 120 * this.s, 2);
      if (i % 2 === 0) g.fillStyle(PALETTE.woodDark).fillRoundedRect(x - 2 * this.s, h * 0.6 - (i % 3) * 20 * this.s, 8 * this.s, 26 * this.s, 4).fillStyle(PALETTE.sageDark);
    }
    // hot-spring pool with stones (behind the capybara)
    g.fillStyle(0x7fb9c3).fillEllipse(this.cx + 40 * this.s, this.cy + 10 * this.s, 620 * this.s, 190 * this.s);
    g.fillStyle(0x9fd0d8).fillEllipse(this.cx + 40 * this.s, this.cy + 4 * this.s, 580 * this.s, 160 * this.s);
  }

  private drawWaterFront(): void {
    const g = this.waterFront.clear();
    const s = this.s;
    const x = this.cx + 40 * s;
    const y = this.cy + 10 * s;
    // front water covering the capybara's legs
    g.fillStyle(0x9fd0d8, 0.88).fillEllipse(x, y + 24 * s, 600 * s, 120 * s);
    g.fillStyle(0xc9eaee, 0.7).fillEllipse(x - 60 * s, y + 6 * s, 220 * s, 14 * s).fillEllipse(x + 160 * s, y + 18 * s, 120 * s, 10 * s);
    // stone rim
    const stones = 16;
    for (let i = 0; i < stones; i++) {
      const a = Math.PI * (i / (stones - 1));
      const sx = x + Math.cos(a) * 310 * s;
      const sy = y + Math.sin(a) * 92 * s + 20 * s;
      g.fillStyle(i % 2 ? 0xb9ad98 : 0xa89c86).fillEllipse(sx, sy, (46 + (i % 3) * 8) * s, 30 * s);
    }
  }

  /* ------------------------------------------------------------------ the capybara */

  private buildCapybara(): void {
    const g = (depth = 0) => this.add.graphics().setDepth(depth);
    const dark = shade(FUR, 0.72);
    const light = shade(FUR, 1.15);

    const body = g();
    body.fillStyle(FUR).fillEllipse(-20, 0, 360, 220);
    body.fillStyle(light, 0.55).fillEllipse(-30, 40, 250, 90);
    body.fillStyle(dark, 0.35).fillEllipse(-60, -70, 200, 60);
    this.body = this.add.container(0, 0, [body]);

    const head = g();
    head.fillStyle(FUR).fillRoundedRect(60, -200, 180, 170, 70);
    head.fillStyle(dark).fillRoundedRect(150, -150, 112, 110, 44);
    head.fillStyle(shade(dark, 0.9)).fillCircle(84, -192, 22); // ear
    head.fillStyle(shade(dark, 0.6)).fillCircle(84, -190, 10);
    head.fillStyle(PALETTE.bark).fillEllipse(244, -126, 12, 18).fillEllipse(222, -124, 10, 16); // nostrils
    head.lineStyle(5, PALETTE.bark, 0.8).beginPath().arc(220, -78, 18, 0.25, Math.PI - 0.6).strokePath(); // little smile
    // yuzu (the owner's trademark) on top of the head
    head.fillStyle(PALETTE.yuzu).fillCircle(140, -222, 32);
    head.fillStyle(0xf7c27e).fillCircle(130, -232, 10);
    head.fillStyle(PALETTE.sageDark).fillEllipse(156, -254, 26, 12);

    this.cheeks = g();
    this.cheeks.fillStyle(PALETTE.blossom, 0.8).fillEllipse(150, -92, 34, 20);

    this.eyesOpen = g();
    this.eyesOpen.fillStyle(PALETTE.bark).fillEllipse(140, -140, 20, 24);
    this.eyesOpen.fillStyle(0xffffff).fillCircle(144, -146, 5);
    this.eyesClosed = g();
    this.eyesClosed.lineStyle(6, PALETTE.bark).beginPath().arc(140, -144, 12, 0.2, Math.PI - 0.2).strokePath();
    this.eyesHappy = g();
    this.eyesHappy.lineStyle(6, PALETTE.bark).beginPath().arc(140, -132, 13, Math.PI + 0.3, -0.3).strokePath();

    this.whiskers = g();
    this.clover = g();
    this.clover.fillStyle(0x6fae5a).fillCircle(64, -214, 11).fillCircle(80, -222, 11).fillCircle(72, -236, 11).fillCircle(56, -228, 11);
    this.clover.fillStyle(PALETTE.sageDark).fillRect(66, -214, 3, 22);

    this.head = this.add.container(0, 0, [head, this.cheeks, this.eyesOpen, this.eyesClosed, this.eyesHappy, this.whiskers, this.clover]);
    this.eyesClosed.setVisible(false);
    this.eyesHappy.setVisible(false);
    this.capy = this.add.container(0, 0, [this.body, this.head]).setDepth(10);
    this.updateCosmetics(true);
  }

  /** Upgrades visibly change the capybara: golden whiskers, a lucky clover. */
  private updateCosmetics(force = false): void {
    const lv = services().sim.state.upgrades.click;
    const key = `${lv['golden-whiskers'] ?? 0}|${lv['lucky-capybara'] ?? 0}`;
    if (!force && key === this.lastCosmetic) return;
    this.lastCosmetic = key;
    const golden = (lv['golden-whiskers'] ?? 0) > 0;
    this.whiskers.clear().lineStyle(golden ? 4 : 3, golden ? 0xe8b923 : 0x5a3a24, golden ? 1 : 0.7);
    for (const [y, dy] of [[-104, -10], [-94, 0], [-84, 10]]) this.whiskers.lineBetween(236, y, 296, y + dy);
    this.clover.setVisible((lv['lucky-capybara'] ?? 0) > 0);
  }

  /* ------------------------------------------------------------------ interaction */

  private onBoop(clientX: number, clientY: number, keyboard: boolean): void {
    const { sim, audio } = services();
    audio.unlock();
    const result = sim.click(Date.now());
    if (!result) return;
    this.lastBoopAt = this.time.now;
    this.happyUntil = this.time.now + 260;
    const reduced = services().reducedMotion();

    // squash & stretch
    this.tweens.killTweensOf(this.body);
    this.body.setScale(1);
    if (!reduced) this.tweens.add({ targets: this.body, scaleX: 1.05, scaleY: 0.93, duration: 60, yoyo: true, ease: 'Quad.easeOut' });

    const canvas = this.game.canvas.getBoundingClientRect();
    let lx = clientX - canvas.left - this.vp.x;
    let ly = clientY - canvas.top - this.vp.y;
    if (keyboard || !Number.isFinite(lx)) {
      lx = this.cx + 140 * this.s;
      ly = this.cy - 200 * this.s;
    }
    this.floatText(lx, ly - 10, `+${formatNumber(result.coins)}`, result.crit ? '#d9823a' : '#4a2e1c', result.crit ? 40 : 28, result.crit ? 'Critical!' : undefined);
    this.burstCoins(lx, ly, result.crit ? 10 : reduced ? 0 : 3);
    audio.play(result.crit ? 'crit' : 'click', 1 + Math.min(0.5, result.combo * 0.01));
    if (result.combo >= 5) {
      this.comboText.setText(`${result.combo}× combo`).setPosition(this.cx + 150 * this.s, this.cy - 300 * this.s).setAlpha(1).setScale(1 + Math.min(0.4, result.combo / 100));
    }
  }

  private floatText(x: number, y: number, text: string, color: string, size: number, sub?: string): void {
    let t = this.textPool.pop();
    if (!t) t = this.add.text(0, 0, '', { fontFamily: FONT, fontStyle: '700', stroke: '#fbf3e2', strokeThickness: 6 }).setOrigin(0.5).setDepth(50);
    t.setText(sub ? `${text}\n${sub}` : text).setColor(color).setFontSize(size).setAlign('center').setPosition(x, y).setAlpha(1).setScale(1).setVisible(true).setActive(true);
    const reduced = services().reducedMotion();
    this.tweens.add({
      targets: t,
      y: y - (reduced ? 30 : 90),
      alpha: 0,
      duration: reduced ? 600 : 900,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        t!.setVisible(false).setActive(false);
        if (this.textPool.length < 40) this.textPool.push(t!);
        else t!.destroy();
      },
    });
  }

  private burstCoins(x: number, y: number, n: number): void {
    for (let i = 0; i < n; i++) {
      let c = this.coinPool.pop();
      if (!c) c = this.add.image(0, 0, 'coin').setDepth(45);
      c.setPosition(x, y).setAlpha(1).setVisible(true).setScale(0.9 + Math.random() * 0.5);
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const dist = 50 + Math.random() * 70;
      this.tweens.add({
        targets: c,
        x: x + Math.cos(ang) * dist,
        y: y + Math.sin(ang) * dist + 60,
        alpha: 0,
        angle: (Math.random() - 0.5) * 360,
        duration: 650 + Math.random() * 250,
        ease: 'Quad.easeOut',
        onComplete: () => {
          c!.setVisible(false);
          if (this.coinPool.length < 60) this.coinPool.push(c!);
          else c!.destroy();
        },
      });
    }
  }

  /* ------------------------------------------------------------------ golden capybara event */

  private spawnGolden(instanceId: number, durationMs: number): void {
    this.removeGolden(false);
    const { w, h } = this.vp;
    const sprite = this.add.image(-60, h * 0.22, 'golden-capy').setDepth(60).setScale(Math.max(0.8, this.s * 1.3)).setInteractive({ useHandCursor: true });
    sprite.on('pointerdown', () => {
      services().audio.unlock();
      services().sim.claimGolden(instanceId);
    });
    this.golden = { sprite, instanceId };
    this.tweens.add({ targets: sprite, x: w + 60, duration: durationMs, ease: 'Linear' });
    if (!services().reducedMotion()) this.tweens.add({ targets: sprite, y: h * 0.22 - 24, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }

  private removeGolden(caught: boolean): void {
    if (!this.golden) return;
    const { sprite } = this.golden;
    this.golden = null;
    if (caught) {
      services().audio.play('golden');
      this.burstCoins(sprite.x, sprite.y, 14);
    }
    this.tweens.killTweensOf(sprite);
    sprite.destroy();
  }

  /* ------------------------------------------------------------------ idle life */

  override update(time: number, delta: number): void {
    const reduced = services().reducedMotion();
    const asleep = time - this.lastBoopAt > 45_000;
    this.updateCosmetics();

    // breathing
    if (!reduced) {
      const b = Math.sin(time / (asleep ? 900 : 520));
      if (!this.tweens.isTweening(this.body)) this.body.setScale(1 + b * 0.008, 1 + b * 0.018);
      this.head.setY(b * 3);
    }
    // blinking / sleeping / happy
    if (time > this.nextBlink) {
      this.blinkUntil = time + 140;
      this.nextBlink = time + 2500 + Math.random() * 3000;
    }
    const happy = time < this.happyUntil;
    this.eyesHappy.setVisible(happy);
    this.eyesClosed.setVisible(!happy && (asleep || time < this.blinkUntil));
    this.eyesOpen.setVisible(!happy && !asleep && time >= this.blinkUntil);
    this.cheeks.setAlpha(happy ? 1 : 0.55);

    // combo label fades
    if (this.comboText.alpha > 0) this.comboText.setAlpha(Math.max(0, this.comboText.alpha - delta / 1200));

    // auto-click income bubbles once per second
    this.autoTimer += delta;
    if (this.autoTimer > 1000) {
      this.autoTimer = 0;
      if (this.autoAccum > 0) {
        this.floatText(this.cx - 120 * this.s, this.cy - 120 * this.s, `+${formatNumber(this.autoAccum)}`, '#5e7b52', 20);
        if (!reduced) this.tweens.add({ targets: this.head, angle: 3, duration: 90, yoyo: true });
      }
      this.autoAccum = 0;
    }

    // hot-spring steam
    this.steamTimer += delta;
    if (!reduced && this.steamTimer > 380) {
      this.steamTimer = 0;
      let p = this.steamPool.pop();
      if (!p) p = this.add.image(0, 0, 'steam').setDepth(25);
      const x = this.cx + (Math.random() * 520 - 220) * this.s;
      p.setPosition(x, this.cy + 10 * this.s).setAlpha(0.45).setScale(1 + Math.random() * this.s * 2).setVisible(true);
      this.tweens.add({ targets: p, y: p.y - 140 * this.s, alpha: 0, scale: p.scale * 1.8, duration: 2600, onComplete: () => this.steamPool.push(p!.setVisible(false)) });
    }
    // sleepy z's
    this.zTimer += delta;
    if (asleep && this.zTimer > 1400) {
      this.zTimer = 0;
      this.floatText(this.cx + 220 * this.s, this.cy - 230 * this.s, 'z', '#8a5a33', 26);
    }
  }
}
