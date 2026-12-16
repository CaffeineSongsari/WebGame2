import { describe, expect, it } from 'vitest';
import {
  CORE_THEME,
  MANAGER_THEME,
  RUINS_THEME,
  STEEL_THEME,
  SURFACE_THEME,
  TOWER_THEME,
  drawThemeBackdrop,
  getThemeColors,
  themeBackgroundCss,
} from '../src/render/themes';

interface RectCall {
  color: number;
  alpha: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

function recordBackdrop(
  theme: 'surface' | 'steel' | 'tower' | 'manager',
  width: number,
  height: number,
): RectCall[] {
  const calls: RectCall[] = [];
  let color = 0;
  let alpha = 1;
  const fake = {
    fillStyle(nextColor: number, nextAlpha = 1) {
      color = nextColor;
      alpha = nextAlpha;
    },
    fillRect(x: number, y: number, w: number, h: number) {
      calls.push({ color, alpha, x, y, w, h });
    },
  };
  drawThemeBackdrop(fake as unknown as Phaser.GameObjects.Graphics, theme, width, height);
  return calls;
}

describe('M5 theme palettes and procedural backdrop', () => {
  it('maps each campaign theme to its own palette and background color', () => {
    expect(getThemeColors('ruins')).toBe(RUINS_THEME);
    expect(getThemeColors('canopy')).toBe(RUINS_THEME);
    expect(getThemeColors('core')).toBe(CORE_THEME);
    expect(getThemeColors('surface')).toBe(SURFACE_THEME);
    expect(getThemeColors('steel')).toBe(STEEL_THEME);
    expect(getThemeColors('tower')).toBe(TOWER_THEME);
    expect(getThemeColors('manager')).toBe(MANAGER_THEME);
    expect(
      new Set([RUINS_THEME, CORE_THEME, SURFACE_THEME, STEEL_THEME, TOWER_THEME, MANAGER_THEME]).size,
    ).toBe(6);

    expect(themeBackgroundCss('ruins')).toBe('#0b1418');
    expect(themeBackgroundCss('canopy')).toBe('#0b1418');
    expect(themeBackgroundCss('core')).toBe('#120f12');
    expect(themeBackgroundCss('surface')).toBe('#1a2024');
    expect(themeBackgroundCss('steel')).toBe('#14151c');
    expect(themeBackgroundCss('tower')).toBe('#081218');
    expect(themeBackgroundCss('manager')).toBe('#102025');

    for (const theme of [
      RUINS_THEME,
      CORE_THEME,
      SURFACE_THEME,
      STEEL_THEME,
      TOWER_THEME,
      MANAGER_THEME,
    ]) {
      for (const value of Object.values(theme)) {
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(0xffffff);
      }
    }
    expect(SURFACE_THEME.tileBody).not.toBe(RUINS_THEME.tileBody);
    expect(STEEL_THEME.tileBody).not.toBe(SURFACE_THEME.tileBody);
  });

  it('draws dense, finite, positive-size pixel rects inside a 1024x384 surface backdrop', () => {
    const calls = recordBackdrop('surface', 1024, 384);
    expect(calls.length).toBeGreaterThan(150);
    const colors = new Set(calls.map((c) => c.color));
    expect(colors.size).toBeGreaterThan(10);
    for (const c of calls) {
      for (const v of [c.x, c.y, c.w, c.h, c.alpha]) expect(Number.isFinite(v)).toBe(true);
      expect(c.w).toBeGreaterThan(0);
      expect(c.h).toBeGreaterThan(0);
      expect(c.alpha).toBeGreaterThan(0);
      expect(c.alpha).toBeLessThanOrEqual(1);
      // The backdrop covers the full frame, allowing small off-screen bleed.
      expect(c.x).toBeGreaterThanOrEqual(-40);
      expect(c.x + c.w).toBeLessThanOrEqual(1024 + 220);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.y + c.h).toBeLessThanOrEqual(384 + 4);
    }
    // Full-width sky bands + horizon ground fill.
    expect(calls.some((c) => c.w === 1024 && c.h >= 40)).toBe(true);
  });

  it('draws dense, finite, positive-size pixel rects inside a tall 1408x480 steel backdrop', () => {
    const calls = recordBackdrop('steel', 1408, 480);
    expect(calls.length).toBeGreaterThan(250);
    const colors = new Set(calls.map((c) => c.color));
    expect(colors.size).toBeGreaterThan(10);
    for (const c of calls) {
      for (const v of [c.x, c.y, c.w, c.h, c.alpha]) expect(Number.isFinite(v)).toBe(true);
      expect(c.w).toBeGreaterThan(0);
      expect(c.h).toBeGreaterThan(0);
      expect(c.alpha).toBeGreaterThan(0);
      expect(c.alpha).toBeLessThanOrEqual(1);
      expect(c.x).toBeGreaterThanOrEqual(-40);
      expect(c.x + c.w).toBeLessThanOrEqual(1408 + 220);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.y + c.h).toBeLessThanOrEqual(480 + 4);
    }
    // Dusk horizon and sun glow use warm colors; silhouette frames use cold darks.
    expect(calls.some((c) => c.color === 0xf0ab6d)).toBe(true);
    expect(calls.some((c) => c.color === 0x0e141e)).toBe(true);
  });

  it('draws finite positive pixel rects for the tower atrium and manager gallery backdrops', () => {
    const cases = [
      { theme: 'tower' as const, width: 1536, height: 480, accent: 0x4eb2c1 },
      { theme: 'manager' as const, width: 1440, height: 448, accent: 0xffe2ad },
    ];
    for (const item of cases) {
      const calls = recordBackdrop(item.theme, item.width, item.height);
      expect(calls.length, item.theme).toBeGreaterThan(180);
      expect(new Set(calls.map((c) => c.color)).size, item.theme).toBeGreaterThan(10);
      for (const c of calls) {
        for (const v of [c.x, c.y, c.w, c.h, c.alpha]) expect(Number.isFinite(v)).toBe(true);
        expect(c.w, item.theme).toBeGreaterThan(0);
        expect(c.h, item.theme).toBeGreaterThan(0);
        expect(c.alpha, item.theme).toBeGreaterThan(0);
        expect(c.alpha, item.theme).toBeLessThanOrEqual(1);
        expect(c.x, item.theme).toBeGreaterThanOrEqual(-40);
        expect(c.x + c.w, item.theme).toBeLessThanOrEqual(item.width + 220);
        expect(c.y, item.theme).toBeGreaterThanOrEqual(0);
        expect(c.y + c.h, item.theme).toBeLessThanOrEqual(item.height + 4);
      }
      expect(calls.some((c) => c.color === item.accent), item.theme).toBe(true);
    }
  });

  it('leaves legacy themes untouched (no extra backdrop commands)', () => {
    for (const theme of ['ruins', 'canopy', 'core'] as const) {
      const calls = recordBackdrop(theme as 'surface', 640, 320);
      expect(calls).toEqual([]);
    }
  });
});
