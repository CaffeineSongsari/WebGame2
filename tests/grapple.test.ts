import { describe, expect, it } from 'vitest';
import { TileGrid, TileKind } from '../src/gameplay/collision/TileGrid';
import { findGrappleTarget } from '../src/gameplay/grapple/targeting';
import type { AimQuery, GrappleTarget } from '../src/gameplay/grapple/targeting';
import { adjustRopeLength, applyRopeConstraint } from '../src/gameplay/grapple/rope';

const W = 20;
const H = 12;
const TS = 16;

const CHAR_TO_TILE: Record<string, TileKind> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
};

/** Builds a 20x12 tile grid (320x192 px) from ASCII rows; missing cells are empty. */
function gridFromRows(rows: string[]): TileGrid {
  const tiles: number[] = [];
  for (let ty = 0; ty < H; ty += 1) {
    const row = rows[ty] ?? '';
    for (let tx = 0; tx < W; tx += 1) {
      const ch = row[tx] ?? '.';
      const kind = CHAR_TO_TILE[ch];
      if (kind === undefined) throw new Error(`Unknown tile char: ${ch}`);
      tiles.push(kind);
    }
  }
  return new TileGrid(W, H, tiles, TS);
}

/** Builds a row string with the given characters placed at specific columns. */
function rowWith(placements: Record<number, string>, fill = '.'): string {
  const chars = new Array<string>(W).fill(fill);
  for (const [col, ch] of Object.entries(placements)) {
    chars[Number(col)] = ch;
  }
  return chars.join('');
}

/** Grid with a single full-height solid wall at column `tx`. */
function gridWithWall(tx: number): TileGrid {
  return gridFromRows(Array.from({ length: H }, () => rowWith({ [tx]: '#' })));
}

/** Grid with the given tile characters placed at (col, row) on an otherwise empty map. */
function gridWithTiles(placements: Array<[number, number, string]>): TileGrid {
  const rows = Array.from({ length: H }, () => new Array<string>(W).fill('.'));
  for (const [tx, ty, ch] of placements) {
    const row = rows[ty];
    if (!row) throw new Error(`Row out of range: ${ty}`);
    row[tx] = ch;
  }
  return gridFromRows(rows.map((r) => r.join('')));
}

const DEFAULT_AIM = {
  surfaceRange: 160,
  anchorRange: 220,
  anchorCone: 0.5,
} as const;

type AimOverrides = Partial<Omit<AimQuery, 'grid' | 'originX' | 'originY' | 'dirX' | 'dirY'>>;

function aim(
  grid: TileGrid,
  originX: number,
  originY: number,
  dirX: number,
  dirY: number,
  overrides: AimOverrides = {},
): AimQuery {
  return { grid, originX, originY, dirX, dirY, ...DEFAULT_AIM, ...overrides };
}

function expectTarget(result: GrappleTarget | null): GrappleTarget {
  expect(result).not.toBeNull();
  if (!result) throw new Error('Expected a grapple target');
  return result;
}

