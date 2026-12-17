import type { EventBus } from '../game/core/bus';
import type { OfflineSummary } from '../game/core/context';
import { formatDuration, formatNumber } from '../game/core/numbers';
import type { Simulation } from '../game/core/simulation';
import { reputationForNextStar, reputationStars, type GameState, type View } from '../game/core/state';
import { BALANCE } from '../game/config/balance';
import type { AudioSystem } from '../game/audio/AudioSystem';
import { coinsPerClick } from '../game/systems/economy';
import { seatCount } from '../game/systems/restaurant';
import { deserialize, serialize, type SaveManager } from '../game/systems/save';
import type { UiEvents, Viewport } from '../game/services';
import { h, setAttr, setText } from './dom';
import { buildPanel, totalIncomePerSec, type AppApi, type Panel, type Tab } from './panels';

const WIDE = 1100;

interface TutorialStep {
  text: string;
  done: (s: GameState, app: App) => boolean;
  ack?: boolean;
}

const TUTORIAL: TutorialStep[] = [
  { text: 'Boop the capybara a few times to earn coins.', done: (s) => s.stats.totalClicks >= 5 },
  { text: 'Buy Better Paws on the menu card. Every boop gets stronger.', done: (s) => (s.upgrades.click['better-paws'] ?? 0) >= 1 },
  { text: 'Open the Restaurant and watch your first guest order, eat and pay.', done: (s, app) => app.visitedRestaurant && s.stats.ordersPaid >= 1 },
  { text: 'Hire Bram the chef in Staff, so you are not cooking alone.', done: (s) => s.restaurant.employees.some((e) => e.templateId === 'bram') },
  { text: 'Staff keep cooking in every view, even while you boop. Your coins per second are in the top bar.', done: () => false, ack: true },
  { text: 'Unlock Coffee in Recipes to give guests a second choice.', done: (s) => s.recipes.unlocked.includes('coffee') },
  { text: 'Grow the café: buy an Extra Table in the Shop.', done: (s) => (s.upgrades.restaurant['extra-table'] ?? 0) >= 1 },
];

/** DOM interface. Reads simulation state; all game actions go through Simulation methods. */
export class App implements AppApi {
  private tab: Tab = 'upgrades';
  private drawerOpen = false;
  private panel: Panel | null = null;
  private panelKey = '';
  private hud!: Record<string, HTMLElement>;
  private navButtons = new Map<string, HTMLButtonElement>();
  private drawerTitle!: HTMLElement;
  private drawerBody!: HTMLElement;
  private boop!: HTMLButtonElement;
  private boopHint!: HTMLElement;
  private status!: HTMLElement;
  private tutorialEl!: HTMLElement;
  private tutorialText!: HTMLElement;
  private tutorialStep!: HTMLElement;
  private tutorialAck!: HTMLButtonElement;
  private menuFab!: HTMLButtonElement;
  private viewports: UiEvents['viewports'] | null = null;
  visitedRestaurant = false;
  /** set while the save is being deleted so no autosave can bring it back */
  wiping = false;
  private refreshTimer: number | null = null;

  constructor(
    private sim: Simulation,
    private audio: AudioSystem,
    private ui: EventBus<UiEvents>,
    private saves: SaveManager,
  ) {}

  /* ================================================================== mount */

  mount(): void {
    this.buildHud();
    this.buildNav();
    this.buildDrawer();
    this.buildOverlay();
    this.bindSimEvents();
    this.ui.on('capyRect', (r) => this.placeBoop(r));
    window.addEventListener('keydown', (e) => this.onKey(e));
    this.applySettings();
    this.openTab(this.sim.state.ui.view === 'restaurant' ? 'shop' : 'upgrades', false);
    this.refresh();
    this.refreshTimer = window.setInterval(() => this.refresh(), 250);
  }

