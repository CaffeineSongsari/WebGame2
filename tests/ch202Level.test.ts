import { describe, expect, it } from 'vitest';
import {
  ENEMY_CONFIGS,
  createEnemyEntities,
} from '../src/gameplay/combat/enemies';
import { TileGrid, TileKind } from '../src/gameplay/collision/TileGrid';
import {
  COYOTE_TIME,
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
  RUN_SPEED,
  TILE_SIZE,
} from '../src/gameplay/constants';
import {
  findGrappleTarget,
  type GrappleTarget,
} from '../src/gameplay/grapple/targeting';
import {
  CH202_BREAKABLES,
  CH202_CHECKPOINT_SPECS,
  CH202_COLS,
  CH202_GOAL_TILE,
  CH202_LEVEL_ANCHORS,
  CH202_LEVEL_ENEMIES,
  CH202_LEVEL_ROWS,
  CH202_LORE_TRIGGERS,
  CH202_ROUTE_ANCHORS,
  CH202_ROWS,
  createCh202Level,
} from '../src/gameplay/level/ch202Level';
import type { EnemySpawn, LevelCheckpoint } from '../src/gameplay/level/types';

const COLS = 104;
const ROWS = 46;
const WIDTH_PX = COLS * TILE_SIZE;
const HEIGHT_PX = ROWS * TILE_SIZE;

const CHAR_KIND: Readonly<Record<string, TileKind>> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
};

const EXPECTED_ANCHORS: readonly { tx: number; ty: number }[] = [
  { tx: 88, ty: 2 },
  { tx: 80, ty: 8 },
  { tx: 83, ty: 12 },
  { tx: 92, ty: 14 },
  { tx: 88, ty: 16 },
  { tx: 89, ty: 20 },
  { tx: 65, ty: 24 },
  { tx: 87, ty: 25 },
  { tx: 61, ty: 30 },
  { tx: 59, ty: 35 },
];

const EXPECTED_ENEMIES: readonly EnemySpawn[] = [
  { type: 'crawler', x: 648, y: 617, patrolMinX: 636, patrolMaxX: 708 },
  { type: 'turret', x: 800, y: 582 },
  { type: 'drone', x: 1144, y: 336, homeX: 1144, homeY: 336 },
  { type: 'crawler', x: 1226, y: 441, patrolMinX: 1200, patrolMaxX: 1252 },
  { type: 'turret', x: 1296, y: 406 },
  { type: 'moth', x: 1432, y: 440, homeX: 1432, homeY: 440 },
  { type: 'drone', x: 1608, y: 208, homeX: 1608, homeY: 208 },
  { type: 'drone', x: 1530, y: 40, homeX: 1530, homeY: 40 },
];

const EXPECTED_CHECKPOINTS: readonly LevelCheckpoint[] = [
  { id: 'start', x: 72, y: 645 },
  { id: 'cp1', x: 456, y: 613 },
  { id: 'cp2', x: 1064, y: 437 },
  { id: 'cp3', x: 1528, y: 293 },
  { id: 'cp4', x: 1432, y: 101 },
];

const EXPECTED_LORE = [
  {
    id: 'ch2-02-log',
    kind: 'log',
    x: 520,
    y: 613,
    text: '작업 로그 — 관리 범위 외 생명 반응 감지. 공사 중단.',
  },
  {
    id: 'ch2-02-sign',
    kind: 'sign',
    x: 1480,
    y: 101,
    text: '상층부 — 관리자 외 접근 금지',
  },
] as const;

/** Hazard clusters on the bottom row: [fromCol, toCol] inclusive. */
const HAZARD_CLUSTERS: readonly (readonly [number, number])[] = [
  [15, 24],
  [56, 64],
  [85, 102],
];

function rangeInclusive(from: number, to: number): number[] {
  const values: number[] = [];
  for (let value = from; value <= to; value += 1) values.push(value);
  return values;
}

