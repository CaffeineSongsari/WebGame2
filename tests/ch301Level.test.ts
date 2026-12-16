import { describe, expect, it } from 'vitest';
import { ENEMY_CONFIGS } from '../src/gameplay/combat/enemies';
import { TileGrid, TileKind, raycastSolid } from '../src/gameplay/collision/TileGrid';
import {
  DASH_DURATION,
  DASH_END_SPEED,
  DASH_SPEED,
  GRAVITY,
  HOOK_ANCHOR_CONE,
  HOOK_ANCHOR_RANGE,
  HOOK_SURFACE_OFFSET,
  HOOK_SURFACE_RANGE,
  JUMP_SPEED,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  ROPE_MIN_LENGTH,
  TILE_SIZE,
} from '../src/gameplay/constants';
import {
  findGrappleTarget,
  type GrappleTarget,
} from '../src/gameplay/grapple/targeting';
import {
  CH301_ANCHORS,
  CH301_CHECKPOINT_SPECS,
  CH301_CLIMB1_ANCHORS,
  CH301_CLIMB2_ANCHORS,
  CH301_COLS,
  CH301_CANOPY_SLAB,
  CH301_GOAL_TILE,
  CH301_HAZARD_CLUSTERS,
  CH301_LEVEL_ANCHORS,
  CH301_LEVEL_ENEMIES,
  CH301_LEVEL_LORE,
  CH301_LEVEL_ROWS,
  CH301_ROWS,
  createCh301Level,
} from '../src/gameplay/level/ch301Level';
import type { EnemySpawn, LevelCheckpoint, LevelData } from '../src/gameplay/level/types';

const COLS = 112;
const ROWS = 42;
const WIDTH_PX = COLS * TILE_SIZE;
const HEIGHT_PX = ROWS * TILE_SIZE;

const CHAR_KIND: Readonly<Record<string, TileKind>> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
};

const EXPECTED_ANCHORS: readonly { tx: number; ty: number; x: number; y: number }[] = [
  { tx: 33, ty: 8, x: 536, y: 136 },
  { tx: 21, ty: 10, x: 344, y: 168 },
  { tx: 26, ty: 14, x: 424, y: 232 },
  { tx: 30, ty: 18, x: 488, y: 296 },
  { tx: 81, ty: 20, x: 1304, y: 328 },
  { tx: 37, ty: 21, x: 600, y: 344 },
  { tx: 84, ty: 22, x: 1352, y: 360 },
  { tx: 88, ty: 25, x: 1416, y: 408 },
  { tx: 92, ty: 28, x: 1480, y: 456 },
  { tx: 88, ty: 31, x: 1416, y: 504 },
];

const EXPECTED_CHECKPOINTS: readonly LevelCheckpoint[] = [
  { id: 'start', x: 56, y: 581 },
  { id: 'cp1', x: 568, y: 565 },
  { id: 'cp2', x: 1272, y: 373 },
  { id: 'cp3', x: 600, y: 181 },
];

const EXPECTED_ENEMIES: readonly EnemySpawn[] = [
  { type: 'drone', x: 264, y: 510, homeX: 264, homeY: 510 },
  { type: 'crawler', x: 776, y: 569, patrolMinX: 752, patrolMaxX: 800 },
  { type: 'turret', x: 1000, y: 534 },
  { type: 'drone', x: 1064, y: 292, homeX: 1064, homeY: 292 },
  { type: 'crawler', x: 976, y: 377, patrolMinX: 952, patrolMaxX: 1000 },
  { type: 'turret', x: 840, y: 342 },
  { type: 'moth', x: 632, y: 366, homeX: 632, homeY: 366 },
  { type: 'drone', x: 1352, y: 100, homeX: 1352, homeY: 100 },
];

const EXPECTED_LORE = [
  {
    id: 'ch3-01-sign',
    kind: 'sign' as const,
    text: '회사 본사 — 관계자 외 출입 제한',
    x: 88,
    y: 581,
  },
  {
    id: 'ch3-01-log',
    kind: 'log' as const,
    text: '유지보수 로그: 전 층 관리 시스템 정상. 침입자 감지.',
    x: 1208,
    y: 373,
  },
];

const EXPECTED_HAZARD_COLS = CH301_HAZARD_CLUSTERS.flatMap(([from, to]) => {
  const cols: number[] = [];
  for (let tx = from; tx <= to; tx += 1) cols.push(tx);
  return cols;
});

function tileColumnsForSpan(x: number, halfW: number): number[] {
  const minTx = Math.floor((x - halfW) / TILE_SIZE);
  const maxTx = Math.floor((x + halfW - 1e-6) / TILE_SIZE);
  const cols: number[] = [];
  for (let tx = minTx; tx <= maxTx; tx += 1) cols.push(tx);
  return cols;
}

function bodyTiles(
  x: number,
  y: number,
  halfW: number,
  halfH: number,
): { tx: number; ty: number }[] {
  const minTy = Math.floor((y - halfH) / TILE_SIZE);
  const maxTy = Math.floor((y + halfH - 1e-6) / TILE_SIZE);
  const tiles: { tx: number; ty: number }[] = [];
  for (let ty = minTy; ty <= maxTy; ty += 1) {
    for (const tx of tileColumnsForSpan(x, halfW)) tiles.push({ tx, ty });
  }
  return tiles;
}

function queryGrapple(
  grid: TileGrid,
  origin: { x: number; y: number },
  aimPoint: { x: number; y: number },
): GrappleTarget | null {
  return findGrappleTarget({
    grid,
    originX: origin.x,
    originY: origin.y,
    dirX: aimPoint.x - origin.x,
    dirY: aimPoint.y - origin.y,
    surfaceRange: HOOK_SURFACE_RANGE,
    anchorRange: HOOK_ANCHOR_RANGE,
    anchorCone: HOOK_ANCHOR_CONE,
    surfaceOffset: HOOK_SURFACE_OFFSET,
  });
}

function hangPoint(anchor: { x: number; y: number }, length = ROPE_MIN_LENGTH) {
  return { x: anchor.x, y: anchor.y + length };
}

function hasClearLine(
  grid: TileGrid,
  from: { x: number; y: number },
  to: { x: number; y: number },
): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return true;
  const hit = raycastSolid(grid, from.x, from.y, dx, dy, dist);
  return hit === null || hit.distance >= dist - 1e-6;
}

function assertBodyClear(level: LevelData, x: number, y: number, label: string): void {
  for (const { tx, ty } of bodyTiles(x, y, PLAYER_HALF_W, PLAYER_HALF_H)) {
    expect(level.grid.inBounds(tx, ty), `${label} tile (${tx},${ty}) in bounds`).toBe(true);
    expect(level.grid.isSolid(tx, ty), `${label} body tile (${tx},${ty}) clear`).toBe(false);
    expect(level.grid.isHazard(tx, ty), `${label} body tile (${tx},${ty}) no hazard`).toBe(false);
  }
}