  private buildHud(): void {
    const stat = (cls: string, icon: string, label: string, extra?: HTMLElement) => {
      const value = h('span', { class: 'stat-value' });
      const el = h('div', { class: `stat ${cls}` }, h('span', { class: 'ico', 'aria-hidden': 'true' }, icon), h('span', { class: 'stat-label' }, label), value, extra);
      return { el, value };
    };
    const rate = h('span', { class: 'rate' });
    const starMeter = h('i');
    const lvlMeter = h('i');
    const coins = stat('coins', '🪙', 'Coins', rate);
    const perClick = stat('', '🐾', 'Per boop');
    const acorns = stat('', '🌰', 'Golden Acorns');
    const stars = stat('', '⭐', 'Reputation', h('span', { class: 'meter', 'aria-hidden': 'true' }, starMeter));
    const level = stat('', '🏡', 'Café level', h('span', { class: 'meter', 'aria-hidden': 'true' }, lvlMeter));
    const split = h('button', { class: 'icon-btn', 'aria-pressed': 'false', title: 'Show both views side by side', onClick: () => { this.sim.state.settings.splitView = !this.sim.state.settings.splitView; this.applySettings(); } }, 'Split view');
    const mute = h('button', { class: 'icon-btn', 'aria-pressed': 'false', onClick: () => { this.sim.state.settings.muted = !this.sim.state.settings.muted; this.audio.unlock(); this.applySettings(); } }, 'Sound on');
    const brand = h(
      'div',
      { class: 'brand' },
      h('span', { class: 'brand-mark', 'aria-hidden': 'true' }),
      h('span', { class: 'brand-text' }, 'Capybara Café Empire'),
    );
    brand.querySelector('.brand-mark')!.innerHTML = "<svg viewBox='0 0 64 64' width='100%' height='100%'><ellipse cx='28' cy='42' rx='24' ry='15' fill='#fbf3e2'/><rect x='34' y='18' width='22' height='24' rx='10' fill='#fbf3e2'/><circle cx='44' cy='15' r='7' fill='#f2a65a'/></svg>";
    document.getElementById('hud')!.append(brand, coins.el, perClick.el, acorns.el, stars.el, level.el, h('div', { class: 'hud-tools' }, split, mute));
    this.hud = { coins: coins.value, rate, perClick: perClick.value, acorns: acorns.value, stars: stars.value, starMeter, level: level.value, lvlMeter, split, mute };
  }

  private buildNav(): void {
    const nav = document.getElementById('nav')!;
    const viewBtn = (view: View, icon: string, label: string) => {
      const b = h('button', { class: 'nav-btn view', 'aria-pressed': 'false', onClick: () => this.setView(view, true) }, h('span', { class: 'ico', 'aria-hidden': 'true' }, icon), label);
      this.navButtons.set(`view:${view}`, b);
      return b;
    };
    const tabBtn = (tab: Tab, icon: string, label: string) => {
      const b = h('button', { class: 'nav-btn', onClick: () => this.toggleTab(tab) }, h('span', { class: 'ico', 'aria-hidden': 'true' }, icon), label);
      this.navButtons.set(`tab:${tab}`, b);
      return b;
    };
    nav.append(
      viewBtn('clicker', '🐾', 'Clicker'),
      viewBtn('restaurant', '🍽️', 'Restaurant'),
      h('span', { class: 'nav-sep', 'aria-hidden': 'true' }),
      tabBtn('shop', '🪑', 'Shop'),
      tabBtn('staff', '🧑‍🍳', 'Staff'),
      tabBtn('recipes', '📖', 'Recipes'),
      tabBtn('map', '🗺️', 'Map'),
      tabBtn('collection', '🏅', 'Collection'),
      tabBtn('prestige', '🌱', 'Prestige'),
      tabBtn('settings', '⚙️', 'Settings'),
    );
  }

  private buildDrawer(): void {
    const drawer = document.getElementById('drawer')!;
    this.drawerTitle = h('h2', { id: 'drawer-title' });
    this.drawerBody = h('div', { class: 'drawer-body' });
    drawer.setAttribute('aria-labelledby', 'drawer-title');
    drawer.append(
      h('div', { class: 'drawer-head' }, this.drawerTitle, h('button', { class: 'btn quiet drawer-close', onClick: () => this.closeDrawer() }, 'Close')),
      this.drawerBody,
    );
  }