function tileColumnsForSpan(x: number, halfW: number): number[] {
  const minTx = Math.floor((x - halfW) / TILE_SIZE);
  const maxTx = Math.floor((x + halfW - 1e-6) / TILE_SIZE);
  return rangeInclusive(minTx, maxTx);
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

function hangSidePoint(
  anchor: { x: number; y: number },
  degrees: number,
): { x: number; y: number } {
  const radians = (degrees * Math.PI) / 180;
  return {
    x: anchor.x + ROPE_MIN_LENGTH * Math.cos(radians),
    y: anchor.y + ROPE_MIN_LENGTH * Math.sin(radians),
  };
}

function anchorAt(grid: TileGrid, tx: number, ty: number) {
  const found = grid.anchors.find((anchor) => anchor.tx === tx && anchor.ty === ty);
  if (!found) throw new Error(`missing anchor (${tx},${ty})`);
  return found;
}

function expectTurnTarget(
  grid: TileGrid,
  origin: { x: number; y: number },
  target: { tx: number; ty: number; x: number; y: number },
  label: string,
  maxDistance = HOOK_ANCHOR_RANGE,
): void {
  const result = queryGrapple(grid, origin, target);
  expect(result, label).not.toBeNull();
  if (!result) return;
  expect(result.kind, label).toBe('anchor');
  expect(result.tx, label).toBe(target.tx);
  expect(result.ty, label).toBe(target.ty);
  expect(result.x, label).toBe(target.x);
  expect(result.y, label).toBe(target.y);
  expect(result.distance, label).toBeLessThanOrEqual(maxDistance);
}

describe('CH.2-02 level data and ASCII grid', () => {
  it('is a 104x46 (1664x736 px) stage with the exact metadata and fresh instances', () => {
    const level = createCh202Level();
    expect(level.id).toBe('ch2-02');
    expect(level.name).toBe('CH.2-02 철골 상승');
    expect(level.grid).toBeInstanceOf(TileGrid);
    expect(level.grid.cols).toBe(COLS);
    expect(level.grid.rows).toBe(ROWS);
    expect(level.grid.tileSize).toBe(TILE_SIZE);
    expect(level.grid.widthPx).toBe(WIDTH_PX);
    expect(level.grid.heightPx).toBe(HEIGHT_PX);
    expect(level.widthPx).toBe(WIDTH_PX);
    expect(level.heightPx).toBe(HEIGHT_PX);
    expect(level.hookPickup).toBeUndefined();
    expect(level.boss).toBeUndefined();

    const again = createCh202Level();
    expect(again).not.toBe(level);
    expect(again.grid).not.toBe(level.grid);
    expect(again.spawn).not.toBe(level.spawn);
    expect(again.checkpoints).not.toBe(level.checkpoints);
    expect(again.checkpoints[0]).not.toBe(level.checkpoints[0]);
    expect(again.goalTile).not.toBe(level.goalTile);
    expect(again.enemies).not.toBe(level.enemies);
    expect(again.enemies?.[0]).not.toBe(level.enemies?.[0]);
    expect(again.lore).not.toBe(level.lore);
    expect(again.lore?.[0]).not.toBe(level.lore?.[0]);
    expect(again.spawn).toEqual(level.spawn);
    expect(again.checkpoints).toEqual(level.checkpoints);
    expect(again.goalTile).toEqual(level.goalTile);
    expect(again.enemies).toEqual(level.enemies);
    expect(again.lore).toEqual(level.lore);
  });

  it('parses 46 ASCII rows of 104 chars using only valid tile characters', () => {
    expect(CH202_LEVEL_ROWS).toHaveLength(ROWS);
    for (let index = 0; index < CH202_LEVEL_ROWS.length; index += 1) {
      const row = CH202_LEVEL_ROWS[index]!;
      expect(row.length, `row ${index} length`).toBe(COLS);
      for (const char of row) {
        expect(CHAR_KIND[char], `allowed char '${char}' in row ${index}`).toBeDefined();
      }
    }
    expect(Object.keys(CHAR_KIND).sort()).toEqual(['#', '.', 'A', 'G', '^'].sort());
    expect(CH202_COLS).toBe(COLS);
    expect(CH202_ROWS).toBe(ROWS);
    expect(Object.isFrozen(CH202_LEVEL_ROWS)).toBe(true);

    const level = createCh202Level();
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const char = CH202_LEVEL_ROWS[ty]![tx]!;
        const expected = CHAR_KIND[char]!;
        expect(level.grid.tileAt(tx, ty), `tile (${tx},${ty}) '${char}'`).toBe(expected);
      }
    }
  });

  it('contains the exact tile counts and no breakable tiles', () => {
    const charCounts: Record<string, number> = {};
    for (const row of CH202_LEVEL_ROWS) {
      for (const char of row) charCounts[char] = (charCounts[char] ?? 0) + 1;
    }
    expect(charCounts).toEqual({ '#': 869, '.': 3867, A: 10, G: 1, '^': 37 });
    expect(charCounts['.']! + charCounts['#']! + charCounts.A! + charCounts.G! + charCounts['^']!).toBe(
      COLS * ROWS,
    );
    expect(COLS * ROWS).toBe(4784);

    const level = createCh202Level();
    const kindCounts = new Map<TileKind, number>();
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const kind = level.grid.tileAt(tx, ty);
        kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
      }
    }
    expect(kindCounts.get(TileKind.Empty)).toBe(3867);
    expect(kindCounts.get(TileKind.Solid)).toBe(869);
    expect(kindCounts.get(TileKind.Anchor)).toBe(10);
    expect(kindCounts.get(TileKind.Hazard)).toBe(37);
    expect(kindCounts.get(TileKind.Goal)).toBe(1);
    expect(kindCounts.get(TileKind.Breakable) ?? 0).toBe(0);
    expect(CH202_BREAKABLES).toEqual([]);
  });

  it('closes both side walls full height and bounds the whole bottom row with solid or hazard', () => {
    const { grid } = createCh202Level();
    for (let ty = 0; ty < ROWS; ty += 1) {
      expect(grid.tileAt(0, ty), `left wall row ${ty}`).toBe(TileKind.Solid);
      expect(grid.tileAt(COLS - 1, ty), `right wall row ${ty}`).toBe(TileKind.Solid);
    }
    const hazardCols = new Set(HAZARD_CLUSTERS.flatMap(([a, b]) => rangeInclusive(a, b)));
    for (let tx = 0; tx < COLS; tx += 1) {
      if (hazardCols.has(tx)) {
        expect(grid.tileAt(tx, ROWS - 1), `bottom hazard (${tx})`).toBe(TileKind.Hazard);
        expect(grid.isSolid(tx, ROWS - 1)).toBe(false);
      } else {
        expect(grid.tileAt(tx, ROWS - 1), `bottom floor (${tx})`).toBe(TileKind.Solid);
      }
    }
  });
});

