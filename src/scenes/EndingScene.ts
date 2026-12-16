import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import type { AudioService } from '../core/audio/AudioService';
import type { InputService } from '../core/input/InputService';
import { MAX_SLOTS } from '../core/save/types';
import { getServices } from '../core/services';
import {
  ENDING_CLEAR_CONFIRM_DELAY_MS,
  ENDING_CLEAR_LABEL,
  ENDING_CONFIRM_DEBOUNCE_MS,
  ENDING_LINE_INTERVAL_MS,
  ENDING_LINES,
  ENDING_PROMPT,
  ENDING_PROMPT_ADVANCE,
  ENDING_TITLE,
  type EndingLineStyle,
} from '../gameplay/campaign/ending';
import { palette } from '../ui/palette';
import { pixelTextStyle } from '../ui/text';

/**
 * M6 hope ending: the manager-zone top floor looks out over an overgrown city
 * at dawn. The management system's readout appears line by line, while vines,
 * roof gardens, drifting birds, a rising smoke plume, cultivated terraces and a
 * blinking signal beacon show that life continues outside its control. The
 * protagonist waits at the window, then walks toward the distant survivor lights.
 *
 * Scene data: `{ slotId?: number }` (default 1, clamped to 1..MAX_SLOTS).
 * Controls: Enter/Space/A or auto-timer advances lines; once every line and the
 * completion banner are shown, Enter/A starts `StageSelect` with `{ slotId }`.
 * Esc/B (or Start) returns to `Title` at any time.
 */

type Graphics = Phaser.GameObjects.Graphics;

const W = GAME_WIDTH;
const H = GAME_HEIGHT;
const LINE_COUNT = ENDING_LINES.length;

// --- Layout (480x270) -------------------------------------------------------
const BAND_TOP = 186;
const LINE_X = 32;
const LINE_START_Y = 188;
const LINE_PITCH = 15;
const FOOTER_Y = 251;
const HERO_BASE_X = 56;
const HERO_FEET_Y = 184;
const HERO_WALK_DISTANCE = 20;
const HERO_WALK_MS = 1700;

// --- Presentation timing ----------------------------------------------------
const FADE_IN_MS = 520;
const INITIAL_INPUT_LOCK_MS = 560;
const LINE_FADE_MS = 280;
const DIM_ALPHA = 0.62;
const SCENE_SEED = 0x0e0d1a6;

// --- Horizon / survivor area ------------------------------------------------
const SUN_X = 352;
const SUN_Y = 97;
const SMOKE_ORIGIN_X = 326;
const SMOKE_ORIGIN_Y = 135;
const BEACON_X = 430;
const BEACON_Y = 104;
const HILL_START = 278;
const HILL_END = 478;

// ---------------------------------------------------------------------------
// Tiny helpers
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function wrap(value: number, span: number): number {
  return ((value % span) + span) % span;
}