describe('findGrappleTarget — surface hits', () => {
  it('aims at a wall and places the hook 2px in front of it', () => {
    const grid = gridWithWall(10);
    const result = findGrappleTarget(aim(grid, 80, 104, 1, 0));
    expect(result).toEqual({
      kind: 'surface',
      x: 158,
      y: 104,
      distance: 78,
      nx: -1,
      ny: 0,
      tx: 10,
      ty: 6,
    });
  });

  it('reports the correct normal, tile and distance for floor, ceiling and side hits', () => {
    const rows = Array.from({ length: H }, (_, ty) => {
      const chars = new Array<string>(W).fill('.');
      if (ty === 2) chars.fill('#'); // ceiling
      if (ty === 8) chars.fill('#'); // floor
      chars[0] = '#'; // left wall
      chars[12] = '#'; // right wall
      return chars.join('');
    });
    const grid = gridFromRows(rows);

    // Down onto the floor (row 8, top edge y = 128).
    expect(findGrappleTarget(aim(grid, 96, 104, 0, 1, { surfaceRange: 100 }))).toEqual({
      kind: 'surface',
      x: 96,
      y: 126,
      distance: 22,
      nx: 0,
      ny: -1,
      tx: 6,
      ty: 8,
    });

    // Up into the ceiling (row 2, bottom edge y = 48).
    expect(findGrappleTarget(aim(grid, 96, 104, 0, -1, { surfaceRange: 100 }))).toEqual({
      kind: 'surface',
      x: 96,
      y: 50,
      distance: 54,
      nx: 0,
      ny: 1,
      tx: 6,
      ty: 2,
    });

    // Left into the wall at column 0 (right edge x = 16).
    expect(findGrappleTarget(aim(grid, 96, 104, -1, 0, { surfaceRange: 200 }))).toEqual({
      kind: 'surface',
      x: 18,
      y: 104,
      distance: 78,
      nx: 1,
      ny: 0,
      tx: 0,
      ty: 6,
    });

    // Right into the wall at column 12 (left edge x = 192).
    expect(findGrappleTarget(aim(grid, 96, 104, 1, 0, { surfaceRange: 200 }))).toEqual({
      kind: 'surface',
      x: 190,
      y: 104,
      distance: 94,
      nx: -1,
      ny: 0,
      tx: 12,
      ty: 6,
    });
  });

  it('honors a custom surfaceOffset and defaults to 2 when omitted', () => {
    const grid = gridWithWall(10);

    expect(findGrappleTarget(aim(grid, 80, 104, 1, 0, { surfaceOffset: 0 }))).toEqual({
      kind: 'surface',
      x: 160,
      y: 104,
      distance: 80,
      nx: -1,
      ny: 0,
      tx: 10,
      ty: 6,
    });

    expect(findGrappleTarget(aim(grid, 80, 104, 1, 0, { surfaceOffset: 5 }))).toEqual({
      kind: 'surface',
      x: 155,
      y: 104,
      distance: 75,
      nx: -1,
      ny: 0,
      tx: 10,
      ty: 6,
    });

    expect(findGrappleTarget(aim(grid, 80, 104, 1, 0, { surfaceOffset: 0.5 }))).toEqual({
      kind: 'surface',
      x: 159.5,
      y: 104,
      distance: 79.5,
      nx: -1,
      ny: 0,
      tx: 10,
      ty: 6,
    });

    // Explicit undefined and omitted both use the 2px default.
    expect(findGrappleTarget(aim(grid, 80, 104, 1, 0, { surfaceOffset: undefined }))).toEqual(
      findGrappleTarget(aim(grid, 80, 104, 1, 0)),
    );
    expect(findGrappleTarget(aim(grid, 80, 104, 1, 0, { surfaceOffset: undefined }))?.x).toBe(158);
  });

  it('normalizes non-unit and diagonal aim directions', () => {
    const wall = gridWithWall(10);

    // Axis-aligned: (50, 0) must behave exactly like (1, 0).
    const unitCardinal = findGrappleTarget(aim(wall, 80, 104, 1, 0));
    expect(findGrappleTarget(aim(wall, 80, 104, 50, 0))).toEqual(unitCardinal);
    expect(findGrappleTarget(aim(wall, 80, 104, 0.001, 0))).toEqual(unitCardinal);
    expect(unitCardinal?.x).toBe(158);

    // Diagonal: direction (0.6, 0.8) from (80, 50) reaches x = 160 at y = 50 + 80 * (4/3).
    const expectedY = 50 + 80 * (4 / 3);
    const normalized = expectTarget(findGrappleTarget(aim(wall, 80, 50, 0.6, 0.8, { surfaceRange: 200 })));
    const scaled = findGrappleTarget(aim(wall, 80, 50, 600, 800, { surfaceRange: 200 }));
    const tiny = findGrappleTarget(aim(wall, 80, 50, 0.0003, 0.0004, { surfaceRange: 200 }));

    expect(scaled).toEqual(normalized);
    expect(tiny).toEqual(normalized);
    expect(normalized.kind).toBe('surface');
    expect(normalized.tx).toBe(10);
    expect(normalized.ty).toBe(9);
    expect(normalized.nx).toBe(-1);
    expect(normalized.ny).toBe(0);
    expect(normalized.x).toBeCloseTo(158, 9);
    expect(normalized.y).toBeCloseTo(expectedY, 9);
    expect(normalized.distance).toBeCloseTo(Math.hypot(158 - 80, expectedY - 50), 9);
  });

  it('returns null when the surface is out of range (range is measured to the surface, not the offset point)', () => {
    const grid = gridWithWall(10);
    // Wall face is 80px from the origin; the attach point would be 78px away.
    expect(findGrappleTarget(aim(grid, 80, 104, 1, 0, { surfaceRange: 79.9 }))).toBeNull();
    expect(findGrappleTarget(aim(grid, 80, 104, 1, 0, { surfaceRange: 78 }))).toBeNull();
    expect(findGrappleTarget(aim(grid, 80, 104, 1, 0, { surfaceRange: 80 }))).toEqual({
      kind: 'surface',
      x: 158,
      y: 104,
      distance: 78,
      nx: -1,
      ny: 0,
      tx: 10,
      ty: 6,
    });
  });

  it('returns null when aiming into empty sky or past the grid bounds', () => {
    const empty = gridFromRows([]);
    expect(findGrappleTarget(aim(empty, 100, 100, 0, -1))).toBeNull();
    expect(findGrappleTarget(aim(empty, 100, 100, 0, 1, { surfaceRange: 500 }))).toBeNull();
    expect(findGrappleTarget(aim(empty, 100, 100, 1, 0, { surfaceRange: 1000 }))).toBeNull();
    expect(findGrappleTarget(aim(empty, 100, 100, -1, 0, { surfaceRange: 1000 }))).toBeNull();
  });

  it('returns null for zero, tiny, non-finite or invalid aim input', () => {
    const wall = gridWithWall(10);

    expect(findGrappleTarget(aim(wall, 80, 104, 0, 0))).toBeNull();
    expect(findGrappleTarget(aim(wall, 80, 104, 1e-12, 0))).toBeNull();
    expect(findGrappleTarget(aim(wall, 80, 104, Number.NaN, 1))).toBeNull();
    expect(findGrappleTarget(aim(wall, 80, 104, 1, Number.POSITIVE_INFINITY))).toBeNull();
    expect(findGrappleTarget(aim(wall, 80, 104, Number.POSITIVE_INFINITY, 0))).toBeNull();
    expect(findGrappleTarget(aim(wall, Number.NaN, 104, 1, 0))).toBeNull();
    expect(findGrappleTarget(aim(wall, 80, Number.POSITIVE_INFINITY, 1, 0))).toBeNull();

    // A zero direction must not snap to a nearby anchor either.
    const anchored = gridWithTiles([[12, 6, 'A']]);
    expect(findGrappleTarget(aim(anchored, 80, 104, 0, 0))).toBeNull();
  });

  it('ignores hazard, goal and empty tiles', () => {
    // Row 6: hazard at col 5, goal at col 6, solid wall at col 12.
    const rows = Array.from({ length: H }, () => rowWith({}));
    rows[6] = rowWith({ 5: '^', 6: 'G', 12: '#' });
    const level = gridFromRows(rows);

    // From col 1, the hazard spans x 80..96 (64..80px away) and the goal 96..112 (80..96px away).
    expect(findGrappleTarget(aim(level, 16, 104, 1, 0, { surfaceRange: 100 }))).toBeNull();
    expect(findGrappleTarget(aim(level, 16, 104, 1, 0, { surfaceRange: 175 }))).toBeNull();
    // The wall face is 176px away; only then is a solid hit reported.
    expect(findGrappleTarget(aim(level, 16, 104, 1, 0, { surfaceRange: 176 }))).toEqual({
      kind: 'surface',
      x: 190,
      y: 104,
      distance: 174,
      nx: -1,
      ny: 0,
      tx: 12,
      ty: 6,
    });

    // A map containing only triggers never yields a target.
    const triggersOnly = gridWithTiles([
      [8, 5, '^'],
      [8, 6, 'G'],
    ]);
    expect(findGrappleTarget(aim(triggersOnly, 80, 104, 1, 0, { surfaceRange: 300 }))).toBeNull();
  });

  it('treats an anchor tile beyond anchorRange as a plain surface hit', () => {
    const grid = gridWithTiles([[10, 6, 'A']]);

    // Anchor center is 88px away; the anchor tile face is 80px away.
    expect(findGrappleTarget(aim(grid, 80, 104, 1, 0, { anchorRange: 80 }))).toEqual({
      kind: 'surface',
      x: 158,
      y: 104,
      distance: 78,
      nx: -1,
      ny: 0,
      tx: 10,
      ty: 6,
    });
    expect(findGrappleTarget(aim(grid, 80, 104, 1, 0, { anchorRange: 87.9 }))?.kind).toBe('surface');

    // At exactly anchorRange the anchor becomes eligible and snaps to the tile center.
    expect(findGrappleTarget(aim(grid, 80, 104, 1, 0, { anchorRange: 88 }))).toEqual({
      kind: 'anchor',
      x: 168,
      y: 104,
      distance: 88,
      nx: -1,
      ny: 0,
      tx: 10,
      ty: 6,
    });
  });

  it('treats an anchor tile outside the anchor cone as a plain surface hit', () => {
    // Anchor at (10, 6) has center (168, 104). Aiming along (1, 0.05) from (80, 104)
    // strikes the anchor tile's left face at (160, 108), but the aim is ~0.05 rad off
    // the direction to the anchor center (angle 0).
    const grid = gridWithTiles([[10, 6, 'A']]);

    const surfaceOnly = expectTarget(
      findGrappleTarget(aim(grid, 80, 104, 1, 0.05, { anchorCone: 0.02 })),
    );
    expect(surfaceOnly.kind).toBe('surface');
    expect(surfaceOnly.tx).toBe(10);
    expect(surfaceOnly.ty).toBe(6);
    expect(surfaceOnly.nx).toBe(-1);
    expect(surfaceOnly.ny).toBe(0);
    expect(surfaceOnly.x).toBeCloseTo(158, 9);
    expect(surfaceOnly.y).toBeCloseTo(108, 9);
    expect(surfaceOnly.distance).toBeCloseTo(Math.hypot(78, 4), 9);

    // With a wide enough cone the same anchor snaps to the tile center.
    const snapped = expectTarget(
      findGrappleTarget(aim(grid, 80, 104, 1, 0.05, { anchorCone: 0.06 })),
    );
    expect(snapped).toEqual({
      kind: 'anchor',
      x: 168,
      y: 104,
      distance: 88,
      nx: -1,
      ny: 0,
      tx: 10,
      ty: 6,
    });
  });
});