describe('CH.2-02 anchors and vertical route feasibility', () => {
  const level = createCh202Level();
  const { grid } = level;

  it('lists exactly ten anchors in row-major order and exposes all route anchors', () => {
    expect(CH202_LEVEL_ANCHORS).toEqual(EXPECTED_ANCHORS);
    expect(grid.anchors).toHaveLength(10);
    expect(grid.anchors.map(({ tx, ty }) => ({ tx, ty }))).toEqual(EXPECTED_ANCHORS);
    for (let index = 1; index < grid.anchors.length; index += 1) {
      const prev = grid.anchors[index - 1]!;
      const current = grid.anchors[index]!;
      expect(prev.ty < current.ty || (prev.ty === current.ty && prev.tx < current.tx)).toBe(
        true,
      );
    }
    for (const anchor of grid.anchors) {
      expect(anchor.x).toBe(anchor.tx * TILE_SIZE + TILE_SIZE / 2);
      expect(anchor.y).toBe(anchor.ty * TILE_SIZE + TILE_SIZE / 2);
      expect(grid.tileAt(anchor.tx, anchor.ty)).toBe(TileKind.Anchor);
      expect(grid.isAnchor(anchor.tx, anchor.ty)).toBe(true);
      expect(grid.isSolid(anchor.tx, anchor.ty)).toBe(true);
    }

    expect(Object.keys(CH202_ROUTE_ANCHORS)).toHaveLength(10);
    for (const routeAnchor of Object.values(CH202_ROUTE_ANCHORS)) {
      const anchor = anchorAt(grid, routeAnchor.tx, routeAnchor.ty);
      expect(routeAnchor.x).toBe(anchor.x);
      expect(routeAnchor.y).toBe(anchor.y);
    }
  });

  it('opens gap G0 with a solid steel slab at row 31 and hazard pit below', () => {
    const yardTopY = 39 * TILE_SIZE;
    const yardStandY = yardTopY - PLAYER_HALF_H;
    expect(yardStandY).toBe(613);

    // Start deck ends at col 14; gap G0 is cols 15-24; yard starts at col 25.
    expect(grid.tileAt(14, 41)).toBe(TileKind.Solid);
    expect(grid.tileAt(15, 41)).toBe(TileKind.Empty);
    expect(grid.tileAt(25, 39)).toBe(TileKind.Solid);
    for (let tx = 15; tx <= 24; tx += 1) {
      for (let ty = 32; ty <= 44; ty += 1) {
        expect(grid.tileAt(tx, ty), `gap G0 air (${tx},${ty})`).toBe(TileKind.Empty);
      }
      expect(grid.tileAt(tx, 45), `gap G0 hazard (${tx})`).toBe(TileKind.Hazard);
    }
    // Broken slab row 31, cols 18-24 (solid, non-anchor) right-aligned with the yard edge.
    for (let tx = 18; tx <= 24; tx += 1) {
      expect(grid.tileAt(tx, 31), `slab (${tx},31)`).toBe(TileKind.Solid);
      expect(grid.isAnchor(tx, 31)).toBe(false);
      expect(grid.tileAt(tx, 30), `slab top air (${tx},30)`).toBe(TileKind.Empty);
      expect(grid.tileAt(tx, 32), `slab underside air (${tx},32)`).toBe(TileKind.Empty);
    }
    for (let tx = 15; tx <= 17; tx += 1) {
      expect(grid.tileAt(tx, 31), `slab left gap (${tx},31)`).toBe(TileKind.Empty);
    }
  });

  it('requires the slab surface hook: jump + air-dash cannot cross gap G0 and no anchor is in range', () => {
    const launchX = 15 * TILE_SIZE - PLAYER_HALF_W; // 240 - 5 = 235
    const launchY = 41 * TILE_SIZE - PLAYER_HALF_H; // 645
    const landingX = 25 * TILE_SIZE + PLAYER_HALF_W; // 400 + 5 = 405
    const requiredTravel = landingX - launchX;
    expect(launchX).toBe(235);
    expect(landingX).toBe(405);
    expect(requiredTravel).toBe(170);

    const apexHeight = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY);
    const rise = 2 * TILE_SIZE; // yard floor row 39 is 2 tiles above start deck row 41
    expect(apexHeight).toBeGreaterThan(rise);
    const riseTime = JUMP_SPEED / GRAVITY;
    const fallTime = Math.sqrt((2 * (apexHeight - rise)) / GRAVITY);
    const dashDistance = DASH_SPEED * DASH_DURATION;
    const maxJumpDashTravel =
      dashDistance + DASH_END_SPEED * (riseTime + fallTime) + dashDistance;
    expect(maxJumpDashTravel).toBeLessThan(150);
    expect(maxJumpDashTravel).toBeLessThan(requiredTravel - 20);
    expect((COYOTE_TIME + riseTime * 2) * RUN_SPEED).toBeLessThan(requiredTravel);

    // Jump apex from the standing edge: (235 + 34, 645 - 41) = (269, 604).
    const apex = { x: launchX + 34, y: launchY - 41 };
    expect(apex).toEqual({ x: 269, y: 604 });
    for (const anchor of grid.anchors) {
      expect(anchor.tx).toBeGreaterThan(24);
      expect(Math.hypot(anchor.x - apex.x, anchor.y - apex.y)).toBeGreaterThan(
        HOOK_ANCHOR_RANGE,
      );
    }
    // No anchor exists anywhere in the lower-left start gap columns.
    for (let tx = 1; tx <= 25; tx += 1) {
      for (let ty = 0; ty < ROWS; ty += 1) {
        expect(grid.isAnchor(tx, ty), `no anchor in cols 1..25 (${tx},${ty})`).toBe(false);
      }
    }
  });

  it('hooks the slab underside as a free surface target from the jump, not from standing', () => {
    const stand = { x: 235, y: 645 };
    const apex = { x: 269, y: 604 };
    const aim = { x: 392, y: 504 };
    expect(queryGrapple(grid, stand, aim)).toBeNull();

    const target = queryGrapple(grid, apex, aim);
    expect(target).not.toBeNull();
    if (!target) return;
    expect(target.kind).toBe('surface');
    expect(target.ty).toBe(31);
    expect(target.tx).toBeGreaterThanOrEqual(18);
    expect(target.tx).toBeLessThanOrEqual(24);
    expect(target.ny).toBe(1);
    expect(target.y).toBe(31 * TILE_SIZE + TILE_SIZE + HOOK_SURFACE_OFFSET);
    expect(target.y).toBe(514);
    expect(target.distance).toBeLessThanOrEqual(HOOK_SURFACE_RANGE);
    expect(grid.isAnchor(target.tx, target.ty)).toBe(false);
    expect(grid.isSolid(target.tx, target.ty)).toBe(true);

    // Min-rope hang stays under the slab and above the yard floor; the slab's
    // right edge meets the yard's left edge so the swing lands on solid ground.
    const hangY = target.y + ROPE_MIN_LENGTH;
    expect(hangY).toBe(544);
    expect(hangY + PLAYER_HALF_H).toBeLessThan(39 * TILE_SIZE);
    expect(24 * TILE_SIZE + TILE_SIZE).toBe(25 * TILE_SIZE);
    for (let tx = 25; tx <= 40; tx += 1) {
      expect(grid.isSolid(tx, 39), `yard landing floor (${tx},39)`).toBe(true);
    }
  });

  it('hooks climb-1 a1 from the yard edge and chains a1 -> a2 -> a3 onto F2', () => {
    const a1 = CH202_ROUTE_ANCHORS.a1;
    const a2 = CH202_ROUTE_ANCHORS.a2;
    const a3 = CH202_ROUTE_ANCHORS.a3;
    const yardEdge = { x: 55 * TILE_SIZE + TILE_SIZE - PLAYER_HALF_W, y: 613 };
    expect(yardEdge).toEqual({ x: 891, y: 613 });
    expectTurnTarget(grid, yardEdge, a1, 'yard edge -> a1', 210);

    const chain = [a1, a2, a3];
    for (let index = 0; index < chain.length - 1; index += 1) {
      const from = chain[index]!;
      const to = chain[index + 1]!;
      const centerDistance = Math.hypot(to.x - from.x, to.y - from.y);
      expect(centerDistance, `climb1 center distance ${index}`).toBeLessThanOrEqual(200);
      const release = hangSidePoint(from, 60);
      expectTurnTarget(grid, release, to, `climb1 chain ${index}`, 150);
    }

    // Pit cols 56-64 is open above its row-45 hazard; F2 block begins at col 65.
    for (let tx = 56; tx <= 64; tx += 1) {
      for (let ty = 36; ty <= 44; ty += 1) {
        expect(grid.tileAt(tx, ty), `climb1 pit air (${tx},${ty})`).toBe(TileKind.Empty);
      }
      expect(grid.tileAt(tx, 45)).toBe(TileKind.Hazard);
    }
    for (let tx = 65; tx <= 84; tx += 1) {
      expect(grid.isSolid(tx, 28), `F2 floor (${tx},28)`).toBe(true);
      for (let ty = 29; ty <= 45; ty += 1) {
        expect(grid.isSolid(tx, ty), `F2 solid core (${tx},${ty})`).toBe(true);
      }
    }

    // a3 hangs directly above F2 col 65; a min-rope drop lands on the floor.
    const hangY = a3.y + ROPE_MIN_LENGTH;
    expect(a3).toMatchObject({ tx: 65, ty: 24, x: 1048, y: 392 });
    expect(hangY).toBe(422);
    expect(hangY + PLAYER_HALF_H).toBeLessThanOrEqual(28 * TILE_SIZE);
    expect(tileColumnsForSpan(a3.x, PLAYER_HALF_W)).toEqual([65]);
    for (const { tx, ty } of bodyTiles(a3.x, hangY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.isSolid(tx, ty), `a3 hang solid (${tx},${ty})`).toBe(false);
    }
    expect(grid.isSolid(65, 28)).toBe(true);
  });

  it('hooks climb-2 b1 from the F2 edge and chains b1 -> b2 -> b3 onto F3', () => {
    const b1 = CH202_ROUTE_ANCHORS.b1;
    const b2 = CH202_ROUTE_ANCHORS.b2;
    const b3 = CH202_ROUTE_ANCHORS.b3;
    const f2Edge = { x: 84 * TILE_SIZE + TILE_SIZE - PLAYER_HALF_W, y: 437 };
    expect(f2Edge).toEqual({ x: 1355, y: 437 });
    expectTurnTarget(grid, f2Edge, b1, 'F2 edge -> b1', 210);

    const chain = [b1, b2, b3];
    for (let index = 0; index < chain.length - 1; index += 1) {
      const from = chain[index]!;
      const to = chain[index + 1]!;
      expect(Math.hypot(to.x - from.x, to.y - from.y)).toBeLessThanOrEqual(200);
      const release = hangSidePoint(from, 60);
      expectTurnTarget(grid, release, to, `climb2 chain ${index}`, 150);
    }

    // Pit cols 85-91 open above hazard row 45; F3 slab rows 19-21 cols 92-102.
    for (let tx = 85; tx <= 91; tx += 1) {
      for (let ty = 26; ty <= 44; ty += 1) {
        expect(grid.tileAt(tx, ty), `climb2 pit air (${tx},${ty})`).toBe(TileKind.Empty);
      }
      expect(grid.tileAt(tx, 45)).toBe(TileKind.Hazard);
    }
    for (let tx = 92; tx <= 102; tx += 1) {
      for (const ty of [19, 20, 21]) {
        expect(grid.isSolid(tx, ty), `F3 slab (${tx},${ty})`).toBe(true);
      }
      expect(grid.tileAt(tx, 22), `F3 slab air below (${tx},22)`).toBe(TileKind.Empty);
    }

    const hangY = b3.y + ROPE_MIN_LENGTH;
    expect(b3).toMatchObject({ tx: 92, ty: 14, x: 1480, y: 232 });
    expect(hangY).toBe(262);
    expect(hangY + PLAYER_HALF_H).toBeLessThanOrEqual(19 * TILE_SIZE);
    expect(tileColumnsForSpan(b3.x, PLAYER_HALF_W)).toEqual([92]);
    for (const { tx, ty } of bodyTiles(b3.x, hangY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.isSolid(tx, ty), `b3 hang solid (${tx},${ty})`).toBe(false);
    }
    expect(grid.isSolid(92, 19)).toBe(true);
  });

  it('starts the final chain c1 from F3 left edge and chains c1 -> c2 -> c3 -> c4 above F4', () => {
    const c1 = CH202_ROUTE_ANCHORS.c1;
    const c2 = CH202_ROUTE_ANCHORS.c2;
    const c3 = CH202_ROUTE_ANCHORS.c3;
    const c4 = CH202_ROUTE_ANCHORS.c4;
    const f3Edge = { x: 92 * TILE_SIZE + PLAYER_HALF_W, y: 293 };
    expect(f3Edge).toEqual({ x: 1477, y: 293 });
    expectTurnTarget(grid, f3Edge, c1, 'F3 edge -> c1', 150);

    expectTurnTarget(grid, hangSidePoint(c1, 120), c2, 'c1 -> c2', 150);
    expectTurnTarget(grid, hangSidePoint(c2, 120), c3, 'c2 -> c3', 150);
    expectTurnTarget(grid, hangSidePoint(c3, 60), c4, 'c3 -> c4', 200);
    for (const pair of [
      [c1, c2],
      [c2, c3],
      [c3, c4],
    ] as const) {
      expect(Math.hypot(pair[1].x - pair[0].x, pair[1].y - pair[0].y)).toBeLessThanOrEqual(220);
    }

    // F4 slab cols 86-102 rows 7-9; the c3 -> c4 line clears its top-left corner.
    const edgeX = 86 * TILE_SIZE;
    const edgeY = 7 * TILE_SIZE;
    expect(edgeX).toBe(1376);
    expect(edgeY).toBe(112);
    const hang = hangSidePoint(c3, 60);
    const t = (edgeX - hang.x) / (c4.x - hang.x);
    const lineYAtEdge = hang.y + (c4.y - hang.y) * t;
    expect(lineYAtEdge).toBeLessThan(edgeY);

    // Min-rope hang under c4 sits above F4 col 88 and drops onto solid floor.
    const hangY = c4.y + ROPE_MIN_LENGTH;
    expect(c4).toMatchObject({ tx: 88, ty: 2, x: 1416, y: 40 });
    expect(hangY).toBe(70);
    expect(hangY + PLAYER_HALF_H).toBeLessThanOrEqual(7 * TILE_SIZE);
    expect(tileColumnsForSpan(c4.x, PLAYER_HALF_W)).toEqual([88]);
    for (const { tx, ty } of bodyTiles(c4.x, hangY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.isSolid(tx, ty), `c4 hang solid (${tx},${ty})`).toBe(false);
    }
    for (let tx = 86; tx <= 102; tx += 1) {
      for (const ty of [7, 8, 9]) {
        expect(grid.isSolid(tx, ty), `F4 slab (${tx},${ty})`).toBe(true);
      }
    }
    expect(grid.isSolid(88, 7)).toBe(true);
  });
});

