import type { AudioSystem } from './audio/AudioSystem';
import type { Simulation } from './core/simulation';
import type { EventBus } from './core/bus';

/** Pixel rectangle inside the game canvas. */
export interface Viewport {
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
}

/** UI → scene and scene → UI messages that are not simulation state. */
export interface UiEvents {
  viewports: { clicker: Viewport; restaurant: Viewport };
  boop: { clientX: number; clientY: number; keyboard: boolean };
  capyRect: { x: number; y: number; w: number; h: number };
  motion: { reduced: boolean };
}

/** Shared services handed to scenes at boot. Exactly one instance exists for the page lifetime. */
export interface Services {
  sim: Simulation;
  audio: AudioSystem;
  ui: EventBus<UiEvents>;
  reducedMotion: () => boolean;
  /** latest viewports, so a scene created after the last broadcast can still place itself */
  currentViewports: () => UiEvents['viewports'] | null;
}

let current: Services | null = null;
export function setServices(s: Services): void {
  current = s;
}
export function services(): Services {
  if (!current) throw new Error('services not initialised');
  return current;
}
