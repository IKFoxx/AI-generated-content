import Phaser from 'phaser';
import './ui/styles.css';
import { BALANCE } from './game/config/balance';
import { EventBus } from './game/core/bus';
import { Simulation } from './game/core/simulation';
import { createInitialState } from './game/core/state';
import { AudioSystem } from './game/audio/AudioSystem';
import { SaveManager, defaultStorage } from './game/systems/save';
import { BootScene, PreloadScene } from './game/scenes/BootScenes';
import { ClickerScene } from './game/scenes/ClickerScene';
import { RestaurantScene } from './game/scenes/RestaurantScene';
import { setServices, type UiEvents } from './game/services';
import { App } from './ui/App';

async function boot(): Promise<void> {
  // Phaser text renders into canvases, so the font must be ready first (falls back gracefully).
  try {
    await Promise.race([document.fonts.load('600 20px "Fredoka Variable"'), new Promise((r) => setTimeout(r, 1500))]);
  } catch {
    /* system font fallback */
  }

  const saves = new SaveManager(defaultStorage());
  const loaded = await saves.load();
  const state = loaded.state ?? createInitialState(Date.now());
  const sim = new Simulation(state);
  const audio = new AudioSystem(state.settings);
  const ui = new EventBus<UiEvents>();
  const app = new App(sim, audio, ui, saves);
  setServices({ sim, audio, ui, reducedMotion: () => app.reducedMotion(), currentViewports: () => app.currentViewports() });

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#fbf3e2',
    scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
    render: { antialias: true, roundPixels: false },
    fps: { target: 60 },
    banner: false,
    disableContextMenu: true,
    scene: [BootScene, PreloadScene, ClickerScene, RestaurantScene],
  });

  // The ONE place the simulation is driven from. It uses the wall clock, so income never depends on FPS.
  game.events.on(Phaser.Core.Events.PRE_STEP, () => sim.frame(Date.now()));

  app.mount();
  game.events.once('views-ready', () => app.layout());
  game.scale.on(Phaser.Scale.Events.RESIZE, () => app.layout());
  window.addEventListener('resize', () => app.layout());

  if (loaded.recovered) app.toast(loaded.source === 'backup' ? 'Your last save was damaged, so the backup was loaded.' : 'Your save could not be read, so a new café was started.');

  // Offline progress for time since the last session is applied on the first frame (sim.frame sees the gap).
  const save = () => {
    if (!app.wiping) void saves.save(sim.state);
  };
  window.setInterval(save, BALANCE.autosaveMs);
  document.addEventListener('visibilitychange', () => {
    audio.setHidden(document.hidden);
    if (document.hidden) {
      sim.frame(Date.now());
      save();
    } else {
      sim.frame(Date.now()); // short gaps fast-forward, long gaps become a welcome-back reward
    }
  });
  window.addEventListener('pagehide', save);

  const unlockAudio = () => audio.unlock();
  window.addEventListener('pointerdown', unlockAudio, { once: true });
  window.addEventListener('keydown', unlockAudio, { once: true });

  // Read-only hook for automated tests and debugging.
  (window as unknown as { __cce: unknown }).__cce = { sim, app, game, saves };
}

void boot();