describe('CH.2-02 checkpoints, lore and goal', () => {
  it('defines start, cp1, cp2, cp3, cp4 with exact coordinates and spawn at start', () => {
    const level = createCh202Level();
    expect(level.checkpoints).toEqual(EXPECTED_CHECKPOINTS);
    expect(level.checkpoints.map((cp) => cp.id)).toEqual([
      'start',
      'cp1',
      'cp2',
      'cp3',
      'cp4',
    ]);
    expect(level.spawn).toEqual({ x: 72, y: 645 });
    expect(level.spawn).toEqual({
      x: level.checkpoints[0]!.x,
      y: level.checkpoints[0]!.y,
    });
    expect(CH202_CHECKPOINT_SPECS.map((spec) => spec.id)).toEqual([
      'start',
      'cp1',
      'cp2',
      'cp3',
      'cp4',
    ]);
    for (let index = 0; index < level.checkpoints.length; index += 1) {
      const cp = level.checkpoints[index]!;
      const spec = CH202_CHECKPOINT_SPECS[index]!;
      expect(cp.x).toBe(spec.col * TILE_SIZE + TILE_SIZE / 2);
      expect(cp.y).toBe(spec.groundRow * TILE_SIZE - PLAYER_HALF_H);
      expect(cp.hookCollected).toBeUndefined();
    }
  });

  it('places every checkpoint on solid ground with clear body tiles, adjacent floor and depth', () => {
    const { grid } = createCh202Level();
    for (const cp of createCh202Level().checkpoints) {
      const label = cp.id;
      expect(Number.isInteger((cp.y + PLAYER_HALF_H) / TILE_SIZE), `${label} ground row`).toBe(
        true,
      );
      const groundRow = (cp.y + PLAYER_HALF_H) / TILE_SIZE;
      const col = Math.floor(cp.x / TILE_SIZE);
      expect(tileColumnsForSpan(cp.x, PLAYER_HALF_W), `${label} body col`).toEqual([col]);
      expect(grid.tileAt(col, groundRow), `${label} ground tile`).toBe(TileKind.Solid);
      for (const tx of [col - 1, col + 1]) {
        expect(grid.isSolid(tx, groundRow), `${label} adjacent floor (${tx})`).toBe(true);
      }
      for (const ty of [groundRow - 2, groundRow - 1]) {
        expect(grid.tileAt(col, ty), `${label} body (${col},${ty})`).toBe(TileKind.Empty);
        expect(grid.isSolid(col, ty), `${label} body solid (${col},${ty})`).toBe(false);
      }
      for (const depth of [1, 2]) {
        expect(grid.isSolid(col, groundRow + depth), `${label} floor depth ${depth}`).toBe(true);
      }
      for (const ty of [groundRow - 5, groundRow - 4, groundRow - 3]) {
        expect(grid.isSolid(col, ty), `${label} headroom (${col},${ty})`).toBe(false);
      }
    }
  });

  it('spaces checkpoints across floors with strictly decreasing y and meaningful vertical progress', () => {
    const checkpoints = createCh202Level().checkpoints;
    for (let index = 1; index < checkpoints.length; index += 1) {
      const prev = checkpoints[index - 1]!;
      const current = checkpoints[index]!;
      expect(current.y, `${current.id} higher than ${prev.id}`).toBeLessThan(prev.y);
      const distance = Math.hypot(current.x - prev.x, current.y - prev.y);
      expect(distance, `${prev.id} -> ${current.id} spacing`).toBeGreaterThanOrEqual(150);
    }
    expect(checkpoints[0]!.y - checkpoints[1]!.y).toBe(32);
    expect(checkpoints[1]!.y - checkpoints[2]!.y).toBe(176);
    expect(checkpoints[2]!.y - checkpoints[3]!.y).toBe(144);
    expect(checkpoints[3]!.y - checkpoints[4]!.y).toBe(192);
    const totalClimb = checkpoints[0]!.y - checkpoints[4]!.y;
    expect(totalClimb).toBe(544);
    expect(totalClimb / TILE_SIZE).toBe(34);
    // cp4 is reached by climbing left over F3, so x moves back left at the top.
    expect(checkpoints[4]!.x).toBeLessThan(checkpoints[3]!.x);
  });

  it('defines exactly the two required lore triggers at standing height before the goal', () => {
    const level = createCh202Level();
    expect(CH202_LORE_TRIGGERS).toEqual(EXPECTED_LORE);
    expect(level.lore).toEqual(EXPECTED_LORE);
    expect(level.lore).toHaveLength(2);
    expect(level.lore!.map((lore) => lore.id)).toEqual(['ch2-02-log', 'ch2-02-sign']);
    expect(level.lore![0]!.text).toBe('작업 로그 — 관리 범위 외 생명 반응 감지. 공사 중단.');
    expect(level.lore![1]!.text).toBe('상층부 — 관리자 외 접근 금지');

    const { grid } = level;
    for (const trigger of level.lore!) {
      const label = trigger.id;
      const col = Math.floor(trigger.x / TILE_SIZE);
      expect(tileColumnsForSpan(trigger.x, PLAYER_HALF_W), `${label} body col`).toEqual([col]);
      const groundRow = (trigger.y + PLAYER_HALF_H) / TILE_SIZE;
      expect(Number.isInteger(groundRow), `${label} integer ground row`).toBe(true);
      expect(grid.isSolid(col, groundRow), `${label} ground`).toBe(true);
      for (const ty of [groundRow - 2, groundRow - 1]) {
        expect(grid.tileAt(col, ty), `${label} body (${col},${ty})`).toBe(TileKind.Empty);
      }
      expect(trigger.x, `${label} before goal`).toBeLessThan(level.goalTile.x);
      for (const cp of level.checkpoints) {
        const overlaps =
          Math.abs(trigger.x - cp.x) <= 24 && Math.abs(trigger.y - cp.y) <= 24;
        expect(overlaps, `${label} clear of checkpoint ${cp.id}`).toBe(false);
      }
    }

    const [log, sign] = level.lore!;
    // Log sits in the lower work yard; sign sits on the upper F4 deck.
    const yardCol = Math.floor(log!.x / TILE_SIZE);
    expect(yardCol).toBeGreaterThanOrEqual(25);
    expect(yardCol).toBeLessThanOrEqual(55);
    expect(log!.y).toBe(39 * TILE_SIZE - PLAYER_HALF_H);
    expect(log!.kind).toBe('log');
    const signCol = Math.floor(sign!.x / TILE_SIZE);
    expect(signCol).toBeGreaterThanOrEqual(86);
    expect(signCol).toBeLessThanOrEqual(102);
    expect(sign!.y).toBe(7 * TILE_SIZE - PLAYER_HALF_H);
    expect(sign!.kind).toBe('sign');
    expect(log!.y).toBeGreaterThan(sign!.y);
  });

  it('places a single non-solid Goal tile on the F4 floor directly above solid ground tile (99,7)', () => {
    const level = createCh202Level();
    expect(CH202_GOAL_TILE).toEqual({ tx: 99, ty: 6 });
    expect(level.goalTile).toEqual({
      tx: 99,
      ty: 6,
      x: 99 * TILE_SIZE + TILE_SIZE / 2,
      y: 6 * TILE_SIZE + TILE_SIZE / 2,
    });
    expect(level.goalTile.x).toBe(1592);
    expect(level.goalTile.y).toBe(104);
    const { grid } = level;
    expect(grid.tileAt(99, 6)).toBe(TileKind.Goal);
    expect(grid.isSolid(99, 6)).toBe(false);
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (grid.tileAt(tx, ty) === TileKind.Goal) {
          expect({ tx, ty }).toEqual({ tx: 99, ty: 6 });
        }
      }
    }
    expect(grid.tileAt(99, 7)).toBe(TileKind.Solid);
    for (let tx = 86; tx <= 102; tx += 1) {
      expect(grid.isSolid(tx, 7), `F4 goal floor (${tx},7)`).toBe(true);
    }
    for (const tx of [98, 99, 100]) {
      expect(grid.tileAt(tx, 5)).toBe(TileKind.Empty);
      expect(grid.isSolid(tx, 6)).toBe(false);
    }

    // Standing at the goal column overlaps the goal tile with a clear body.
    const standX = 99 * TILE_SIZE + TILE_SIZE / 2;
    const standY = 7 * TILE_SIZE - PLAYER_HALF_H;
    expect(standY).toBe(101);
    expect(Math.abs(standX - level.goalTile.x)).toBeLessThanOrEqual(PLAYER_HALF_W);
    for (const { tx, ty } of bodyTiles(standX, standY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.isSolid(tx, ty), `goal stand body (${tx},${ty})`).toBe(false);
    }
    expect(standY - PLAYER_HALF_H).toBeLessThan((6 + 1) * TILE_SIZE);
    expect(standY + PLAYER_HALF_H).toBeGreaterThan(6 * TILE_SIZE);
    expect(grid.isHazard(99, 6)).toBe(false);
  });
});

