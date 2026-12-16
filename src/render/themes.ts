import type Phaser from 'phaser';
import type { StageTheme } from '../gameplay/campaign/stages';

export interface ThemeColors {
  background: number;
  checkerA: number;
  checkerB: number;
  gridLine: number;
  border: number;
  tileBody: number;
  tileInset: number;
  tileInsetHi: number;
  tileShade: number;
  tileEdgeLight: number;
  tileEdge: number;
  tileSide: number;
  tileRivet: number;
}

/** Underground ruins / sewer (original M1-M4 palette). */
export const RUINS_THEME: ThemeColors = {
  background: 0x0b1418,
  checkerA: 0x0d171b,
  checkerB: 0x0f1a1f,
  gridLine: 0x142228,
  border: 0x1a2c33,
  tileBody: 0x263840,
  tileInset: 0x213239,
  tileInsetHi: 0x2d434d,
  tileShade: 0x1c2c33,
  tileEdgeLight: 0x6f8f99,
  tileEdge: 0x4d6a75,
  tileSide: 0x38525c,
  tileRivet: 0x334a54,
};

/** Warm, darker machine core backdrop for chapter 1's boss arena. */
export const CORE_THEME: ThemeColors = {
  background: 0x120f12,
  checkerA: 0x151114,
  checkerB: 0x181316,
  gridLine: 0x211a1c,
  border: 0x2e2223,
  tileBody: 0x332a2c,
  tileInset: 0x2b2325,
  tileInsetHi: 0x3f3334,
  tileShade: 0x241c1e,
  tileEdgeLight: 0x9a8370,
  tileEdge: 0x6e5a50,
  tileSide: 0x51413c,
  tileRivet: 0x4a3a36,
};

/** Chapter 2 opening: overcast daylight over a halted concrete/steel yard. */
export const SURFACE_THEME: ThemeColors = {
  background: 0x1a2024,
  checkerA: 0x1c2327,
  checkerB: 0x1f282c,
  gridLine: 0x2c383d,
  border: 0x3b4548,
  tileBody: 0x465055,
  tileInset: 0x3b464b,
  tileInsetHi: 0x59666b,
  tileShade: 0x303a3f,
  tileEdgeLight: 0xb9b39f,
  tileEdge: 0x86867a,
  tileSide: 0x5c6767,
  tileRivet: 0x566267,
};

/** Chapter 2 steel skeleton at dusk: blue steel, rust and warm horizon haze. */
export const STEEL_THEME: ThemeColors = {
  background: 0x14151c,
  checkerA: 0x171920,
  checkerB: 0x1a1d25,
  gridLine: 0x252935,
  border: 0x303747,
  tileBody: 0x343c4d,
  tileInset: 0x2c3444,
  tileInsetHi: 0x445068,
  tileShade: 0x232938,
  tileEdgeLight: 0x9aa8bf,
  tileEdge: 0x6d7b95,
  tileSide: 0x46516a,
  tileRivet: 0x424d63,
};

export function getThemeColors(theme: StageTheme): ThemeColors {
  switch (theme) {
    case 'core':
      return CORE_THEME;
    case 'surface':
      return SURFACE_THEME;
    case 'steel':
      return STEEL_THEME;
    case 'ruins':
    case 'canopy':
    default:
      return RUINS_THEME;
  }
}

export function themeBackgroundCss(theme: StageTheme): string {
  switch (theme) {
    case 'core':
      return '#120f12';
    case 'surface':
      return '#1a2024';
    case 'steel':
      return '#14151c';
    default:
      return '#0b1418';
  }
}

