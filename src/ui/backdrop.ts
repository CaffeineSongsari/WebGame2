import type Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';

const W = GAME_WIDTH;
const H = GAME_HEIGHT;
const GROUND_Y = 234;

/** Deterministic PRNG so the procedural ruins look the same on every visit. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SKY_BANDS = [
  0x081316, 0x0a191c, 0x0d2022, 0x102928, 0x14322f, 0x1a3e37, 0x214a3e, 0x2a5745, 0x34634d, 0x3f6f56,
];

interface RuinPalette {
  body: number;
  hi: number;
  shade: number;
  moss: number;
  mossDark: number;
  leaf?: number;
}

interface TowerSpec {
  x: number;
  w: number;
  top: number;
  baseY: number;
  jag?: number;
  moss?: boolean;
  antenna?: boolean;
}

interface VineColors {
  stem: number;
  leaf: number;
  light: number;
}

type Graphics = Phaser.GameObjects.Graphics;

function drawSky(g: Graphics, rng: () => number): void {
  SKY_BANDS.forEach((color, i) => {
    g.fillStyle(color, 1);
    g.fillRect(0, i * 21, W, 21);
  });
  // Pixel-dither the band edges so the gradient reads as hand-placed pixels.
  for (let i = 1; i < SKY_BANDS.length; i += 1) {
    const y = i * 21;
    for (let x = i % 2; x < W; x += 2) {
      const roll = rng();
      if (roll < 0.5) {
        g.fillStyle(SKY_BANDS[i]!, 1);
        g.fillRect(x, y - 1, 1, 1);
      } else if (roll < 0.78) {
        g.fillStyle(SKY_BANDS[i - 1]!, 1);
        g.fillRect(x, y, 1, 1);
      }
    }
  }
  g.fillStyle(SKY_BANDS[SKY_BANDS.length - 1]!, 1);
  g.fillRect(0, 210, W, H - 210);
}

function drawSun(g: Graphics): void {
  g.fillStyle(0xa8c88f, 0.06);
  g.fillCircle(374, 84, 56);
  g.fillStyle(0xc7d69b, 0.09);
  g.fillCircle(374, 84, 44);
  g.fillStyle(0xe6dfae, 0.16);
  g.fillCircle(374, 84, 34);
  g.fillStyle(0xf2e6b6, 1);
  g.fillCircle(374, 84, 23);
  g.fillStyle(0xf8f0cf, 0.4);
  g.fillCircle(370, 79, 14);

  // Thin drifting haze bands crossing the sun.
  const strips: Array<[number, number, number, number, number, number]> = [
    [296, 62, 58, 2, 0x2a574a, 0.55],
    [318, 58, 28, 1, 0x2a574a, 0.55],
    [338, 96, 76, 2, 0x1d443c, 0.85],
    [352, 101, 50, 1, 0x1d443c, 0.7],
    [402, 46, 46, 2, 0x2a574a, 0.5],
    [412, 42, 22, 1, 0x2a574a, 0.5],
    [428, 122, 42, 1, 0x33614f, 0.6],
  ];
  for (const [x, y, w, h, color, alpha] of strips) {
    g.fillStyle(color, alpha);
    g.fillRect(x, y, w, h);
  }
}

function drawBird(g: Graphics, x: number, y: number): void {
  g.fillRect(x - 2, y - 1, 1, 1);
  g.fillRect(x - 1, y, 2, 1);
  g.fillRect(x + 1, y - 1, 1, 1);
}

function drawBirds(g: Graphics): void {
  g.fillStyle(0x132b28, 1);
  drawBird(g, 304, 38);
  drawBird(g, 315, 32);
  drawBird(g, 325, 40);
  drawBird(g, 444, 35);
  drawBird(g, 453, 30);
}

function drawTower(
  g: Graphics,
  rng: () => number,
  spec: TowerSpec,
  p: RuinPalette,
  segments = 3,
): void {
  const { x, w, top, baseY } = spec;
  const jag = spec.jag ?? 10;

  let cursor = x;
  for (let s = 0; s < segments && cursor < x + w - 1; s += 1) {
    const remaining = x + w - cursor;
    const segWidth =
      s === segments - 1
        ? remaining
        : Math.max(3, Math.min(remaining - 1, Math.round(w / segments + (rng() - 0.5) * 5)));
    const segTop = top + Math.floor(rng() * (jag + 1));

    g.fillStyle(p.body, 1);
    g.fillRect(cursor, segTop, segWidth, baseY - segTop);
    g.fillStyle(p.hi, 1);
    g.fillRect(cursor, segTop, 1, baseY - segTop);
    g.fillRect(cursor, segTop, segWidth, 1);

    if (spec.moss) {
      for (let mx = cursor; mx < cursor + segWidth; mx += 1) {
        const roll = rng();
        if (roll < 0.55) {
          g.fillStyle(p.moss, 1);
          g.fillRect(mx, segTop, 1, 1);
        }
        if (roll < 0.32) {
          g.fillStyle(p.moss, 1);
          g.fillRect(mx, segTop - 1, 1, 1);
        }
        if (roll > 0.82) {
          g.fillStyle(p.mossDark, 1);
          g.fillRect(mx, segTop + 1, 1, 1 + Math.floor(rng() * 3));
        }
        if (p.leaf && roll > 0.93) {
          g.fillStyle(p.leaf, 1);
          g.fillRect(mx, segTop - 1, 1, 1);
        }
      }
    }
    cursor += segWidth;
  }

  // Window slits, some broken out or overgrown.
  const cols = Math.max(1, Math.floor((w - 4) / 8));
  const rows = Math.max(1, Math.floor((baseY - top - 24) / 14));
  for (let c = 0; c < cols; c += 1) {
    for (let r = 0; r < rows; r += 1) {
      if (rng() < 0.3) continue;
      const wx = x + 3 + c * 8;
      const wy = top + 26 + r * 14 + Math.floor(rng() * 3);
      if (wx + 2 > x + w - 2 || wy + 4 > baseY - 2) continue;
      g.fillStyle(p.shade, 1);
      g.fillRect(wx, wy, 2, 4);
      if (p.leaf && rng() < 0.18) {
        g.fillStyle(p.leaf, 1);
        g.fillRect(wx, wy + 3, 1, 1);
      }
    }
  }

  if (spec.antenna) {
    const ax = x + Math.floor(w * 0.5);
    g.fillStyle(p.body, 1);
    g.fillRect(ax, top - 12, 1, 14);
    g.fillRect(ax - 2, top - 7, 2, 1);
    g.fillRect(ax + 2, top - 5, 2, 1);
    g.fillStyle(0x9a4736, 1);
    g.fillRect(ax, top - 13, 1, 1);
  }
}

const FAR_PALETTE: RuinPalette = {
  body: 0x1d3d39,
  hi: 0x2a5048,
  shade: 0x16322f,
  moss: 0x2a5446,
  mossDark: 0x1c3d35,
};

const FAR_TOWERS: TowerSpec[] = [
  { x: -4, w: 26, top: 150, baseY: 236, jag: 10, moss: true },
  { x: 28, w: 32, top: 122, baseY: 236, jag: 14, antenna: true, moss: true },
  { x: 66, w: 20, top: 156, baseY: 236, jag: 8 },
  { x: 92, w: 30, top: 134, baseY: 236, jag: 12, moss: true },
  { x: 128, w: 18, top: 160, baseY: 236, jag: 8 },
  { x: 150, w: 28, top: 126, baseY: 236, jag: 12, antenna: true, moss: true },
  { x: 186, w: 22, top: 152, baseY: 236, jag: 8 },
  { x: 214, w: 28, top: 130, baseY: 236, jag: 12, antenna: true, moss: true },
  { x: 248, w: 18, top: 158, baseY: 236, jag: 8 },
  { x: 270, w: 28, top: 118, baseY: 236, jag: 12, moss: true },
  { x: 302, w: 20, top: 148, baseY: 236, jag: 10 },
  { x: 326, w: 28, top: 114, baseY: 236, jag: 14, antenna: true, moss: true },
  { x: 358, w: 18, top: 152, baseY: 236, jag: 8 },
  { x: 380, w: 26, top: 128, baseY: 236, jag: 10, moss: true },
  { x: 410, w: 20, top: 146, baseY: 236, jag: 8 },
  { x: 434, w: 28, top: 118, baseY: 236, jag: 12, antenna: true, moss: true },
  { x: 466, w: 18, top: 142, baseY: 236, jag: 10 },
];

const MID_PALETTE: RuinPalette = {
  body: 0x132a27,
  hi: 0x1f3d36,
  shade: 0x0a1c1a,
  moss: 0x2f5a3c,
  mossDark: 0x19382a,
  leaf: 0x6f9c56,
};

const MID_TOWERS: TowerSpec[] = [
  { x: 286, w: 44, top: 138, baseY: 238, jag: 12, moss: true },
  { x: 344, w: 24, top: 160, baseY: 238, jag: 8, moss: true },
  { x: 408, w: 40, top: 108, baseY: 238, jag: 14, moss: true, antenna: true },
  { x: 456, w: 28, top: 162, baseY: 238, jag: 10, moss: true },
];

const SLAB_BODY = 0x112523;
const SLAB_TOP = 0x1d3933;
const SLAB_EDGE = 0x27483f;
const SLAB_SHADE = 0x0b1c1a;

function drawPillar(g: Graphics, rng: () => number, x: number, w: number, top: number, baseY: number): void {
  g.fillStyle(0x0f2321, 1);
  g.fillRect(x, top, w, baseY - top);
  g.fillStyle(0x1b3732, 1);
  g.fillRect(x, top, 2, baseY - top);
  g.fillStyle(0x0a1a18, 1);
  g.fillRect(x + w - 2, top, 2, baseY - top);

  for (let y = top + 9; y < baseY - 5; y += 11) {
    g.fillStyle(0x0a1a18, 1);
    g.fillRect(x, y, w, 1);
    if (rng() < 0.55) {
      g.fillStyle(0x0a1a18, 1);
      g.fillRect(x + 3 + Math.floor(rng() * Math.max(1, w - 7)), y + 2, 1, 4);
    }
  }

  g.fillStyle(0x0f2321, 1);
  g.fillRect(x - 3, baseY - 5, w + 6, 5);
  g.fillStyle(0x1b3732, 1);
  g.fillRect(x - 3, baseY - 5, 2, 5);
  for (let mx = x - 3; mx < x + w + 3; mx += 1) {
    if (rng() < 0.55) {
      g.fillStyle(0x2f5a3c, 1);
      g.fillRect(mx, baseY - 6, 1, 1);
      if (rng() < 0.3) g.fillRect(mx, baseY - 7, 1, 1);
    }
  }
}

function drawSlab(g: Graphics, x1: number, x2: number, top: number): void {
  const thickness = 12;
  g.fillStyle(SLAB_SHADE, 1);
  g.fillRect(x1, top + thickness - 3, x2 - x1, 3);
  g.fillStyle(SLAB_BODY, 1);
  g.fillRect(x1, top, x2 - x1, thickness - 2);
  g.fillStyle(SLAB_TOP, 1);
  g.fillRect(x1, top, x2 - x1, 2);
  g.fillStyle(SLAB_EDGE, 1);
  g.fillRect(x1, top, x2 - x1, 1);

  for (let cx = x1 + 14; cx < x2 - 10; cx += 38) {
    g.fillStyle(0x0c1e1c, 1);
    g.fillRect(cx, top + 3, 1, 4);
    g.fillRect(cx + 1, top + 7, 1, 3);
  }
}

function drawChunk(g: Graphics, x: number, y: number, w: number, h: number): void {
  g.fillStyle(SLAB_BODY, 1);
  g.fillRect(x, y, w, h);
  g.fillStyle(SLAB_TOP, 1);
  g.fillRect(x, y, w, 1);
}

function drawMossStrip(g: Graphics, rng: () => number, x: number, y: number, width: number): void {
  for (let px = x; px < x + width; px += 1) {
    const roll = rng();
    if (roll < 0.74) {
      g.fillStyle(MID_PALETTE.moss, 1);
      g.fillRect(px, y, 1, 1);
      if (rng() < 0.55) g.fillRect(px, y + 1, 1, 1);
    }
    if (roll < 0.2) {
      g.fillStyle(MID_PALETTE.mossDark, 1);
      g.fillRect(px, y + 2, 1, 2 + Math.floor(rng() * 4));
    }
    if (roll < 0.16) {
      g.fillStyle(MID_PALETTE.moss, 1);
      g.fillRect(px, y - 1, 1, 1);
      if (rng() < 0.4) g.fillRect(px, y - 2, 1, 1);
    }
    if (roll > 0.93 && MID_PALETTE.leaf) {
      g.fillStyle(MID_PALETTE.leaf, 1);
      g.fillRect(px, y - 1, 1, 1);
    }
  }
}

function drawGrassTuft(g: Graphics, rng: () => number, x: number, baseY: number): void {
  for (let i = 0; i < 4; i += 1) {
    const bx = x + i * 2 + Math.floor(rng() * 2);
    const h = 2 + Math.floor(rng() * 4);
    g.fillStyle(i % 2 === 0 ? MID_PALETTE.moss : MID_PALETTE.mossDark, 1);
    g.fillRect(bx, baseY - h, 1, h);
    if (rng() < 0.4) g.fillRect(bx + (i % 2 === 0 ? 1 : -1), baseY - h, 1, 1);
  }
  if (MID_PALETTE.leaf) {
    g.fillStyle(MID_PALETTE.leaf, 1);
    g.fillRect(x + 2 + Math.floor(rng() * 3), baseY - 3 - Math.floor(rng() * 2), 1, 1);
  }
}

function drawHangingVine(g: Graphics, rng: () => number, x: number, y: number, length: number, c: VineColors): void {
  let cx = x;
  for (let offset = 0; offset < length; offset += 2) {
    if (rng() < 0.32) cx += rng() < 0.5 ? -1 : 1;
    cx = Math.max(x - 4, Math.min(x + 4, cx));
    g.fillStyle(c.stem, 1);
    g.fillRect(cx, y + offset, 1, 2);
    if (offset > 3 && rng() < 0.3) {
      const side = rng() < 0.5 ? -1 : 1;
      const lx = side < 0 ? cx - 2 : cx + 1;
      g.fillStyle(c.leaf, 1);
      g.fillRect(lx, y + offset, 2, 2);
      if (rng() < 0.35) {
        g.fillStyle(c.light, 1);
        g.fillRect(side < 0 ? lx : lx + 1, y + offset, 1, 1);
      }
    }
  }
  g.fillStyle(c.leaf, 1);
  g.fillRect(cx, y + length, 1, 2);
}

function drawReeds(g: Graphics, rng: () => number, x: number, baseY: number, height: number): void {
  for (let i = 0; i < 5; i += 1) {
    const rx = x + i * 2;
    const h = height - 4 + Math.floor(rng() * 8);
    const lean = (i % 2 === 0 ? -1 : 1) * (1 + Math.floor(rng() * 2));
    g.fillStyle(i % 2 === 0 ? 0x0b1b18 : 0x102620, 1);
    for (let j = 0; j < h; j += 1) {
      const t = j / h;
      const px = rx + Math.round(t * t * lean * 3);
      g.fillRect(px, baseY - j, 1, 1);
      if (j > 5 && j % 5 === 0) g.fillRect(px + (lean > 0 ? 1 : -2), baseY - j, 2, 1);
    }
  }
}

function drawGround(g: Graphics, rng: () => number): void {
  g.fillStyle(0x0c1c19, 1);
  g.fillRect(0, GROUND_Y, W, H - GROUND_Y);
  g.fillStyle(0x0a1715, 1);
  g.fillRect(0, GROUND_Y + 8, W, H - GROUND_Y - 8);
  g.fillStyle(0x07110f, 1);
  g.fillRect(0, GROUND_Y + 20, W, H - GROUND_Y - 20);

  for (let x = 0; x < W; x += 1) {
    const roll = rng();
    if (roll < 0.75) {
      g.fillStyle(0x244832, 1);
      g.fillRect(x, GROUND_Y, 1, 1);
    }
    if (roll < 0.42) {
      g.fillStyle(0x35603f, 1);
      g.fillRect(x, GROUND_Y + 1, 1, 1);
    }
    if (roll < 0.18) {
      g.fillStyle(0x2b5238, 1);
      g.fillRect(x, GROUND_Y - 1, 1, 1);
    }
    if (roll > 0.86) {
      g.fillStyle(0x0f2320, 1);
      g.fillRect(x, GROUND_Y + 2, 1, 2 + Math.floor(rng() * 3));
    }
  }

  for (let i = 0; i < 28; i += 1) {
    const px = 4 + Math.floor(rng() * (W - 8));
    const py = GROUND_Y + 4 + Math.floor(rng() * 28);
    g.fillStyle(rng() < 0.5 ? 0x16302b : 0x091513, 1);
    g.fillRect(px, py, 1 + Math.floor(rng() * 3), 1);
  }

  const rocks: Array<[number, number, number]> = [
    [332, 18, 8],
    [356, 10, 5],
    [430, 14, 7],
  ];
  for (const [rx, rw, rh] of rocks) {
    const top = GROUND_Y - rh + 2;
    g.fillStyle(0x132b27, 1);
    g.fillRect(rx + 2, top, rw - 4, 2);
    g.fillRect(rx, top + 2, rw, rh - 2);
    g.fillStyle(0x214238, 1);
    g.fillRect(rx + 3, top, rw - 8, 1);
    g.fillStyle(0x2f5a3c, 1);
    g.fillRect(rx + 4, top - 1, Math.max(3, rw - 9), 1);
  }

  for (const tx of [22, 188, 252, 288, 378, 414, 446, 464]) {
    drawGrassTuft(g, rng, tx, GROUND_Y + 1);
  }
  drawReeds(g, rng, 2, GROUND_Y + 2, 18);
  drawReeds(g, rng, 472, GROUND_Y + 2, 20);
}

function addFireflies(scene: Phaser.Scene, rng: () => number): void {
  for (let i = 0; i < 14; i += 1) {
    const x = 292 + Math.floor(rng() * 182);
    const y = 116 + Math.floor(rng() * 108);
    const color = rng() < 0.62 ? 0xffc857 : 0x9fe3c0;
    const size = rng() < 0.35 ? 2 : 1;
    const fly = scene.add.rectangle(x, y, size, size, color, 1).setOrigin(0, 0);
    scene.tweens.add({
      targets: fly,
      alpha: { from: 0.12, to: 0.9 },
      x: x + (rng() < 0.5 ? -3 : 3),
      y: y - 3 - Math.floor(rng() * 4),
      duration: 1200 + rng() * 1800,
      delay: rng() * 800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }
}

/**
 * Overgrown post-apocalyptic ruins: gradient sky, hazy sun, broken skyline with
 * moss and vines, a collapsed overpass, and drifting fireflies. Drawn entirely
 * with Phaser Graphics so no external art is required for M0.
 */