describe('findGrappleTarget — anchor snapping', () => {
  it('snaps to an anchor inside cone and range even when a surface lies farther along the ray', () => {
    // Anchor at (10, 4) center (168, 72); wall at (14, 6) on the aim ray y = 104.
    const grid = gridWithTiles([
      [10, 4, 'A'],
      [14, 6, '#'],
    ]);

    // Sanity check: without anchor snapping the ray hits the wall tile at (14, 6).
    expect(findGrappleTarget(aim(grid, 80, 104, 1, 0, { anchorCone: 0.2 }))).toEqual({
      kind: 'surface',
      x: 222,
      y: 104,
      distance: 142,
      nx: -1,
      ny: 0,
      tx: 14,
      ty: 6,
    });

    const d = Math.hypot(88, 32);
    const result = expectTarget(findGrappleTarget(aim(grid, 80, 104, 1, 0)));
    expect(result.kind).toBe('anchor');
    expect(result.x).toBe(168);
    expect(result.y).toBe(72);
    expect(result.distance).toBeCloseTo(d, 9);
    expect(result.nx).toBeCloseTo(-88 / d, 9);
    expect(result.ny).toBeCloseTo(32 / d, 9);
    expect(result.tx).toBe(10);
    expect(result.ty).toBe(4);
  });

  it('snaps to an on-axis anchor center instead of the nearer anchor-tile face', () => {
    // Anchor tile face is 80px away (attach point 78px), center is 88px away.
    const grid = gridWithTiles([[10, 6, 'A']]);
    expect(findGrappleTarget(aim(grid, 80, 104, 1, 0))).toEqual({
      kind: 'anchor',
      x: 168,
      y: 104,
      distance: 88,
      nx: -1,
      ny: 0,
      tx: 10,
      ty: 6,
    });
  });

  it('does not select anchors outside the aim cone, and tolerates a tiny epsilon at the boundary', () => {
    // Anchor at (10, 3) center (168, 56); wall at (12, 6) on the aim ray y = 104.
    const grid = gridWithTiles([
      [10, 3, 'A'],
      [12, 6, '#'],
    ]);
    const criticalAngle = Math.atan2(48, 88); // angle from +x to the anchor center

    // Outside the cone: falls back to the wall surface at (192, 104).
    const surface = expectTarget(findGrappleTarget(aim(grid, 80, 104, 1, 0, { anchorCone: 0.45 })));
    expect(surface).toEqual({
      kind: 'surface',
      x: 190,
      y: 104,
      distance: 110,
      nx: -1,
      ny: 0,
      tx: 12,
      ty: 6,
    });

    // Just inside the cone: snaps to the anchor.
    const d = Math.hypot(88, 48);
    const snapped = expectTarget(findGrappleTarget(aim(grid, 80, 104, 1, 0, { anchorCone: 0.55 })));
    expect(snapped.kind).toBe('anchor');
    expect(snapped.x).toBe(168);
    expect(snapped.y).toBe(56);
    expect(snapped.tx).toBe(10);
    expect(snapped.ty).toBe(3);
    expect(snapped.distance).toBeCloseTo(d, 9);
    expect(snapped.nx).toBeCloseTo(-88 / d, 9);
    expect(snapped.ny).toBeCloseTo(48 / d, 9);

    // Angle 5e-10 beyond the cone is still accepted thanks to the epsilon tolerance.
    expect(
      findGrappleTarget(aim(grid, 80, 104, 1, 0, { anchorCone: criticalAngle - 5e-10 }))?.kind,
    ).toBe('anchor');
    // A full 1e-6 beyond the cone is rejected.
    expect(
      findGrappleTarget(aim(grid, 80, 104, 1, 0, { anchorCone: criticalAngle - 1e-6 }))?.kind,
    ).toBe('surface');

    // Aiming straight at the anchor center works even with a zero-width cone.
    const onAxis = expectTarget(
      findGrappleTarget(aim(grid, 80, 104, 88, -48, { anchorCone: 0 })),
    );
    expect(onAxis.kind).toBe('anchor');
    expect(onAxis.x).toBe(168);
    expect(onAxis.y).toBe(56);
  });

  it('does not select anchors beyond anchorRange', () => {
    // Anchor at (16, 6) has center (264, 104), 184px from the origin.
    const grid = gridWithTiles([[16, 6, 'A']]);

    // Just out of anchor range: the ray still hits the anchor tile as a surface.
    expect(
      findGrappleTarget(aim(grid, 80, 104, 1, 0, { anchorRange: 183.9, surfaceRange: 200 })),
    ).toEqual({
      kind: 'surface',
      x: 254,
      y: 104,
      distance: 174,
      nx: -1,
      ny: 0,
      tx: 16,
      ty: 6,
    });

    // At exactly anchorRange the anchor snaps to its center.
    expect(
      findGrappleTarget(aim(grid, 80, 104, 1, 0, { anchorRange: 184, surfaceRange: 200 })),
    ).toEqual({
      kind: 'anchor',
      x: 264,
      y: 104,
      distance: 184,
      nx: -1,
      ny: 0,
      tx: 16,
      ty: 6,
    });
  });

  it('rejects anchors whose line of sight is blocked by a solid wall', () => {
    // Solid wall at (10, 6) sits between the origin and the anchor at (12, 6).
    const blocked = gridWithTiles([
      [10, 6, '#'],
      [12, 6, 'A'],
    ]);
    const result = findGrappleTarget(aim(blocked, 80, 104, 1, 0));
    expect(result).toEqual({
      kind: 'surface',
      x: 158,
      y: 104,
      distance: 78,
      nx: -1,
      ny: 0,
      tx: 10,
      ty: 6,
    });

    // With too little surface range to reach the wall, the blocked anchor leaves no target at all.
    expect(findGrappleTarget(aim(blocked, 80, 104, 1, 0, { surfaceRange: 50 }))).toBeNull();

    // A wall off the line of sight (row 4) does not block the anchor at (12, 6).
    const clear = gridWithTiles([
      [10, 4, '#'],
      [12, 6, 'A'],
    ]);
    expect(findGrappleTarget(aim(clear, 80, 104, 1, 0))).toEqual({
      kind: 'anchor',
      x: 200,
      y: 104,
      distance: 120,
      nx: -1,
      ny: 0,
      tx: 12,
      ty: 6,
    });
  });

  it('allows anchors within 12px without a line-of-sight raycast', () => {
    const grid = gridWithTiles([[10, 6, 'A']]);
    // Origin (158, 104) is 2px left of the anchor tile; the anchor center is 10px away,
    // so a LOS raycast would immediately hit the anchor's own tile at distance 0.
    const result = findGrappleTarget(aim(grid, 158, 104, 1, 0, { anchorCone: 0.1 }));
    expect(result).toEqual({
      kind: 'anchor',
      x: 168,
      y: 104,
      distance: 10,
      nx: -1,
      ny: 0,
      tx: 10,
      ty: 6,
    });
  });

  it('skips an anchor coinciding with the origin (distance < 1e-6) and falls back to the surface', () => {
    const grid = gridWithTiles([[10, 6, 'A']]);
    // Origin at the exact anchor center (168, 104): inside the solid anchor tile,
    // so the surface ray reports an immediate hit at distance 0.
    const result = findGrappleTarget(aim(grid, 168, 104, 1, 0));
    expect(result).toEqual({
      kind: 'surface',
      x: 166,
      y: 104,
      distance: 2,
      nx: -1,
      ny: 0,
      tx: 10,
      ty: 6,
    });
  });

  it('selects the smallest-angle anchor among multiple candidates even when it is farther away', () => {
    // From (80, 104) aiming along +x:
    //   (12, 4) center (200, 72): angle atan2(32, 120) = 0.261 rad, distance 124.2
    //   (14, 5) center (232, 88): angle atan2(16, 152) = 0.105 rad, distance 152.8
    const grid = gridWithTiles([
      [12, 4, 'A'],
      [14, 5, 'A'],
    ]);
    const d = Math.hypot(152, 16);
    const result = expectTarget(findGrappleTarget(aim(grid, 80, 104, 1, 0, { anchorCone: 0.4 })));
    expect(result.kind).toBe('anchor');
    expect(result.x).toBe(232);
    expect(result.y).toBe(88);
    expect(result.tx).toBe(14);
    expect(result.ty).toBe(5);
    expect(result.distance).toBeCloseTo(d, 9);
    expect(result.nx).toBeCloseTo(-152 / d, 9);
    expect(result.ny).toBeCloseTo(16 / d, 9);
  });

  it('prefers the nearer anchor when two anchors tie on angle, regardless of grid order', () => {
    // Origin (40, 40), aim +x. Far anchor (8, 0) center (136, 8): offset (96, -32).
    // Near anchor (5, 3) center (88, 56): offset (48, 16).
    // Both subtend atan(1/3) rad, and the far anchor comes first in row-major anchor order.
    const grid = gridWithTiles([
      [8, 0, 'A'],
      [5, 3, 'A'],
    ]);
    expect(grid.anchors.map((a) => `${a.tx},${a.ty}`)).toEqual(['8,0', '5,3']);

    const dNear = Math.hypot(48, 16);
    const dFar = Math.hypot(96, 32);
    expect(dFar).toBeGreaterThan(dNear);
    const result = expectTarget(findGrappleTarget(aim(grid, 40, 40, 1, 0)));
    expect(result.kind).toBe('anchor');
    expect(result.x).toBe(88);
    expect(result.y).toBe(56);
    expect(result.tx).toBe(5);
    expect(result.ty).toBe(3);
    expect(result.distance).toBeCloseTo(dNear, 9);
    expect(result.nx).toBeCloseTo(-48 / dNear, 9);
    expect(result.ny).toBeCloseTo(-16 / dNear, 9);
  });

  it('lets anchors reach beyond surfaceRange when the aim ray would otherwise miss', () => {
    // Anchor at (14, 6) center (232, 104): 200px from the origin at (32, 104).
    // The anchor tile face is at 192px, beyond the 160px surface range.
    const grid = gridWithTiles([[14, 6, 'A']]);

    expect(findGrappleTarget(aim(grid, 32, 104, 1, 0))).toEqual({
      kind: 'anchor',
      x: 232,
      y: 104,
      distance: 200,
      nx: -1,
      ny: 0,
      tx: 14,
      ty: 6,
    });

    // Boundary of anchorRange (200px).
    expect(findGrappleTarget(aim(grid, 32, 104, 1, 0, { anchorRange: 200 }))?.kind).toBe('anchor');

    // Out of anchor range the ray misses the tile (192px > surfaceRange 160px), so there is no target.
    expect(findGrappleTarget(aim(grid, 32, 104, 1, 0, { anchorRange: 199.9 }))).toBeNull();
    expect(findGrappleTarget(aim(grid, 32, 104, 1, 0, { anchorRange: 0 }))).toBeNull();

    // Proof that the ray would hit the anchor tile at 192px if it were within surfaceRange.
    expect(
      findGrappleTarget(aim(grid, 32, 104, 1, 0, { anchorRange: 0, surfaceRange: 192 })),
    ).toEqual({
      kind: 'surface',
      x: 222,
      y: 104,
      distance: 190,
      nx: -1,
      ny: 0,
      tx: 14,
      ty: 6,
    });
  });

  it('returns an anchor normal pointing from the anchor back toward the origin', () => {
    // Anchor at (12, 2) center (200, 40); origin (100, 100); aim straight at it.
    const grid = gridWithTiles([[12, 2, 'A']]);
    const d = Math.hypot(100, 60);

    // Without anchor snapping the same ray hits the anchor tile's left face.
    const surfaceOnly = expectTarget(
      findGrappleTarget(aim(grid, 100, 100, 100, -60, { anchorRange: 0, anchorCone: 0.2 })),
    );
    expect(surfaceOnly.kind).toBe('surface');
    expect(surfaceOnly.tx).toBe(12);
    expect(surfaceOnly.ty).toBe(2);

    const result = expectTarget(findGrappleTarget(aim(grid, 100, 100, 100, -60, { anchorCone: 0.2 })));
    expect(result.kind).toBe('anchor');
    expect(result.x).toBe(200);
    expect(result.y).toBe(40);
    expect(result.tx).toBe(12);
    expect(result.ty).toBe(2);
    expect(result.distance).toBeCloseTo(d, 9);
    expect(result.nx).toBeCloseTo((100 - 200) / d, 9);
    expect(result.ny).toBeCloseTo((100 - 40) / d, 9);
    expect(result.nx).toBeCloseTo(-100 / d, 9);
    expect(result.ny).toBeCloseTo(60 / d, 9);
    expect(Math.hypot(result.nx, result.ny)).toBeCloseTo(1, 12);
  });
});