/** Small deterministic hash so the backdrop is identical across reloads. */
function hash01(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function rect(
  g: Phaser.GameObjects.Graphics,
  color: number,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha = 1,
): void {
  if (w <= 0 || h <= 0 || alpha <= 0) return;
  g.fillStyle(color, alpha);
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/** Draw one silhouette tower crane (mast, cab, jib, counter-jib, cable and hook). */
function drawCraneSilhouette(
  g: Phaser.GameObjects.Graphics,
  x: number,
  baseY: number,
  topY: number,
  jibDir: 1 | -1,
  jibLength: number,
  color: number,
  accent: number,
  alpha: number,
): void {
  // Mast.
  rect(g, color, x, topY, 4, baseY - topY, alpha);
  rect(g, color, x - 2, baseY - 5, 8, 5, alpha);
  for (let y = topY + 8; y < baseY - 4; y += 12) {
    rect(g, accent, x + (Math.floor((y - topY) / 12) % 2 === 0 ? 1 : 2), y, 1, 4, alpha * 0.65);
    rect(g, color, x - 2, y, 2, 1, alpha * 0.8);
    rect(g, color, x + 4, y, 2, 1, alpha * 0.8);
  }
  // Slewing platform / cab.
  rect(g, color, x - 5, topY - 3, 14, 5, alpha);
  rect(g, accent, x + 1, topY - 1, 3, 2, alpha * 0.8);
  // A-frame apex above the cab.
  rect(g, color, x + 1, topY - 13, 2, 10, alpha);
  // Jib (long) one way + shorter counter-jib opposite it.
  const jibStart = jibDir === 1 ? x + 1 : x + 1 - jibLength;
  rect(g, color, jibStart, topY - 4, jibLength, 2, alpha);
  const counterStart = jibDir === 1 ? x + 1 - 34 : x + 1;
  rect(g, color, counterStart, topY - 2, 34, 2, alpha);
  const weightStart = jibDir === 1 ? x - 30 : x + 1;
  rect(g, color, weightStart, topY - 10, 30, 1, alpha * 0.7);
  // Tie cables from apex to jib tip.
  const tipX = x + 1 + jibDir * (jibLength - 4);
  const apexX = x + 2;
  const apexY = topY - 13;
  const steps = Math.max(8, Math.floor(jibLength / 6));
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    rect(g, color, apexX + (tipX - apexX) * t, apexY + (topY - 4 - apexY) * t, 1, 1, alpha * 0.8);
  }
  // Trolley + vertical hoist cable + hook block.
  const hookX = tipX - jibDir * 10;
  const cableLen = 46 + (Math.abs(x) % 37);
  rect(g, color, hookX, topY - 2, 1, cableLen, alpha * 0.9);
  rect(g, color, hookX - 2, topY - 2 + cableLen, 5, 3, alpha);
  rect(g, accent, hookX - 1, topY + 1 + cableLen, 3, 2, alpha * 0.85);
  // Warning beacon at the apex.
  rect(g, accent, x + 1, topY - 15, 2, 2, alpha);
}

function drawSurfaceBackdrop(
  g: Phaser.GameObjects.Graphics,
  width: number,
  height: number,
): void {
  // Overcast daylight bands: cool slate sky fading to a pale dusty horizon.
  const sky = [0x1b242c, 0x222d35, 0x2b3740, 0x37434a, 0x465051, 0x585b54, 0x6c6859];
  const horizon = Math.round(height * 0.74);
  for (let i = 0; i < sky.length; i += 1) {
    const y0 = Math.floor((horizon * i) / sky.length);
    const y1 = Math.floor((horizon * (i + 1)) / sky.length);
    rect(g, sky[i]!, 0, y0, width, y1 - y0, 1);
  }
  rect(g, 0x161e22, 0, horizon, width, height - horizon, 1);
  rect(g, 0x1c2529, 0, horizon, width, 26, 0.55);

  // Low pale sun behind haze.
  const sunX = Math.round(width * 0.72);
  const sunY = Math.round(height * 0.26);
  rect(g, 0xe8d8aa, sunX - 72, sunY - 50, 144, 100, 0.05);
  rect(g, 0xe8d8aa, sunX - 42, sunY - 30, 84, 60, 0.07);
  rect(g, 0xe8d8aa, sunX - 24, sunY - 22, 48, 44, 0.12);
  rect(g, 0xf2e2b4, sunX - 13, sunY - 13, 26, 26, 0.55);
  rect(g, 0xfff3cf, sunX - 8, sunY - 8, 16, 16, 0.55);

  // Thin wind-blown cloud strips.
  for (let i = 0; i < 18; i += 1) {
    const cx = hash01(i * 17 + 3) * width;
    const cy = height * (0.07 + hash01(i * 29 + 7) * 0.45);
    const cw = 34 + hash01(i * 41) * 110;
    const ch = 1 + Math.floor(hash01(i * 53) * 3);
    rect(g, i % 3 === 0 ? 0x9aa7a4 : 0x5f7074, cx, cy, cw, ch, 0.12);
    rect(g, 0x82908e, cx + cw * 0.2, cy + ch + 2, cw * 0.55, 1, 0.09);
  }

  // Distant unfinished skyline silhouettes.
  for (let i = 0; i < 26; i += 1) {
    const bx = i * 46 + hash01(i * 11) * 22 - 8;
    const bh = 26 + Math.floor(hash01(i * 23 + 1) * 86);
    const bw = 26 + Math.floor(hash01(i * 31 + 5) * 20);
    rect(g, 0x172126, bx, horizon - bh, bw, bh, 0.9);
    rect(g, 0x10181d, bx, horizon - bh, bw, 2, 0.9);
    // Unfinished top rods / frame stubs.
    if (i % 3 !== 0) {
      rect(g, 0x172126, bx + 4, horizon - bh - 8, 1, 8, 0.9);
      rect(g, 0x172126, bx + bw - 5, horizon - bh - 6, 1, 6, 0.9);
      rect(g, 0x172126, bx + 4, horizon - bh - 8, bw - 8, 1, 0.9);
    }
    // Sparse surviving lit windows / open floors.
    for (let k = 0; k < 4; k += 1) {
      if (hash01(i * 97 + k * 13) < 0.38) continue;
      const wy = horizon - bh + 8 + k * 11;
      rect(g, k % 2 === 0 ? 0xd7b26a : 0x7ba69a, bx + 5 + (k % 2) * 9, wy, 4, 3, 0.35);
    }
  }

  // Tower cranes behind the yard.
  const craneBase = horizon + 6;
  const cranes = [
    { x: Math.round(width * 0.12), top: Math.round(height * 0.2), dir: 1 as const, len: 132 },
    { x: Math.round(width * 0.41), top: Math.round(height * 0.14), dir: -1 as const, len: 148 },
    { x: Math.round(width * 0.67), top: Math.round(height * 0.24), dir: 1 as const, len: 124 },
    { x: Math.round(width * 0.89), top: Math.round(height * 0.17), dir: -1 as const, len: 138 },
  ];
  for (const crane of cranes) {
    drawCraneSilhouette(
      g,
      crane.x,
      craneBase,
      crane.top,
      crane.dir,
      crane.len,
      0x121b20,
      0xd6a45c,
      0.88,
    );
  }
  // Low site fence / barriers along the horizon line.
  for (let x = 0; x < width; x += 28) {
    rect(g, 0x121a1e, x, horizon - 7, 2, 7, 0.8);
    rect(g, 0x121a1e, x, horizon - 6, 26, 1, 0.7);
    rect(g, 0x121a1e, x, horizon - 3, 26, 1, 0.55);
  }
}

function drawSteelBackdrop(
  g: Phaser.GameObjects.Graphics,
  width: number,
  height: number,
): void {
  // Dusk: cold indigo sky burning into a muted rust horizon.
  const sky = [0x0f1520, 0x141c2a, 0x1c2637, 0x283044, 0x3a3847, 0x513f41, 0x69493e];
  const horizon = Math.round(height * 0.68);
  for (let i = 0; i < sky.length; i += 1) {
    const y0 = Math.floor((horizon * i) / sky.length);
    const y1 = Math.floor((horizon * (i + 1)) / sky.length);
    rect(g, sky[i]!, 0, y0, width, y1 - y0, 1);
  }
  rect(g, 0x241f28, 0, horizon, width, height - horizon, 1);
  rect(g, 0x2f252b, 0, horizon, width, 34, 0.55);

  // Setting sun glow near the horizon.
  const sunX = Math.round(width * 0.24);
  const sunY = Math.round(height * 0.43);
  rect(g, 0xc97948, sunX - 80, sunY - 30, 160, 60, 0.06);
  rect(g, 0xd98a55, sunX - 38, sunY - 20, 76, 40, 0.1);
  rect(g, 0xf0ab6d, sunX - 16, sunY - 16, 32, 32, 0.4);
  rect(g, 0xffd093, sunX - 9, sunY - 9, 18, 18, 0.45);

  // Long dusk clouds catching the last warm light.
  for (let i = 0; i < 16; i += 1) {
    const cx = hash01(i * 19 + 5) * width;
    const cy = height * (0.05 + hash01(i * 37 + 2) * 0.42);
    const cw = 46 + hash01(i * 43) * 120;
    rect(g, i % 3 === 0 ? 0x6a5560 : 0x2b3244, cx, cy, cw, 2, 0.22);
    if (i % 2 === 0) rect(g, 0xa0705f, cx + 8, cy + 3, cw * 0.6, 1, 0.13);
  }

  // Distant tower / unfinished high-rise skeletons.
  for (let i = 0; i < 18; i += 1) {
    const bx = i * 64 + hash01(i * 17) * 30 - 12;
    const bh = 64 + Math.floor(hash01(i * 29 + 3) * 120);
    const bw = 36 + Math.floor(hash01(i * 13 + 7) * 18);
    const top = horizon - bh;
    rect(g, 0x101722, bx, top, bw, bh, 0.9);
    // Exposed skeleton floors (open bays).
    for (let y = top + 8; y < horizon - 8; y += 14) {
      rect(g, 0x273247, bx + 2, y, bw - 4, 1, 0.55);
      rect(g, 0x0d1320, bx + 3, y + 2, bw - 6, 9, 0.45);
    }
    for (let x = bx + 6; x < bx + bw - 4; x += 12) {
      rect(g, 0x222d42, x, top + 2, 1, bh - 4, 0.65);
    }
    // Rooftop rebar / crane stubs.
    if (i % 2 === 0) {
      rect(g, 0x101722, bx + 6, top - 12, 2, 12, 0.9);
      rect(g, 0x101722, bx + bw - 8, top - 8, 2, 8, 0.9);
      rect(g, 0x101722, bx + 6, top - 12, bw - 12, 2, 0.9);
    }
    // A few warm windows.
    for (let k = 0; k < 3; k += 1) {
      if (hash01(i * 89 + k * 7) < 0.45) continue;
      rect(g, 0xe0a35f, bx + 8 + k * 9, top + 18 + k * 17, 4, 3, 0.4);
    }
  }

  // Foreground cranes.
  const craneBase = horizon + 8;
  const cranes = [
    { x: Math.round(width * 0.16), top: Math.round(height * 0.12), dir: -1 as const, len: 128 },
    { x: Math.round(width * 0.52), top: Math.round(height * 0.08), dir: 1 as const, len: 152 },
    { x: Math.round(width * 0.83), top: Math.round(height * 0.15), dir: -1 as const, len: 136 },
  ];
  for (const crane of cranes) {
    drawCraneSilhouette(
      g,
      crane.x,
      craneBase,
      crane.top,
      crane.dir,
      crane.len,
      0x0e141e,
      0xe09a5b,
      0.92,
    );
  }

  // Diagonal scaffold bracing hints near the bottom edge of the backdrop.
  for (let x = -40; x < width; x += 140) {
    for (let k = 0; k < 42; k += 1) {
      rect(g, 0x151c28, x + k, horizon + 26 + k * 1.1, 2, 2, 0.5);
    }
  }
}

/**
 * Draw the low-contrast, non-colliding world backdrop for the surface/steel
 * themes. The static tile layer draws the subtle checker/grid and collision
 * tiles on top afterwards.
 */
export function drawThemeBackdrop(
  g: Phaser.GameObjects.Graphics,
  theme: StageTheme,
  width: number,
  height: number,
): void {
  if (theme === 'surface') drawSurfaceBackdrop(g, width, height);
  else if (theme === 'steel') drawSteelBackdrop(g, width, height);
}
