import Phaser from 'phaser';
import { generateTextures } from '../art/textures';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }
  create(): void {
    this.scene.start('Preload');
  }
}

/** Generates all procedural art, then launches both views. They stay alive for the whole session. */
export class PreloadScene extends Phaser.Scene {
  constructor() {
    super('Preload');
  }
  create(): void {
    generateTextures(this);
    this.scene.launch('Restaurant');
    this.scene.launch('Clicker');
    this.game.events.emit('views-ready');
    this.scene.stop();
  }
}