describe('CH.3-01 level data and tiles', () => {
  it('is a 112x42 (1792x672 px) enclosed tower stage with the CH.3-01 id/name and no hook pickup, boss or manager door', () => {
    const level: LevelData = createCh301Level();
    expect(level.id).toBe('ch3-01');
    expect(level.name).toBe('CH.3-01 본사 타워');
    expect(level.grid).toBeInstanceOf(TileGrid);
    expect(level.grid.cols).toBe(COLS);
    expect(level.grid.rows).toBe(ROWS);
    expect(level.grid.tileSize).toBe(TILE_SIZE);
    expect(level.widthPx).toBe(level.grid.widthPx);
    expect(level.heightPx).toBe(level.grid.heightPx);
    expect(level.widthPx).toBe(WIDTH_PX);
    expect(level.heightPx).toBe(HEIGHT_PX);
    expect(level.hookPickup).toBeUndefined();
    expect(level.boss).toBeUndefined();
    expect(level.managerDoor).toBeUndefined();
    expect(CH301_COLS).toBe(COLS);
    expect(CH301_ROWS).toBe(ROWS);
  });

  it('returns independent level instances per call', () => {
    const first = createCh301Level();
    const second = createCh301Level();
    expect(second).not.toBe(first);
    expect(second.grid).not.toBe(first.grid);
    expect(second.spawn).not.toBe(first.spawn);
    expect(second.checkpoints).not.toBe(first.checkpoints);
    expect(second.checkpoints[0]).not.toBe(first.checkpoints[0]);
    expect(second.goalTile).not.toBe(first.goalTile);
    expect(second.enemies).not.toBe(first.enemies);
    expect(second.enemies?.[0]).not.toBe(first.enemies?.[0]);
    expect(second.lore).not.toBe(first.lore);
    expect(second.lore?.[0]).not.toBe(first.lore?.[0]);
    expect(second.enemies).toEqual(first.enemies);
    expect(second.lore).toEqual(first.lore);
  });

  it('exports 42 ASCII rows of 112 characters using only the five supported tower tile characters', () => {
    expect(CH301_LEVEL_ROWS).toHaveLength(ROWS);
    for (let ty = 0; ty < ROWS; ty += 1) {
      expect(CH301_LEVEL_ROWS[ty]!.length, `row ${ty}`).toBe(COLS);
      for (let tx = 0; tx < COLS; tx += 1) {
        const char = CH301_LEVEL_ROWS[ty]![tx]!;
        expect(CHAR_KIND[char], `unknown char '${char}' at (${tx},${ty})`).toBeDefined();
      }
    }
    const chars = new Set(CH301_LEVEL_ROWS.join('').split(''));
    expect([...chars].sort()).toEqual(['#', '.', 'A', 'G', '^']);
  });

  it('maps every ASCII character to the matching TileKind', () => {
    const { grid } = createCh301Level();
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const char = CH301_LEVEL_ROWS[ty]![tx]!;
        expect(grid.tileAt(tx, ty), `tile (${tx},${ty}) '${char}'`).toBe(CHAR_KIND[char]);
      }
    }
  });

  it('matches the expected tile counts and contains no breakable tiles', () => {
    const charCounts: Record<string, number> = {};
    for (const row of CH301_LEVEL_ROWS) {
      for (const char of row) charCounts[char] = (charCounts[char] ?? 0) + 1;
    }
    expect(charCounts['#']).toBe(884);
    expect(charCounts['.']).toBe(3773);
    expect(charCounts['A']).toBe(10);
    expect(charCounts['^']).toBe(36);
    expect(charCounts['G']).toBe(1);
    expect(Object.keys(charCounts).sort()).toEqual(['#', '.', 'A', 'G', '^']);
    expect(3773 + 884 + 10 + 36 + 1).toBe(COLS * ROWS);
    expect(COLS * ROWS).toBe(4704);

    const { grid } = createCh301Level();
    const kindCounts = new Map<TileKind, number>();
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const kind = grid.tileAt(tx, ty);
        kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
      }
    }
    expect(kindCounts.get(TileKind.Empty)).toBe(3773);
    expect(kindCounts.get(TileKind.Solid)).toBe(884);
    expect(kindCounts.get(TileKind.Anchor)).toBe(10);
    expect(kindCounts.get(TileKind.Hazard)).toBe(36);
    expect(kindCounts.get(TileKind.Goal)).toBe(1);
    expect(kindCounts.get(TileKind.Breakable) ?? 0).toBe(0);
  });

  it('encloses the tower with full-height outer walls, a solid ceiling and a closed bottom row', () => {
    const { grid } = createCh301Level();
    for (let ty = 0; ty < ROWS; ty += 1) {
      expect(grid.tileAt(0, ty), `left wall row ${ty}`).toBe(TileKind.Solid);
      expect(grid.tileAt(COLS - 1, ty), `right wall row ${ty}`).toBe(TileKind.Solid);
    }
    for (let tx = 0; tx < COLS; tx += 1) {
      expect(grid.tileAt(tx, 0), `ceiling (${tx},0)`).toBe(TileKind.Solid);
      expect(grid.tileAt(tx, ROWS - 1), `bottom boundary (${tx},41)`).not.toBe(TileKind.Empty);
    }
    // No interior column is a solid full-height wall.
    for (let tx = 1; tx < COLS - 1; tx += 1) {
      let solids = 0;
      for (let ty = 0; ty < ROWS; ty += 1) {
        if (grid.isSolid(tx, ty)) solids += 1;
      }
      expect(solids, `interior column ${tx}`).toBeLessThan(ROWS);
    }
  });

  it('builds the three zig-zag decks, the lobby, the broken glass canopy and both turret ledges', () => {
    const { grid } = createCh301Level();
    // Lower maintenance lobby: cols 1-20, floor row 37 solid down to the bottom.
    for (let tx = 1; tx <= 20; tx += 1) {
      for (let ty = 37; ty < ROWS; ty += 1) {
        expect(grid.isSolid(tx, ty), `lobby (${tx},${ty})`).toBe(true);
      }
      for (let ty = 1; ty <= 36; ty += 1) {
        if (tx >= CH301_CANOPY_SLAB.minCol && tx <= CH301_CANOPY_SLAB.maxCol && ty >= 27 && ty <= 28) continue;
        expect(grid.tileAt(tx, ty), `lobby air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    // Gap A glass canopy slab: cols 26-33, rows 27-28, open air above/below.
    expect(CH301_CANOPY_SLAB).toEqual({ minCol: 26, maxCol: 33, minRow: 27, maxRow: 28 });
    for (let tx = 26; tx <= 33; tx += 1) {
      for (const ty of [27, 28]) {
        expect(grid.tileAt(tx, ty), `canopy (${tx},${ty})`).toBe(TileKind.Solid);
      }
      expect(grid.tileAt(tx, 26), `canopy air above ${tx}`).toBe(TileKind.Empty);
      expect(grid.tileAt(tx, 29), `canopy air below ${tx}`).toBe(TileKind.Empty);
    }
    // F1 security office deck: cols 33-86, floor row 36 solid down to the bottom.
    for (let tx = 33; tx <= 86; tx += 1) {
      for (let ty = 36; ty < ROWS; ty += 1) {
        expect(grid.isSolid(tx, ty), `F1 (${tx},${ty})`).toBe(true);
      }
      expect(grid.tileAt(tx, 35), `F1 headroom (${tx},35)`).not.toBe(TileKind.Hazard);
    }
    // F1 planter-ledge: cols 62-65 rows 34-35; col 61 and col 66 open at ledge height.
    for (let tx = 62; tx <= 65; tx += 1) {
      for (const ty of [34, 35]) {
        expect(grid.tileAt(tx, ty), `F1 ledge (${tx},${ty})`).toBe(TileKind.Solid);
      }
      for (const ty of [32, 33]) {
        expect(grid.tileAt(tx, ty), `F1 ledge air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    for (const tx of [61, 66]) {
      for (const ty of [34, 35]) {
        expect(grid.tileAt(tx, ty), `F1 ledge side air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    // F2 mezzanine slab: cols 44-82 rows 24-25 (floor top row 24), open underneath
    // apart from the F1 turret ledge (cols 62-65 rows 34-35) resting on F1's deck below.
    for (let tx = 44; tx <= 82; tx += 1) {
      for (const ty of [24, 25]) {
        expect(grid.tileAt(tx, ty), `F2 slab (${tx},${ty})`).toBe(TileKind.Solid);
      }
      for (let ty = 26; ty <= 35; ty += 1) {
        const isF1Ledge = tx >= 62 && tx <= 65 && ty >= 34 && ty <= 35;
        expect(grid.tileAt(tx, ty), `F2 under-slab air (${tx},${ty})`).toBe(
          isF1Ledge ? TileKind.Solid : TileKind.Empty,
        );
      }
    }
    // F2 mezzanine ledge: cols 49-52 rows 22-23; col 48 and col 53 open at ledge height.
    for (let tx = 49; tx <= 52; tx += 1) {
      for (const ty of [22, 23]) {
        expect(grid.tileAt(tx, ty), `F2 ledge (${tx},${ty})`).toBe(TileKind.Solid);
      }
      for (const ty of [20, 21]) {
        expect(grid.tileAt(tx, ty), `F2 ledge air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    for (const tx of [48, 53]) {
      for (const ty of [22, 23]) {
        expect(grid.tileAt(tx, ty), `F2 ledge side air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    // F3 upper transfer-deck slab: cols 33-110 rows 12-13, corridor open above.
    for (let tx = 33; tx <= 110; tx += 1) {
      for (const ty of [12, 13]) {
        expect(grid.tileAt(tx, ty), `F3 slab (${tx},${ty})`).toBe(TileKind.Solid);
      }
    }
    for (let tx = 35; tx <= 110; tx += 1) {
      for (let ty = 1; ty <= 11; ty += 1) {
        const expected = tx === CH301_GOAL_TILE.tx && ty === CH301_GOAL_TILE.ty
          ? TileKind.Goal
          : TileKind.Empty;
        expect(grid.tileAt(tx, ty), `F3 corridor (${tx},${ty})`).toBe(expected);
      }
    }
  });
});

describe('CH.3-01 anchors', () => {
  it('lists exactly ten anchors in row-major order matching grid.anchors and the named exports', () => {
    const { grid } = createCh301Level();
    expect(CH301_LEVEL_ANCHORS).toEqual(EXPECTED_ANCHORS.map(({ tx, ty }) => ({ tx, ty })));
    expect(CH301_LEVEL_ANCHORS).toHaveLength(10);
    expect(grid.anchors).toEqual(EXPECTED_ANCHORS);
    expect(grid.anchors.map(({ tx, ty }) => ({ tx, ty }))).toEqual(CH301_LEVEL_ANCHORS);
    for (let index = 1; index < grid.anchors.length; index += 1) {
      const prev = grid.anchors[index - 1]!;
      const current = grid.anchors[index]!;
      expect(prev.ty < current.ty || (prev.ty === current.ty && prev.tx < current.tx)).toBe(true);
    }
    expect(CH301_ANCHORS.a1).toEqual({ tx: 88, ty: 31, x: 1416, y: 504 });
    expect(CH301_ANCHORS.a2).toEqual({ tx: 92, ty: 28, x: 1480, y: 456 });
    expect(CH301_ANCHORS.a3).toEqual({ tx: 88, ty: 25, x: 1416, y: 408 });
    expect(CH301_ANCHORS.a4).toEqual({ tx: 84, ty: 22, x: 1352, y: 360 });
    expect(CH301_ANCHORS.a5).toEqual({ tx: 81, ty: 20, x: 1304, y: 328 });
    expect(CH301_ANCHORS.b1).toEqual({ tx: 37, ty: 21, x: 600, y: 344 });
    expect(CH301_ANCHORS.b2).toEqual({ tx: 30, ty: 18, x: 488, y: 296 });
    expect(CH301_ANCHORS.b3).toEqual({ tx: 26, ty: 14, x: 424, y: 232 });
    expect(CH301_ANCHORS.b4).toEqual({ tx: 21, ty: 10, x: 344, y: 168 });
    expect(CH301_ANCHORS.b5).toEqual({ tx: 33, ty: 8, x: 536, y: 136 });
    expect(CH301_CLIMB1_ANCHORS).toEqual(['a1', 'a2', 'a3', 'a4', 'a5']);
    expect(CH301_CLIMB2_ANCHORS).toEqual(['b1', 'b2', 'b3', 'b4', 'b5']);
    expect(new Set([...CH301_CLIMB1_ANCHORS, ...CH301_CLIMB2_ANCHORS]).size).toBe(10);
  });

  it('keeps every anchor tile solid and hookable', () => {
    const { grid } = createCh301Level();
    for (const anchor of grid.anchors) {
      const label = `anchor (${anchor.tx},${anchor.ty})`;
      expect(grid.tileAt(anchor.tx, anchor.ty), label).toBe(TileKind.Anchor);
      expect(grid.isAnchor(anchor.tx, anchor.ty), label).toBe(true);
      expect(grid.isSolid(anchor.tx, anchor.ty), label).toBe(true);
    }
  });

  it('chains climb 1 (a1 -> a5) from F1 right edge to the F2 balcony landing each within range with clear air', () => {
    const level = createCh301Level();
    const { grid } = level;
    const chain = CH301_CLIMB1_ANCHORS.map((name) => CH301_ANCHORS[name]);
    expect(chain).toHaveLength(5);
    // F1 right edge: col 86 ends at x=1392; standing center at x=1387, y=565.
    const edgeStand = {
      x: 86 * TILE_SIZE + TILE_SIZE - PLAYER_HALF_W,
      y: 36 * TILE_SIZE - PLAYER_HALF_H,
    };
    expect(edgeStand).toEqual({ x: 1387, y: 565 });
    expect(grid.isSolid(86, 36)).toBe(true);
    const first = queryGrapple(grid, edgeStand, chain[0]!);
    expect(first).not.toBeNull();
    expect(first!.kind).toBe('anchor');
    expect({ tx: first!.tx, ty: first!.ty }).toEqual({ tx: 88, ty: 31 });
    expect(first!.distance).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);
    expect(first!.distance).toBeLessThan(150);
    for (let index = 0; index < chain.length - 1; index += 1) {
      const from = chain[index]!;
      const to = chain[index + 1]!;
      const release = hangPoint(from);
      assertBodyClear(level, release.x, release.y, `climb1 ${index} hang`);
      const target = queryGrapple(grid, release, to);
      expect(target, `climb1 ${index} -> ${index + 1}`).not.toBeNull();
      expect(target!.kind).toBe('anchor');
      expect({ tx: target!.tx, ty: target!.ty }).toEqual({ tx: to.tx, ty: to.ty });
      expect(target!.distance).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);
      expect(target!.distance).toBeLessThan(150);
    }
    // a5 hangs directly above F2's right end col 81, 15px above the balcony floor.
    const a5 = chain[4]!;
    const hang = hangPoint(a5);
    expect(hang).toEqual({ x: 1304, y: 358 });
    expect(tileColumnsForSpan(hang.x, PLAYER_HALF_W)).toEqual([81]);
    assertBodyClear(level, hang.x, hang.y, 'a5 hang');
    const standY = 24 * TILE_SIZE - PLAYER_HALF_H;
    expect(standY - hang.y).toBe(15);
    expect(grid.isSolid(81, 24)).toBe(true);
    for (let tx = 44; tx <= 82; tx += 1) {
      expect(grid.isSolid(tx, 24), `F2 floor ${tx}`).toBe(true);
      expect(grid.tileAt(tx, 23), `F2 headroom ${tx}`).not.toBe(TileKind.Hazard);
    }
  });

  it('chains climb 2 (b1 -> b5) from F2 left edge to the F3 left end landing each within range with clear air', () => {
    const level = createCh301Level();
    const { grid } = level;
    const chain = CH301_CLIMB2_ANCHORS.map((name) => CH301_ANCHORS[name]);
    expect(chain).toHaveLength(5);
    // F2 left edge: col 44 starts at x=704; standing center at x=709, y=373.
    const edgeStand = {
      x: 44 * TILE_SIZE + PLAYER_HALF_W,
      y: 24 * TILE_SIZE - PLAYER_HALF_H,
    };
    expect(edgeStand).toEqual({ x: 709, y: 373 });
    expect(grid.isSolid(44, 24)).toBe(true);
    const first = queryGrapple(grid, edgeStand, chain[0]!);
    expect(first).not.toBeNull();
    expect(first!.kind).toBe('anchor');
    expect({ tx: first!.tx, ty: first!.ty }).toEqual({ tx: 37, ty: 21 });
    expect(first!.distance).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);
    expect(first!.distance).toBeLessThan(150);
    for (let index = 0; index < chain.length - 1; index += 1) {
      const from = chain[index]!;
      const to = chain[index + 1]!;
      const release = hangPoint(from);
      assertBodyClear(level, release.x, release.y, `climb2 ${index} hang`);
      const target = queryGrapple(grid, release, to);
      expect(target, `climb2 ${index} -> ${index + 1}`).not.toBeNull();
      expect(target!.kind).toBe('anchor');
      expect({ tx: target!.tx, ty: target!.ty }).toEqual({ tx: to.tx, ty: to.ty });
      expect(target!.distance).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);
      expect(target!.distance).toBeLessThanOrEqual(210);
    }
    // b5 hangs above F3's leftmost column col 33, 15px above the deck.
    const b5 = chain[4]!;
    const hang = hangPoint(b5);
    expect(hang).toEqual({ x: 536, y: 166 });
    expect(tileColumnsForSpan(hang.x, PLAYER_HALF_W)).toEqual([33]);
    assertBodyClear(level, hang.x, hang.y, 'b5 hang');
    const standY = 12 * TILE_SIZE - PLAYER_HALF_H;
    expect(standY - hang.y).toBe(15);
    expect(grid.isSolid(33, 12)).toBe(true);
    for (let tx = 33; tx <= 110; tx += 1) {
      expect(grid.isSolid(tx, 12), `F3 floor ${tx}`).toBe(true);
    }
  });
});

describe('CH.3-01 checkpoints', () => {
  it('spawns at the start checkpoint and lists start, cp1, cp2 and cp3 across the zig-zag tower sections', () => {
    const level = createCh301Level();
    expect(level.checkpoints).toEqual(EXPECTED_CHECKPOINTS);
    expect(level.checkpoints.map((cp) => cp.id)).toEqual(['start', 'cp1', 'cp2', 'cp3']);
    expect(level.spawn).toEqual({ x: level.checkpoints[0]!.x, y: level.checkpoints[0]!.y });
    expect(level.spawn).toEqual({ x: 56, y: 581 });
    expect(CH301_CHECKPOINT_SPECS.map((spec) => spec.id)).toEqual([
      'start',
      'cp1',
      'cp2',
      'cp3',
    ]);
    // Heights climb the tower; the horizontal route zig-zags right-to-left on F2 then right on F3.
    for (let index = 1; index < level.checkpoints.length; index += 1) {
      expect(level.checkpoints[index]!.y).toBeLessThan(level.checkpoints[index - 1]!.y);
    }
    expect(level.checkpoints.map((cp) => cp.y)).toEqual([581, 565, 373, 181]);
    expect(level.checkpoints[2]!.x).toBeGreaterThan(level.checkpoints[1]!.x);
    expect(level.checkpoints[3]!.x).toBeLessThan(level.checkpoints[2]!.x);
    expect(level.checkpoints[3]!.x).toBeGreaterThan(level.checkpoints[1]!.x);
    for (let index = 1; index < level.checkpoints.length; index += 1) {
      const prev = level.checkpoints[index - 1]!;
      const current = level.checkpoints[index]!;
      expect(Math.hypot(current.x - prev.x, current.y - prev.y)).toBeGreaterThanOrEqual(512);
    }
  });

  it('places every checkpoint on solid ground with clear body tiles, feet on the tile top and solid floor below', () => {
    const level = createCh301Level();
    for (const spec of CH301_CHECKPOINT_SPECS) {
      const checkpoint = level.checkpoints.find((candidate) => candidate.id === spec.id);
      expect(checkpoint, spec.id).toBeDefined();
      if (!checkpoint) continue;
      const label = spec.id;
      expect(checkpoint.x).toBe(spec.col * TILE_SIZE + TILE_SIZE / 2);
      expect(checkpoint.y).toBe(spec.groundRow * TILE_SIZE - PLAYER_HALF_H);
      expect(Math.floor(checkpoint.x / TILE_SIZE), `${label} column`).toBe(spec.col);
      expect(tileColumnsForSpan(checkpoint.x, PLAYER_HALF_W), `${label} body cols`).toEqual([
        spec.col,
      ]);
      expect(checkpoint.y + PLAYER_HALF_H, `${label} feet line`).toBe(spec.groundRow * TILE_SIZE);
      for (const ty of [spec.groundRow - 2, spec.groundRow - 1]) {
        expect(level.grid.tileAt(spec.col, ty), `${label} body (${spec.col},${ty})`).toBe(
          TileKind.Empty,
        );
      }
      expect(level.grid.tileAt(spec.col, spec.groundRow), `${label} floor`).toBe(TileKind.Solid);
      for (const tx of [spec.col - 1, spec.col + 1]) {
        expect(level.grid.isSolid(tx, spec.groundRow), `${label} adjacent (${tx})`).toBe(true);
      }
      // Every checkpoint stands on at least a 2-tile-thick deck slab; the lower
      // lobby/F1 blocks continue solid beneath, while the F2/F3 slabs hang over air.
      expect(level.grid.isSolid(spec.col, spec.groundRow + 1), `${label} slab/floor depth 1`).toBe(
        true,
      );
      if (spec.groundRow >= 36) {
        expect(
          level.grid.isSolid(spec.col, spec.groundRow + 2),
          `${label} solid block depth 2`,
        ).toBe(true);
      } else {
        expect(
          level.grid.isSolid(spec.col, spec.groundRow + 2),
          `${label} open air under slab`,
        ).toBe(false);
      }
      for (let ty = spec.groundRow - 6; ty <= spec.groundRow - 1; ty += 1) {
        expect(level.grid.tileAt(spec.col, ty), `${label} headroom (${spec.col},${ty})`).toBe(
          TileKind.Empty,
        );
      }
      for (let ty = 0; ty < ROWS; ty += 1) {
        expect(level.grid.isHazard(spec.col, ty), `${label} hazard-free col row ${ty}`).toBe(
          false,
        );
      }
      assertBodyClear(level, checkpoint.x, checkpoint.y, label);
    }
  });
});

describe('CH.3-01 lore triggers', () => {
  it('exports exactly the two required lore triggers with exact ids, kinds, texts and coordinates', () => {
    const level = createCh301Level();
    expect(level.lore).toEqual(EXPECTED_LORE);
    expect(level.lore).toHaveLength(2);
    expect(CH301_LEVEL_LORE).toEqual(EXPECTED_LORE);
    expect(new Set(EXPECTED_LORE.map((trigger) => trigger.id)).size).toBe(2);
    expect(level.lore!.map((trigger) => trigger.id)).toEqual(['ch3-01-sign', 'ch3-01-log']);
    expect(level.lore!.map((trigger) => trigger.kind)).toEqual(['sign', 'log']);
    expect(level.lore![0]!.text).toBe('회사 본사 — 관계자 외 출입 제한');
    expect(level.lore![1]!.text).toBe('유지보수 로그: 전 층 관리 시스템 정상. 침입자 감지.');
  });

  it('places the lobby sign and mid-route security log on natural walking spots before the goal', () => {
    const level = createCh301Level();
    const { grid } = level;
    for (const trigger of level.lore!) {
      const col = Math.floor(trigger.x / TILE_SIZE);
      expect(trigger.x, `${trigger.id} x center`).toBe(col * TILE_SIZE + TILE_SIZE / 2);
      const groundRow = (trigger.y + PLAYER_HALF_H) / TILE_SIZE;
      expect(Number.isInteger(groundRow), `${trigger.id} standing height`).toBe(true);
      expect(tileColumnsForSpan(trigger.x, PLAYER_HALF_W), `${trigger.id} body cols`).toEqual([
        col,
      ]);
      expect(grid.tileAt(col, groundRow), `${trigger.id} ground`).toBe(TileKind.Solid);
      for (const ty of [groundRow - 2, groundRow - 1]) {
        expect(grid.tileAt(col, ty), `${trigger.id} body (${col},${ty})`).toBe(TileKind.Empty);
      }
      expect(grid.isSolid(col - 1, groundRow), `${trigger.id} left floor`).toBe(true);
      expect(grid.isSolid(col + 1, groundRow), `${trigger.id} right floor`).toBe(true);
      expect(grid.isHazard(col, groundRow)).toBe(false);
      assertBodyClear(level, trigger.x, trigger.y, trigger.id);
    }
    const [sign, log] = level.lore!;
    expect(Math.floor(sign!.x / TILE_SIZE)).toBe(5);
    expect(Math.floor(log!.x / TILE_SIZE)).toBe(75);
    // Lobby sign between start and cp1; log on F2 by cp2 (walked right-to-left), before cp3/goal.
    expect(sign!.x).toBeGreaterThan(level.checkpoints[0]!.x);
    expect(sign!.x).toBeLessThan(level.checkpoints[1]!.x);
    expect(sign!.y).toBe(level.checkpoints[0]!.y);
    expect(log!.y).toBe(level.checkpoints[2]!.y);
    expect(log!.x).toBeLessThan(level.checkpoints[2]!.x);
    expect(log!.x).toBeGreaterThan(level.checkpoints[1]!.x);
    expect(log!.x).toBeGreaterThan(sign!.x);
    expect(log!.x).toBeLessThan(level.goalTile.x);
    // The sign sits within a short walk of spawn, and the log within reach of cp2.
    expect(sign!.x - level.checkpoints[0]!.x).toBeLessThanOrEqual(40);
    expect(level.checkpoints[2]!.x - log!.x).toBeLessThanOrEqual(80);
  });
});

describe('CH.3-01 enemies', () => {
  it('defines eight enemies in order: drone, crawler, turret, drone, crawler, turret, moth, drone', () => {
    const level = createCh301Level();
    expect(CH301_LEVEL_ENEMIES).toEqual(EXPECTED_ENEMIES);
    expect(level.enemies).toEqual(EXPECTED_ENEMIES);
    expect(level.enemies).toHaveLength(8);
    const typeCounts: Record<EnemySpawn['type'], number> = {
      crawler: 0,
      turret: 0,
      moth: 0,
      drone: 0,
    };
    for (const spawn of level.enemies!) typeCounts[spawn.type] += 1;
    expect(typeCounts).toEqual({ crawler: 2, turret: 2, moth: 1, drone: 3 });
    expect(level.enemies!.map((spawn) => spawn.type)).toEqual([
      'drone',
      'crawler',
      'turret',
      'drone',
      'crawler',
      'turret',
      'moth',
      'drone',
    ]);
    // Enemy ids are assigned 1..8 in this spawn order; verify the relevant configs.
    expect(ENEMY_CONFIGS.drone).toMatchObject({ halfW: 7, halfH: 6, maxHp: 3, grapple: 'light' });
    expect(ENEMY_CONFIGS.crawler).toMatchObject({ halfW: 7, halfH: 7, maxHp: 3 });
    expect(ENEMY_CONFIGS.moth).toMatchObject({ halfW: 7, halfH: 6, maxHp: 2 });
    expect(ENEMY_CONFIGS.turret).toMatchObject({ halfW: 8, halfH: 10, maxHp: 4, guarded: true });
  });

  it('keeps every enemy spawn body inside empty, in-bounds tiles', () => {
    const level = createCh301Level();
    for (const spawn of level.enemies!) {
      const cfg = ENEMY_CONFIGS[spawn.type];
      const label = `${spawn.type} (${spawn.x},${spawn.y})`;
      const tiles = bodyTiles(spawn.x, spawn.y, cfg.halfW, cfg.halfH);
      expect(tiles.length, `${label} body tile count`).toBeGreaterThan(0);
      for (const { tx, ty } of tiles) {
        expect(level.grid.inBounds(tx, ty), `${label} tile (${tx},${ty}) in bounds`).toBe(true);
        expect(level.grid.tileAt(tx, ty), `${label} body tile (${tx},${ty})`).toBe(TileKind.Empty);
        expect(level.grid.isSolid(tx, ty), `${label} body solid (${tx},${ty})`).toBe(false);
      }
    }
  });

  it('keeps every enemy clear of the spawn checkpoint and all checkpoint trigger zones', () => {
    const level = createCh301Level();
    for (const spawn of level.enemies!) {
      for (const checkpoint of level.checkpoints) {
        const distance = Math.hypot(spawn.x - checkpoint.x, spawn.y - checkpoint.y);
        expect(distance, `${spawn.type} (${spawn.x},${spawn.y}) vs ${checkpoint.id}`).toBeGreaterThanOrEqual(
          48,
        );
      }
    }
    // The first lobby drone cannot aggro the player standing at the start checkpoint.
    const start = level.checkpoints[0]!;
    const firstDrone = level.enemies![0]!;
    const minHoverDist = Math.min(
      ...[-10, 10].flatMap((hx) =>
        [-6, 6].map((hy) =>
          Math.hypot(firstDrone.homeX! + hx - start.x, firstDrone.homeY! + hy - start.y),
        ),
      ),
    );
    expect(minHoverDist).toBeGreaterThan(ENEMY_CONFIGS.drone.aggroRange);
    // Crawlers cannot aggro from patrol bounds while the player stands on the nearby checkpoint.
    const crawlers = level.enemies!.filter((spawn) => spawn.type === 'crawler');
    expect(Math.abs(crawlers[0]!.patrolMinX! - level.checkpoints[1]!.x)).toBeGreaterThan(112);
    expect(Math.abs(crawlers[1]!.patrolMinX! - level.checkpoints[2]!.x)).toBeGreaterThan(112);
    // Neither turret can reach a checkpoint (or the mid-route log) with its 210x80 firing box.
    const turrets = level.enemies!.filter((spawn) => spawn.type === 'turret');
    for (const turret of turrets) {
      for (const checkpoint of level.checkpoints) {
        const inBox =
          Math.abs(checkpoint.x - turret.x) <= 210 && Math.abs(checkpoint.y - turret.y) <= 80;
        expect(inBox, `turret (${turret.x},${turret.y}) vs ${checkpoint.id}`).toBe(false);
      }
    }
    const log = level.lore![1]!;
    for (const turret of turrets) {
      expect(Math.abs(log.x - turret.x) > 210 || Math.abs(log.y - turret.y) > 80).toBe(true);
    }
  });

  it('places every drone and moth home (plus its idle hover envelope) in empty, in-bounds air', () => {
    const level = createCh301Level();
    const flyers = level.enemies!.filter(
      (spawn) => spawn.type === 'drone' || spawn.type === 'moth',
    );
    expect(flyers).toHaveLength(4);
    for (const spawn of flyers) {
      const cfg = ENEMY_CONFIGS[spawn.type];
      expect(spawn.homeX, `${spawn.type} homeX`).toBe(spawn.x);
      expect(spawn.homeY, `${spawn.type} homeY`).toBe(spawn.y);
      const ampX = spawn.type === 'drone' ? 10 : 8;
      const ampY = 6;
      const homeX = spawn.homeX!;
      const homeY = spawn.homeY!;
      const label = `${spawn.type} home (${homeX},${homeY})`;
      expect(homeX - ampX - cfg.halfW, `${label} left bound`).toBeGreaterThanOrEqual(0);
      expect(homeX + ampX + cfg.halfW, `${label} right bound`).toBeLessThanOrEqual(level.widthPx);
      expect(homeY - ampY - cfg.halfH, `${label} top bound`).toBeGreaterThanOrEqual(0);
      expect(homeY + ampY + cfg.halfH, `${label} bottom bound`).toBeLessThanOrEqual(level.heightPx);
      const minTx = Math.floor((homeX - ampX - cfg.halfW) / TILE_SIZE);
      const maxTx = Math.floor((homeX + ampX + cfg.halfW - 1e-6) / TILE_SIZE);
      const minTy = Math.floor((homeY - ampY - cfg.halfH) / TILE_SIZE);
      const maxTy = Math.floor((homeY + ampY + cfg.halfH - 1e-6) / TILE_SIZE);
      for (let ty = minTy; ty <= maxTy; ty += 1) {
        for (let tx = minTx; tx <= maxTx; tx += 1) {
          expect(level.grid.tileAt(tx, ty), `${label} hover envelope (${tx},${ty})`).toBe(
            TileKind.Empty,
          );
        }
      }
    }
    // Drones hover inside the tall atrium shafts above the decks they guard; the moth
    // hovers in the open left shaft gap outside the F2 slab edge (col 44).
    const drones = flyers.filter((spawn) => spawn.type === 'drone');
    expect(drones.map((spawn) => [spawn.homeX, spawn.homeY])).toEqual([
      [264, 510],
      [1064, 292],
      [1352, 100],
    ]);
    const moth = flyers.find((spawn) => spawn.type === 'moth')!;
    expect(moth).toEqual({ type: 'moth', x: 632, y: 366, homeX: 632, homeY: 366 });
    const mothCol = Math.floor(moth.x / TILE_SIZE);
    expect(mothCol).toBe(39);
    expect(moth.x).toBeLessThan(44 * TILE_SIZE); // left of the F2 slab edge x=704
    // Open atrium air all the way from just below the moth down to the F1 deck below.
    for (let ty = 24; ty <= 35; ty += 1) {
      expect(level.grid.tileAt(mothCol, ty), `moth shaft air (${mothCol},${ty})`).toBe(
        TileKind.Empty,
      );
    }
    expect(level.grid.isSolid(mothCol, 36)).toBe(true);
  });

  it('places each crawler with feet on solid floor and patrol bounds over continuous ground', () => {
    const level = createCh301Level();
    const crawlers = level.enemies!.filter((spawn) => spawn.type === 'crawler');
    expect(crawlers).toHaveLength(2);
    const expectedGroundRows = [36, 24];
    for (let index = 0; index < crawlers.length; index += 1) {
      const spawn = crawlers[index]!;
      const { halfW, halfH } = ENEMY_CONFIGS.crawler;
      const label = `crawler (${spawn.x},${spawn.y})`;
      const feetY = spawn.y + halfH;
      expect(feetY % TILE_SIZE, `${label} feet on tile top`).toBe(0);
      const groundRow = feetY / TILE_SIZE;
      expect(groundRow, `${label} ground row`).toBe(expectedGroundRows[index]);
      expect(spawn.y, `${label} center y`).toBe(groundRow * TILE_SIZE - halfH);
      for (const tx of tileColumnsForSpan(spawn.x, halfW)) {
        expect(level.grid.tileAt(tx, groundRow), `${label} floor (${tx})`).toBe(TileKind.Solid);
      }
      const minX = spawn.patrolMinX!;
      const maxX = spawn.patrolMaxX!;
      expect(minX).toBeTypeOf('number');
      expect(maxX).toBeTypeOf('number');
      expect(minX).toBeLessThanOrEqual(spawn.x);
      expect(maxX).toBeGreaterThanOrEqual(spawn.x);
      expect(minX - halfW).toBeGreaterThanOrEqual(0);
      expect(maxX + halfW).toBeLessThanOrEqual(level.widthPx);
      const firstCol = Math.floor((minX - halfW) / TILE_SIZE);
      const lastCol = Math.floor((maxX + halfW - 1e-6) / TILE_SIZE);
      for (let tx = firstCol; tx <= lastCol; tx += 1) {
        expect(level.grid.isSolid(tx, groundRow), `${label} patrol floor (${tx},${groundRow})`).toBe(
          true,
        );
        for (const ty of [groundRow - 2, groundRow - 1]) {
          expect(level.grid.tileAt(tx, ty), `${label} patrol headroom (${tx},${ty})`).toBe(
            TileKind.Empty,
          );
        }
      }
      for (const boundX of [minX, maxX]) {
        for (const tx of tileColumnsForSpan(boundX, halfW)) {
          expect(level.grid.isSolid(tx, groundRow), `${label} patrol bound ${boundX} floor`).toBe(
            true,
          );
        }
      }
    }
  });

  it('places both turrets on raised ledges with headroom and clear bait sight lines', () => {
    const level = createCh301Level();
    const { grid } = level;
    const turrets = level.enemies!.filter((spawn) => spawn.type === 'turret');
    expect(turrets).toEqual([
      { type: 'turret', x: 1000, y: 534 },
      { type: 'turret', x: 840, y: 342 },
    ]);
    const { halfW, halfH } = ENEMY_CONFIGS.turret;
    // F1 turret: ledge cols 62-65, rows 34-35, top row 34 (top y=544) -> center y=534.
    const f1 = turrets[0]!;
    expect(f1.y + halfH).toBe(34 * TILE_SIZE);
    expect(f1.x).toBe(62 * TILE_SIZE + TILE_SIZE / 2);
    for (let tx = 62; tx <= 65; tx += 1) {
      for (const ty of [34, 35]) {
        expect(grid.isSolid(tx, ty), `F1 turret ledge (${tx},${ty})`).toBe(true);
      }
    }
    expect(tileColumnsForSpan(f1.x, halfW)).toEqual([62]);
    for (const ty of [32, 33]) {
      expect(grid.tileAt(62, ty), `F1 turret clearance (62,${ty})`).toBe(TileKind.Empty);
    }
    const f1Muzzle = { x: f1.x, y: f1.y - 2 };
    const f1Bait = { x: 940, y: 36 * TILE_SIZE - PLAYER_HALF_H };
    expect(Math.abs(f1Bait.x - f1.x)).toBeLessThanOrEqual(210);
    expect(Math.abs(f1Bait.y - f1.y)).toBeLessThanOrEqual(80);
    expect(hasClearLine(grid, f1Muzzle, f1Bait), 'F1 turret sees the bait/jump spot').toBe(true);
    // F2 turret: ledge cols 49-52, rows 22-23, top row 22 (top y=352) -> center y=342.
    const f2 = turrets[1]!;
    expect(f2.y + halfH).toBe(22 * TILE_SIZE);
    expect(f2.x).toBe(52 * TILE_SIZE + TILE_SIZE / 2);
    for (let tx = 49; tx <= 52; tx += 1) {
      for (const ty of [22, 23]) {
        expect(grid.isSolid(tx, ty), `F2 turret ledge (${tx},${ty})`).toBe(true);
      }
    }
    expect(tileColumnsForSpan(f2.x, halfW)).toEqual([52]);
    for (const ty of [20, 21]) {
      expect(grid.tileAt(52, ty), `F2 turret clearance (52,${ty})`).toBe(TileKind.Empty);
    }
    const f2Muzzle = { x: f2.x, y: f2.y - 2 };
    const f2Bait = { x: 900, y: 24 * TILE_SIZE - PLAYER_HALF_H };
    expect(Math.abs(f2Bait.x - f2.x)).toBeLessThanOrEqual(210);
    expect(Math.abs(f2Bait.y - f2.y)).toBeLessThanOrEqual(80);
    expect(hasClearLine(grid, f2Muzzle, f2Bait), 'F2 turret sees the bait/jump spot').toBe(true);
    expect(f2Bait.y).toBe(level.checkpoints[2]!.y);
  });
});

describe('CH.3-01 hazards, goal and no-softlock reachability', () => {
  it('places every hazard on bottom row 41 in the two bounded pit clusters with solid floor on both sides', () => {
    const { grid } = createCh301Level();
    expect(CH301_HAZARD_CLUSTERS).toEqual([
      [21, 32],
      [87, 110],
    ]);
    expect(EXPECTED_HAZARD_COLS).toHaveLength(36);
    expect(new Set(EXPECTED_HAZARD_COLS).size).toBe(36);
    const hazards: { tx: number; ty: number }[] = [];
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (grid.isHazard(tx, ty)) hazards.push({ tx, ty });
      }
    }
    expect(hazards.map(({ tx }) => tx)).toEqual(EXPECTED_HAZARD_COLS);
    for (const { tx, ty } of hazards) {
      expect(ty, `hazard (${tx},${ty}) row`).toBe(41);
      expect(grid.isSolid(tx, ty), `hazard (${tx},${ty}) not solid`).toBe(false);
      expect(grid.tileAt(tx, ty)).toBe(TileKind.Hazard);
    }
    for (const [from, to] of CH301_HAZARD_CLUSTERS) {
      expect(grid.isSolid(from - 1, 41), `pit left wall col ${from - 1}`).toBe(true);
      expect(grid.isSolid(to + 1, 41), `pit right wall col ${to + 1}`).toBe(true);
      for (let tx = from; tx <= to; tx += 1) {
        expect(grid.tileAt(tx, 41), `hazard (${tx},41)`).toBe(TileKind.Hazard);
      }
    }
    // Checkpoint columns never contain hazards.
    for (const col of [3, 35, 79, 37]) {
      for (let ty = 0; ty < ROWS; ty += 1) {
        expect(grid.isHazard(col, ty), `checkpoint col ${col} row ${ty}`).toBe(false);
      }
    }
    // Goal column is hazard-free above the bottom row; only the under-deck pit hazard sits below.
    for (let ty = 0; ty <= 40; ty += 1) {
      expect(grid.isHazard(CH301_GOAL_TILE.tx, ty), `goal col row ${ty}`).toBe(false);
    }
    expect(grid.isHazard(CH301_GOAL_TILE.tx, 41)).toBe(true);
  });

  it('keeps the gap A airspace above its pit open except for the canopy slab and climb-2 anchors', () => {
    const { grid } = createCh301Level();
    const anchorTiles = new Set(grid.anchors.map((anchor) => `${anchor.tx},${anchor.ty}`));
    for (let tx = 21; tx <= 32; tx += 1) {
      for (let ty = 1; ty <= 40; ty += 1) {
        const isSlab =
          tx >= CH301_CANOPY_SLAB.minCol &&
          tx <= CH301_CANOPY_SLAB.maxCol &&
          ty >= CH301_CANOPY_SLAB.minRow &&
          ty <= CH301_CANOPY_SLAB.maxRow;
        const expected = anchorTiles.has(`${tx},${ty}`)
          ? TileKind.Anchor
          : isSlab
            ? TileKind.Solid
            : TileKind.Empty;
        expect(grid.tileAt(tx, ty), `gap A air (${tx},${ty})`).toBe(expected);
      }
    }
  });

  it('places a single goal tile G at (105,11) on the upper transfer / elevator deck F3', () => {
    const level = createCh301Level();
    const { grid } = level;
    expect(CH301_GOAL_TILE).toEqual({ tx: 105, ty: 11 });
    expect(level.goalTile).toEqual({ tx: 105, ty: 11, x: 1688, y: 184 });
    expect(level.goalTile.x).toBe(level.goalTile.tx * TILE_SIZE + TILE_SIZE / 2);
    expect(level.goalTile.y).toBe(level.goalTile.ty * TILE_SIZE + TILE_SIZE / 2);
    expect(grid.tileAt(105, 11)).toBe(TileKind.Goal);
    expect(grid.isSolid(105, 11)).toBe(false);
    let goalCount = 0;
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (grid.tileAt(tx, ty) === TileKind.Goal) {
          goalCount += 1;
          expect({ tx, ty }).toEqual({ tx: 105, ty: 11 });
        }
      }
    }
    expect(goalCount).toBe(1);
    // Goal sits above F3's solid floor row 12 near the right wall, past cp3 and drone 8.
    expect(grid.isSolid(105, 12)).toBe(true);
    expect(grid.isSolid(105, 11)).toBe(false);
    expect(level.checkpoints[3]!.x).toBeLessThan(level.goalTile.x);
    const lastDrone = level.enemies![7]!;
    expect(lastDrone.type).toBe('drone');
    expect(lastDrone.x).toBeLessThan(level.goalTile.x);
    expect(level.goalTile.x).toBeLessThan(COLS * TILE_SIZE - 64);
    // A player standing at the goal center overlaps the goal tile and stays clear of solids/hazards.
    const standX = level.goalTile.x;
    const standY = 12 * TILE_SIZE - PLAYER_HALF_H;
    expect(standY).toBe(181);
    for (const { tx, ty } of bodyTiles(standX, standY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.tileAt(tx, ty), `goal stand (${tx},${ty})`).not.toBe(TileKind.Hazard);
      if (ty === 11 && tx === 105) {
        expect(grid.tileAt(tx, ty)).toBe(TileKind.Goal);
      } else {
        expect(grid.isSolid(tx, ty), `goal stand solid (${tx},${ty})`).toBe(false);
      }
    }
  });

  it('requires the broken-canopy surface hook over gap A: too wide for jump + air dash and no anchor in range at launch', () => {
    const { grid } = createCh301Level();
    // Gap A spans cols 21-32 (x 336..528); lobby floor ends at col 20, F1 begins at col 33.
    const launchX = 20 * TILE_SIZE + TILE_SIZE - PLAYER_HALF_W; // 331
    const landingX = 33 * TILE_SIZE + PLAYER_HALF_W; // 533
    expect(launchX).toBe(331);
    expect(landingX).toBe(533);
    const requiredTravel = landingX - launchX; // 202
    expect(requiredTravel).toBe(202);
    // F1 is one tile higher than the lobby (row 37 -> row 36).
    const rise = TILE_SIZE;
    const apexHeight = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY);
    const riseTime = JUMP_SPEED / GRAVITY;
    const fallTime = Math.sqrt((2 * (apexHeight - rise)) / GRAVITY);
    const dashDistance = DASH_SPEED * DASH_DURATION;
    const maxJumpDashTravel =
      dashDistance + DASH_END_SPEED * (riseTime + fallTime) + dashDistance;
    expect(maxJumpDashTravel).toBeLessThan(requiredTravel - 20);
    // No anchor is in anchor range of the lobby launch edge.
    const launchStand = { x: launchX, y: 37 * TILE_SIZE - PLAYER_HALF_H };
    for (const anchor of grid.anchors) {
      expect(
        Math.hypot(anchor.x - launchStand.x, anchor.y - launchStand.y),
        `anchor (${anchor.tx},${anchor.ty}) vs gap A launch stand`,
      ).toBeGreaterThan(HOOK_ANCHOR_RANGE);
    }
    // Standing at the edge aiming up finds nothing; during the jump the same aim resolves
    // a SURFACE target on the underside of the broken glass canopy slab.
    expect(queryGrapple(grid, launchStand, { x: 488, y: 448 })).toBeNull();
    const apex = { x: 350, y: 545 };
    const surfaceTarget = queryGrapple(grid, apex, { x: 488, y: 448 });
    expect(surfaceTarget).not.toBeNull();
    if (surfaceTarget) {
      expect(surfaceTarget.kind).toBe('surface');
      expect(surfaceTarget.tx).toBeGreaterThanOrEqual(CH301_CANOPY_SLAB.minCol);
      expect(surfaceTarget.tx).toBeLessThanOrEqual(CH301_CANOPY_SLAB.maxCol);
      expect(surfaceTarget.ty).toBeGreaterThanOrEqual(CH301_CANOPY_SLAB.minRow);
      expect(surfaceTarget.ty).toBeLessThanOrEqual(CH301_CANOPY_SLAB.maxRow);
      expect(surfaceTarget.ny).toBe(1);
      expect(surfaceTarget.y).toBe(CH301_CANOPY_SLAB.maxRow * TILE_SIZE + TILE_SIZE + HOOK_SURFACE_OFFSET);
      expect(surfaceTarget.distance).toBeLessThanOrEqual(HOOK_SURFACE_RANGE);
      expect(grid.isAnchor(surfaceTarget.tx, surfaceTarget.ty)).toBe(false);
      expect(grid.isSolid(surfaceTarget.tx, surfaceTarget.ty)).toBe(true);
    }
    // The canopy underside is a valid hook surface: hanging at min rope is clear above the pit.
    const attachY = CH301_CANOPY_SLAB.maxRow * TILE_SIZE + TILE_SIZE + HOOK_SURFACE_OFFSET;
    const hangY = attachY + ROPE_MIN_LENGTH;
    const hangX = 27 * TILE_SIZE + TILE_SIZE / 2;
    for (const { tx, ty } of bodyTiles(hangX, hangY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.isSolid(tx, ty), `canopy hang clearance (${tx},${ty})`).toBe(false);
    }
    // A swing release from the canopy can reach F1: F1's whole top strip is solid and open above.
    for (let tx = 33; tx <= 86; tx += 1) {
      expect(grid.isSolid(tx, 36), `F1 floor ${tx}`).toBe(true);
    }
    for (let tx = 33; tx <= 59; tx += 1) {
      for (const ty of [34, 35]) {
        expect(grid.tileAt(tx, ty), `F1 walk headroom (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
  });
});
