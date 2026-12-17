import Phaser from 'phaser';
import { FUR_COLORS } from '../data/content';

/**
 * All art in this build is original and generated procedurally at boot (no external image files).
 * Proportions: small characters are 56×48 px, tiles are 48×40 px (three-quarter top-down).
 */
export const TW = 48;
export const TH = 40;

export const PALETTE = {
  cream: 0xfbf3e2,
  creamDark: 0xefdfc0,
  bark: 0x4a2e1c,
  brown: 0x8a5a33,
  wood: 0xb98352,
  woodDark: 0x9a6a3f,
  woodLight: 0xd2a26f,
  sage: 0xa8bf8f,
  sageDark: 0x5e7b52,
  sageLight: 0xcfdcbf,
  yuzu: 0xf2a65a,
  yuzuDark: 0xd9823a,
  sky: 0xcfe6ee,
  blossom: 0xf4c6c2,
  lilac: 0xd9cdea,
  butter: 0xf7e3a1,
  water: 0x9fcfd6,
};

export function shade(color: number, f: number): number {
  const r = Math.min(255, Math.max(0, Math.round(((color >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((color >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((color & 255) * f)));
  return (r << 16) | (g << 8) | b;
}

type G = Phaser.GameObjects.Graphics;

function make(scene: Phaser.Scene, key: string, w: number, h: number, draw: (g: G) => void): void {
  if (scene.textures.exists(key)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  draw(g);
  g.generateTexture(key, w, h);
  g.destroy();
}

/** Small capybara, facing right, feet at the bottom. Used for customers and staff. */
function drawSmallCapybara(g: G, fur: number): void {
  const dark = shade(fur, 0.72);
  const light = shade(fur, 1.18);
  // shadow
  g.fillStyle(0x000000, 0.12).fillEllipse(28, 45, 40, 6);
  // legs
  g.fillStyle(dark);
  for (const x of [12, 20, 32, 40]) g.fillRoundedRect(x, 36, 6, 10, 3);
  // body
  g.fillStyle(fur).fillEllipse(26, 30, 42, 26);
  g.fillStyle(light, 0.6).fillEllipse(24, 36, 26, 10);
  // head
  g.fillStyle(fur).fillRoundedRect(34, 9, 20, 22, 9);
  g.fillStyle(dark).fillRoundedRect(44, 15, 11, 14, 5);
  // ear
  g.fillStyle(dark).fillCircle(37, 9, 4);
  // eye + highlight
  g.fillStyle(PALETTE.bark).fillCircle(44, 15, 2.2);
  g.fillStyle(0xffffff).fillCircle(44.7, 14.3, 0.8);
  // nose
  g.fillStyle(PALETTE.bark).fillEllipse(53, 17, 3, 4);
  // cheek
  g.fillStyle(PALETTE.blossom, 0.7).fillCircle(41, 22, 2.5);
}

export function generateTextures(scene: Phaser.Scene): void {
  FUR_COLORS.forEach((fur, i) => make(scene, `capy-${i}`, 56, 48, (g) => drawSmallCapybara(g, fur)));
  // staff use the classic brown with role outfits layered on top
  make(scene, 'capy-staff', 56, 48, (g) => drawSmallCapybara(g, 0x9b6a40));
  make(scene, 'capy-owner', 56, 48, (g) => drawSmallCapybara(g, 0xa8703f));

  /* ---------------- accessories (positioned over the head; textures are 56×48 to share the origin) */
  make(scene, 'acc-beret', 56, 48, (g) => {
    g.fillStyle(PALETTE.lilac).fillEllipse(43, 8, 20, 8);
    g.fillStyle(shade(PALETTE.lilac, 0.8)).fillCircle(43, 4, 2);
  });
  make(scene, 'acc-scarf', 56, 48, (g) => {
    g.fillStyle(PALETTE.blossom).fillRoundedRect(33, 27, 18, 6, 3);
    g.fillStyle(shade(PALETTE.blossom, 0.85)).fillRoundedRect(35, 30, 5, 10, 2);
  });
  make(scene, 'acc-glasses', 56, 48, (g) => {
    g.lineStyle(1.6, PALETTE.bark).strokeCircle(44, 15, 4).lineBetween(48, 15, 51, 15);
  });
  make(scene, 'acc-chefhat', 56, 48, (g) => {
    g.fillStyle(0xffffff).fillRoundedRect(36, 4, 16, 7, 2);
    g.fillCircle(39, 3, 5).fillCircle(45, 1, 6).fillCircle(50, 3, 5);
    g.lineStyle(1, PALETTE.creamDark).strokeRoundedRect(36, 4, 16, 7, 2);
  });
  make(scene, 'acc-bowtie', 56, 48, (g) => {
    g.fillStyle(PALETTE.bark).fillTriangle(38, 26, 38, 34, 43, 30).fillTriangle(48, 26, 48, 34, 43, 30);
    g.fillStyle(0xffffff, 0.9).fillRoundedRect(14, 22, 22, 4, 2);
  });
  make(scene, 'acc-apron', 56, 48, (g) => {
    g.fillStyle(PALETTE.sageDark).fillRoundedRect(28, 24, 18, 16, 4);
    g.fillStyle(PALETTE.sageLight).fillRect(33, 30, 8, 3);
  });
  make(scene, 'acc-manager', 56, 48, (g) => {
    g.fillStyle(PALETTE.brown).fillRoundedRect(36, 4, 17, 4, 2).fillRoundedRect(39, -2, 11, 8, 2);
    g.fillStyle(PALETTE.yuzu).fillRect(39, 3, 11, 2);
    g.fillStyle(PALETTE.sky).fillTriangle(41, 27, 46, 27, 43.5, 38);
  });
  make(scene, 'acc-yuzu', 56, 48, (g) => {
    g.fillStyle(PALETTE.yuzu).fillCircle(42, 4, 5);
    g.fillStyle(PALETTE.sageDark).fillEllipse(45, -1, 6, 3);
  });

  /* ---------------- tiles and furniture */
  make(scene, 'floor-wood', TW, TH, (g) => {
    g.fillStyle(PALETTE.woodLight).fillRect(0, 0, TW, TH);
    g.fillStyle(shade(PALETTE.woodLight, 0.94)).fillRect(0, 0, TW, TH / 2);
    g.lineStyle(1, shade(PALETTE.woodLight, 0.82)).lineBetween(0, TH / 2, TW, TH / 2).lineBetween(TW * 0.62, 0, TW * 0.62, TH / 2).lineBetween(TW * 0.25, TH / 2, TW * 0.25, TH);
  });
  make(scene, 'floor-kitchen', TW, TH, (g) => {
    g.fillStyle(PALETTE.cream).fillRect(0, 0, TW, TH);
    g.fillStyle(PALETTE.sageLight).fillRect(0, 0, TW / 2, TH / 2).fillRect(TW / 2, TH / 2, TW / 2, TH / 2);
  });
  make(scene, 'counter', TW, TH + 20, (g) => {
    g.fillStyle(PALETTE.woodDark).fillRect(0, 14, TW, TH + 6);
    g.fillStyle(PALETTE.cream).fillRect(0, 6, TW, 12);
    g.fillStyle(shade(PALETTE.cream, 0.9)).fillRect(0, 16, TW, 3);
    g.lineStyle(1, shade(PALETTE.woodDark, 0.8)).lineBetween(TW / 2, 22, TW / 2, TH + 18);
  });
  make(scene, 'pass', TW, TH + 20, (g) => {
    g.fillStyle(PALETTE.woodDark).fillRect(0, 14, TW, TH + 6);
    g.fillStyle(PALETTE.butter).fillRect(0, 6, TW, 12);
    g.fillStyle(PALETTE.yuzuDark).fillEllipse(38, 7, 10, 7);
    g.fillStyle(PALETTE.bark).fillCircle(38, 3, 1.5);
  });
  make(scene, 'oven', TW, TH + 30, (g) => {
    g.fillStyle(0xc4775a).fillRoundedRect(2, 12, TW - 4, TH + 16, { tl: 20, tr: 20, bl: 2, br: 2 });
    g.lineStyle(1, shade(0xc4775a, 0.8));
    for (let y = 22; y < TH + 26; y += 8) g.lineBetween(4, y, TW - 4, y);
    g.fillStyle(PALETTE.bark).fillRoundedRect(12, 32, 24, 18, { tl: 10, tr: 10, bl: 0, br: 0 });
    g.fillStyle(PALETTE.yuzu, 0.85).fillEllipse(24, 46, 16, 7);
  });
  make(scene, 'drinks', TW, TH + 30, (g) => {
    g.fillStyle(PALETTE.sageDark).fillRoundedRect(2, 26, TW - 4, TH + 2, 3);
    g.fillStyle(PALETTE.cream).fillRect(0, 20, TW, 8);
    // coffee machine
    g.fillStyle(0x8c8c8c).fillRoundedRect(6, 2, 18, 20, 3);
    g.fillStyle(PALETTE.bark).fillRect(10, 14, 10, 3);
    // lemon basket
    g.fillStyle(PALETTE.woodDark).fillEllipse(36, 18, 16, 7);
    g.fillStyle(0xf4dc5a).fillCircle(32, 14, 4).fillCircle(39, 13, 4).fillCircle(36, 10, 4);
  });
  make(scene, 'table', TW, TH + 10, (g) => {
    g.fillStyle(0x000000, 0.12).fillEllipse(TW / 2, TH + 4, 40, 10);
    g.fillStyle(PALETTE.woodDark).fillRect(TW / 2 - 3, 18, 6, TH - 8);
    g.fillStyle(PALETTE.wood).fillEllipse(TW / 2, 16, 44, 22);
    g.fillStyle(shade(PALETTE.wood, 1.1)).fillEllipse(TW / 2, 14, 36, 14);
    g.fillStyle(PALETTE.sage).fillCircle(TW / 2, 12, 3);
  });
  make(scene, 'chair', TW, TH, (g) => {
    g.fillStyle(PALETTE.woodDark).fillRect(12, 20, 4, 16).fillRect(32, 20, 4, 16);
    g.fillStyle(PALETTE.wood).fillRoundedRect(8, 16, 32, 10, 4);
  });
  make(scene, 'cushion', TW, TH, (g) => {
    g.fillStyle(PALETTE.blossom).fillRoundedRect(10, 12, 28, 9, 5);
  });
  make(scene, 'plant', TW, TH + 30, (g) => {
    g.fillStyle(PALETTE.sageDark).fillEllipse(24, 22, 26, 30).fillEllipse(14, 30, 16, 20).fillEllipse(34, 28, 16, 22);
    g.fillStyle(PALETTE.sage).fillEllipse(26, 18, 14, 18).fillEllipse(16, 30, 8, 12);
    g.fillStyle(PALETTE.yuzu).fillRoundedRect(12, 42, 24, 22, { tl: 2, tr: 2, bl: 8, br: 8 });
    g.fillStyle(PALETTE.yuzuDark).fillRect(10, 40, 28, 5);
  });
  make(scene, 'doormat', TW, TH, (g) => {
    g.fillStyle(PALETTE.sageDark).fillRoundedRect(4, 10, TW - 8, TH - 14, 6);
    g.lineStyle(2, PALETTE.sageLight).strokeRoundedRect(8, 14, TW - 16, TH - 22, 4);
  });

  /* ---------------- recipe icons (28×28) */
  const icon = (key: string, draw: (g: G) => void) => make(scene, key, 28, 28, draw);
  icon('icon-lemonade', (g) => {
    g.fillStyle(0xffffff, 0.7).fillRoundedRect(7, 6, 14, 20, 3);
    g.fillStyle(0xf7e06a).fillRoundedRect(8, 11, 12, 14, 2);
    g.fillStyle(0xf4dc5a).fillCircle(20, 7, 5);
    g.fillStyle(0xfff6b0).fillCircle(20, 7, 3);
  });
  icon('icon-coffee', (g) => {
    g.fillStyle(PALETTE.creamDark).fillEllipse(13, 24, 24, 5);
    g.lineStyle(3, PALETTE.yuzuDark).strokeCircle(21, 15, 4);
    g.fillStyle(PALETTE.yuzuDark).fillRoundedRect(4, 8, 16, 15, { tl: 1, tr: 1, bl: 6, br: 6 });
    g.fillStyle(0x5a3520).fillEllipse(12, 9, 14, 4);
    g.fillStyle(0xffffff, 0.8).fillEllipse(12, 9, 6, 1.6);
  });
  icon('icon-muffin', (g) => {
    g.fillStyle(PALETTE.yuzu).fillRoundedRect(7, 14, 14, 11, { tl: 0, tr: 0, bl: 3, br: 3 });
    g.fillStyle(0xc68a52).fillEllipse(14, 12, 20, 12);
    g.fillStyle(0x6a4c9c).fillCircle(10, 10, 1.6).fillCircle(16, 9, 1.6).fillCircle(13, 13, 1.6).fillCircle(19, 12, 1.4);
  });
  icon('icon-pancakes', (g) => {
    g.fillStyle(0xd9a05b);
    for (const y of [20, 16, 12]) g.fillEllipse(14, y, 22, 7);
    g.fillStyle(0x9b5a1d, 0.85).fillEllipse(14, 10, 14, 4);
    g.fillStyle(PALETTE.butter).fillRect(11, 6, 6, 4);
  });
  icon('icon-soup', (g) => {
    g.fillStyle(0xffffff).fillEllipse(14, 16, 24, 16);
    g.fillStyle(0xd9573e).fillEllipse(14, 13, 20, 8);
    g.fillStyle(PALETTE.sageDark).fillCircle(11, 12, 1.5).fillCircle(17, 13, 1.5);
  });
  icon('icon-matcha', (g) => {
    g.fillStyle(0xffffff, 0.8).fillRoundedRect(7, 6, 14, 20, 3);
    g.fillStyle(0x9cc26e).fillRoundedRect(8, 10, 12, 15, 2);
    g.fillStyle(0xffffff).fillEllipse(14, 11, 10, 3);
  });
  icon('icon-waffle', (g) => {
    g.fillStyle(0xe0a94e).fillRoundedRect(4, 6, 20, 17, 4);
    g.lineStyle(1.2, 0xb07a2b);
    for (let i = 9; i < 24; i += 5) g.lineBetween(i, 6, i, 23).lineBetween(4, i - 1, 24, i - 1);
    g.fillStyle(PALETTE.blossom).fillCircle(18, 9, 3);
  });
  icon('icon-cake', (g) => {
    g.fillStyle(0xe3a15c).fillRect(5, 12, 18, 12);
    g.fillStyle(0xfdf3e0).fillRect(5, 10, 18, 4).fillRect(5, 17, 18, 2);
    g.fillStyle(PALETTE.yuzu).fillTriangle(14, 4, 12, 10, 16, 10);
    g.fillStyle(PALETTE.sageDark).fillEllipse(14, 4, 5, 2);
  });

  /* ---------------- currency + status icons */
  make(scene, 'coin', 20, 20, (g) => {
    g.fillStyle(0xd9a52b).fillCircle(10, 10, 9);
    g.fillStyle(0xf7cf4a).fillCircle(10, 9, 7.5);
    g.fillStyle(0xfff1a8).fillCircle(7.5, 6.5, 2);
    g.lineStyle(1.5, 0xd9a52b).strokeCircle(10, 9, 4.5);
  });
  make(scene, 'acorn', 20, 22, (g) => {
    g.fillStyle(0xd9a52b).fillEllipse(10, 14, 12, 14);
    g.fillStyle(0x8a5a33).fillEllipse(10, 7, 15, 7);
    g.fillStyle(0x6e4a2e).fillRect(9, 1, 2, 4);
  });
  make(scene, 'sparkle', 12, 12, (g) => {
    g.fillStyle(0xffffff).fillTriangle(6, 0, 4, 6, 8, 6).fillTriangle(6, 12, 4, 6, 8, 6).fillTriangle(0, 6, 6, 4, 6, 8).fillTriangle(12, 6, 6, 4, 6, 8);
  });
  make(scene, 'steam', 16, 16, (g) => {
    g.fillStyle(0xffffff, 0.8).fillCircle(8, 8, 7);
  });
  make(scene, 'bubble', 40, 38, (g) => {
    g.fillStyle(0xffffff).fillRoundedRect(1, 1, 38, 30, 10).fillTriangle(14, 30, 22, 30, 16, 37);
    g.lineStyle(1.5, PALETTE.bark, 0.6).strokeRoundedRect(1, 1, 38, 30, 10);
  });
  // moods: different SHAPES, not just colours (colour-independent cue)
  make(scene, 'mood-happy', 18, 18, (g) => {
    g.fillStyle(0xe66b7a).fillCircle(5.5, 6, 4.5).fillCircle(12.5, 6, 4.5).fillTriangle(1.2, 8, 16.8, 8, 9, 16);
  });
  make(scene, 'mood-neutral', 18, 18, (g) => {
    g.fillStyle(0x8c7a6a).fillCircle(3, 9, 2.2).fillCircle(9, 9, 2.2).fillCircle(15, 9, 2.2);
  });
  make(scene, 'mood-unhappy', 18, 18, (g) => {
    g.fillStyle(0xc0392b).fillRoundedRect(7, 1, 4, 11, 2).fillCircle(9, 15.5, 2.2);
  });
  make(scene, 'tray', 30, 10, (g) => {
    g.fillStyle(0xc9c3b6).fillEllipse(15, 5, 28, 8);
    g.fillStyle(0xe8e3d8).fillEllipse(15, 4, 24, 5);
  });
  make(scene, 'golden-capy', 80, 64, (g) => {
    g.fillStyle(0xfff1a8, 0.35).fillCircle(40, 34, 30);
    const fur = 0xf2c230;
    const dark = 0xc8901a;
    g.fillStyle(dark);
    for (const x of [20, 30, 46, 56]) g.fillRoundedRect(x, 44, 7, 12, 3);
    g.fillStyle(fur).fillEllipse(38, 38, 52, 32);
    g.fillStyle(fur).fillRoundedRect(52, 14, 24, 26, 10);
    g.fillStyle(dark).fillRoundedRect(64, 21, 13, 16, 6);
    g.fillStyle(dark).fillCircle(55, 14, 5);
    g.fillStyle(PALETTE.bark).fillCircle(63, 21, 2.6).fillEllipse(75, 24, 3, 5);
    g.fillStyle(0xffffff).fillCircle(64, 20, 1);
    g.fillStyle(0xffffff, 0.8).fillCircle(30, 30, 3);
  });
}

/** Texture key of the outfit layered on a staff member. */
export function staffAccessory(look: string): string | null {
  switch (look) {
    case 'chef':
      return 'acc-chefhat';
    case 'waiter':
      return 'acc-bowtie';
    case 'barista':
      return 'acc-apron';
    case 'manager':
      return 'acc-manager';
    case 'owner':
      return 'acc-yuzu';
    default:
      return null;
  }
}