  private buildOverlay(): void {
    const layer = document.getElementById('overlay-layer')!;
    this.boop = h('button', { class: 'boop', 'aria-label': 'Boop the capybara to earn coins' });
    this.boop.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.ui.emit('boop', { clientX: e.clientX, clientY: e.clientY, keyboard: false });
    });
    this.boop.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        this.ui.emit('boop', { clientX: NaN, clientY: NaN, keyboard: true });
      }
    });
    this.boopHint = h('div', { class: 'boop-hint' }, 'Boop me!');
    this.status = h('div', { class: 'status-strip' });
    this.tutorialStep = h('span', { class: 'step' });
    this.tutorialText = h('span', {});
    this.tutorialAck = h('button', { class: 'btn', onClick: () => this.advanceTutorial() }, 'Got it');
    this.tutorialEl = h(
      'div',
      { class: 'tutorial', role: 'region', 'aria-label': 'Tutorial' },
      this.tutorialStep,
      this.tutorialText,
      this.tutorialAck,
      h('button', { class: 'btn quiet', onClick: () => { this.sim.state.tutorial.skipped = true; this.refresh(); } }, 'Skip'),
    );
    this.menuFab = h('button', { class: 'btn menu-fab', onClick: () => this.openTab(this.sim.state.ui.view === 'clicker' ? 'upgrades' : 'shop', true) }, 'Upgrades');
    layer.append(this.boop, this.boopHint, this.status, this.tutorialEl, this.menuFab);
  }

  private bindSimEvents(): void {
    const { bus } = this.sim;
    bus.on('purchase', (p) => {
      this.audio.play('purchase');
      this.saveSoon();
      if (p.kind === 'hire') this.toast(`Welcome to the team!`);
      if (p.kind === 'recipe') this.toast('New dish on the menu');
    });
    bus.on('achievement', (a) => {
      this.audio.play('achievement');
      this.toast(`Achievement: ${a.name}, +${a.acorns} Golden Acorn${a.acorns > 1 ? 's' : ''}`, 'gold');
    });
    bus.on('levelUp', (l) => {
      this.audio.play('levelup');
      this.toast(`Café reached level ${l.level}`, 'gold');
    });
    bus.on('staffLevelUp', (e) => this.toast(`${e.name} is now level ${e.level}`));
    bus.on('eventStarted', ({ event }) => {
      if (event.eventId === 'goldenCapybara') {
        this.toast('A golden capybara is passing the hot spring!', 'gold', { label: 'Catch it', run: () => this.sim.claimGolden(event.instanceId) });
      } else this.toast(`Lunch Rush! More guests and bigger tips for ${Math.round((event.endsSimMs - event.startedSimMs) / 1000)} s`, 'gold');
    });
    bus.on('goldenCaught', (g) => this.toast(`Golden capybara caught: +${formatNumber(g.coins)} coins${g.acorns ? ' and a Golden Acorn' : ''}`, 'gold'));
    bus.on('offline', (s) => this.welcomeBack(s));
    bus.on('prestige', (p) => this.toast(`New legacy begun: +${p.points} legacy points`, 'gold'));
    bus.on('stateReplaced', () => {
      this.panelKey = '';
      this.applySettings();
    });
  }

  /* ================================================================== views, tabs, layout */

  currentViewports(): UiEvents['viewports'] | null {
    return this.viewports;
  }

  wide(): boolean {
    return window.innerWidth >= WIDE;
  }

  setView(v: View, fromNav = false): void {
    this.sim.state.ui.view = v;
    if (v === 'restaurant') this.visitedRestaurant = true;
    if (fromNav) {
      if (v === 'clicker') this.openTab('upgrades', !this.wide() ? false : true);
      else if (this.tab === 'upgrades') this.openTab('shop', this.wide());
    }
    this.layout();
    this.refresh();
  }

  openTab(t: Tab, open = true): void {
    this.tab = t;
    if (open) this.drawerOpen = true;
    this.panelKey = '';
    this.renderPanel();
    this.layout();
  }

  private toggleTab(t: Tab): void {
    if (this.tab === t && (this.drawerOpen || this.wide()) && !this.wide()) this.closeDrawer();
    else this.openTab(t, true);
  }

  private closeDrawer(): void {
    this.drawerOpen = false;
    this.layout();
  }

  private keyFor(tab: Tab): string {
    return tab === 'staff' ? `staff:${this.sim.state.restaurant.employees.map((e) => e.id).join(',')}` : tab;
  }

  private renderPanel(): void {
    const key = this.keyFor(this.tab);
    if (this.panel && key === this.panelKey) return;
    const tmp = buildPanel(this.tab, this.sim, this);
    this.panel = tmp;
    this.panelKey = key;
    setText(this.drawerTitle, tmp.title);
    this.drawerBody.replaceChildren(tmp.el);
    tmp.update();
  }

  /** Compute camera viewports for both scenes. Called on resize, view change, drawer change and settings change. */
  layout(): void {
    const stage = document.getElementById('stage')!;
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    const wide = this.wide();
    const drawer = document.getElementById('drawer')!;
    const showDrawer = wide || this.drawerOpen;
    drawer.hidden = !showDrawer;
    const reserved = wide ? drawer.offsetWidth || 380 : 0;
    const avail = Math.max(200, W - reserved);
    const view = this.sim.state.ui.view;
    const split = this.sim.state.settings.splitView && wide;
    const hidden: Viewport = { x: 0, y: 0, w: 1, h: 1, visible: false };
    let clicker: Viewport;
    let restaurant: Viewport;
    if (split) {
      const cw = Math.round(avail * 0.42);
      clicker = { x: 0, y: 0, w: cw, h: H, visible: true };
      restaurant = { x: cw, y: 0, w: avail - cw, h: H, visible: true };
    } else if (view === 'clicker') {
      clicker = { x: 0, y: 0, w: avail, h: H, visible: true };
      restaurant = hidden;
    } else {
      restaurant = { x: 0, y: 0, w: avail, h: H, visible: true };
      clicker = hidden;
    }
    this.viewports = { clicker, restaurant };
    this.ui.emit('viewports', this.viewports);
    this.boopHint.hidden = !clicker.visible;
    this.boop.hidden = !clicker.visible;
    this.boopHint.hidden = !clicker.visible || this.sim.state.stats.totalClicks >= 3;
    this.status.style.left = `${restaurant.visible ? restaurant.x + 12 : 12}px`;
    this.status.style.maxWidth = `${(restaurant.visible ? restaurant.w : avail) - 24}px`;
    this.tutorialEl.style.left = `${avail / 2}px`;
    this.menuFab.hidden = wide || this.drawerOpen;
    if (!wide && this.tutorialEl) this.tutorialEl.style.bottom = '4rem';
    for (const [k, b] of this.navButtons) {
      if (k.startsWith('view:')) setAttr(b, 'aria-pressed', String(split ? true : k === `view:${view}`));
      else setAttr(b, 'aria-current', showDrawer && k === `tab:${this.tab}` ? 'page' : null);
    }
  }

  private placeBoop(r: { x: number; y: number; w: number; h: number }): void {
    Object.assign(this.boop.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    Object.assign(this.boopHint.style, { left: `${r.x + r.w * 0.45}px`, top: `${r.y + r.h + 8}px` });
  }

  private onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    if (document.querySelector('.modal-backdrop')) {
      if (e.key === 'Escape') this.closeModal();
      return;
    }
    if (e.key === '1') this.setView('clicker', true);
    else if (e.key === '2') this.setView('restaurant', true);
    else if (e.key === 'Escape' && !this.wide()) this.closeDrawer();
  }

  /* ================================================================== refresh (4 Hz) */

  private refresh(): void {
    const s = this.sim.state;
    setText(this.hud.coins, formatNumber(s.currencies.coins));
    setText(this.hud.rate, `+${formatNumber(totalIncomePerSec(s))}/s`);
    setText(this.hud.perClick, formatNumber(coinsPerClick(s)));
    setText(this.hud.acorns, formatNumber(s.currencies.goldenAcorns));
    const stars = reputationStars(s);
    setText(this.hud.stars, `${stars}★`);
    const prev = stars * stars;
    const next = reputationForNextStar(s);
    this.hud.starMeter.style.width = `${Math.min(100, ((s.currencies.reputation - prev) / (next - prev)) * 100)}%`;
    setText(this.hud.level, `${s.restaurant.level}`);
    this.hud.lvlMeter.style.width = `${Math.min(100, (s.restaurant.xp / BALANCE.levels.xpForLevel(s.restaurant.level)) * 100)}%`;
    setAttr(this.hud.split, 'aria-pressed', String(s.settings.splitView));
    this.hud.split.hidden = !this.wide();
    setAttr(this.hud.mute, 'aria-pressed', String(s.settings.muted));
    setText(this.hud.mute, s.settings.muted ? 'Sound off' : 'Sound on');

    // progressive disclosure of navigation
    const reveal: Record<string, boolean> = {
      'tab:shop': s.stats.lifetimeCoins >= 20 || s.restaurant.level > 1,
      'tab:staff': s.stats.lifetimeCoins >= 60 || s.restaurant.employees.length > 1,
      'tab:recipes': s.stats.lifetimeCoins >= 150 || s.recipes.unlocked.length > 1,
      'tab:map': s.restaurant.level >= 3,
      'tab:collection': s.achievements.unlocked.length > 0,
      'tab:prestige': s.restaurant.level >= 5 || s.prestige.timesPrestiged > 0,
    };
    for (const [k, show] of Object.entries(reveal)) {
      const b = this.navButtons.get(k);
      if (b) b.hidden = !show;
    }

    // panel
    if (this.panel && this.keyFor(this.tab) !== this.panelKey) {
      this.panelKey = '';
      this.renderPanel();
    } else this.panel?.update();

    this.renderStatus(s);
    this.renderTutorial(s);
    this.boopHint.hidden = this.boop.hidden || s.stats.totalClicks >= 3;
  }

  private renderStatus(s: GameState): void {
    const r = s.restaurant;
    const view = s.ui.view;
    const restaurantVisible = this.viewports?.restaurant.visible ?? view === 'restaurant';
    const chips: HTMLElement[] = [];
    if (restaurantVisible) {
      chips.push(
        h('span', { class: 'chip' }, `Seats ${Object.keys(r.seatReservations).length}/${seatCount(this.sim)}`),
        h('span', { class: 'chip' }, `In line ${r.customers.filter((c) => c.state === 'waitingForTable' || c.state === 'entering').length}`),
        h('span', { class: 'chip' }, `Cooking ${r.orders.filter((o) => o.state === 'cooking').length}, queued ${r.orders.filter((o) => o.state === 'queued').length}`),
        h('span', { class: 'chip' }, `Ready ${r.orders.filter((o) => o.state === 'ready' || o.state === 'delivering').length}`),
        h('span', { class: 'chip' }, `Net ${formatNumber(s.stats.restaurantNetPerSecEma)}/s`),
      );
    }
    for (const ev of s.events.active) {
      const left = Math.max(0, Math.ceil((ev.endsSimMs - s.time.simMs) / 1000));
      if (ev.eventId === 'lunchRush') chips.push(h('span', { class: 'chip event' }, `Lunch Rush ${left}s`));
      else
        chips.push(
          h('span', { class: 'chip event' }, `Golden capybara ${left}s`, h('button', { class: 'btn secondary', style: { padding: '0 0.5rem' }, onClick: () => this.sim.claimGolden(ev.instanceId) }, 'Catch it')),
        );
    }
    // only touch the DOM when the text changed, so buttons keep focus
    const sig = chips.map((c) => c.textContent).join('|');
    if (this.status.dataset.sig !== sig) {
      this.status.dataset.sig = sig;
      this.status.replaceChildren(...chips);
    }
  }

  /* ================================================================== tutorial */

  private renderTutorial(s: GameState): void {
    const t = s.tutorial;
    while (!t.done && !t.skipped && t.step < TUTORIAL.length && TUTORIAL[t.step].done(s, this)) t.step++;
    if (t.step >= TUTORIAL.length) t.done = true;
    const show = !t.done && !t.skipped;
    this.tutorialEl.hidden = !show;
    if (!show) return;
    const step = TUTORIAL[t.step];
    setText(this.tutorialStep, `Step ${t.step + 1} of ${TUTORIAL.length}`);
    setText(this.tutorialText, step.text);
    this.tutorialAck.hidden = !step.ack;
  }

  private advanceTutorial(): void {
    this.sim.state.tutorial.step++;
    this.refresh();
  }

  replayTutorial(): void {
    this.sim.state.tutorial = { step: 0, skipped: false, done: false };
    this.visitedRestaurant = false;
    this.refresh();
  }

  /* ================================================================== toasts & modals */

  toast(msg: string, kind: 'gold' | 'plain' = 'plain', action?: { label: string; run: () => void }): void {
    const root = document.getElementById('toasts')!;
    const t = h('div', { class: `toast ${kind}` }, h('span', {}, msg));
    if (action) t.append(h('button', { class: 'btn secondary', onClick: () => { action.run(); t.remove(); } }, action.label));
    root.append(t);
    while (root.children.length > 4) root.firstElementChild!.remove();
    window.setTimeout(() => t.remove(), action ? 9000 : 3200);
  }

  private modal(title: string, body: HTMLElement | string, buttons: HTMLElement[]): void {
    const root = document.getElementById('modal-root')!;
    const prevFocus = document.activeElement as HTMLElement | null;
    const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modal-title' }, h('h2', { id: 'modal-title' }, title), typeof body === 'string' ? h('p', {}, body) : body, h('div', { class: 'row' }, ...buttons));
    const backdrop = h('div', { class: 'modal-backdrop' }, box);
    backdrop.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const focusables = [...box.querySelectorAll<HTMLElement>('button, textarea, input')];
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
    (backdrop as HTMLElement & { _prev?: HTMLElement | null })._prev = prevFocus;
    root.replaceChildren(backdrop);
    (box.querySelector('textarea, .row button:last-child') as HTMLElement | null)?.focus();
  }

  private closeModal(): void {
    const root = document.getElementById('modal-root')!;
    const b = root.firstElementChild as (HTMLElement & { _prev?: HTMLElement | null }) | null;
    root.replaceChildren();
    b?._prev?.focus();
  }

  confirm(opts: { title: string; body: HTMLElement | string; confirmLabel: string; danger?: boolean; onConfirm: () => void }): void {
    this.modal(opts.title, opts.body, [
      h('button', { class: 'btn secondary', onClick: () => this.closeModal() }, 'Cancel'),
      h('button', { class: `btn ${opts.danger ? 'danger' : ''}`, onClick: () => { this.closeModal(); opts.onConfirm(); } }, opts.confirmLabel),
    ]);
  }

  private welcomeBack(s: OfflineSummary): void {
    const body = h(
      'div',
      {},
      h('p', {}, `You were away for ${formatDuration(s.elapsedMs)}.`),
      h('p', { class: 'big' }, `+${formatNumber(s.coins)} coins`),
      h(
        'p',
        { class: 'lede' },
        s.restaurantCounted
          ? `Your staff kept the café running at ${formatNumber(s.restaurantPerSec)} coins per second${s.autoClickPerSec > 0 ? `, and auto-boops added ${formatNumber(s.autoClickPerSec)} per second` : ''}. Time away pays at ${Math.round(BALANCE.offline.efficiency * 100)}%${s.capped ? `, up to ${BALANCE.offline.capHours} hours` : ''}.`
          : `Only auto-boops count while you are away. Hire a chef so the café keeps cooking without you.`,
      ),
    );
    this.modal('Welcome back!', body, [h('button', { class: 'btn', onClick: () => this.closeModal() }, 'Back to the café')]);
  }

  /* ================================================================== settings & saves */

  applySettings(): void {
    const st = this.sim.state.settings;
    document.body.classList.toggle('hc', st.highContrast);
    document.body.classList.toggle('rm', this.reducedMotion());
    document.documentElement.style.setProperty('--ui-scale', String(st.uiScale));
    this.audio.apply(st);
    this.ui.emit('motion', { reduced: this.reducedMotion() });
    this.layout();
    this.saveSoon();
  }

  reducedMotion(): boolean {
    return this.sim.state.settings.reducedMotion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  }

  private saveTimer: number | null = null;
  private saveSoon(): void {
    if (this.saveTimer != null) return;
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      if (!this.wiping) void this.saves.save(this.sim.state);
    }, 1500);
  }

  saveNow(): void {
    void this.saves.save(this.sim.state).then(
      () => this.toast('Saved'),
      (e) => this.toast(`Could not save: ${(e as Error).message}`),
    );
  }

  exportSave(): void {
    const text = serialize(this.sim.state);
    const area = h('textarea', { readOnly: true, 'aria-label': 'Save data' }, text) as HTMLTextAreaElement;
    const download = h('button', {
      class: 'btn secondary',
      onClick: () => {
        const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        const a = h('a', { href: url, download: `capybara-cafe-save-${new Date().toISOString().slice(0, 10)}.json` });
        a.click();
        URL.revokeObjectURL(url);
      },
    }, 'Download file');
    const copy = h('button', { class: 'btn', onClick: () => void navigator.clipboard?.writeText(text).then(() => this.toast('Copied')) }, 'Copy');
    this.modal('Export save', h('div', {}, h('p', { class: 'lede' }, 'Keep this text or file somewhere safe. Import it on any browser to continue.'), area), [
      h('button', { class: 'btn quiet', onClick: () => this.closeModal() }, 'Close'),
      download,
      copy,
    ]);
  }

  importSave(): void {
    const area = h('textarea', { 'aria-label': 'Paste save data' }) as HTMLTextAreaElement;
    const error = h('p', { class: 'why', role: 'alert' });
    const file = h('input', {
      type: 'file',
      accept: '.json,application/json,text/plain',
      onChange: async (e: Event) => {
        const f = (e.target as HTMLInputElement).files?.[0];
        if (f) area.value = await f.text();
      },
    });
    this.modal('Import save', h('div', {}, h('p', { class: 'lede' }, 'Paste an exported save or choose a file. This replaces your current game.'), area, h('p', {}, file), error), [
      h('button', { class: 'btn secondary', onClick: () => this.closeModal() }, 'Cancel'),
      h('button', {
        class: 'btn',
        onClick: () => {
          const res = deserialize(area.value.trim());
          if (!res.ok || !res.state) {
            error.textContent = `This save could not be loaded: ${res.error}. Your current game is unchanged.`;
            return;
          }
          this.closeModal();
          this.sim.replaceState(res.state);
          // offline time since the export is credited normally on the next frame
          void this.saves.save(this.sim.state);
          this.toast(res.warnings.length ? `Save imported (${res.warnings.length} fix${res.warnings.length > 1 ? 'es' : ''} applied)` : 'Save imported');
        },
      }, 'Import'),
    ]);
  }

  resetSave(): void {
    this.confirm({
      title: 'Delete your save?',
      body: 'Everything is erased, including Golden Acorns, achievements and legacy points. Export first if you might want it back.',
      confirmLabel: 'Delete everything',
      danger: true,
      onConfirm: () => {
        this.wiping = true;
        void this.saves.wipe().then(() => location.reload());
      },
    });
  }

  destroy(): void {
    if (this.refreshTimer != null) window.clearInterval(this.refreshTimer);
  }
}