export function createRuinsBackdrop(scene: Phaser.Scene, seed = 0x5eed1a): void {
  const rng = mulberry32(seed);
  const g = scene.add.graphics();

  drawSky(g, rng);
  drawSun(g);
  drawBirds(g);

  for (const tower of FAR_TOWERS) drawTower(g, rng, tower, FAR_PALETTE, 3);

  // Atmospheric haze in front of the far skyline.
  g.fillStyle(0x4a7a5e, 0.18);
  g.fillRect(0, 168, W, 72);

  for (const tower of MID_TOWERS) drawTower(g, rng, tower, MID_PALETTE, 3);

  // Collapsed overpass: pillars first, then the two broken deck segments.
  drawPillar(g, rng, 240, 14, 190, 238);
  drawPillar(g, rng, 294, 12, 190, 238);
  drawPillar(g, rng, 394, 16, 187, 238);
  drawPillar(g, rng, 450, 12, 187, 238);

  drawSlab(g, 198, 318, 178);
  drawChunk(g, 190, 181, 8, 9);
  drawChunk(g, 183, 184, 7, 6);
  drawChunk(g, 177, 187, 6, 3);
  drawChunk(g, 318, 181, 7, 9);
  drawChunk(g, 325, 185, 5, 5);
  drawChunk(g, 330, 188, 3, 2);

  drawSlab(g, 356, 482, 175);
  drawChunk(g, 350, 179, 6, 8);
  drawChunk(g, 345, 183, 5, 4);
  drawChunk(g, 341, 186, 4, 2);

  // Rusted rebar poking out of the broken ends.
  g.fillStyle(0x9c5636, 1);
  g.fillRect(331, 181, 8, 1);
  g.fillRect(339, 182, 3, 1);
  g.fillRect(338, 180, 7, 1);
  g.fillStyle(0x6b3a28, 1);
  g.fillRect(331, 187, 5, 1);
  g.fillRect(340, 186, 6, 1);

  // Moss and grass reclaiming the bridge deck.
  drawMossStrip(g, rng, 286, 178, 30);
  drawMossStrip(g, rng, 362, 175, 36);
  drawMossStrip(g, rng, 418, 175, 54);
  for (const [tx, ty] of [
    [366, 175],
    [392, 175],
    [424, 175],
    [446, 175],
    [470, 175],
  ] as Array<[number, number]>) {
    drawGrassTuft(g, rng, tx, ty);
  }

  // Vines hanging below the broken deck.
  const vineA: VineColors = { stem: 0x234a34, leaf: 0x356643, light: 0x6f9c56 };
  const vineB: VineColors = { stem: 0x1b3c2c, leaf: 0x2d573d, light: 0x5d8a4c };
  drawHangingVine(g, rng, 288, 190, 16, vineB);
  drawHangingVine(g, rng, 310, 190, 24, vineA);
  drawHangingVine(g, rng, 366, 187, 22, vineA);
  drawHangingVine(g, rng, 382, 187, 38, vineB);
  drawHangingVine(g, rng, 422, 187, 16, vineB);
  drawHangingVine(g, rng, 440, 187, 30, vineA);
  drawHangingVine(g, rng, 470, 187, 20, vineB);

  drawGround(g, rng);
  addFireflies(scene, rng);
}