describe('applyRopeConstraint', () => {
  it('leaves position and velocity untouched when the rope is slack or exactly at length', () => {
    // Distance 50, rope length 60.
    expect(
      applyRopeConstraint({ x: 30, y: 40, vx: 10, vy: 20, anchorX: 0, anchorY: 0, length: 60 }),
    ).toEqual({ x: 30, y: 40, vx: 10, vy: 20, taut: false });

    // Distance 50, rope length 50 (exactly on the circle).
    expect(
      applyRopeConstraint({ x: 30, y: 40, vx: -5, vy: 12, anchorX: 0, anchorY: 0, length: 50 }),
    ).toEqual({ x: 30, y: 40, vx: -5, vy: 12, taut: false });

    // Slightly beyond length but within the 1e-9 tolerance: still slack.
    expect(
      applyRopeConstraint({ x: 30, y: 40, vx: 7, vy: -3, anchorX: 0, anchorY: 0, length: 50 - 5e-10 }),
    ).toEqual({ x: 30, y: 40, vx: 7, vy: -3, taut: false });
  });

  it('projects the position onto the exact circle and removes purely outward radial velocity', () => {
    const anchorX = 100;
    const anchorY = 100;
    const length = 50;
    const dx = 30;
    const dy = 50;
    const dist = Math.hypot(dx, dy); // 58.3095...
    const ux = dx / dist;
    const uy = dy / dist;

    // Velocity (60, 100) is parallel to the offset (30, 50): purely outward radial.
    const result = applyRopeConstraint({
      x: anchorX + dx,
      y: anchorY + dy,
      vx: 60,
      vy: 100,
      anchorX,
      anchorY,
      length,
    });

    expect(result.taut).toBe(true);
    expect(result.x).toBeCloseTo(anchorX + ux * length, 9);
    expect(result.y).toBeCloseTo(anchorY + uy * length, 9);
    expect(Math.hypot(result.x - anchorX, result.y - anchorY)).toBeCloseTo(length, 9);
    expect(result.vx).toBeCloseTo(0, 9);
    expect(result.vy).toBeCloseTo(0, 9);
  });

  it('preserves tangential velocity on a taut rope', () => {
    const anchorX = 100;
    const anchorY = 100;
    const length = 50;
    const dx = 30;
    const dy = 50;
    const dist = Math.hypot(dx, dy);

    // (-100, 60) is perpendicular to (30, 50): zero radial component.
    const result = applyRopeConstraint({
      x: anchorX + dx,
      y: anchorY + dy,
      vx: -100,
      vy: 60,
      anchorX,
      anchorY,
      length,
    });

    expect(result.taut).toBe(true);
    expect(Math.hypot(result.x - anchorX, result.y - anchorY)).toBeCloseTo(length, 9);
    expect(result.x).toBeCloseTo(anchorX + (dx / dist) * length, 9);
    expect(result.y).toBeCloseTo(anchorY + (dy / dist) * length, 9);
    expect(result.vx).toBeCloseTo(-100, 9);
    expect(result.vy).toBeCloseTo(60, 9);
  });

  it('removes only the outward radial component from a mixed velocity', () => {
    // Anchor at origin, player at (120, 160): dist 200, rope length 100, u = (0.6, 0.8).
    const result = applyRopeConstraint({
      x: 120,
      y: 160,
      vx: 100,
      vy: 0,
      anchorX: 0,
      anchorY: 0,
      length: 100,
    });

    // Outward radial component was 100 * 0.6 = 60; subtracting 60 * (0.6, 0.8) leaves (64, -48).
    expect(result.taut).toBe(true);
    expect(result.x).toBeCloseTo(60, 9);
    expect(result.y).toBeCloseTo(80, 9);
    expect(result.vx).toBeCloseTo(64, 9);
    expect(result.vy).toBeCloseTo(-48, 9);
    // Velocity is now purely tangential (radial dot product is zero) with the original tangential magnitude.
    expect(result.vx * 0.6 + result.vy * 0.8).toBeCloseTo(0, 9);
    expect(Math.hypot(result.vx, result.vy)).toBeCloseTo(80, 9);

    // Outward radial component 0.6 * (-20) + 0.8 * 50 = 28: subtract 28 * (0.6, 0.8).
    const mixed = applyRopeConstraint({
      x: 120,
      y: 160,
      vx: -20,
      vy: 50,
      anchorX: 0,
      anchorY: 0,
      length: 100,
    });
    expect(mixed.taut).toBe(true);
    expect(mixed.x).toBeCloseTo(60, 9);
    expect(mixed.y).toBeCloseTo(80, 9);
    expect(mixed.vx).toBeCloseTo(-36.8, 9);
    expect(mixed.vy).toBeCloseTo(27.6, 9);
    expect(mixed.vx * 0.6 + mixed.vy * 0.8).toBeCloseTo(0, 9);
  });

  it('does not slow inward motion while still projecting the position onto the circle', () => {
    // Anchor at origin, player at (60, 0), rope length 50: u = (1, 0).
    const inward = applyRopeConstraint({
      x: 60,
      y: 0,
      vx: -40,
      vy: 10,
      anchorX: 0,
      anchorY: 0,
      length: 50,
    });
    expect(inward).toEqual({ x: 50, y: 0, vx: -40, vy: 10, taut: true });

    // Diagonal inward motion keeps its full velocity too.
    const diagonal = applyRopeConstraint({
      x: 60,
      y: -80,
      vx: -50,
      vy: 20,
      anchorX: 0,
      anchorY: 0,
      length: 50,
    });
    expect(diagonal.taut).toBe(true);
    expect(diagonal.x).toBeCloseTo(30, 9);
    expect(diagonal.y).toBeCloseTo(-40, 9);
    expect(diagonal.vx).toBeCloseTo(-50, 9);
    expect(diagonal.vy).toBeCloseTo(20, 9);
  });

  it('handles arbitrary anchor positions and approach angles', () => {
    const anchorX = 123.4;
    const anchorY = -56.7;
    const length = 57.3;
    const radialOutward = 35;
    const tangential = 42;

    for (let i = 0; i < 16; i += 1) {
      const angle = (i * Math.PI) / 8;
      const ux = Math.cos(angle);
      const uy = Math.sin(angle);
      // Tangent perpendicular to the radial direction.
      const tx = -uy;
      const ty = ux;
      const dist = length + 12;
      const x = anchorX + ux * dist;
      const y = anchorY + uy * dist;
      const vx = radialOutward * ux + tangential * tx;
      const vy = radialOutward * uy + tangential * ty;

      const result = applyRopeConstraint({ x, y, vx, vy, anchorX, anchorY, length });

      expect(result.taut).toBe(true);
      expect(Math.hypot(result.x - anchorX, result.y - anchorY)).toBeCloseTo(length, 9);
      // Compare the radial direction modulo 2*PI (atan2 wraps to (-PI, PI]).
      const actualAngle = Math.atan2(result.y - anchorY, result.x - anchorX);
      const angleError = Math.atan2(Math.sin(actualAngle - angle), Math.cos(actualAngle - angle));
      expect(angleError).toBeCloseTo(0, 9);
      // Outward radial velocity is cancelled; tangential velocity is preserved.
      expect(result.vx * ux + result.vy * uy).toBeCloseTo(0, 9);
      expect(result.vx * tx + result.vy * ty).toBeCloseTo(tangential, 9);
      expect(result.vx).toBeCloseTo(tangential * tx, 9);
      expect(result.vy).toBeCloseTo(tangential * ty, 9);

      // The same geometry with inward radial velocity keeps its velocity untouched.
      const inwardVx = -radialOutward * ux + tangential * tx;
      const inwardVy = -radialOutward * uy + tangential * ty;
      const inward = applyRopeConstraint({
        x,
        y,
        vx: inwardVx,
        vy: inwardVy,
        anchorX,
        anchorY,
        length,
      });
      expect(inward.taut).toBe(true);
      expect(inward.x).toBeCloseTo(result.x, 9);
      expect(inward.y).toBeCloseTo(result.y, 9);
      expect(inward.vx).toBeCloseTo(inwardVx, 9);
      expect(inward.vy).toBeCloseTo(inwardVy, 9);
    }
  });

  it('guards zero, negative, non-finite and coincident rope cases without producing NaN or Infinity', () => {
    const cases = [
      // Zero length.
      { x: 50, y: 10, vx: 20, vy: 5, anchorX: 10, anchorY: 10, length: 0 },
      // Negative length.
      { x: 50, y: 10, vx: 20, vy: 5, anchorX: 10, anchorY: 10, length: -10 },
      // Non-finite length.
      { x: 50, y: 10, vx: 20, vy: 5, anchorX: 10, anchorY: 10, length: Number.NaN },
      // Player exactly at the anchor.
      { x: 10, y: 10, vx: 20, vy: 5, anchorX: 10, anchorY: 10, length: 50 },
      // Player a tiny distance from the anchor (below the 1e-9 separation guard).
      { x: 10 + 1e-12, y: 10, vx: 20, vy: 5, anchorX: 10, anchorY: 10, length: 1e-15 },
      // Player a tiny distance from the anchor with a normal rope length (slack).
      { x: 10 + 1e-12, y: 10, vx: 20, vy: 5, anchorX: 10, anchorY: 10, length: 50 },
    ];

    for (const input of cases) {
      const result = applyRopeConstraint(input);
      expect(result).toEqual({
        x: input.x,
        y: input.y,
        vx: input.vx,
        vy: input.vy,
        taut: false,
      });
      expect(Number.isFinite(result.x)).toBe(true);
      expect(Number.isFinite(result.y)).toBe(true);
      expect(Number.isFinite(result.vx)).toBe(true);
      expect(Number.isFinite(result.vy)).toBe(true);
    }
  });

  it('flags taut=true as soon as the player is beyond length by more than the tolerance', () => {
    // Distance 50, length 50 - 2e-9: outside tolerance, constrained by 2e-9 px.
    const result = applyRopeConstraint({
      x: 30,
      y: 40,
      vx: 10,
      vy: 0,
      anchorX: 0,
      anchorY: 0,
      length: 50 - 2e-9,
    });
    expect(result.taut).toBe(true);
    expect(Math.hypot(result.x, result.y)).toBeCloseTo(50 - 2e-9, 12);
  });
});