/** Crisp 1px Bresenham line made of fillRects (keeps cracks and masts pixel-sharp). */
function drawPixelLine(
  g: Graphics,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: number,
  alpha = 1,
): void {
  let x = Math.round(x0);
  let y = Math.round(y0);
  const ex = Math.round(x1);
  const ey = Math.round(y1);
  const dx = Math.abs(ex - x);
  const sx = x < ex ? 1 : -1;
  const dy = -Math.abs(ey - y);
  const sy = y < ey ? 1 : -1;
  let err = dx + dy;
  g.fillStyle(color, alpha);
  for (let guard = 0; guard <= dx - dy + 4; guard += 1) {
    g.fillRect(x, y, 1, 1);
    if (x === ex && y === ey) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

function lineColor(style: EndingLineStyle): number {
  switch (style) {
    case 'system':
      return palette.cyan;
    case 'narration':
      return palette.paperDim;
    case 'hope':
    default:
      return 0xfff0d2;
  }
}

// ---------------------------------------------------------------------------
// Sky, clouds, stars, sun
// ---------------------------------------------------------------------------

const SKY_BANDS: readonly { y: number; h: number; color: number }[] = [
  { y: 0, h: 15, color: 0x061219 },
  { y: 15, h: 14, color: 0x081a22 },
  { y: 29, h: 13, color: 0x0b222a },
  { y: 42, h: 12, color: 0x0f2b32 },
  { y: 54, h: 11, color: 0x14343a },
  { y: 65, h: 10, color: 0x1a3e40 },
  { y: 75, h: 10, color: 0x214945 },
  { y: 85, h: 9, color: 0x2b5649 },
  { y: 94, h: 9, color: 0x38634e },
  { y: 103, h: 8, color: 0x4a7154 },
  { y: 111, h: 8, color: 0x627e58 },
  { y: 119, h: 7, color: 0x86875c },
  { y: 126, h: 7, color: 0xa8915f },
  { y: 133, h: 7, color: 0xc89d64 },
  { y: 140, h: 7, color: 0xdfae6c },
  { y: 147, h: 23, color: 0xe9b972 },
];

function drawSky(g: Graphics, rng: () => number): void {
  for (const band of SKY_BANDS) {
    g.fillStyle(band.color, 1);
    g.fillRect(0, band.y, W, band.h);
  }
  // Ordered dither on band seams so the gradient reads as hand-placed pixels.
  for (let i = 1; i < SKY_BANDS.length; i += 1) {
    const prev = SKY_BANDS[i - 1]!;
    const cur = SKY_BANDS[i]!;
    for (let x = 0; x < W; x += 1) {
      const roll = rng();
      if (roll < 0.4) {
        g.fillStyle(prev.color, 1);
        g.fillRect(x, cur.y, 1, 1);
      } else if (roll < 0.64) {
        g.fillStyle(cur.color, 1);
        g.fillRect(x, cur.y - 1, 1, 1);
      }
    }
  }
  // Base below the sky bands (mostly hidden by skyline and the text band).
  g.fillStyle(0x0d2126, 1);
  g.fillRect(0, 160, W, H - 160);

  // Wide warm horizon wash centered on the rising sun.
  g.fillStyle(0xffc57a, 0.06);
  g.fillEllipse(SUN_X, SUN_Y + 24, 360, 104);
  g.fillStyle(0xffd085, 0.08);
  g.fillEllipse(SUN_X, SUN_Y + 18, 256, 80);
  g.fillStyle(0xffdf98, 0.1);
  g.fillEllipse(SUN_X, SUN_Y + 12, 164, 58);
  g.fillStyle(0xffe2a4, 0.08);
  g.fillEllipse(388, 140, 210, 30);

  // Rising sun: layered halo, warm disc and a pale core.
  g.fillStyle(0xffd88a, 0.1);
  g.fillCircle(SUN_X, SUN_Y, 55);
  g.fillStyle(0xffde9c, 0.14);
  g.fillCircle(SUN_X, SUN_Y, 41);
  g.fillStyle(0xffe8b4, 0.24);
  g.fillCircle(SUN_X, SUN_Y, 28);
  g.fillStyle(0xffe3a6, 0.86);
  g.fillCircle(SUN_X, SUN_Y, 18);
  g.fillStyle(0xfff2c8, 1);
  g.fillCircle(SUN_X, SUN_Y, 14);
  g.fillStyle(0xfffae6, 1);
  g.fillCircle(SUN_X - 3, SUN_Y - 3, 7);

  // Thin haze bands drifting across the disc.
  g.fillStyle(0xe7a76a, 0.55);
  g.fillRect(SUN_X - 32, SUN_Y + 5, 66, 2);
  g.fillRect(SUN_X - 18, SUN_Y + 7, 22, 1);
  g.fillStyle(0xf2bd7c, 0.45);
  g.fillRect(SUN_X - 12, SUN_Y - 8, 48, 2);
  g.fillRect(SUN_X + 22, SUN_Y - 10, 16, 1);
}

interface CloudSpec {
  x: number;
  y: number;
  w: number;
  speed: number;
  color: number;
  alpha: number;
  rim?: number;
  rimAlpha?: number;
}

const CLOUDS: readonly CloudSpec[] = [
  { x: 18, y: 26, w: 70, speed: 1.6, color: 0x122b34, alpha: 0.72 },
  { x: 198, y: 42, w: 56, speed: 2.1, color: 0x193640, alpha: 0.62 },
  { x: 330, y: 32, w: 46, speed: 1.2, color: 0x1c3a43, alpha: 0.5 },
  { x: 96, y: 60, w: 42, speed: 2.6, color: 0x24464c, alpha: 0.48 },
  { x: 292, y: 80, w: 52, speed: 1.9, color: 0x77705f, alpha: 0.5, rim: 0xf0b574, rimAlpha: 0.55 },
  { x: 370, y: 109, w: 82, speed: 2.3, color: 0x8f7761, alpha: 0.48, rim: 0xffd38a, rimAlpha: 0.5 },
  { x: 244, y: 120, w: 48, speed: 1.7, color: 0xa88566, alpha: 0.4, rim: 0xffdca0, rimAlpha: 0.4 },
  { x: 20, y: 96, w: 60, speed: 1.9, color: 0x2f5356, alpha: 0.42 },
];

function drawCloud(g: Graphics, x: number, y: number, cloud: CloudSpec): void {
  const bx = Math.round(x);
  const w = cloud.w;
  g.fillStyle(cloud.color, cloud.alpha);
  g.fillRect(bx + Math.floor(w * 0.12), y, Math.ceil(w * 0.76), 2);
  g.fillRect(bx + Math.floor(w * 0.04), y + 2, Math.ceil(w * 0.92), 2);
  g.fillRect(bx, y + 4, w, 2);
  g.fillRect(bx + Math.floor(w * 0.2), y + 6, Math.ceil(w * 0.6), 1);
  if (cloud.rim !== undefined && cloud.rimAlpha !== undefined) {
    g.fillStyle(cloud.rim, cloud.rimAlpha);
    g.fillRect(bx + Math.floor(w * 0.28), y + 6, Math.ceil(w * 0.56), 1);
    g.fillRect(bx + Math.floor(w * 0.52), y + 2, Math.ceil(w * 0.32), 1);
  }
}

// ---------------------------------------------------------------------------
// Far city: hazy skyline, survivor hill, terraced plots, huts, beacon mast
// ---------------------------------------------------------------------------

interface FarTowerSpec {
  x: number;
  w: number;
  top: number;
  jag: number;
  antenna?: boolean;
}

const FAR_TOWERS: readonly FarTowerSpec[] = [
  { x: 4, w: 18, top: 128, jag: 5 },
  { x: 26, w: 14, top: 140, jag: 4 },
  { x: 42, w: 18, top: 126, jag: 5, antenna: true },
  { x: 64, w: 16, top: 136, jag: 4 },
  { x: 84, w: 22, top: 118, jag: 5, antenna: true },
  { x: 112, w: 14, top: 134, jag: 4 },
  { x: 130, w: 22, top: 122, jag: 5 },
  { x: 158, w: 16, top: 138, jag: 4 },
  { x: 178, w: 22, top: 120, jag: 5, antenna: true },
  { x: 206, w: 16, top: 136, jag: 4 },
  { x: 226, w: 24, top: 124, jag: 5 },
  { x: 256, w: 16, top: 140, jag: 4 },
  { x: 274, w: 14, top: 146, jag: 3 },
];

function drawFarTower(g: Graphics, rng: () => number, spec: FarTowerSpec): void {
  const { x, w, top, jag } = spec;
  const baseY = 180;
  const tops: number[] = [];
  let cursor = 0;
  while (cursor < w) {
    const segW = Math.min(w - cursor, 2 + Math.floor(rng() * 5));
    const off = Math.floor(rng() * (jag + 1));
    for (let i = 0; i < segW; i += 1) tops.push(top + off);
    cursor += segW;
  }
  for (let i = 0; i < w; i += 1) {
    const tx = x + i;
    const ty = tops[i]!;
    g.fillStyle(0x1b3f43, 0.92);
    g.fillRect(tx, ty, 1, baseY - ty);
    if (i === 0) {
      g.fillStyle(0x16373b, 0.92);
      g.fillRect(tx, ty, 1, baseY - ty);
    }
    if (i === w - 1) {
      g.fillStyle(x > 170 ? 0xc59a63 : 0x2c5452, x > 170 ? 0.35 : 0.9);
      g.fillRect(tx, ty, 1, baseY - ty);
    }
  }
  for (let i = 0; i < w; i += 1) {
    const tx = x + i;
    const ty = tops[i]!;
    const roll = rng();
    if (roll < 0.45) {
      g.fillStyle(0x2a5243, 0.9);
      g.fillRect(tx, ty - 1, 1, 2);
    }
    if (roll < 0.16) {
      g.fillStyle(0x4a7451, 0.85);
      g.fillRect(tx, ty - 1, 1, 1);
    }
    if (roll > 0.86) {
      g.fillStyle(0x9a7c58, 0.35);
      g.fillRect(tx, ty, 1, 1);
    }
  }
  for (let wy = top + 12; wy < baseY - 8; wy += 7) {
    for (let wx = x + 3; wx <= x + w - 4; wx += 5) {
      const col = wx - x;
      if (wy < tops[col]! + 3) continue;
      if (rng() < 0.45) continue;
      g.fillStyle(rng() < 0.2 ? 0x4f7f76 : 0x28504f, 0.9);
      g.fillRect(wx, wy, 1, 2);
    }
  }
  if (spec.antenna) {
    const ax = x + Math.floor(w / 2);
    drawPixelLine(g, ax, top - 10, ax, top + 3, 0x1b3f43, 0.95);
    g.fillStyle(0x9c6b4c, 0.85);
    g.fillRect(ax, top - 11, 1, 1);
  }
}

/** Ridge line of the sunlit hill that hosts the survivor traces. */
function hillRidgeY(x: number): number {
  const d = x - 394;
  return 137 + 0.0016 * d * d;
}

function drawBush(g: Graphics, cx: number, cy: number, r: number, rng: () => number): void {
  g.fillStyle(0x173528, 1);
  g.fillCircle(cx, cy, r);
  g.fillCircle(cx - Math.ceil(r * 0.6), cy + 1, Math.max(1, r * 0.6));
  g.fillStyle(0x2c5940, 1);
  g.fillCircle(cx + 1, cy - 1, Math.max(1, r * 0.75));
  g.fillStyle(0x4c7a4d, 1);
  g.fillCircle(cx + Math.round(r * 0.4), cy - Math.round(r * 0.35), Math.max(1, r * 0.42));
  for (let i = 0; i < r; i += 1) {
    g.fillStyle(rng() < 0.5 ? 0x6f9c56 : 0xa9c97a, 0.9);
    g.fillRect(
      cx + Math.round((rng() - 0.35) * r * 1.4),
      cy + Math.round((rng() - 0.6) * r),
      1,
      1,
    );
  }
}

function drawSurvivorHill(g: Graphics, rng: () => number): void {
  for (let x = HILL_START; x <= HILL_END; x += 1) {
    const ry = Math.round(hillRidgeY(x));
    g.fillStyle(0x1b403d, 1);
    g.fillRect(x, ry, 1, 190 - ry);
    g.fillStyle(0x214a43, 1);
    g.fillRect(x, ry + 2, 1, 5);
    const roll = rng();
    if (x >= 316 && x <= 430 && roll < 0.55) {
      g.fillStyle(0xc79c66, 0.55);
      g.fillRect(x, ry, 1, 1);
      g.fillStyle(0x3a6651, 0.9);
      g.fillRect(x, ry + 1, 1, 1);
    } else {
      g.fillStyle(0x35614f, 0.95);
      g.fillRect(x, ry, 1, 1);
      g.fillRect(x, ry + 1, 1, 1);
    }
    if (roll < 0.2) {
      g.fillStyle(0x163635, 0.9);
      g.fillRect(x, ry + 9 + Math.floor(rng() * 24), 1, 2 + Math.floor(rng() * 3));
    } else if (roll > 0.86) {
      g.fillStyle(0x2e5a47, 0.9);
      g.fillRect(x, ry + 5 + Math.floor(rng() * 18), 1, 2);
    } else if (roll > 0.97) {
      g.fillStyle(0x5c8656, 0.85);
      g.fillRect(x, ry + 3 + Math.floor(rng() * 14), 1, 1);
    }
  }
  drawBush(g, 368, 137, 4, rng);
  drawBush(g, 377, 135, 3, rng);
  drawBush(g, 452, 142, 4, rng);
  drawBush(g, 460, 144, 3, rng);
  drawBush(g, 290, 157, 4, rng);
}

const TERRACES: readonly { x: number; y: number; w: number }[] = [
  { x: 398, y: 141, w: 24 },
  { x: 403, y: 145, w: 32 },
  { x: 409, y: 149, w: 34 },
  { x: 415, y: 153, w: 32 },
  { x: 421, y: 157, w: 28 },
];

/** Stepped cultivated plots on the sun-facing slope, dotted with crops. */
function drawTerraces(g: Graphics, rng: () => number): void {
  for (const t of TERRACES) {
    const { x, y, w } = t;
    // bank shadow under the lip
    g.fillStyle(0x163233, 1);
    g.fillRect(x - 1, y + 2, w + 2, 2);
    // soil and crop rows
    g.fillStyle(0x3a4b3a, 1);
    g.fillRect(x, y, w, 2);
    g.fillStyle(0x5d7f4d, 1);
    g.fillRect(x, y + 1, w, 1);
    g.fillStyle(0x8aa95c, 1);
    g.fillRect(x, y, w, 1);
    // dawn light catches the left edge and top of each terrace
    g.fillStyle(0xe0b477, 0.72);
    g.fillRect(x, y, 1, 3);
    g.fillStyle(0xffd998, 0.28);
    g.fillRect(x + 1, y, Math.min(6, w - 2), 1);
    // crops
    for (let px = x + 2; px < x + w - 1; px += 3) {
      const roll = rng();
      g.fillStyle(roll < 0.5 ? 0xd9cd7c : roll < 0.8 ? 0xb5d17c : 0x436a45, 0.95);
      g.fillRect(px, y - 1, 1, 2);
      if (roll > 0.72) g.fillRect(px + 1, y, 1, 1);
    }
    for (let px = x + 6; px < x + w - 2; px += 9) {
      g.fillStyle(0x263e37, 0.85);
      g.fillRect(px, y + 1, 1, 1);
    }
  }
}

/** Tiny hillside settlement: three huts, window/door frames and lantern posts. */
function drawSettlement(g: Graphics): void {
  // Hut 1 (main shelter, chimney at the top-right)
  g.fillStyle(0x102a2c, 0.7);
  g.fillRect(313, 148, 18, 2);
  g.fillStyle(0x162b2e, 1);
  g.fillRect(316, 143, 12, 6);
  g.fillStyle(0x2a4543, 1);
  g.fillRect(316, 143, 1, 6);
  g.fillStyle(0x1e3437, 1);
  g.fillRect(314, 142, 16, 2);
  g.fillRect(316, 141, 12, 1);
  g.fillRect(318, 140, 8, 1);
  g.fillStyle(0xa58a62, 0.85);
  g.fillRect(318, 140, 5, 1);
  g.fillRect(316, 141, 2, 1);
  g.fillStyle(0x1a3033, 1);
  g.fillRect(325, 136, 2, 5);
  g.fillRect(324, 136, 4, 1);
  g.fillStyle(0x081417, 1);
  g.fillRect(317, 145, 3, 3);
  g.fillRect(324, 145, 3, 3);
  g.fillStyle(0x0a171a, 1);
  g.fillRect(321, 146, 2, 3);

  // Hut 2 (smaller cottage on the slope to the right)
  g.fillStyle(0x102a2c, 0.7);
  g.fillRect(334, 145, 14, 2);
  g.fillStyle(0x162b2e, 1);
  g.fillRect(335, 140, 11, 5);
  g.fillStyle(0x2a4543, 1);
  g.fillRect(335, 140, 1, 5);
  g.fillStyle(0x1e3437, 1);
  g.fillRect(334, 139, 13, 1);
  g.fillRect(336, 138, 9, 1);
  g.fillRect(338, 137, 5, 1);
  g.fillStyle(0xa58a62, 0.8);
  g.fillRect(338, 137, 4, 1);
  g.fillStyle(0x081417, 1);
  g.fillRect(336, 141, 3, 3);
  g.fillRect(341, 141, 3, 3);
  g.fillStyle(0x0a171a, 1);
  g.fillRect(339, 143, 2, 2);

  // Hut 3 (shed tucked on the lower-left slope)
  g.fillStyle(0x102a2c, 0.7);
  g.fillRect(302, 152, 9, 2);
  g.fillStyle(0x162b2e, 1);
  g.fillRect(303, 148, 7, 5);
  g.fillStyle(0x1e3437, 1);
  g.fillRect(302, 147, 9, 1);
  g.fillRect(305, 146, 4, 1);
  g.fillStyle(0xa58a62, 0.7);
  g.fillRect(305, 146, 3, 1);
  g.fillStyle(0x081417, 1);
  g.fillRect(305, 149, 3, 3);

  // Lantern posts (warm orbs are animated in drawLights)
  const posts: readonly { x: number; base: number; top: number; lx: number; ly: number }[] = [
    { x: 310, base: 151, top: 139, lx: 309, ly: 135 },
    { x: 349, base: 142, top: 130, lx: 348, ly: 126 },
    { x: 296, base: 155, top: 145, lx: 295, ly: 141 },
  ];
  for (const post of posts) {
    drawPixelLine(g, post.x, post.base, post.x, post.top, 0x20383a, 1);
    g.fillStyle(0x20383a, 1);
    g.fillRect(post.x - 1, post.top, 3, 1);
    g.fillStyle(0x2c3a3a, 1);
    g.fillRect(post.lx, post.ly - 1, 3, 1);
    g.fillRect(post.lx, post.ly + 3, 3, 1);
    g.fillStyle(0x3c3a30, 0.95);
    g.fillRect(post.lx, post.ly, 3, 3);
  }

  // Signal beacon mast on the right ridge (light + pulse rings in drawLights)
  const mastX = BEACON_X;
  const mastBase = Math.round(hillRidgeY(mastX)) + 1;
  drawPixelLine(g, mastX, mastBase, mastX, 107, 0x243d40, 1);
  g.fillStyle(0x243d40, 1);
  g.fillRect(mastX - 3, 115, 7, 1);
  g.fillRect(mastX - 2, 121, 5, 1);
  g.fillRect(mastX - 4, mastBase - 2, 9, 2);
  g.fillRect(mastX + 2, 110, 3, 2);
  g.fillStyle(0x7e6f58, 0.85);
  g.fillRect(mastX + 1, 109, 2, 1);
  g.fillRect(mastX, 118, 1, 7);
  g.fillStyle(0x2a2f2c, 1);
  g.fillRect(mastX - 1, 106, 3, 2);
}

function drawFarCity(g: Graphics, rng: () => number): void {
  for (const tower of FAR_TOWERS) drawFarTower(g, rng, tower);
  drawSurvivorHill(g, rng);
  drawTerraces(g, rng);
  drawSettlement(g);
}

interface SettlementLight {
  x: number;
  y: number;
  size: number;
  halo: number;
  color: number;
  base: number;
  speed: number;
  phase: number;
}

const SETTLEMENT_LIGHTS: readonly SettlementLight[] = [
  // warm windows of the three huts
  { x: 318, y: 146, size: 2, halo: 4.5, color: 0xffc857, base: 0.9, speed: 1.4, phase: 0.2 },
  { x: 325, y: 146, size: 2, halo: 4.5, color: 0xffc857, base: 0.85, speed: 1.7, phase: 1.6 },
  { x: 337, y: 142, size: 2, halo: 4, color: 0xffc857, base: 0.88, speed: 1.5, phase: 2.4 },
  { x: 342, y: 142, size: 2, halo: 4, color: 0xffc857, base: 0.82, speed: 1.9, phase: 0.9 },
  { x: 306, y: 150, size: 2, halo: 3.5, color: 0xffc857, base: 0.8, speed: 2.1, phase: 3.3 },
  // lantern orbs (larger halos, gentle flicker)
  { x: 310, y: 136, size: 2, halo: 6.5, color: 0xffd27a, base: 1, speed: 2.6, phase: 0.5 },
  { x: 349, y: 127, size: 2, halo: 6.5, color: 0xffd27a, base: 0.98, speed: 2.9, phase: 2 },
  { x: 296, y: 142, size: 2, halo: 5.5, color: 0xffd27a, base: 0.95, speed: 2.4, phase: 4.1 },
];

// ---------------------------------------------------------------------------
// Mid-ground overgrown towers, roof gardens, vines, saplings
// ---------------------------------------------------------------------------

interface CanopySpec {
  x: number;
  y: number;
  r: number;
}

interface MidTowerSpec {
  x: number;
  w: number;
  top: number;
  base: number;
  jag: number;
  canopies?: readonly CanopySpec[];
  antenna?: boolean;
  robotSprout?: boolean;
  saplingX?: number;
}

const MID_TOWERS: readonly MidTowerSpec[] = [
  {
    x: 16,
    w: 34,
    top: 128,
    base: 190,
    jag: 5,
    canopies: [
      { x: 28, y: 120, r: 8 },
      { x: 41, y: 123, r: 6 },
    ],
  },
  { x: 58, w: 28, top: 147, base: 188, jag: 3, robotSprout: true },
  {
    x: 92,
    w: 34,
    top: 123,
    base: 190,
    jag: 4,
    canopies: [
      { x: 103, y: 110, r: 11 },
      { x: 117, y: 114, r: 8 },
      { x: 95, y: 116, r: 6 },
    ],
  },
  { x: 132, w: 24, top: 149, base: 188, jag: 8, saplingX: 143 },
  {
    x: 164,
    w: 32,
    top: 137,
    base: 190,
    jag: 4,
    canopies: [
      { x: 176, y: 125, r: 10 },
      { x: 188, y: 129, r: 7 },
    ],
  },
  { x: 202, w: 24, top: 154, base: 188, jag: 4, canopies: [{ x: 214, y: 146, r: 6 }] },
  {
    x: 234,
    w: 26,
    top: 143,
    base: 188,
    jag: 5,
    antenna: true,
    canopies: [{ x: 246, y: 131, r: 8 }],
  },
  { x: 266, w: 22, top: 165, base: 188, jag: 3, canopies: [{ x: 275, y: 158, r: 6 }] },
  {
    x: 452,
    w: 28,
    top: 152,
    base: 190,
    jag: 4,
    canopies: [
      { x: 462, y: 144, r: 8 },
      { x: 474, y: 139, r: 9 },
    ],
  },
];

function drawLeafDab(g: Graphics, x: number, y: number, color: number, alpha = 1): void {
  g.fillStyle(color, alpha);
  g.fillRect(x, y, 2, 2);
  g.fillRect(x + 1, y - 1, 1, 1);
}

/** Hanging vine: 1px wobbly stem with paired pixel leaves. */
function drawHangingVine(g: Graphics, x: number, y: number, length: number, rng: () => number): void {
  let cx = x;
  for (let oy = 0; oy < length; oy += 1) {
    if (oy % 3 === 2 && rng() < 0.42) cx += rng() < 0.5 ? -1 : 1;
    g.fillStyle(0x1c3b2c, 1);
    g.fillRect(cx, y + oy, 1, 1);
    if (oy > 2 && oy % 5 === 0) {
      const side = rng() < 0.5 ? -1 : 1;
      const lx = side < 0 ? cx - 2 : cx + 1;
      const roll = rng();
      const color = roll < 0.42 ? 0x3c6b45 : roll < 0.78 ? 0x7da85e : 0xa9c97a;
      g.fillStyle(color, 1);
      g.fillRect(lx, y + oy, 2, 2);
      if (roll > 0.6) {
        g.fillStyle(0xa9c97a, 0.9);
        g.fillRect(lx + (side < 0 ? 0 : 1), y + oy, 1, 1);
      }
    }
  }
  g.fillStyle(0x7da85e, 1);
  g.fillRect(cx, y + length, 1, 2);
  g.fillStyle(0xa9c97a, 0.9);
  g.fillRect(cx + (rng() < 0.5 ? -1 : 1), y + length + 1, 1, 1);
}

function drawCanopy(g: Graphics, cx: number, cy: number, r: number, rng: () => number): void {
  g.fillStyle(0x17362a, 1);
  g.fillCircle(cx, cy, r);
  g.fillCircle(cx - Math.round(r * 0.55), cy + Math.round(r * 0.3), Math.max(2, Math.round(r * 0.6)));
  g.fillCircle(cx + Math.round(r * 0.55), cy + Math.round(r * 0.25), Math.max(2, Math.round(r * 0.62)));
  g.fillStyle(0x27503c, 1);
  g.fillCircle(cx + 1, cy - 1, Math.max(2, Math.round(r * 0.84)));
  g.fillCircle(cx + Math.round(r * 0.62), cy - Math.round(r * 0.2), Math.max(2, Math.round(r * 0.5)));
  g.fillStyle(0x3c6b45, 1);
  g.fillCircle(cx + Math.round(r * 0.28), cy - Math.round(r * 0.34), Math.max(1, Math.round(r * 0.55)));
  g.fillStyle(0x5d8f52, 1);
  g.fillCircle(cx + Math.round(r * 0.42), cy - Math.round(r * 0.45), Math.max(1, Math.round(r * 0.32)));
  const dabs = Math.max(4, Math.round(r * 1.3));
  for (let i = 0; i < dabs; i += 1) {
    const angle = rng() * Math.PI * 2;
    const dist = Math.sqrt(rng()) * r * 0.85;
    const px = Math.round(cx + Math.cos(angle) * dist);
    const py = Math.round(cy + Math.sin(angle) * dist * 0.85);
    const roll = rng();
    g.fillStyle(roll < 0.45 ? 0x7da85e : roll < 0.8 ? 0xa9c97a : 0x214437, 0.9);
    g.fillRect(px, py, 1 + (roll < 0.25 ? 1 : 0), 1);
  }
}

/** Small sapling: thin bent stem with bright leaf pairs (drawn rooted upward from baseY). */
function drawSapling(g: Graphics, x: number, baseY: number, height: number, rng: () => number): void {
  let cx = x;
  for (let i = 0; i < height; i += 1) {
    if (i > 0 && i % 3 === 2) cx += rng() < 0.5 ? -1 : 1;
    g.fillStyle(i < height * 0.5 ? 0x4b7a44 : 0x7da85e, 1);
    g.fillRect(cx, baseY - i, 1, 1);
  }
  const topY = baseY - height;
  g.fillStyle(0x5d8f52, 1);
  g.fillRect(cx - 2, topY + 3, 2, 2);
  g.fillRect(cx + 1, topY + 4, 2, 2);
  g.fillStyle(0x7da85e, 1);
  g.fillRect(cx - 3, topY + 2, 2, 2);
  g.fillRect(cx + 2, topY + 2, 2, 2);
  g.fillRect(cx, topY, 2, 2);
  g.fillStyle(0xa9c97a, 1);
  g.fillRect(cx - 3, topY + 1, 2, 2);
  g.fillRect(cx + 2, topY + 1, 1, 1);
  g.fillRect(cx + 1, topY - 1, 1, 2);
  g.fillStyle(0xd4e3a4, 1);
  g.fillRect(cx - 3, topY + 1, 1, 1);
}

/** Wrecked maintenance robot on a roof garden, with a sapling growing through it. */
function drawRobotSprout(g: Graphics, rng: () => number, x: number, roofY: number): void {
  const by = roofY + 1;
  g.fillStyle(0x0c1f23, 0.8);
  g.fillRect(x - 1, by - 1, 13, 2);
  g.fillStyle(0x2a4148, 1);
  g.fillRect(x, by - 6, 11, 5);
  g.fillRect(x - 2, by - 4, 2, 2);
  g.fillRect(x + 10, by - 5, 2, 1);
  g.fillStyle(0x3d5a60, 1);
  g.fillRect(x + 1, by - 6, 9, 1);
  g.fillStyle(0x1a3036, 1);
  g.fillRect(x, by - 2, 11, 1);
  g.fillStyle(0x16191b, 1);
  g.fillRect(x + 2, by - 5, 5, 3);
  g.fillStyle(0x223b40, 1);
  g.fillRect(x + 3, by - 4, 2, 1);
  g.fillStyle(0x9c5636, 0.85);
  g.fillRect(x + 8, by - 4, 2, 2);
  g.fillRect(x + 8, by - 5, 1, 1);
  // sapling grows out of the cracked casing
  drawSapling(g, x + 4, by - 5, 10, rng);
  // leaf poking out of the dead visor
  drawLeafDab(g, x + 3, by - 4, 0xa9c97a);
  g.fillStyle(0x7da85e, 1);
  g.fillRect(x + 3, by - 3, 2, 1);
}

function drawMidTower(g: Graphics, rng: () => number, spec: MidTowerSpec): void {
  const { x, w, top, base, jag } = spec;
  const tops: number[] = [];
  let cursor = 0;
  while (cursor < w) {
    const segW = Math.min(w - cursor, 4 + Math.floor(rng() * 5));
    const off = Math.floor(rng() * (jag + 1));
    for (let i = 0; i < segW; i += 1) tops.push(top + off);
    cursor += segW;
  }
  const roofAvg = Math.round(tops.reduce((sum, v) => sum + v, 0) / Math.max(1, tops.length));

  // Dark body columns with shaded left flank and a lit right edge.
  for (let i = 0; i < w; i += 1) {
    const tx = x + i;
    const ty = tops[i]!;
    g.fillStyle(0x112c30, 1);
    g.fillRect(tx, ty, 1, base - ty);
    if (i < 2) {
      g.fillStyle(0x0b2227, 1);
      g.fillRect(tx, ty, 1, base - ty);
    }
    if (i === w - 1) {
      g.fillStyle(0x1c4242, 1);
      g.fillRect(tx, ty + 1, 1, base - ty - 1);
    }
  }

  // Mossy, broken roofline catching warm dawn pixels.
  for (let i = 0; i < w; i += 1) {
    const tx = x + i;
    const ty = tops[i]!;
    const roll = rng();
    if (roll < 0.62) {
      g.fillStyle(0x2b5541, 1);
      g.fillRect(tx, ty, 1, 1);
      g.fillRect(tx + (roll < 0.3 ? 0 : 1), ty + 1, 1, 1);
    }
    if (roll < 0.24) {
      g.fillStyle(0x7da85e, 1);
      g.fillRect(tx, ty - 1, 1, 1);
    }
    if (roll > 0.84) {
      g.fillStyle(0x0b2227, 1);
      g.fillRect(tx, ty + 1, 1, 2 + Math.floor(rng() * 3));
    }
    if (roll > 0.42 && roll < 0.72) {
      g.fillStyle(0xd0a068, 0.4);
      g.fillRect(tx, ty, 1, 1);
    }
  }

  // Faint floor seams.
  for (let fy = top + 14; fy < base - 4; fy += 14) {
    g.fillStyle(0x0c2429, 0.85);
    g.fillRect(x + 2, fy, w - 4, 1);
  }

  // Windows: most dark, some shattered glass glints, some taken over by moss.
  for (let wy = top + 8; wy < base - 9; wy += 8) {
    for (let wx = x + 4; wx <= x + w - 7; wx += 6) {
      const col = wx - x;
      if (wy < tops[col]! + 3) continue;
      const roll = rng();
      if (roll < 0.16) continue;
      g.fillStyle(0x081a1e, 1);
      g.fillRect(wx, wy, 3, 4);
      g.fillStyle(0x123237, 1);
      g.fillRect(wx, wy, 3, 1);
      if (roll < 0.42) {
        g.fillStyle(0x9adfd4, 0.55);
        g.fillRect(wx + (roll < 0.28 ? 0 : 2), wy + 1, 1, 2);
        g.fillStyle(0xd6f4ee, 0.5);
        g.fillRect(wx + 1, wy + (roll < 0.35 ? 1 : 2), 1, 1);
      } else if (roll < 0.58) {
        g.fillStyle(0x3c6b45, 0.9);
        g.fillRect(wx + 2, wy + 2, 1, 2);
        g.fillRect(wx + 1, wy + 3, 1, 1);
      }
    }
  }

  // Long vines spilling down from the roofline.
  const vineCount = 1 + Math.floor(rng() * 2);
  for (let v = 0; v < vineCount; v += 1) {
    const vx = x + 2 + Math.floor(rng() * Math.max(1, w - 4));
    const vy = tops[vx - x]!;
    const len = 10 + Math.floor(rng() * 28);
    drawHangingVine(g, vx, vy, len, rng);
  }

  if (spec.antenna) {
    const ax = x + w - 4;
    drawPixelLine(g, ax, roofAvg - 12, ax, roofAvg - 1, 0x16363a, 1);
    g.fillStyle(0x16363a, 1);
    g.fillRect(ax - 2, roofAvg - 8, 5, 1);
    g.fillStyle(0x9c6b4c, 0.85);
    g.fillRect(ax, roofAvg - 13, 1, 1);
  }

  // Roof gardens: trunks first, then leafy canopies.
  if (spec.canopies) {
    for (const canopy of spec.canopies) {
      const trunkTop = canopy.y + Math.round(canopy.r * 0.5);
      const trunkLen = Math.max(2, roofAvg + 2 - trunkTop);
      g.fillStyle(0x2c2a22, 1);
      g.fillRect(canopy.x - 1, trunkTop, 3, trunkLen);
      g.fillStyle(0x4b3d2b, 1);
      g.fillRect(canopy.x - 1, trunkTop, 1, trunkLen);
      g.fillRect(canopy.x + 2, trunkTop + 2, 2, 1);
    }
    for (const canopy of spec.canopies) drawCanopy(g, canopy.x, canopy.y, canopy.r, rng);
  }

  if (spec.robotSprout) {
    drawRobotSprout(g, rng, x + w - 15, roofAvg);
  } else if (spec.saplingX !== undefined) {
    drawSapling(g, spec.saplingX, roofAvg, 10, rng);
  }
}

function drawMidCity(g: Graphics, rng: () => number): void {
  for (const tower of MID_TOWERS) drawMidTower(g, rng, tower);
}

// ---------------------------------------------------------------------------
// Company tower interior frame: server rack, mullion, cracks, thick vines
// ---------------------------------------------------------------------------

function drawInterior(g: Graphics): void {
  // Left interior wall with the still-running server rack recess.
  g.fillStyle(0x050f12, 1);
  g.fillRect(0, 10, 24, 176);
  g.fillStyle(0x0a1a1e, 1);
  g.fillRect(2, 10, 19, 176);
  g.fillStyle(0x0f2428, 1);
  g.fillRect(2, 10, 1, 176);
  g.fillStyle(0x1a3538, 1);
  g.fillRect(20, 10, 1, 176);
  g.fillStyle(0x8f6e4a, 0.55);
  g.fillRect(21, 10, 1, 176);
  g.fillStyle(0x6c543c, 0.35);
  g.fillRect(22, 10, 1, 176);
  for (const sy of [54, 128, 154]) {
    g.fillStyle(0x061114, 1);
    g.fillRect(3, sy, 17, 1);
    g.fillStyle(0x173034, 1);
    g.fillRect(3, sy + 1, 17, 1);
    g.fillStyle(0x1e3a3c, 1);
    g.fillRect(5, sy + 4, 1, 1);
    g.fillRect(17, sy + 4, 1, 1);
  }
  // Rack frame + dark backplane (LEDs blink on the separate layer in front).
  g.fillStyle(0x02080a, 1);
  g.fillRect(3, 26, 18, 101);
  g.fillStyle(0x142c30, 1);
  g.fillRect(3, 26, 18, 1);
  g.fillRect(3, 126, 18, 1);
  g.fillRect(3, 26, 1, 101);
  g.fillRect(20, 26, 1, 101);
  g.fillStyle(0x061115, 1);
  g.fillRect(4, 27, 16, 99);
  for (let sy = 33; sy < 123; sy += 8) {
    g.fillStyle(0x0d2025, 1);
    g.fillRect(4, sy, 16, 1);
  }
  g.fillStyle(0x050f12, 1);
  for (let i = 0; i < 4; i += 1) g.fillRect(7, 164 + i * 3, 9, 1);

  // Right interior wall sliver, catching warm rim light from the dawn.
  g.fillStyle(0x050f12, 1);
  g.fillRect(470, 10, 10, 176);
  g.fillStyle(0x0a1a1e, 1);
  g.fillRect(472, 10, 8, 176);
  g.fillStyle(0x1a3538, 1);
  g.fillRect(471, 10, 1, 176);
  g.fillStyle(0x8f6e4a, 0.5);
  g.fillRect(470, 10, 1, 176);

  // Panoramic window mullion dividing the cracked pane from the open vista.
  g.fillStyle(0x061216, 1);
  g.fillRect(236, 10, 4, 176);
  g.fillStyle(0x102428, 1);
  g.fillRect(237, 10, 2, 176);
  g.fillStyle(0x2a4a4b, 1);
  g.fillRect(239, 10, 1, 176);
  g.fillStyle(0xa37c55, 0.45);
  g.fillRect(240, 10, 1, 176);
  for (const by of [34, 76, 118, 160]) {
    g.fillStyle(0x1f3b3d, 1);
    g.fillRect(238, by, 1, 1);
  }

  // Window sill / ledge that the hero stands on.
  g.fillStyle(0x061115, 1);
  g.fillRect(0, 181, W, 5);
  g.fillStyle(0x1f3b3d, 1);
  g.fillRect(0, 181, W, 1);
  g.fillStyle(0x0e2226, 1);
  g.fillRect(0, 182, W, 1);
  g.fillStyle(0xc9924f, 0.35);
  g.fillRect(288, 181, 132, 1);
}

const GLASS_CRACKS: readonly (readonly { x: number; y: number }[])[] = [
  [
    { x: 235, y: 46 },
    { x: 224, y: 38 },
    { x: 216, y: 28 },
    { x: 206, y: 23 },
  ],
  [
    { x: 224, y: 38 },
    { x: 210, y: 43 },
    { x: 202, y: 53 },
    { x: 192, y: 57 },
  ],
  [
    { x: 235, y: 46 },
    { x: 246, y: 35 },
    { x: 258, y: 30 },
    { x: 263, y: 21 },
  ],
  [
    { x: 246, y: 35 },
    { x: 254, y: 45 },
    { x: 252, y: 55 },
  ],
  [
    { x: 241, y: 108 },
    { x: 252, y: 117 },
    { x: 262, y: 130 },
    { x: 274, y: 138 },
  ],
  [
    { x: 252, y: 117 },
    { x: 248, y: 131 },
  ],
  [
    { x: 235, y: 112 },
    { x: 222, y: 121 },
    { x: 212, y: 134 },
    { x: 198, y: 140 },
  ],
  [
    { x: 400, y: 11 },
    { x: 396, y: 24 },
    { x: 404, y: 32 },
    { x: 398, y: 43 },
  ],
  [
    { x: 396, y: 24 },
    { x: 386, y: 30 },
  ],
  [
    { x: 330, y: 11 },
    { x: 338, y: 22 },
    { x: 334, y: 30 },
  ],
];

const GLASS_GLINTS: readonly { x: number; y: number; alpha: number }[] = [
  { x: 235, y: 46, alpha: 0.6 },
  { x: 241, y: 108, alpha: 0.55 },
  { x: 400, y: 11, alpha: 0.45 },
  { x: 216, y: 28, alpha: 0.4 },
  { x: 262, y: 130, alpha: 0.4 },
  { x: 404, y: 32, alpha: 0.35 },
];

const BEAM_VINES: readonly { x: number; len: number }[] = [
  { x: 186, len: 26 },
  { x: 300, len: 18 },
  { x: 458, len: 24 },
];

const LEDGE_TUFTS: readonly { x: number; tall: number }[] = [
  { x: 102, tall: 5 },
  { x: 146, tall: 4 },
  { x: 304, tall: 5 },
  { x: 418, tall: 6 },
];

/** Thick foreground vine climbing a frame post or wall, with leafy side shoots. */
function drawClimbingVine(
  g: Graphics,
  rng: () => number,
  xCenter: number,
  yBottom: number,
  yTop: number,
  amp: number,
  waves: number,
  phase: number,
  leafEvery = 6,
): void {
  const span = Math.max(1, yBottom - yTop);
  let nextLeafAt = yBottom - 5;
  for (let y = yBottom; y >= yTop; y -= 1) {
    const t = (yBottom - y) / span;
    const cx = Math.round(xCenter + Math.sin(t * Math.PI * 2 * waves + phase) * amp);
    g.fillStyle(0x18382b, 1);
    g.fillRect(cx - 1, y, 3, 1);
    g.fillStyle(0x2f5a3f, 1);
    g.fillRect(cx, y, 2, 1);
    if (rng() < 0.32) {
      g.fillStyle(0x5d8f52, 1);
      g.fillRect(cx + 1, y, 1, 1);
    }
    if (y <= nextLeafAt) {
      nextLeafAt = y - leafEvery - Math.floor(rng() * 3);
      const side = rng() < 0.5 ? -1 : 1;
      const lx = side < 0 ? cx - 4 : cx + 2;
      const ly = y - 2;
      g.fillStyle(side > 0 ? 0x4f7f4b : 0x34613f, 1);
      g.fillRect(lx, ly, 2, 2);
      g.fillRect(lx + (side > 0 ? 1 : -1), ly - 1, 2, 2);
      g.fillStyle(0x7da85e, 1);
      g.fillRect(lx + (side > 0 ? 1 : 0), ly, 2, 1);
      g.fillRect(lx + (side > 0 ? 2 : -2), ly - 1, 1, 1);
      g.fillStyle(0xa9c97a, 1);
      g.fillRect(lx + (side > 0 ? 2 : -2), ly - 2, 1, 1);
    }
  }
  const topX = Math.round(xCenter + Math.sin(Math.PI * 2 * waves + phase) * amp);
  g.fillStyle(0x34613f, 1);
  g.fillRect(topX - 2, yTop - 3, 2, 2);
  g.fillRect(topX + 1, yTop - 3, 2, 2);
  g.fillStyle(0x7da85e, 1);
  g.fillRect(topX - 3, yTop - 4, 2, 2);
  g.fillRect(topX + 1, yTop - 5, 2, 2);
  g.fillStyle(0xa9c97a, 1);
  g.fillRect(topX - 1, yTop - 5, 2, 2);
  g.fillRect(topX + 2, yTop - 5, 1, 1);
}

function drawGrassTuft(g: Graphics, rng: () => number, x: number, baseY: number, tall: number): void {
  for (let i = 0; i < 5; i += 1) {
    const bx = x + i * 2 - 2;
    const h = Math.max(2, tall - 2 + Math.floor(rng() * 4));
    const lean = i % 2 === 0 ? -1 : 1;
    for (let j = 0; j < h; j += 1) {
      const px = bx + (j > h * 0.55 ? lean : 0);
      g.fillStyle(i % 2 === 0 ? 0x2f5a3f : 0x4f7f4b, 1);
      g.fillRect(px, baseY - j, 1, 1);
    }
    if (rng() < 0.55) {
      g.fillStyle(0x8fbf6a, 1);
      g.fillRect(bx + lean, baseY - h, 1, 1);
    }
  }
  g.fillStyle(0x7da85e, 1);
  g.fillRect(x + 2, baseY - tall, 2, 1);
  g.fillStyle(0xa9c97a, 1);
  g.fillRect(x + 2, baseY - tall - 1, 1, 1);
}

function drawFrame(g: Graphics, rng: () => number): void {
  // 1. Cracked glass pane overlay: thin pale-cyan fractures with tiny glints.
  for (const chain of GLASS_CRACKS) {
    for (let i = 1; i < chain.length; i += 1) {
      const a = chain[i - 1]!;
      const b = chain[i]!;
      drawPixelLine(g, a.x, a.y, b.x, b.y, 0xbfe6dd, 0.26);
    }
    const origin = chain[0]!;
    g.fillStyle(0xbfe6dd, 0.16);
    g.fillRect(origin.x - 1, origin.y - 1, 3, 3);
    g.fillStyle(0xe6fbf5, 0.5);
    g.fillRect(origin.x, origin.y, 1, 1);
  }
  for (const glint of GLASS_GLINTS) {
    g.fillStyle(0xe8fbf5, glint.alpha);
    g.fillRect(glint.x, glint.y, 1, 1);
  }

  // 2. Soffit beam across the top of the panorama.
  g.fillStyle(0x040c0f, 1);
  g.fillRect(0, 0, W, 11);
  g.fillStyle(0x0c1e22, 1);
  g.fillRect(0, 2, W, 6);
  g.fillStyle(0x061115, 1);
  g.fillRect(0, 2, W, 1);
  g.fillStyle(0x1c3639, 1);
  g.fillRect(0, 8, W, 1);
  g.fillStyle(0x08171a, 1);
  g.fillRect(0, 9, W, 2);
  for (let sx = 40; sx < W; sx += 84) {
    g.fillStyle(0x061216, 1);
    g.fillRect(sx, 2, 1, 6);
    g.fillStyle(0x244144, 1);
    g.fillRect(sx + 4, 5, 1, 1);
  }
  // Moss fringe growing along the beam underside.
  for (let x = 0; x < W; x += 1) {
    const roll = rng();
    if (roll < 0.3) {
      g.fillStyle(0x1c3b2c, 1);
      g.fillRect(x, 11, 1, 1 + (roll < 0.12 ? 1 : 0));
    } else if (roll > 0.93) {
      g.fillStyle(0x3c6b45, 1);
      g.fillRect(x, 11, 1, 1);
      if (rng() < 0.5) g.fillRect(x, 12, 1, 1);
    }
  }
  for (const hang of BEAM_VINES) drawHangingVine(g, hang.x, 10, hang.len, rng);

  // 3. Thick vines taking over the interior frame and wrapping the mullion.
  drawClimbingVine(g, rng, 10, 184, 12, 3, 2.2, 0.4, 7);
  drawClimbingVine(g, rng, 239, 184, 82, 2, 1.1, 1.3, 7);
  drawClimbingVine(g, rng, 475, 184, 12, 2, 2.1, 2.2, 7);
  // A tendril creeping across the server rack.
  for (let i = 0; i < 18; i += 1) {
    const tx = 11 + i;
    const ty = 62 + Math.round(Math.sin(i * 0.55) * 3);
    g.fillStyle(0x2f5a3f, 1);
    g.fillRect(tx, ty, 1, 1);
    if (i % 4 === 2) {
      g.fillStyle(0x4f7f4b, 1);
      g.fillRect(tx, ty - 2, 2, 2);
      g.fillStyle(0x7da85e, 1);
      g.fillRect(tx + 1, ty - 2, 1, 1);
    }
  }
  // Sapling sprouting from the top of the still-running rack.
  drawSapling(g, 16, 26, 11, rng);

  // 4. Grass and small sprouts breaking through the ledge seam.
  for (const tuft of LEDGE_TUFTS) drawGrassTuft(g, rng, tuft.x, 183, tuft.tall);
  for (let x = 24; x < W; x += 1) {
    const roll = rng();
    if (roll < 0.2) {
      g.fillStyle(0x234b36, 0.9);
      g.fillRect(x, 180, 1, 2);
    } else if (roll < 0.26) {
      g.fillStyle(0x5d8f52, 0.8);
      g.fillRect(x, 180, 1, 1);
    }
  }
}

// ---------------------------------------------------------------------------
// Hero silhouette + scarf
// ---------------------------------------------------------------------------

function drawScarfTail(
  g: Graphics,
  startX: number,
  startY: number,
  length: number,
  wave: number,
  droop: number,
  alternate: boolean,
): void {
  const segments = 5;
  let tipX = startX;
  let tipY = startY;
  for (let i = 0; i < segments; i += 1) {
    const t = (i + 1) / segments;
    const x = startX - Math.round(length * t);
    const y =
      startY + Math.round(Math.sin(wave - i * 0.8) * (0.4 + i * 0.6)) + droop * i;
    const segW = Math.max(1, tipX - x);
    const thickness = i < 2 ? 3 : i < 4 ? 2 : 1;
    g.fillStyle(alternate ? 0x8f5f2a : 0xb3772f, 1);
    g.fillRect(x, y, segW, thickness + 1);
    g.fillStyle(alternate ? 0xa66d2c : 0xc98a35, 1);
    g.fillRect(x, y, segW, thickness);
    g.fillStyle(alternate ? 0xc98a35 : 0xffc857, 0.95);
    g.fillRect(x, y, segW, 1);
    tipX = x;
    tipY = y;
  }
  // Forked, fluttering scarf tip.
  g.fillStyle(alternate ? 0x6f4a24 : 0x9c6329, 1);
  g.fillRect(tipX - 2, tipY + 2, 3, 1);
  g.fillStyle(alternate ? 0xa66d2c : 0xe0a346, 1);
  g.fillRect(tipX - 3, tipY - 1, 2, 1);
}

/** Protagonist seen from behind at the sill: cream hood/coat, amber scarf, dark legs. */
function drawHero(
  g: Graphics,
  x: number,
  feetY: number,
  time: number,
  walking: boolean,
  walkPhase: number,
): void {
  g.clear();
  const bob = walking ? (Math.abs(Math.sin(walkPhase * 2)) > 0.55 ? -1 : 0) : 0;
  const stride = walking ? Math.round(Math.sin(walkPhase) * 2) : 0;
  const liftBack = walking && Math.sin(walkPhase) > 0.4 ? 1 : 0;
  const liftFront = walking && Math.sin(walkPhase) < -0.4 ? 1 : 0;

  // Ground shadow on the sill.
  g.fillStyle(0x041013, 0.55);
  g.fillRect(x - 8, feetY - 1, 17, 2);

  // Scarf tails trailing left on the dawn breeze (behind the body).
  const tailWave = time * 2.7;
  drawScarfTail(g, x - 5, feetY - 27 + bob, 12, tailWave + 1.1, 1, true);
  drawScarfTail(g, x - 5, feetY - 29 + bob, 18, tailWave, 0, false);

  // Dark legs and boots.
  const legTop = feetY - 14;
  g.fillStyle(0x22383d, 1);
  g.fillRect(x - 4 - stride, legTop, 3, 10 - liftBack);
  g.fillRect(x + 1 + stride, legTop, 3, 10 - liftFront);
  g.fillStyle(0x3d5658, 0.9);
  g.fillRect(x - 4 - stride, legTop, 1, 4);
  g.fillRect(x + 1 + stride, legTop, 1, 4);
  g.fillStyle(0x0b1619, 1);
  g.fillRect(x - 5 - stride, feetY - 4 - liftBack, 5, 4);
  g.fillRect(x + 1 + stride, feetY - 4 - liftFront, 5, 4);
  g.fillStyle(0x264044, 0.9);
  g.fillRect(x - 5 - stride, feetY - 4 - liftBack, 5, 1);
  g.fillRect(x + 1 + stride, feetY - 4 - liftFront, 5, 1);

  // Hood silhouette edge (keeps the figure readable against the skyline).
  g.fillStyle(0x0a181b, 0.92);
  g.fillCircle(x, feetY - 38 + bob, 8);
  g.fillRect(x - 7, feetY - 30 + bob, 14, 16);
  g.fillRect(x - 6, feetY - 30 + bob, 12, 1);

  // Cream hooded coat: shaded on the windward left, warm-lit on the right edge.
  g.fillStyle(0xa9b6ae, 1);
  g.fillRect(x - 6, feetY - 29 + bob, 4, 15);
  g.fillStyle(0xdcdacb, 1);
  g.fillRect(x - 2, feetY - 29 + bob, 6, 15);
  g.fillRect(x - 5, feetY - 30 + bob, 10, 1);
  g.fillStyle(0xe9e6d8, 1);
  g.fillRect(x + 3, feetY - 29 + bob, 2, 15);
  g.fillStyle(0xfff1cf, 1);
  g.fillRect(x + 4, feetY - 28 + bob, 2, 13);
  g.fillRect(x + 3, feetY - 30 + bob, 2, 2);
  // Hem shadow and side seam.
  g.fillStyle(0x8f9b98, 1);
  g.fillRect(x - 6, feetY - 15 + bob, 11, 1);
  g.fillStyle(0x6f807e, 1);
  g.fillRect(x - 6, feetY - 14 + bob, 11, 1);
  g.fillStyle(0x85938f, 1);
  g.fillRect(x - 4, feetY - 24 + bob, 1, 6);

  // Hood dome (seen from behind), lit from the sun ahead.
  g.fillStyle(0x0a181b, 0.95);
  g.fillCircle(x, feetY - 38 + bob, 7.5);
  g.fillStyle(0xe6e4d5, 1);
  g.fillCircle(x, feetY - 38 + bob, 7);
  g.fillStyle(0x9faea8, 1);
  g.fillCircle(x - 2, feetY - 36 + bob, 4.5);
  g.fillStyle(0xbac5bc, 1);
  g.fillCircle(x - 1, feetY - 36.5 + bob, 4.5);
  g.fillStyle(0xeceadc, 1);
  g.fillCircle(x + 1, feetY - 39 + bob, 5.5);
  g.fillStyle(0xfff7e4, 1);
  g.fillCircle(x + 2.5, feetY - 40.5 + bob, 3.4);
  g.fillStyle(0x8e9d99, 1);
  g.fillRect(x - 2, feetY - 33 + bob, 4, 1);
  g.fillRect(x - 1, feetY - 32 + bob, 2, 1);
  g.fillStyle(0xffdf9f, 1);
  g.fillRect(x + 6, feetY - 40 + bob, 1, 3);
  g.fillRect(x + 5, feetY - 43 + bob, 1, 2);

  // Amber scarf wrapped around the neck, knotted at the back-left.
  g.fillStyle(0x7e5328, 1);
  g.fillRect(x - 6, feetY - 30 + bob, 12, 5);
  g.fillStyle(0xc98a35, 1);
  g.fillRect(x - 5, feetY - 30 + bob, 11, 3);
  g.fillStyle(0xffc857, 1);
  g.fillRect(x + 1, feetY - 30 + bob, 4, 2);
  g.fillStyle(0xe0a346, 1);
  g.fillRect(x - 5, feetY - 28 + bob, 8, 1);
  g.fillStyle(0xa66d2c, 1);
  g.fillRect(x - 7, feetY - 29 + bob, 3, 3);
  g.fillStyle(0xffc857, 0.9);
  g.fillRect(x - 7, feetY - 29 + bob, 2, 1);
}

// ---------------------------------------------------------------------------
// Animated particle / light specs
// ---------------------------------------------------------------------------

interface StarSpec {
  x: number;
  y: number;
  phase: number;
  speed: number;
  base: number;
  color: number;
  big: boolean;
}

interface MoteSpec {
  x: number;
  y: number;
  speed: number;
  freq: number;
  phase: number;
  amp: number;
  color: number;
  alpha: number;
  kind: 'leaf' | 'pollen';
}

interface LedSpec {
  x: number;
  y: number;
  color: number;
  hot: number;
  speed: number;
  phase: number;
  dead: boolean;
}

const BIRDS: readonly { x: number; y: number; speed: number; flap: number; phase: number }[] = [
  { x: 52, y: 56, speed: 10.5, flap: 3.2, phase: 0.3 },
  { x: 136, y: 40, speed: 8.5, flap: 2.8, phase: 1.7 },
  { x: 228, y: 68, speed: 12.5, flap: 3.6, phase: 3.1 },
  { x: 12, y: 80, speed: 9.5, flap: 3, phase: 4.4 },
];

const LEAF_COLORS: readonly number[] = [0x9cc070, 0x7da85e, 0xb6cf82, 0xd9b86a];
const POLLEN_COLORS: readonly number[] = [0xffe1a0, 0xd7f0e8, 0xfff3cf];

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

export class EndingScene extends Phaser.Scene {
  private controls!: InputService;
  private audio!: AudioService;

  private slotId = 1;
  private stage = 0;
  private exiting = false;
  private clockMs = 0;
  private confirmReadyAt = 0;
  private autoAdvanceAt = 0;
  private walkStartMs = -1;
  private finishBoost = 0;

  private skyG!: Graphics;
  private starsG!: Graphics;
  private cloudG!: Graphics;
  private farG!: Graphics;
  private smokeG!: Graphics;
  private lightG!: Graphics;
  private birdG!: Graphics;
  private midG!: Graphics;
  private interiorG!: Graphics;
  private ledG!: Graphics;
  private frameG!: Graphics;
  private moteG!: Graphics;
  private heroG!: Graphics;
  private bandG!: Graphics;
  private markerG!: Graphics;

  private lineTexts: Phaser.GameObjects.Text[] = [];
  private clearText!: Phaser.GameObjects.Text;
  private promptAdvance!: Phaser.GameObjects.Text;
  private promptFinal!: Phaser.GameObjects.Text;

  private stars: StarSpec[] = [];
  private motes: MoteSpec[] = [];
  private leds: LedSpec[] = [];

  constructor() {
    super('Ending');
  }

  init(data?: { slotId?: number }): void {
    const raw = data?.slotId;
    const slot = typeof raw === 'number' && Number.isInteger(raw) ? raw : 1;
    this.slotId = Math.min(MAX_SLOTS, Math.max(1, slot));
    this.resetTransientState();
  }

  create(): void {
    const services = getServices(this);
    this.controls = services.input;
    this.audio = services.audio;
    this.resetTransientState();

    const rng = mulberry32(SCENE_SEED);

    // Build the scene layers back-to-front by depth; static art is painted
    // once, while dynamic layers are redrawn from the shared clock in update().
    this.skyG = this.add.graphics().setDepth(0);
    this.starsG = this.add.graphics().setDepth(0.5);
    this.cloudG = this.add.graphics().setDepth(1);
    this.farG = this.add.graphics().setDepth(2);
    this.smokeG = this.add.graphics().setDepth(2.2);
    this.lightG = this.add.graphics().setDepth(2.4);
    this.birdG = this.add.graphics().setDepth(2.6);
    this.midG = this.add.graphics().setDepth(3);
    this.interiorG = this.add.graphics().setDepth(4);
    this.ledG = this.add.graphics().setDepth(4.3);
    this.frameG = this.add.graphics().setDepth(5);
    this.moteG = this.add.graphics().setDepth(6);
    this.heroG = this.add.graphics().setDepth(7);

    this.buildStars(rng);
    this.buildMotes(rng);
    this.buildLeds(rng);
    drawSky(this.skyG, rng);
    drawFarCity(this.farG, rng);
    drawMidCity(this.midG, rng);
    drawInterior(this.interiorG);
    drawFrame(this.frameG, rng);
    this.buildUi(services.version);

    // First frame: line 0 is revealed immediately; later lines follow by
    // input or the auto timer (both handled in update()).
    this.stage = 0;
    this.confirmReadyAt = INITIAL_INPUT_LOCK_MS;
    this.autoAdvanceAt = ENDING_LINE_INTERVAL_MS;
    this.revealLine(0, true);
    this.renderFrame(0);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown);
    this.audio.play('uiConfirm', { volume: 0.45 });
    this.cameras.main.fadeIn(FADE_IN_MS, 5, 9, 11);
  }

  update(_time: number, deltaMs: number): void {
    if (!this.sys.isActive() || this.exiting) return;
    const dt = Math.min(Math.max(0, deltaMs), 250);
    this.clockMs += dt;

    // Back/pause (Esc, gamepad B or Start) returns to the title at any time.
    if (this.controls.wasPressed('back') || this.controls.wasPressed('pause')) {
      this.audio.play('uiBack', { volume: 0.6 });
      this.exitToTitle();
      return;
    }

    if (this.controls.wasPressed('confirm') && this.clockMs >= this.confirmReadyAt) {
      if (this.stage >= LINE_COUNT) {
        this.audio.play('uiConfirm', { volume: 0.6 });
        this.exitToStageSelect();
        return;
      }
      this.advanceStage(true);
    } else if (this.stage < LINE_COUNT && this.clockMs >= this.autoAdvanceAt) {
      this.advanceStage(false);
    }

    this.renderFrame(this.clockMs / 1000);
  }

  private resetTransientState(): void {
    this.stage = 0;
    this.exiting = false;
    this.clockMs = 0;
    this.confirmReadyAt = 0;
    this.autoAdvanceAt = 0;
    this.walkStartMs = -1;
    this.finishBoost = 0;
    this.lineTexts = [];
    this.stars = [];
    this.motes = [];
    this.leds = [];
  }

  private readonly handleShutdown = (): void => {
    // Scene tweens/graphics are destroyed with the scene; drop references so
    // a later restart can never draw into destroyed objects.
    this.lineTexts = [];
    this.stars = [];
    this.motes = [];
    this.leds = [];
    this.exiting = true;
  };

  // --- UI construction ------------------------------------------------------

  private buildUi(version: string): void {
    this.bandG = this.add.graphics().setDepth(10);
    this.markerG = this.add.graphics().setDepth(11);
    this.drawBand(this.bandG);

    // Understated heading tab in the top-left corner.
    const title = this.add
      .text(36, 15, ENDING_TITLE, pixelTextStyle(22, palette.paper, { fontStyle: 'bold' }))
      .setDepth(12);
    title.setShadow(1, 2, '#040a0c', 0, true, true);
    const tabW = Math.ceil(title.width) + 26;
    const tabG = this.add.graphics().setDepth(10.5);
    tabG.fillStyle(palette.ink, 0.62);
    tabG.fillRect(24, 13, tabW, 34);
    tabG.fillStyle(palette.cyan, 0.95);
    tabG.fillRect(24, 13, 3, 34);
    tabG.fillStyle(palette.mossDark, 0.95);
    tabG.fillRect(24, 46, tabW, 1);
    tabG.fillRect(24, 13, tabW, 1);

    // Ending lines: stacked, previous lines dimmed and kept readable.
    this.lineTexts = [];
    for (let i = 0; i < LINE_COUNT; i += 1) {
      const line = ENDING_LINES[i]!;
      const style = pixelTextStyle(
        11,
        lineColor(line.style),
        line.style === 'system' ? { fontStyle: 'bold' } : {},
      );
      const text = this.add
        .text(LINE_X, LINE_START_Y + i * LINE_PITCH, line.text, style)
        .setDepth(12)
        .setAlpha(0);
      this.lineTexts.push(text);
    }

    // Footer: clear label/flags (left), prompt and version (right).
    const versionText = this.add
      .text(W - 10, FOOTER_Y + 1, `v${version}`, pixelTextStyle(11, palette.paperMuted))
      .setOrigin(1, 0)
      .setDepth(12);
    const promptRight = W - 10 - Math.ceil(versionText.width) - 12;

    this.clearText = this.add
      .text(36, FOOTER_Y, ENDING_CLEAR_LABEL, pixelTextStyle(11, palette.amber, { fontStyle: 'bold' }))
      .setDepth(12)
      .setVisible(false)
      .setAlpha(0);
    this.promptAdvance = this.add
      .text(promptRight, FOOTER_Y, ENDING_PROMPT_ADVANCE, pixelTextStyle(11, palette.paperDim))
      .setOrigin(1, 0)
      .setDepth(12);
    this.promptFinal = this.add
      .text(promptRight, FOOTER_Y, ENDING_PROMPT, pixelTextStyle(11, palette.paperDim))
      .setOrigin(1, 0)
      .setDepth(12)
      .setVisible(false)
      .setAlpha(0);
  }

  private drawBand(g: Graphics): void {
    // Subtle dark translucent band; denser toward the bottom for crisp 11px copy.
    const bandH = H - BAND_TOP;
    const strips = 12;
    for (let i = 0; i < strips; i += 1) {
      const y0 = BAND_TOP + Math.floor((bandH * i) / strips);
      const y1 = BAND_TOP + Math.floor((bandH * (i + 1)) / strips);
      const t = i / (strips - 1);
      g.fillStyle(i < 4 ? 0x081418 : 0x060f12, 0.8 + 0.15 * t);
      g.fillRect(0, y0, W, y1 - y0);
    }
    // Top hairline + amber corner brackets, matching the game's panels.
    g.fillStyle(palette.mossDark, 1);
    g.fillRect(0, BAND_TOP, W, 1);
    g.fillStyle(0x12282b, 1);
    g.fillRect(0, BAND_TOP + 1, W, 1);
    g.fillStyle(palette.amber, 0.9);
    g.fillRect(10, BAND_TOP, 8, 1);
    g.fillRect(10, BAND_TOP, 1, 6);
    g.fillRect(W - 18, BAND_TOP, 8, 1);
    g.fillRect(W - 11, BAND_TOP, 1, 6);
    // Faint inner scanline at the band top for a quiet terminal feel.
    g.fillStyle(0x1a3a3b, 0.35);
    g.fillRect(24, BAND_TOP + 2, W - 48, 1);
  }

  // --- Entry points for procedurally generated details ----------------------

  private buildStars(rng: () => number): void {
    this.stars = [];
    let guard = 0;
    while (this.stars.length < 22 && guard < 260) {
      guard += 1;
      const x = 8 + Math.floor(rng() * (W - 16));
      const y = 12 + Math.floor(rng() * 62);
      if (x < 190 && y < 54) continue; // behind the heading tab
      if (Math.hypot(x - SUN_X, y - SUN_Y) < 80) continue; // sun halo wash
      if (x > 462) continue;
      this.stars.push({
        x,
        y,
        phase: rng() * Math.PI * 2,
        speed: 1.1 + rng() * 1.9,
        base: 0.3 + rng() * 0.55,
        color: rng() < 0.3 ? 0xbfe6df : 0xfff1cf,
        big: rng() < 0.24,
      });
    }
  }

  private buildMotes(rng: () => number): void {
    this.motes = [];
    for (let i = 0; i < 14; i += 1) {
      const pollen = i >= 9;
      const paletteList = pollen ? POLLEN_COLORS : LEAF_COLORS;
      this.motes.push({
        x: rng() * W,
        y: 54 + rng() * 118,
        speed: 6 + rng() * 12,
        freq: 0.8 + rng() * 1.6,
        phase: rng() * Math.PI * 2,
        amp: 3 + rng() * 7,
        color: paletteList[Math.floor(rng() * paletteList.length)]!,
        alpha: pollen ? 0.45 + rng() * 0.35 : 0.65 + rng() * 0.3,
        kind: pollen ? 'pollen' : 'leaf',
      });
    }
  }

  private buildLeds(rng: () => number): void {
    this.leds = [];
    const choices: readonly { color: number; hot: number }[] = [
      { color: 0x74e0cf, hot: 0xe4fffb },
      { color: 0xa9c97a, hot: 0xf0ffd8 },
      { color: 0x74e0cf, hot: 0xe4fffb },
      { color: 0xffc857, hot: 0xfff3cf },
    ];
    for (let row = 0; row < 12; row += 1) {
      const y = 29 + row * 8;
      for (let col = 0; col < 4; col += 1) {
        const pick = choices[Math.floor(rng() * choices.length)]!;
        this.leds.push({
          x: 6 + col * 3,
          y,
          color: pick.color,
          hot: pick.hot,
          speed: 1.3 + rng() * 4.2,
          phase: rng() * Math.PI * 2,
          dead: rng() < 0.18,
        });
      }
    }
  }

  // --- Sequence state --------------------------------------------------------

  private revealLine(index: number, instant: boolean): void {
    for (let i = 0; i < this.lineTexts.length; i += 1) {
      const text = this.lineTexts[i]!;
      if (i < index) {
        if (instant) {
          text.setAlpha(DIM_ALPHA);
        } else {
          this.tweens.add({ targets: text, alpha: DIM_ALPHA, duration: LINE_FADE_MS, ease: 'Sine.easeOut' });
        }
      } else if (i === index) {
        text.setVisible(true);
        this.tweens.killTweensOf(text);
        if (instant) {
          text.setAlpha(1);
        } else {
          text.setAlpha(0);
          this.tweens.add({ targets: text, alpha: 1, duration: LINE_FADE_MS, ease: 'Sine.easeOut' });
        }
      } else {
        text.setAlpha(0);
      }
    }
  }

  private advanceStage(manual: boolean): void {
    if (this.stage >= LINE_COUNT - 1) {
      this.finish();
      return;
    }
    this.stage += 1;
    this.confirmReadyAt = this.clockMs + ENDING_CONFIRM_DEBOUNCE_MS;
    this.autoAdvanceAt = this.clockMs + ENDING_LINE_INTERVAL_MS;
    if (manual) this.audio.play('uiConfirm', { volume: 0.5 });
    this.revealLine(this.stage, false);
  }

  private finish(): void {
    this.stage = LINE_COUNT;
    this.autoAdvanceAt = Number.POSITIVE_INFINITY;
    // Let the completion banner render briefly before confirm can skip it.
    this.confirmReadyAt = this.clockMs + ENDING_CLEAR_CONFIRM_DELAY_MS;
    this.walkStartMs = this.clockMs;
    this.promptAdvance.setVisible(false);
    this.clearText.setVisible(true).setAlpha(0);
    this.promptFinal.setVisible(true).setAlpha(0);
    this.tweens.add({ targets: this.clearText, alpha: 1, duration: 360, ease: 'Sine.easeOut' });
    this.tweens.add({
      targets: this.promptFinal,
      alpha: 1,
      duration: 520,
      ease: 'Sine.easeOut',
      delay: 120,
    });
    this.audio.play('stageClear', { volume: 0.8 });
  }

  private exitToTitle(): void {
    if (this.exiting) return;
    this.exiting = true;
    this.scene.start('Title');
  }

  private exitToStageSelect(): void {
    if (this.exiting) return;
    this.exiting = true;
    this.scene.start('StageSelect', { slotId: this.slotId });
  }

  // --- Per-frame rendering ---------------------------------------------------

  private renderFrame(time: number): void {
    this.updateHeroState(time);
    this.drawStars(time);
    this.drawClouds(time);
    this.drawSmoke(time);
    this.drawLights(time);
    this.drawBirds(time);
    this.drawLeds(time);
    this.drawMotes(time);
    this.drawMarkers(time);
    if (this.stage < LINE_COUNT) {
      this.promptAdvance.setAlpha(Math.floor(time / 0.6) % 2 === 0 ? 1 : 0.42);
    }
  }

  private updateHeroState(time: number): void {
    let x = HERO_BASE_X;
    let walking = false;
    let walkPhase = 0;
    let boost = 0;
    if (this.walkStartMs >= 0) {
      const raw = clamp01((this.clockMs - this.walkStartMs) / HERO_WALK_MS);
      const eased = raw * raw * (3 - 2 * raw);
      x = HERO_BASE_X + HERO_WALK_DISTANCE * eased;
      boost = eased;
      walking = raw > 0 && raw < 1;
      walkPhase = raw * Math.PI * 6;
    }
    this.finishBoost = boost;
    drawHero(this.heroG, Math.round(x), HERO_FEET_Y, time, walking, walkPhase);
  }

  private drawStars(time: number): void {
    const g = this.starsG;
    g.clear();
    for (const star of this.stars) {
      const twinkle = 0.55 + 0.45 * Math.sin(time * star.speed + star.phase);
      const alpha = star.base * twinkle;
      if (alpha < 0.06) continue;
      g.fillStyle(star.color, alpha);
      g.fillRect(star.x, star.y, 1, 1);
      if (star.big) {
        g.fillStyle(star.color, alpha * 0.45);
        g.fillRect(star.x - 2, star.y, 1, 1);
        g.fillRect(star.x + 2, star.y, 1, 1);
        g.fillRect(star.x, star.y - 2, 1, 1);
        g.fillRect(star.x, star.y + 2, 1, 1);
      }
    }
  }

  private drawClouds(time: number): void {
    const g = this.cloudG;
    g.clear();
    const span = W + 190;
    for (const cloud of CLOUDS) {
      const x = wrap(cloud.x - time * cloud.speed + 95, span) - 95;
      drawCloud(g, x, cloud.y, cloud);
    }
  }

  private drawSmoke(time: number): void {
    const g = this.smokeG;
    g.clear();
    const puffs = 10;
    for (let i = 0; i < puffs; i += 1) {
      const age = wrap(time * 0.11 + i / puffs, 1);
      const x = Math.round(SMOKE_ORIGIN_X - age * 27 + Math.sin(age * 7 + i * 1.7) * 2.4);
      const y = Math.round(SMOKE_ORIGIN_Y - age * 54);
      const radius = 1.3 + age * 3.6;
      const fade = Math.sin(clamp01(age * 1.35) * Math.PI);
      const alpha = 0.52 * clamp01(fade) * (1 - age * 0.28);
      if (alpha <= 0.02) continue;
      g.fillStyle(0xd9c7a8, alpha);
      g.fillCircle(x, y, radius);
      g.fillStyle(0x6e6b60, alpha * 0.45);
      g.fillCircle(x - 1, y + 1, Math.max(0.8, radius * 0.6));
      g.fillStyle(0xf5e7cb, alpha * 0.55);
      g.fillRect(x - 1, y - 1, 2, 1);
    }
  }

  private drawLights(time: number): void {
    const g = this.lightG;
    g.clear();
    const boost = 1 + 0.35 * this.finishBoost;

    // Warm hut windows and lantern orbs on the survivor hill.
    for (const light of SETTLEMENT_LIGHTS) {
      const flicker = 0.78 + 0.22 * Math.sin(time * light.speed + light.phase);
      const a = clamp01(light.base * flicker);
      g.fillStyle(light.color, 0.1 * a * boost);
      g.fillCircle(light.x, light.y, light.halo * boost);
      g.fillStyle(light.color, 0.22 * a);
      g.fillCircle(light.x, light.y, Math.max(1.2, light.halo * 0.48));
      const half = Math.floor(light.size / 2);
      g.fillStyle(0xfff0c2, clamp01(0.75 + 0.25 * a));
      g.fillRect(light.x - half, light.y - half, light.size, light.size);
      g.fillStyle(light.color, clamp01(a * 0.9));
      g.fillRect(light.x - half, light.y + half - 1, light.size, 1);
    }

    // Signal beacon: soft pulsing core plus expanding ring pulses.
    for (let ring = 0; ring < 2; ring += 1) {
      const phase = wrap(time * 0.55 + ring * 0.5, 1);
      const radius = 2 + phase * 9 + this.finishBoost * 1.5;
      g.lineStyle(1, 0xffc857, (1 - phase) * 0.55);
      g.strokeCircle(BEACON_X, BEACON_Y, radius);
    }
    const flash = 0.5 + 0.5 * Math.sin(time * 3.4);
    g.fillStyle(0xffc857, (0.2 + 0.1 * flash) * boost);
    g.fillCircle(BEACON_X, BEACON_Y, 6);
    g.fillStyle(0xffc857, 0.4);
    g.fillCircle(BEACON_X, BEACON_Y, 3);
    g.fillStyle(0xfff3cd, 0.7 + 0.3 * flash);
    g.fillRect(BEACON_X - 1, BEACON_Y - 1, 2, 2);
    g.fillStyle(0xffffff, 0.85 * flash);
    g.fillRect(BEACON_X - 1, BEACON_Y - 1, 1, 1);
  }

  private drawBirds(time: number): void {
    const g = this.birdG;
    g.clear();
    const span = W + 60;
    for (const bird of BIRDS) {
      const x = Math.round(wrap(bird.x + time * bird.speed + 30, span) - 30);
      const y = Math.round(bird.y + Math.sin(time * 0.9 + bird.phase) * 3);
      const wingsUp = Math.sin(time * bird.flap + bird.phase * 2) > 0;
      g.fillStyle(0x0a1c21, 0.88);
      if (wingsUp) {
        g.fillRect(x - 3, y - 2, 1, 1);
        g.fillRect(x - 2, y - 1, 1, 1);
        g.fillRect(x - 1, y, 1, 1);
        g.fillRect(x, y + 1, 1, 1);
        g.fillRect(x + 1, y, 1, 1);
        g.fillRect(x + 2, y - 1, 1, 1);
        g.fillRect(x + 3, y - 2, 1, 1);
      } else {
        g.fillRect(x - 3, y, 1, 1);
        g.fillRect(x - 2, y, 1, 1);
        g.fillRect(x - 1, y + 1, 1, 1);
        g.fillRect(x, y + 1, 1, 1);
        g.fillRect(x + 1, y + 1, 1, 1);
        g.fillRect(x + 2, y, 1, 1);
        g.fillRect(x + 3, y, 1, 1);
      }
    }
  }

  private drawLeds(time: number): void {
    const g = this.ledG;
    g.clear();
    for (const led of this.leds) {
      const on = !led.dead && Math.sin(time * led.speed + led.phase) > 0.1;
      if (!on) {
        g.fillStyle(0x12262b, 1);
        g.fillRect(led.x, led.y, 1, 2);
        continue;
      }
      g.fillStyle(led.color, 0.2);
      g.fillRect(led.x - 1, led.y - 1, 3, 4);
      g.fillStyle(led.color, 1);
      g.fillRect(led.x, led.y, 1, 2);
      g.fillStyle(led.hot, 0.9);
      g.fillRect(led.x, led.y, 1, 1);
    }
  }

  private drawMotes(time: number): void {
    const g = this.moteG;
    g.clear();
    const span = W + 40;
    for (const mote of this.motes) {
      const x = Math.round(wrap(mote.x - time * mote.speed + 20, span) - 20);
      const y = Math.round(mote.y + Math.sin(time * mote.freq + mote.phase) * mote.amp);
      if (mote.kind === 'pollen') {
        const alpha = mote.alpha * (0.6 + 0.4 * Math.sin(time * mote.freq * 1.7 + mote.phase));
        g.fillStyle(mote.color, clamp01(alpha));
        g.fillRect(x, y, 1, 1);
      } else {
        const tilt = Math.sin(time * mote.freq * 1.3 + mote.phase) > 0;
        g.fillStyle(mote.color, mote.alpha);
        g.fillRect(x, y, 2, 1);
        if (tilt) g.fillRect(x + 1, y + 1, 1, 1);
        else g.fillRect(x, y - 1, 1, 1);
      }
    }
  }

  private drawMarkers(time: number): void {
    const g = this.markerG;
    g.clear();
    const pulse = 0.5 + 0.5 * Math.sin(time * 3.2);

    if (this.stage < LINE_COUNT) {
      const y = LINE_START_Y + this.stage * LINE_PITCH;
      const style = ENDING_LINES[this.stage]!.style;
      const color = style === 'system' ? palette.cyan : palette.amber;
      // Current-line indicator bar.
      g.fillStyle(color, 0.72 + 0.28 * pulse);
      g.fillRect(23, y + 1, 3, 12);
      g.fillStyle(color, 0.25 + 0.25 * pulse);
      g.fillRect(21, y + 4, 1, 6);
      // Blinking terminal cursor right after the system readout.
      if (this.stage === 0) {
        const sysText = this.lineTexts[0];
        if (sysText && Math.floor(time / 0.55) % 2 === 0) {
          g.fillStyle(palette.cyan, 0.95);
          g.fillRect(Math.round(sysText.x + sysText.width + 6), y + 2, 5, 10);
        }
      }
      // Progress pips: revealed / current / upcoming.
      for (let i = 0; i < LINE_COUNT; i += 1) {
        const px = 32 + i * 11;
        const py = FOOTER_Y + 7;
        if (i < this.stage) {
          g.fillStyle(ENDING_LINES[i]!.style === 'system' ? 0x3e807c : 0x8a6a38, 1);
        } else if (i === this.stage) {
          g.fillStyle(ENDING_LINES[i]!.style === 'system' ? palette.cyan : palette.amber, 0.65 + 0.35 * pulse);
        } else {
          g.fillStyle(0x1c3035, 1);
        }
        g.fillRect(px, py, 8, 2);
      }
    } else {
      // Completion diamond next to the clear label.
      const cx = 26;
      const cy = FOOTER_Y + 6;
      g.fillStyle(palette.amber, 0.75 + 0.25 * pulse);
      g.fillRect(cx, cy - 2, 1, 5);
      g.fillRect(cx - 1, cy - 1, 3, 3);
      g.fillRect(cx - 2, cy, 5, 1);
    }
  }
}