describe('CH.2-02 enemies', () => {
  const level = createCh202Level();
  const { grid } = level;

  it('spawns eight mixed enemies in documented order with assigned ids and home fields', () => {
    expect(CH202_LEVEL_ENEMIES).toEqual(EXPECTED_ENEMIES);
    expect(level.enemies).toEqual(EXPECTED_ENEMIES);
    expect(level.enemies).toHaveLength(8);
    expect(level.enemies!.map((enemy) => enemy.type)).toEqual([
      'crawler',
      'turret',
      'drone',
      'crawler',
      'turret',
      'moth',
      'drone',
      'drone',
    ]);
    const counts: Record<EnemySpawn['type'], number> = {
      crawler: 0,
      turret: 0,
      moth: 0,
      drone: 0,
    };
    for (const spawn of CH202_LEVEL_ENEMIES) counts[spawn.type] += 1;
    expect(counts).toEqual({ crawler: 2, turret: 2, moth: 1, drone: 3 });

    const entities = createEnemyEntities(level.enemies);
    expect(entities.map((enemy) => enemy.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(entities.map((enemy) => enemy.type)).toEqual(level.enemies!.map((e) => e.type));
    for (const spawn of CH202_LEVEL_ENEMIES) {
      if (spawn.type === 'drone' || spawn.type === 'moth') {
        expect(spawn.homeX, `${spawn.type} homeX`).toBe(spawn.x);
        expect(spawn.homeY, `${spawn.type} homeY`).toBe(spawn.y);
        expect(spawn.patrolMinX).toBeUndefined();
        expect(spawn.patrolMaxX).toBeUndefined();
      } else if (spawn.type === 'crawler') {
        expect(spawn.patrolMinX).toBeTypeOf('number');
        expect(spawn.patrolMaxX).toBeTypeOf('number');
        expect(spawn.homeX).toBeUndefined();
      } else {
        expect(spawn.patrolMinX).toBeUndefined();
        expect(spawn.homeX).toBeUndefined();
      }
    }
  });

  it('keeps every enemy body and flying hover envelope in-bounds and on empty tiles', () => {
    for (const spawn of level.enemies ?? []) {
      const config = ENEMY_CONFIGS[spawn.type];
      const label = `${spawn.type} (${spawn.x},${spawn.y})`;
      const tiles = bodyTiles(spawn.x, spawn.y, config.halfW, config.halfH);
      expect(tiles.length, `${label} body tiles`).toBeGreaterThan(0);
      for (const { tx, ty } of tiles) {
        expect(grid.inBounds(tx, ty), `${label} body (${tx},${ty}) in bounds`).toBe(true);
        expect(grid.tileAt(tx, ty), `${label} body tile (${tx},${ty})`).toBe(TileKind.Empty);
        expect(grid.isSolid(tx, ty), `${label} body solid (${tx},${ty})`).toBe(false);
      }
      if (spawn.type === 'drone' || spawn.type === 'moth') {
        const ampX = spawn.type === 'drone' ? 10 : 8;
        const ampY = 6;
        const homeX = spawn.homeX as number;
        const homeY = spawn.homeY as number;
        expect(homeX - ampX - config.halfW, `${label} hover left`).toBeGreaterThanOrEqual(0);
        expect(homeX + ampX + config.halfW, `${label} hover right`).toBeLessThanOrEqual(
          level.widthPx,
        );
        expect(homeY - ampY - config.halfH, `${label} hover top`).toBeGreaterThanOrEqual(0);
        expect(homeY + ampY + config.halfH, `${label} hover bottom`).toBeLessThanOrEqual(
          level.heightPx,
        );
        const minTx = Math.floor((homeX - ampX - config.halfW) / TILE_SIZE);
        const maxTx = Math.floor((homeX + ampX + config.halfW - 1e-6) / TILE_SIZE);
        const minTy = Math.floor((homeY - ampY - config.halfH) / TILE_SIZE);
        const maxTy = Math.floor((homeY + ampY + config.halfH - 1e-6) / TILE_SIZE);
        for (let ty = minTy; ty <= maxTy; ty += 1) {
          for (let tx = minTx; tx <= maxTx; tx += 1) {
            expect(grid.tileAt(tx, ty), `${label} hover envelope (${tx},${ty})`).toBe(
              TileKind.Empty,
            );
          }
        }
      }
    }
  });

  it('keeps every enemy at least 110px away from every checkpoint', () => {
    for (const spawn of level.enemies ?? []) {
      for (const checkpoint of level.checkpoints) {
        const distance = Math.hypot(spawn.x - checkpoint.x, spawn.y - checkpoint.y);
        expect(
          distance,
          `${spawn.type} (${spawn.x},${spawn.y}) vs ${checkpoint.id}`,
        ).toBeGreaterThanOrEqual(110);
      }
    }
  });

  it('places both crawlers on continuous solid deck patrol floors away from checkpoints', () => {
    const crawlers = (level.enemies ?? []).filter((spawn) => spawn.type === 'crawler');
    expect(crawlers).toHaveLength(2);
    const expectedGroundRows = [39, 28];
    for (let index = 0; index < crawlers.length; index += 1) {
      const spawn = crawlers[index]!;
      const { halfW, halfH } = ENEMY_CONFIGS.crawler;
      expect(halfW).toBe(7);
      expect(halfH).toBe(7);
      const label = `crawler ${index + 1}`;
      const feetY = spawn.y + halfH;
      expect(feetY % TILE_SIZE, `${label} feet on tile top`).toBe(0);
      const groundRow = feetY / TILE_SIZE;
      expect(groundRow, `${label} ground row`).toBe(expectedGroundRows[index]);
      expect(spawn.y).toBe(groundRow * TILE_SIZE - halfH);

      for (const tx of tileColumnsForSpan(spawn.x, halfW)) {
        expect(grid.tileAt(tx, groundRow), `${label} floor (${tx},${groundRow})`).toBe(
          TileKind.Solid,
        );
      }
      const minX = spawn.patrolMinX as number;
      const maxX = spawn.patrolMaxX as number;
      expect(minX, `${label} patrol min <= x`).toBeLessThanOrEqual(spawn.x);
      expect(maxX, `${label} patrol max >= x`).toBeGreaterThanOrEqual(spawn.x);
      expect(minX - halfW, `${label} patrol left in bounds`).toBeGreaterThanOrEqual(0);
      expect(maxX + halfW, `${label} patrol right in bounds`).toBeLessThanOrEqual(
        level.widthPx,
      );

      const firstCol = Math.floor((minX - halfW) / TILE_SIZE);
      const lastCol = Math.floor((maxX + halfW - 1e-6) / TILE_SIZE);
      for (let tx = firstCol; tx <= lastCol; tx += 1) {
        expect(grid.isSolid(tx, groundRow), `${label} patrol floor (${tx},${groundRow})`).toBe(
          true,
        );
        expect(grid.tileAt(tx, groundRow - 1), `${label} patrol clearance (${tx},${groundRow - 1})`).toBe(
          TileKind.Empty,
        );
      }
      for (const boundX of [minX, maxX]) {
        for (const tx of tileColumnsForSpan(boundX, halfW)) {
          expect(grid.isSolid(tx, groundRow), `${label} bound floor (${boundX})`).toBe(true);
        }
      }
      for (const cp of level.checkpoints) {
        const nearestX = Math.min(Math.max(cp.x, minX), maxX);
        const dx = Math.abs(nearestX - cp.x);
        const dy = Math.abs(spawn.y - cp.y);
        expect(dx > 112 || dy > 34, `${label} aggro vs ${cp.id}`).toBe(true);
      }
    }
  });

  it('places both turrets on two-tile scaffold ledges, clear bodies, out of checkpoint range', () => {
    const turrets = (level.enemies ?? []).filter((spawn) => spawn.type === 'turret');
    expect(turrets).toEqual([
      { type: 'turret', x: 800, y: 582 },
      { type: 'turret', x: 1296, y: 406 },
    ]);
    const ledgeSpecs = [
      { cols: [48, 51], topRow: 37, deckRow: 39, bodyCols: [49, 50], bodyRows: [35, 36] },
      { cols: [79, 82], topRow: 26, deckRow: 28, bodyCols: [80, 81], bodyRows: [24, 25] },
    ] as const;
    for (let index = 0; index < turrets.length; index += 1) {
      const spawn = turrets[index]!;
      const spec = ledgeSpecs[index]!;
      const { halfW, halfH } = ENEMY_CONFIGS.turret;
      expect(halfW).toBe(8);
      expect(halfH).toBe(10);
      const label = `turret ${index + 1}`;
      const feetY = spawn.y + halfH;
      expect(feetY).toBe(spec.topRow * TILE_SIZE);
      expect(spawn.y).toBe(spec.topRow * TILE_SIZE - halfH);
      for (let tx = spec.cols[0]; tx <= spec.cols[1]; tx += 1) {
        for (const ty of [spec.topRow, spec.topRow + 1]) {
          expect(grid.isSolid(tx, ty), `${label} ledge (${tx},${ty})`).toBe(true);
        }
        expect(grid.tileAt(tx, spec.topRow - 1), `${label} ledge air (${tx},${spec.topRow - 1})`).toBe(
          TileKind.Empty,
        );
      }
      for (const tx of spec.bodyCols) {
        for (const ty of spec.bodyRows) {
          expect(grid.tileAt(tx, ty), `${label} body clearance (${tx},${ty})`).toBe(
            TileKind.Empty,
          );
        }
        expect(grid.isSolid(tx, spec.topRow), `${label} floor under body (${tx})`).toBe(true);
      }
      expect((spec.deckRow - spec.topRow) * TILE_SIZE).toBe(32);
      expect((JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY)).toBeGreaterThan(32);
      for (const cp of level.checkpoints) {
        const dx = Math.abs(cp.x - spawn.x);
        const dy = Math.abs(cp.y - spawn.y);
        expect(dx <= 210 && dy <= 80, `${label} range to ${cp.id}`).toBe(false);
      }
    }
  });

  it('places the moth in the climb-2 gap and the three drones above decks near anchors', () => {
    const enemies = level.enemies ?? [];
    const moth = enemies.find((spawn) => spawn.type === 'moth')!;
    expect(moth).toMatchObject({ x: 1432, y: 440, homeX: 1432, homeY: 440 });
    const mothCol = Math.floor(moth.x / TILE_SIZE);
    expect(mothCol).toBeGreaterThan(84);
    expect(mothCol).toBeLessThan(92);
    for (let ty = Math.floor(moth.y / TILE_SIZE); ty <= 44; ty += 1) {
      expect(grid.isSolid(mothCol, ty), `moth gap air (${mothCol},${ty})`).toBe(false);
    }
    expect(grid.isHazard(mothCol, 45)).toBe(true);

    const drones = enemies.filter((spawn) => spawn.type === 'drone');
    expect(drones).toHaveLength(3);
    const expectedDroneHomes = [
      { x: 1144, y: 336, deckRow: 28 },
      { x: 1608, y: 208, deckRow: 19 },
      { x: 1530, y: 40, deckRow: 7 },
    ];
    for (let index = 0; index < drones.length; index += 1) {
      const drone = drones[index]!;
      const expected = expectedDroneHomes[index]!;
      expect(drone.x).toBe(expected.x);
      expect(drone.y).toBe(expected.y);
      expect(drone.homeX).toBe(expected.x);
      expect(drone.homeY).toBe(expected.y);
      const col = Math.floor(drone.x / TILE_SIZE);
      expect(grid.isSolid(col, expected.deckRow), `drone ${index + 1} below deck`).toBe(true);
      expect(drone.y).toBeLessThan(expected.deckRow * TILE_SIZE);
      const nearAnchor = grid.anchors.some(
        (anchor) => Math.hypot(anchor.x - drone.x, anchor.y - drone.y) <= HOOK_ANCHOR_RANGE,
      );
      expect(nearAnchor, `drone ${index + 1} near an anchor`).toBe(true);
    }
  });
});

describe('CH.2-02 hazards and construction geometry', () => {
  const level = createCh202Level();
  const { grid } = level;

  it('lists the three bounded bottom-row hazard clusters (37 tiles) and nowhere else', () => {
    const expectedHazardCols = HAZARD_CLUSTERS.flatMap(([from, to]) => rangeInclusive(from, to));
    expect(expectedHazardCols).toHaveLength(37);
    expect(new Set(expectedHazardCols).size).toBe(37);
    const hazards: { tx: number; ty: number }[] = [];
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (grid.tileAt(tx, ty) === TileKind.Hazard) {
          hazards.push({ tx, ty });
          expect(ty, `hazard (${tx},${ty}) row`).toBe(ROWS - 1);
          expect(grid.isHazard(tx, ty)).toBe(true);
          expect(grid.isSolid(tx, ty)).toBe(false);
        }
      }
    }
    expect(hazards.map(({ tx }) => tx)).toEqual(expectedHazardCols);
    for (const [from, to] of HAZARD_CLUSTERS) {
      expect(from).toBeLessThanOrEqual(to);
      expect(grid.isSolid(from - 1, ROWS - 1), `cluster left bound col ${from - 1}`).toBe(true);
      expect(grid.isSolid(to + 1, ROWS - 1), `cluster right bound col ${to + 1}`).toBe(true);
      for (let tx = from; tx <= to; tx += 1) {
        expect(grid.tileAt(tx, ROWS - 2), `pit open above hazard (${tx},${ROWS - 2})`).toBe(
          TileKind.Empty,
        );
      }
    }
    for (let index = 1; index < HAZARD_CLUSTERS.length; index += 1) {
      expect(HAZARD_CLUSTERS[index]![0]).toBeGreaterThan(HAZARD_CLUSTERS[index - 1]![1] + 1);
    }
  });

  it('keeps hazards off checkpoint, lore and goal standing zones', () => {
    for (const cp of level.checkpoints) {
      const groundRow = (cp.y + PLAYER_HALF_H) / TILE_SIZE;
      const col = Math.floor(cp.x / TILE_SIZE);
      for (let ty = groundRow - 2; ty <= groundRow + 2; ty += 1) {
        expect(grid.isHazard(col, ty), `${cp.id} standing zone hazard (${ty})`).toBe(false);
      }
      expect(grid.tileAt(col, groundRow + 2), `${cp.id} floor depth`).toBe(TileKind.Solid);
    }
    for (const lore of level.lore ?? []) {
      const groundRow = (lore.y + PLAYER_HALF_H) / TILE_SIZE;
      const col = Math.floor(lore.x / TILE_SIZE);
      for (let ty = groundRow - 2; ty <= groundRow + 2; ty += 1) {
        expect(grid.isHazard(col, ty), `${lore.id} standing zone hazard (${ty})`).toBe(false);
      }
    }
    const goalGroundRow = level.goalTile.ty + 1;
    for (let ty = goalGroundRow - 3; ty <= goalGroundRow + 2; ty += 1) {
      expect(grid.isHazard(level.goalTile.tx, ty), `goal standing zone hazard (${ty})`).toBe(
        false,
      );
    }
    expect(grid.isHazard(level.goalTile.tx, level.goalTile.ty)).toBe(false);
  });

  it('keeps the decks, gaps, ledge, slab and upper air free of accidental blocking walls', () => {
    // Start deck D0: cols 1-14 rows 41-45 solid, open construction air above.
    for (let tx = 1; tx <= 14; tx += 1) {
      for (let ty = 41; ty <= 45; ty += 1) {
        expect(grid.isSolid(tx, ty), `D0 solid (${tx},${ty})`).toBe(true);
      }
      for (let ty = 2; ty <= 40; ty += 1) {
        expect(grid.tileAt(tx, ty), `D0 air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    // Decorative crane boom on row 1 cols 4-26.
    for (let tx = 4; tx <= 26; tx += 1) {
      expect(grid.tileAt(tx, 1), `crane boom (${tx},1)`).toBe(TileKind.Solid);
    }

    // Work yard: cols 25-55 rows 39-45 solid; open air rows 2-36.
    for (let tx = 25; tx <= 55; tx += 1) {
      for (let ty = 39; ty <= 45; ty += 1) {
        expect(grid.isSolid(tx, ty), `yard solid (${tx},${ty})`).toBe(true);
      }
      for (let ty = 2; ty <= 36; ty += 1) {
        expect(grid.tileAt(tx, ty), `yard air (${tx},${ty})`).toBe(TileKind.Empty);
      }
      expect(grid.tileAt(tx, 38), `yard row 38 (${tx})`).toBe(
        tx >= 48 && tx <= 51 ? TileKind.Solid : TileKind.Empty,
      );
      expect(grid.tileAt(tx, 37), `yard row 37 (${tx})`).toBe(
        tx >= 48 && tx <= 51 ? TileKind.Solid : TileKind.Empty,
      );
    }
    expect(grid.tileAt(56, 39)).toBe(TileKind.Empty);

    // F2 block + turret ledge: cols 65-84 rows 28-45 solid; rows 0-23 open.
    for (let tx = 65; tx <= 84; tx += 1) {
      expect(grid.tileAt(tx, 28)).toBe(TileKind.Solid);
      expect(grid.tileAt(tx, 45)).toBe(TileKind.Solid);
      for (let ty = 0; ty <= 23; ty += 1) {
        const isFinalChainAnchor =
          (tx === 80 && ty === 8) || (tx === 83 && ty === 12);
        expect(grid.tileAt(tx, ty), `F2 upper air (${tx},${ty})`).toBe(
          isFinalChainAnchor ? TileKind.Anchor : TileKind.Empty,
        );
      }
      expect(grid.tileAt(tx, 24), `F2 row 24 (${tx})`).toBe(
        tx === 65 ? TileKind.Anchor : TileKind.Empty,
      );
      expect(grid.tileAt(tx, 25), `F2 row 25 (${tx})`).toBe(TileKind.Empty);
      expect(grid.tileAt(tx, 26), `F2 ledge top (${tx})`).toBe(
        tx >= 79 && tx <= 82 ? TileKind.Solid : TileKind.Empty,
      );
      expect(grid.tileAt(tx, 27), `F2 ledge body (${tx})`).toBe(
        tx >= 79 && tx <= 82 ? TileKind.Solid : TileKind.Empty,
      );
    }
    expect(grid.tileAt(64, 28)).toBe(TileKind.Empty);

    // Climb-2 gap and F3 slab: cols 85-91 open rows 10-44 except anchors.
    for (let tx = 85; tx <= 91; tx += 1) {
      for (let ty = 10; ty <= 44; ty += 1) {
        const isGapAnchor =
          (tx === 87 && ty === 25) ||
          (tx === 89 && ty === 20) ||
          (tx === 88 && ty === 16); // c1 hangs in the gap over F2/F3
        expect(grid.tileAt(tx, ty), `climb2 gap (${tx},${ty})`).toBe(
          isGapAnchor ? TileKind.Anchor : TileKind.Empty,
        );
      }
    }
    for (let tx = 92; tx <= 102; tx += 1) {
      for (const ty of [19, 20, 21]) {
        expect(grid.isSolid(tx, ty), `F3 slab (${tx},${ty})`).toBe(true);
      }
      for (let ty = 10; ty <= 18; ty += 1) {
        const isB3 = tx === 92 && ty === 14;
        expect(grid.tileAt(tx, ty), `F3 headroom (${tx},${ty})`).toBe(
          isB3 ? TileKind.Anchor : TileKind.Empty,
        );
      }
    }
    expect(grid.tileAt(91, 19)).toBe(TileKind.Empty);

    // F4 slab cols 86-102 rows 7-9 solid; sky rows 0-6 clear except c4, G, anchors.
    for (let tx = 86; tx <= 102; tx += 1) {
      for (const ty of [7, 8, 9]) {
        expect(grid.isSolid(tx, ty), `F4 slab (${tx},${ty})`).toBe(true);
      }
      for (let ty = 0; ty <= 6; ty += 1) {
        const kind = grid.tileAt(tx, ty);
        const allowed =
          kind === TileKind.Empty ||
          kind === TileKind.Goal ||
          (tx === 88 && ty === 2 && kind === TileKind.Anchor);
        expect(allowed, `F4 sky (${tx},${ty}) kind ${kind}`).toBe(true);
      }
    }
    expect(grid.isSolid(99, 6)).toBe(false);
    expect(grid.tileAt(85, 7)).toBe(TileKind.Empty);
    expect(grid.tileAt(85, 9)).toBe(TileKind.Empty);
  });
});