describe('adjustRopeLength', () => {
  const MIN = 22;
  const MAX = 220;
  const SPEED = 150;

  it('reels in for negative reel, holds for zero and reels out for positive reel', () => {
    const dt = 1 / 60;
    expect(adjustRopeLength(100, -1, dt, SPEED, MIN, MAX)).toBeCloseTo(97.5, 9);
    expect(adjustRopeLength(100, 0, dt, SPEED, MIN, MAX)).toBe(100);
    expect(adjustRopeLength(100, 1, dt, SPEED, MIN, MAX)).toBeCloseTo(102.5, 9);

    // Fractional reel input.
    expect(adjustRopeLength(100, -0.5, dt, SPEED, MIN, MAX)).toBeCloseTo(98.75, 9);
    expect(adjustRopeLength(100, 0.25, dt, SPEED, MIN, MAX)).toBeCloseTo(100.625, 9);

    // Longer step: 150 px/s * 0.1 s = 15 px.
    expect(adjustRopeLength(100, -1, 0.1, SPEED, MIN, MAX)).toBeCloseTo(85, 9);
    expect(adjustRopeLength(100, 1, 0.1, SPEED, MIN, MAX)).toBeCloseTo(115, 9);

    // Zero speed never changes the length.
    expect(adjustRopeLength(100, 1, 0.1, 0, MIN, MAX)).toBe(100);
    expect(adjustRopeLength(100, -1, 0.1, 0, MIN, MAX)).toBe(100);
  });

  it('clamps to [minLength, maxLength] when reeling past either bound', () => {
    // Reeling in: 23 - 15 = 8 -> 22; 30 - 15 = 15 -> 22; already at min stays at min.
    expect(adjustRopeLength(23, -1, 0.1, SPEED, MIN, MAX)).toBe(MIN);
    expect(adjustRopeLength(30, -1, 0.1, SPEED, MIN, MAX)).toBe(MIN);
    expect(adjustRopeLength(MIN, -1, 0.1, SPEED, MIN, MAX)).toBe(MIN);
    expect(adjustRopeLength(100, -1, 10, SPEED, MIN, MAX)).toBe(MIN);

    // Reeling out: 219 + 15 = 234 -> 220; 210 + 15 = 225 -> 220; already at max stays at max.
    expect(adjustRopeLength(219, 1, 0.1, SPEED, MIN, MAX)).toBe(MAX);
    expect(adjustRopeLength(210, 1, 0.1, SPEED, MIN, MAX)).toBe(MAX);
    expect(adjustRopeLength(MAX, 1, 0.1, SPEED, MIN, MAX)).toBe(MAX);
    expect(adjustRopeLength(100, 1, 10, SPEED, MIN, MAX)).toBe(MAX);

    // An existing out-of-range length is brought back into range even with zero reel.
    expect(adjustRopeLength(5, 0, 0.1, SPEED, MIN, MAX)).toBe(MIN);
    expect(adjustRopeLength(300, 0, 0.1, SPEED, MIN, MAX)).toBe(MAX);
    // 300 - 15 = 285 -> still above max.
    expect(adjustRopeLength(300, -1, 0.1, SPEED, MIN, MAX)).toBe(MAX);

    // Degenerate range where min equals max.
    expect(adjustRopeLength(100, -1, 0.1, SPEED, 50, 50)).toBe(50);
    expect(adjustRopeLength(100, 1, 0.1, SPEED, 50, 50)).toBe(50);
  });

  it('treats non-finite dt (and non-finite reel/speed) as zero', () => {
    expect(adjustRopeLength(100, -1, Number.NaN, SPEED, MIN, MAX)).toBe(100);
    expect(adjustRopeLength(100, 1, Number.POSITIVE_INFINITY, SPEED, MIN, MAX)).toBe(100);
    expect(adjustRopeLength(100, -1, Number.NEGATIVE_INFINITY, SPEED, MIN, MAX)).toBe(100);

    // The current length is still clamped into range when dt is non-finite.
    expect(adjustRopeLength(300, -1, Number.NaN, SPEED, MIN, MAX)).toBe(MAX);
    expect(adjustRopeLength(5, 1, Number.POSITIVE_INFINITY, SPEED, MIN, MAX)).toBe(MIN);

    // Non-finite reel or speed also leaves the length unchanged (clamped).
    expect(adjustRopeLength(100, Number.NaN, 0.1, SPEED, MIN, MAX)).toBe(100);
    expect(adjustRopeLength(100, -1, 0.1, Number.NaN, MIN, MAX)).toBe(100);
  });
});
