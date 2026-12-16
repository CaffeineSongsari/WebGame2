import { describe, expect, it } from 'vitest';
import {
  ENEMY_CONFIGS,
  createEnemyEntities,
} from '../src/gameplay/combat/enemies';
import { TileGrid, TileKind } from '../src/gameplay/collision/TileGrid';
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
  RUN_SPEED,
  TILE_SIZE,
} from '../src/gameplay/constants';
import {
  findGrappleTarget,
  type GrappleTarget,
} from '../src/gameplay/grapple/targeting';
import {
  CH302_BREAKABLES,
  CH302_CHECKPOINT_SPECS,
  CH302_COLS,
  CH302_GOAL_TILE,
  CH302_LEVEL_ANCHORS,
  CH302_LEVEL_ENEMIES,
  CH302_LEVEL_ROWS,
  CH302_LORE_TRIGGERS,
  CH302_ROUTE_ANCHORS,
  CH302_ROWS,
  createCh302Level,
} from '../src/gameplay/level/ch302Level';
import type { EnemySpawn, LevelCheckpoint } from '../src/gameplay/level/types';

const COLS = 100;
const ROWS = 48;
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
  { tx: 84, ty: 12 },
  { tx: 91, ty: 14 },
  { tx: 88, ty: 16 },
  { tx: 88, ty: 20 },
  { tx: 65, ty: 23 },
  { tx: 86, ty: 25 },
  { tx: 62, ty: 27 },
  { tx: 60, ty: 32 },
  { tx: 58, ty: 36 },
];

const EXPECTED_ENEMIES: readonly EnemySpawn[] = [
  { type: 'crawler', x: 576, y: 633, patrolMinX: 552, patrolMaxX: 632 },
  { type: 'turret', x: 760, y: 598 },
  { type: 'drone', x: 1136, y: 340, homeX: 1136, homeY: 340 },
  { type: 'crawler', x: 1210, y: 457, patrolMinX: 1184, patrolMaxX: 1236 },
  { type: 'turret', x: 1288, y: 422 },
  { type: 'moth', x: 1416, y: 440, homeX: 1416, homeY: 440 },
  { type: 'drone', x: 1536, y: 180, homeX: 1536, homeY: 180 },
  { type: 'drone', x: 1536, y: 52, homeX: 1536, homeY: 52 },
];

const EXPECTED_CHECKPOINTS: readonly LevelCheckpoint[] = [
  { id: 'start', x: 72, y: 677 },
  { id: 'cp1', x: 424, y: 629 },
  { id: 'cp2', x: 1064, y: 453 },
  { id: 'cp3', x: 1512, y: 293 },
  { id: 'cp4', x: 1432, y: 101 },
];

const EXPECTED_LORE = [
  {
    id: 'ch3-02-log',
    kind: 'log',
    x: 488,
    y: 629,
    text: '관리 시스템: 침입자를 관리자 보호 구역으로 유도 중.',
  },
  {
    id: 'ch3-02-sign',
    kind: 'sign',
    x: 1496,
    y: 101,
    text: '최상층 — 관리자 전용',
  },
] as const;

/** Hazard clusters on the bottom row: [fromCol, toCol] inclusive. */
const HAZARD_CLUSTERS: readonly (readonly [number, number])[] = [
  [13, 22],
  [56, 63],
  [84, 98],
];

const COMBAT_ANCHOR_TILES = new Set(
  EXPECTED_ANCHORS.map((anchor) => `${anchor.tx},${anchor.ty}`),
);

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

describe('CH.3-02 level data and ASCII grid', () => {
  it('is a 100x48 (1600x768 px) stage with the exact metadata and fresh instances', () => {
    const level = createCh302Level();
    expect(level.id).toBe('ch3-02');
    expect(level.name).toBe('CH.3-02 관리되는 층');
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
    expect(level.managerDoor).toBeUndefined();

    const again = createCh302Level();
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

  it('parses 48 ASCII rows of 100 chars using only valid non-breakable tile characters', () => {
    expect(CH302_LEVEL_ROWS).toHaveLength(ROWS);
    for (let index = 0; index < CH302_LEVEL_ROWS.length; index += 1) {
      const row = CH302_LEVEL_ROWS[index]!;
      expect(row.length, `row ${index} length`).toBe(COLS);
      for (const char of row) {
        expect(CHAR_KIND[char], `allowed char '${char}' in row ${index}`).toBeDefined();
      }
    }
    expect(Object.keys(CHAR_KIND).sort()).toEqual(['#', '.', 'A', 'G', '^'].sort());
    expect(CH302_COLS).toBe(COLS);
    expect(CH302_ROWS).toBe(ROWS);
    expect(Object.isFrozen(CH302_LEVEL_ROWS)).toBe(true);

    const level = createCh302Level();
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const char = CH302_LEVEL_ROWS[ty]![tx]!;
        const expected = CHAR_KIND[char]!;
        expect(level.grid.tileAt(tx, ty), `tile (${tx},${ty}) '${char}'`).toBe(expected);
      }
    }
  });

  it('contains the exact tile counts and no breakable tiles', () => {
    const charCounts: Record<string, number> = {};
    for (const row of CH302_LEVEL_ROWS) {
      for (const char of row) charCounts[char] = (charCounts[char] ?? 0) + 1;
    }
    expect(charCounts).toEqual({ '#': 912, '.': 3843, A: 11, G: 1, '^': 33 });
    expect(
      charCounts['.']! + charCounts['#']! + charCounts.A! + charCounts.G! + charCounts['^']!,
    ).toBe(COLS * ROWS);
    expect(COLS * ROWS).toBe(4800);
    expect(charCounts.B).toBeUndefined();

    const level = createCh302Level();
    const kindCounts = new Map<TileKind, number>();
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const kind = level.grid.tileAt(tx, ty);
        kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
      }
    }
    expect(kindCounts.get(TileKind.Empty)).toBe(3843);
    expect(kindCounts.get(TileKind.Solid)).toBe(912);
    expect(kindCounts.get(TileKind.Anchor)).toBe(11);
    expect(kindCounts.get(TileKind.Hazard)).toBe(33);
    expect(kindCounts.get(TileKind.Goal)).toBe(1);
    expect(kindCounts.get(TileKind.Breakable) ?? 0).toBe(0);
    expect(CH302_BREAKABLES).toEqual([]);
  });

  it('closes both tower walls full height and bounds the whole bottom row with solid or hazard', () => {
    const { grid } = createCh302Level();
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

describe('CH.3-02 anchors and vertical route feasibility', () => {
  const level = createCh302Level();
  const { grid } = level;

  it('lists exactly eleven anchors in row-major order as isolated free-hanging fixtures', () => {
    expect(CH302_LEVEL_ANCHORS).toEqual(EXPECTED_ANCHORS);
    expect(grid.anchors).toHaveLength(11);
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
      // Every anchor is a standalone ceiling/atrium fixture, never fused into a wall.
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        expect(
          grid.isSolid(anchor.tx + dx, anchor.ty + dy),
          `anchor (${anchor.tx},${anchor.ty}) neighbour (${dx},${dy})`,
        ).toBe(false);
      }
    }

    expect(Object.keys(CH302_ROUTE_ANCHORS)).toHaveLength(11);
    for (const routeAnchor of Object.values(CH302_ROUTE_ANCHORS)) {
      const anchor = anchorAt(grid, routeAnchor.tx, routeAnchor.ty);
      expect(routeAnchor.x).toBe(anchor.x);
      expect(routeAnchor.y).toBe(anchor.y);
      expect(COMBAT_ANCHOR_TILES.has(`${routeAnchor.tx},${routeAnchor.ty}`)).toBe(true);
    }
  });

  it('requires the cracked canopy surface hook across the 10-tile service shaft gap G0', () => {
    const d0StandY = 43 * TILE_SIZE - PLAYER_HALF_H;
    const f1TopY = 40 * TILE_SIZE;
    const f1StandY = f1TopY - PLAYER_HALF_H;
    expect(d0StandY).toBe(677);
    expect(f1TopY).toBe(640);
    expect(f1StandY).toBe(629);

    // Service bay D0 ends at col 12; gap G0 is cols 13-22; lobby F1 starts at col 23.
    for (let tx = 1; tx <= 12; tx += 1) {
      expect(grid.isSolid(tx, 43), `D0 floor (${tx},43)`).toBe(true);
    }
    expect(grid.isSolid(12, 43)).toBe(true);
    for (let tx = 13; tx <= 22; tx += 1) {
      for (let ty = 34; ty <= 46; ty += 1) {
        expect(grid.tileAt(tx, ty), `gap G0 air (${tx},${ty})`).toBe(TileKind.Empty);
      }
      expect(grid.tileAt(tx, 47), `gap G0 hazard (${tx})`).toBe(TileKind.Hazard);
    }
    expect(grid.isSolid(23, 40)).toBe(true);
    // Cracked skybridge canopy row 33, cols 16-22 (solid, non-anchor), aligned with F1.
    for (let tx = 16; tx <= 22; tx += 1) {
      expect(grid.tileAt(tx, 33), `canopy (${tx},33)`).toBe(TileKind.Solid);
      expect(grid.isAnchor(tx, 33)).toBe(false);
      expect(grid.tileAt(tx, 34), `canopy underside air (${tx},34)`).toBe(TileKind.Empty);
      expect(grid.tileAt(tx, 32), `canopy top air (${tx},32)`).toBe(TileKind.Empty);
    }
    expect(22 * TILE_SIZE + TILE_SIZE).toBe(23 * TILE_SIZE);
    for (let tx = 13; tx <= 15; tx += 1) {
      expect(grid.tileAt(tx, 33), `open skylight (${tx},33)`).toBe(TileKind.Empty);
    }

    // A direct jump is impossible: F1's floor is 3 tiles above the service bay
    // (48px player rise) while the jump apex is only ~40.7px.
    const launchX = 13 * TILE_SIZE - PLAYER_HALF_W; // 203
    const riseToF1 = d0StandY - f1StandY; // 48
    expect(riseToF1).toBe(48);
    const apexHeight = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY);
    expect(apexHeight).toBeLessThan(riseToF1);
    expect((3 * TILE_SIZE)).toBe(riseToF1);
    // The gap is 10 tiles wide; no anchor exists in the start bay / gap columns
    // to bypass the surface hook, and even a flat jump + air dash (37px + 97px)
    // cannot cover the 170px required travel.
    const requiredTravel = 23 * TILE_SIZE + PLAYER_HALF_W - launchX;
    expect(requiredTravel).toBe(170);
    expect(
      DASH_SPEED * DASH_DURATION + DASH_END_SPEED * ((2 * JUMP_SPEED) / GRAVITY),
    ).toBeLessThan(requiredTravel);
    for (const anchor of grid.anchors) {
      expect(anchor.tx).toBeGreaterThanOrEqual(58);
    }

    // Surface hook: unavailable from standing, available near the jump apex.
    const slabAim = { x: 352, y: 536 };
    expect(queryGrapple(grid, { x: launchX, y: d0StandY }, slabAim)).toBeNull();
    const t = 0.25;
    const jumpPoint = {
      x: launchX + RUN_SPEED * t,
      y: d0StandY - JUMP_SPEED * t + 0.5 * GRAVITY * t * t,
    };
    const target = queryGrapple(grid, jumpPoint, slabAim);
    expect(target).not.toBeNull();
    if (!target) return;
    expect(target.kind).toBe('surface');
    expect(target.ty).toBe(33);
    expect(target.tx).toBeGreaterThanOrEqual(16);
    expect(target.tx).toBeLessThanOrEqual(22);
    expect(target.ny).toBe(1);
    expect(target.y).toBe(33 * TILE_SIZE + TILE_SIZE + HOOK_SURFACE_OFFSET);
    expect(target.y).toBe(546);
    expect(target.distance).toBeLessThanOrEqual(HOOK_SURFACE_RANGE);
    expect(grid.isAnchor(target.tx, target.ty)).toBe(false);
    expect(grid.isSolid(target.tx, target.ty)).toBe(true);

    // Min-rope hang clears the lobby floor and the swing reach overlaps F1's lip.
    const hangY = target.y + ROPE_MIN_LENGTH;
    expect(hangY).toBe(576);
    expect(hangY + PLAYER_HALF_H).toBeLessThan(f1TopY);
    expect(hangY + PLAYER_HALF_H).toBe(587);
    for (const { tx, ty } of bodyTiles(target.x, hangY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.isSolid(tx, ty), `canopy hang solid (${tx},${ty})`).toBe(false);
    }
    expect(target.x + ROPE_MIN_LENGTH).toBeGreaterThan(23 * TILE_SIZE - PLAYER_HALF_W);
    for (let tx = 23; tx <= 30; tx += 1) {
      expect(grid.isSolid(tx, 40), `F1 landing floor (${tx},40)`).toBe(true);
    }
  });

  it('hooks the four-anchor elevator atrium chain a1 -> a2 -> a3 -> a4 onto F2', () => {
    const a1 = CH302_ROUTE_ANCHORS.a1;
    const a2 = CH302_ROUTE_ANCHORS.a2;
    const a3 = CH302_ROUTE_ANCHORS.a3;
    const a4 = CH302_ROUTE_ANCHORS.a4;
    const f1Edge = { x: 55 * TILE_SIZE + TILE_SIZE - PLAYER_HALF_W, y: 629 };
    expect(f1Edge).toEqual({ x: 891, y: 629 });
    expectTurnTarget(grid, f1Edge, a1, 'F1 edge -> a1', 210);

    const chain = [a1, a2, a3, a4];
    for (let index = 0; index < chain.length - 1; index += 1) {
      const from = chain[index]!;
      const to = chain[index + 1]!;
      const centerDistance = Math.hypot(to.x - from.x, to.y - from.y);
      expect(centerDistance, `climb1 center distance ${index}`).toBeLessThanOrEqual(200);
      expectTurnTarget(grid, hangSidePoint(from, 60), to, `climb1 chain ${index}`, 170);
    }

    // Elevator shaft pit cols 56-63 is open air down to its row-47 hazard.
    for (let tx = 56; tx <= 63; tx += 1) {
      for (let ty = 0; ty <= 46; ty += 1) {
        const expected = COMBAT_ANCHOR_TILES.has(`${tx},${ty}`)
          ? TileKind.Anchor
          : TileKind.Empty;
        expect(grid.tileAt(tx, ty), `atrium shaft (${tx},${ty})`).toBe(expected);
      }
      expect(grid.tileAt(tx, 47)).toBe(TileKind.Hazard);
    }
    // F2 block starts at col 64; a4 sits above col 65 (F2's second column).
    for (let tx = 64; tx <= 83; tx += 1) {
      for (let ty = 29; ty <= 47; ty += 1) {
        expect(grid.isSolid(tx, ty), `F2 core (${tx},${ty})`).toBe(true);
      }
    }
    const hangY = a4.y + ROPE_MIN_LENGTH;
    expect(a4).toMatchObject({ tx: 65, ty: 23, x: 1048, y: 376 });
    expect(hangY).toBe(406);
    expect(hangY + PLAYER_HALF_H).toBeLessThanOrEqual(29 * TILE_SIZE);
    expect(29 * TILE_SIZE - (hangY + PLAYER_HALF_H)).toBe(47);
    expect(tileColumnsForSpan(a4.x, PLAYER_HALF_W)).toEqual([65]);
    for (const { tx, ty } of bodyTiles(a4.x, hangY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.isSolid(tx, ty), `a4 hang solid (${tx},${ty})`).toBe(false);
    }
    expect(grid.isSolid(65, 29)).toBe(true);
    // a1 hangs clear above F1's floor so reeling to min rope lifts the player.
    expect(a1.y + ROPE_MIN_LENGTH + PLAYER_HALF_H).toBeLessThan(40 * TILE_SIZE);
    for (const { tx, ty } of bodyTiles(
      a1.x,
      a1.y + ROPE_MIN_LENGTH,
      PLAYER_HALF_W,
      PLAYER_HALF_H,
    )) {
      expect(grid.isSolid(tx, ty), `a1 hang solid (${tx},${ty})`).toBe(false);
    }
  });

  it('proves climb-2 anchor b1 reachable from F2 and b2 -> b3 onto F3 (bot skips b1)', () => {
    const b1 = CH302_ROUTE_ANCHORS.b1;
    const b2 = CH302_ROUTE_ANCHORS.b2;
    const b3 = CH302_ROUTE_ANCHORS.b3;
    const f2Edge = { x: 83 * TILE_SIZE + TILE_SIZE - PLAYER_HALF_W, y: 453 };
    expect(f2Edge).toEqual({ x: 1339, y: 453 });
    // b1 is offered by the level and structurally reachable from F2's edge even
    // though the bot prefers zipping the gap moth and latching b2 mid-air.
    expectTurnTarget(grid, f2Edge, b1, 'F2 edge -> b1', 210);

    for (const [from, to, label, maxDistance] of [
      [b1, b2, 'b1 -> b2', 150],
      [b2, b3, 'b2 -> b3', 150],
    ] as const) {
      const centerDistance = Math.hypot(to.x - from.x, to.y - from.y);
      expect(centerDistance, `${label} center distance`).toBeLessThanOrEqual(200);
      expectTurnTarget(grid, hangSidePoint(from, 60), to, label, maxDistance);
    }

    // Mid-air b2 latch from just past the moth's slash point over the pit.
    const afterMothSlash = { x: 1420, y: 450 };
    expectTurnTarget(grid, afterMothSlash, b2, 'post-moth -> b2', HOOK_ANCHOR_RANGE);

    // Gap cols 84-90 is open shaft air over its hazard, apart from shaft
    // anchors and F4's slab overhanging cols 86-90 at rows 7-9.
    for (let tx = 84; tx <= 90; tx += 1) {
      for (let ty = 0; ty <= 46; ty += 1) {
        const overhang = tx >= 86 && ty >= 7 && ty <= 9;
        const expected = COMBAT_ANCHOR_TILES.has(`${tx},${ty}`)
          ? TileKind.Anchor
          : overhang
            ? TileKind.Solid
            : TileKind.Empty;
        expect(grid.tileAt(tx, ty), `climb2 shaft (${tx},${ty})`).toBe(expected);
      }
      expect(grid.tileAt(tx, 47)).toBe(TileKind.Hazard);
    }
    // F3 slab rows 19-21, cols 91-97.
    for (let tx = 91; tx <= 97; tx += 1) {
      for (const ty of [19, 20, 21]) {
        expect(grid.isSolid(tx, ty), `F3 slab (${tx},${ty})`).toBe(true);
      }
      expect(grid.tileAt(tx, 18), `F3 air (${tx},18)`).toBe(TileKind.Empty);
    }
    expect(grid.tileAt(91, 18)).toBe(TileKind.Empty);

    const hangY = b3.y + ROPE_MIN_LENGTH;
    expect(b3).toMatchObject({ tx: 91, ty: 14, x: 1464, y: 232 });
    expect(hangY).toBe(262);
    expect(hangY + PLAYER_HALF_H).toBeLessThanOrEqual(19 * TILE_SIZE);
    expect(19 * TILE_SIZE - (hangY + PLAYER_HALF_H)).toBe(31);
    expect(tileColumnsForSpan(b3.x, PLAYER_HALF_W)).toEqual([91]);
    for (const { tx, ty } of bodyTiles(b3.x, hangY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.isSolid(tx, ty), `b3 hang solid (${tx},${ty})`).toBe(false);
    }
    expect(grid.isSolid(91, 19)).toBe(true);
  });

  it('starts the final chain c1 -> c2 -> c3 -> c4 from F3 edge and drops over F4', () => {
    const c1 = CH302_ROUTE_ANCHORS.c1;
    const c2 = CH302_ROUTE_ANCHORS.c2;
    const c3 = CH302_ROUTE_ANCHORS.c3;
    const c4 = CH302_ROUTE_ANCHORS.c4;
    const f3Edge = { x: 91 * TILE_SIZE + PLAYER_HALF_W, y: 293 };
    expect(f3Edge).toEqual({ x: 1461, y: 293 });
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

    // The c3 -> c4 transfer line clears F4's top-left corner (col 86, row 7).
    const edgeX = 86 * TILE_SIZE;
    const edgeY = 7 * TILE_SIZE;
    expect(edgeX).toBe(1376);
    expect(edgeY).toBe(112);
    const hang = hangSidePoint(c3, 60);
    const t = (edgeX - hang.x) / (c4.x - hang.x);
    const lineYAtEdge = hang.y + (c4.y - hang.y) * t;
    expect(lineYAtEdge).toBeLessThan(edgeY - 20);
    expect(lineYAtEdge).toBeCloseTo(83.2, 1);

    // Min-rope hang under c4 sits above F4 col 88 and drops onto the slab.
    const hangY = c4.y + ROPE_MIN_LENGTH;
    expect(c4).toMatchObject({ tx: 88, ty: 2, x: 1416, y: 40 });
    expect(hangY).toBe(70);
    expect(hangY + PLAYER_HALF_H).toBeLessThanOrEqual(7 * TILE_SIZE);
    expect(tileColumnsForSpan(c4.x, PLAYER_HALF_W)).toEqual([88]);
    for (const { tx, ty } of bodyTiles(c4.x, hangY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.isSolid(tx, ty), `c4 hang solid (${tx},${ty})`).toBe(false);
    }
    for (let tx = 86; tx <= 98; tx += 1) {
      for (const ty of [7, 8, 9]) {
        expect(grid.isSolid(tx, ty), `F4 slab (${tx},${ty})`).toBe(true);
      }
    }
    expect(grid.isSolid(88, 7)).toBe(true);
  });

  it('keeps every floor separation beyond the jump apex so the tower must be climbed by anchors', () => {
    const apexHeight = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY);
    const checkpoints = createCh302Level().checkpoints;
    // start -> cp1 rises 48px even though the surface hook bridges it; the rest climb 160-192px.
    expect(apexHeight).toBeLessThan(3 * TILE_SIZE);
    expect(checkpoints[0]!.y - checkpoints[1]!.y).toBe(48);
    expect(checkpoints[1]!.y - checkpoints[2]!.y).toBe(176);
    expect(checkpoints[2]!.y - checkpoints[3]!.y).toBe(160);
    expect(checkpoints[3]!.y - checkpoints[4]!.y).toBe(192);
    for (let index = 2; index < checkpoints.length; index += 1) {
      expect(checkpoints[index - 1]!.y - checkpoints[index]!.y).toBeGreaterThan(apexHeight);
    }
  });
});

describe('CH.3-02 checkpoints, lore and goal', () => {
  it('defines start, cp1, cp2, cp3, cp4 with exact coordinates and spawn at start', () => {
    const level = createCh302Level();
    expect(level.checkpoints).toEqual(EXPECTED_CHECKPOINTS);
    expect(level.checkpoints.map((cp) => cp.id)).toEqual([
      'start',
      'cp1',
      'cp2',
      'cp3',
      'cp4',
    ]);
    expect(level.spawn).toEqual({ x: 72, y: 677 });
    expect(level.spawn).toEqual({
      x: level.checkpoints[0]!.x,
      y: level.checkpoints[0]!.y,
    });
    expect(CH302_CHECKPOINT_SPECS.map((spec) => spec.id)).toEqual([
      'start',
      'cp1',
      'cp2',
      'cp3',
      'cp4',
    ]);
    for (let index = 0; index < level.checkpoints.length; index += 1) {
      const cp = level.checkpoints[index]!;
      const spec = CH302_CHECKPOINT_SPECS[index]!;
      expect(cp.x).toBe(spec.col * TILE_SIZE + TILE_SIZE / 2);
      expect(cp.y).toBe(spec.groundRow * TILE_SIZE - PLAYER_HALF_H);
      expect(cp.hookCollected).toBeUndefined();
    }
  });

  it('places every checkpoint on solid ground with clear 10x22 body cells, adjacent floor and depth', () => {
    const level = createCh302Level();
    const { grid } = level;
    for (const cp of level.checkpoints) {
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
      const cells = bodyTiles(cp.x, cp.y, PLAYER_HALF_W, PLAYER_HALF_H);
      expect(cells.length, `${label} body cells`).toBeGreaterThanOrEqual(2);
      for (const { tx, ty } of cells) {
        expect(grid.tileAt(tx, ty), `${label} body (${tx},${ty})`).toBe(TileKind.Empty);
        expect(grid.isSolid(tx, ty), `${label} body solid (${tx},${ty})`).toBe(false);
      }
      for (const ty of [groundRow - 2, groundRow - 1]) {
        expect(grid.tileAt(col, ty), `${label} column (${col},${ty})`).toBe(TileKind.Empty);
      }
      for (const depth of [1, 2]) {
        expect(grid.isSolid(col, groundRow + depth), `${label} floor depth ${depth}`).toBe(true);
      }
      for (const ty of [groundRow - 5, groundRow - 4, groundRow - 3]) {
        expect(grid.isSolid(col, ty), `${label} headroom (${col},${ty})`).toBe(false);
        expect(grid.tileAt(col, ty), `${label} headroom empty (${col},${ty})`).toBe(
          TileKind.Empty,
        );
      }
    }
  });

  it('spaces checkpoints up the tower with strictly decreasing y and meaningful vertical progress', () => {
    const checkpoints = createCh302Level().checkpoints;
    for (let index = 1; index < checkpoints.length; index += 1) {
      const prev = checkpoints[index - 1]!;
      const current = checkpoints[index]!;
      expect(current.y, `${current.id} higher than ${prev.id}`).toBeLessThan(prev.y);
      const distance = Math.hypot(current.x - prev.x, current.y - prev.y);
      expect(distance, `${prev.id} -> ${current.id} spacing`).toBeGreaterThanOrEqual(150);
    }
    expect(checkpoints[0]!.y - checkpoints[1]!.y).toBe(48);
    expect(checkpoints[1]!.y - checkpoints[2]!.y).toBe(176);
    expect(checkpoints[2]!.y - checkpoints[3]!.y).toBe(160);
    expect(checkpoints[3]!.y - checkpoints[4]!.y).toBe(192);
    const totalClimb = checkpoints[0]!.y - checkpoints[4]!.y;
    expect(totalClimb).toBe(576);
    expect(totalClimb / TILE_SIZE).toBe(36);
    // The final chain hooks left over the atrium before dropping onto F4.
    expect(checkpoints[4]!.x).toBeLessThan(checkpoints[3]!.x);
    // The route overall drifts right from the service bay to the top-deck end.
    expect(checkpoints[4]!.x).toBeGreaterThan(checkpoints[0]!.x);
    expect(Math.floor(checkpoints[4]!.x / TILE_SIZE)).toBeGreaterThan(
      Math.floor(checkpoints[1]!.x / TILE_SIZE),
    );
  });

  it('defines exactly the two required lore triggers at standing height before the goal', () => {
    const level = createCh302Level();
    expect(CH302_LORE_TRIGGERS).toEqual(EXPECTED_LORE);
    expect(level.lore).toEqual(EXPECTED_LORE);
    expect(level.lore).toHaveLength(2);
    expect(level.lore!.map((lore) => lore.id)).toEqual(['ch3-02-log', 'ch3-02-sign']);
    expect(level.lore![0]!.text).toBe(
      '관리 시스템: 침입자를 관리자 보호 구역으로 유도 중.',
    );
    expect(level.lore![1]!.text).toBe('최상층 — 관리자 전용');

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
    // Log sits on the lower lobby / server hall F1; sign sits on top deck F4.
    const logCol = Math.floor(log!.x / TILE_SIZE);
    expect(logCol).toBeGreaterThanOrEqual(23);
    expect(logCol).toBeLessThanOrEqual(55);
    expect(log!.y).toBe(40 * TILE_SIZE - PLAYER_HALF_H);
    expect(log!.y).toBe(629);
    expect(log!.kind).toBe('log');
    const signCol = Math.floor(sign!.x / TILE_SIZE);
    expect(signCol).toBeGreaterThanOrEqual(86);
    expect(signCol).toBeLessThanOrEqual(98);
    expect(sign!.y).toBe(7 * TILE_SIZE - PLAYER_HALF_H);
    expect(sign!.y).toBe(101);
    expect(sign!.kind).toBe('sign');
    expect(log!.y).toBeGreaterThan(sign!.y);
    // Both sit on managed floors between checkpoints, in route order.
    expect(log!.x).toBeGreaterThan(level.checkpoints[1]!.x);
    expect(log!.x).toBeLessThan(level.checkpoints[2]!.x);
    expect(sign!.x).toBeGreaterThan(level.checkpoints[4]!.x);
    expect(sign!.x).toBeLessThan(level.goalTile.x);
  });

  it('places a single non-solid Goal tile on the F4 floor directly above solid ground and near the deck end', () => {
    const level = createCh302Level();
    expect(CH302_GOAL_TILE).toEqual({ tx: 96, ty: 6 });
    expect(level.goalTile).toEqual({
      tx: 96,
      ty: 6,
      x: 96 * TILE_SIZE + TILE_SIZE / 2,
      y: 6 * TILE_SIZE + TILE_SIZE / 2,
    });
    expect(level.goalTile.x).toBe(1544);
    expect(level.goalTile.y).toBe(104);
    const { grid } = level;
    expect(grid.tileAt(96, 6)).toBe(TileKind.Goal);
    expect(grid.isSolid(96, 6)).toBe(false);
    expect(grid.isHazard(96, 6)).toBe(false);
    let goalCount = 0;
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (grid.tileAt(tx, ty) === TileKind.Goal) {
          goalCount += 1;
          expect({ tx, ty }).toEqual({ tx: 96, ty: 6 });
        }
      }
    }
    expect(goalCount).toBe(1);
    expect(grid.tileAt(96, 7)).toBe(TileKind.Solid);
    for (let tx = 86; tx <= 98; tx += 1) {
      for (const ty of [7, 8, 9]) {
        expect(grid.isSolid(tx, ty), `F4 goal floor (${tx},${ty})`).toBe(true);
      }
    }
    for (const tx of [95, 96, 97]) {
      expect(grid.tileAt(tx, 5), `above goal (${tx},5)`).toBe(TileKind.Empty);
      if (tx !== 96) expect(grid.tileAt(tx, 6), `beside goal (${tx},6)`).toBe(TileKind.Empty);
    }
    // G is near the deck's right end (cols 97-98 remain to its right).
    expect(96).toBeGreaterThanOrEqual(86 + 8);
    expect(98 - 96).toBe(2);

    // Standing at the goal column overlaps the goal tile with a clear body.
    const standX = 96 * TILE_SIZE + TILE_SIZE / 2;
    const standY = 7 * TILE_SIZE - PLAYER_HALF_H;
    expect(standY).toBe(101);
    expect(Math.abs(standX - level.goalTile.x)).toBeLessThanOrEqual(PLAYER_HALF_W);
    for (const { tx, ty } of bodyTiles(standX, standY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.isSolid(tx, ty), `goal stand body (${tx},${ty})`).toBe(false);
    }
    expect(standY - PLAYER_HALF_H).toBeLessThan((6 + 1) * TILE_SIZE);
    expect(standY + PLAYER_HALF_H).toBeGreaterThan(6 * TILE_SIZE);
    expect(grid.isHazard(96, 6)).toBe(false);
  });
});

describe('CH.3-02 enemies', () => {
  const level = createCh302Level();
  const { grid } = level;

  it('spawns eight mixed enemies in documented order with assigned ids and home fields', () => {
    expect(CH302_LEVEL_ENEMIES).toEqual(EXPECTED_ENEMIES);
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
    for (const spawn of CH302_LEVEL_ENEMIES) counts[spawn.type] += 1;
    expect(counts).toEqual({ crawler: 2, turret: 2, moth: 1, drone: 3 });
    expect(counts.drone).toBeGreaterThanOrEqual(2);

    const entities = createEnemyEntities(level.enemies);
    expect(entities.map((enemy) => enemy.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(entities.map((enemy) => enemy.type)).toEqual(level.enemies!.map((e) => e.type));
    for (const spawn of CH302_LEVEL_ENEMIES) {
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
    const expectedGroundRows = [40, 29];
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
        expect(
          grid.tileAt(tx, groundRow - 1),
          `${label} patrol clearance (${tx},${groundRow - 1})`,
        ).toBe(TileKind.Empty);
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

  it('places both turrets on raised two-tile ledges with clear bodies, out of checkpoint range', () => {
    const turrets = (level.enemies ?? []).filter((spawn) => spawn.type === 'turret');
    expect(turrets).toEqual([
      { type: 'turret', x: 760, y: 598 },
      { type: 'turret', x: 1288, y: 422 },
    ]);
    const ledgeSpecs = [
      {
        cols: [45, 49],
        topRow: 38,
        deckRow: 40,
        bodyCols: [47],
        bodyRows: [36, 37],
      },
      {
        cols: [78, 82],
        topRow: 27,
        deckRow: 29,
        bodyCols: [80],
        bodyRows: [25, 26],
      },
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
        // Ledge is backed by the deck floor underneath and open air above.
        expect(grid.isSolid(tx, spec.topRow + 2), `${label} ledge base (${tx})`).toBe(true);
        expect(grid.tileAt(tx, spec.topRow - 1), `${label} ledge air (${tx})`).toBe(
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
      expect(tileColumnsForSpan(spawn.x, halfW)).toEqual([...spec.bodyCols]);
      expect(Math.floor((spawn.y - halfH) / TILE_SIZE)).toBe(spec.bodyRows[0]);
      expect(Math.floor((spawn.y + halfH - 1e-6) / TILE_SIZE)).toBe(spec.bodyRows[1]);
      expect((spec.deckRow - spec.topRow) * TILE_SIZE).toBe(32);
      expect((JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY)).toBeGreaterThan(32);
      for (const cp of level.checkpoints) {
        const dx = Math.abs(cp.x - spawn.x);
        const dy = Math.abs(cp.y - spawn.y);
        expect(dx <= 210 && dy <= 80, `${label} range to ${cp.id}`).toBe(false);
      }
    }
  });

  it('places the moth in the climbing-shaft gap and the three drones over decks near anchors', () => {
    const enemies = level.enemies ?? [];
    const moth = enemies.find((spawn) => spawn.type === 'moth')!;
    expect(moth).toMatchObject({ x: 1416, y: 440, homeX: 1416, homeY: 440 });
    const mothCol = Math.floor(moth.x / TILE_SIZE);
    expect(mothCol).toBe(88);
    expect(mothCol).toBeGreaterThan(83);
    expect(mothCol).toBeLessThan(91);
    for (let ty = Math.floor(moth.y / TILE_SIZE); ty <= 46; ty += 1) {
      expect(grid.isSolid(mothCol, ty), `moth gap air (${mothCol},${ty})`).toBe(false);
    }
    expect(grid.isHazard(mothCol, 47)).toBe(true);
    // Moth is within zipping range from F2's right edge over the right-hand pit.
    const f2Edge = { x: 83 * TILE_SIZE + TILE_SIZE - PLAYER_HALF_W, y: 453 };
    const mothPoint = { x: moth.x, y: moth.y - ENEMY_CONFIGS.moth.halfH * 0.5 };
    expect(Math.hypot(mothPoint.x - f2Edge.x, mothPoint.y - f2Edge.y)).toBeLessThanOrEqual(125);

    const drones = enemies.filter((spawn) => spawn.type === 'drone');
    expect(drones).toHaveLength(3);
    const expectedDroneHomes = [
      { x: 1136, y: 340, deckRow: 29 },
      { x: 1536, y: 180, deckRow: 19 },
      { x: 1536, y: 52, deckRow: 7 },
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

describe('CH.3-02 hazards and tower interior geometry', () => {
  const level = createCh302Level();
  const { grid } = level;

  it('lists the three bounded bottom-row hazard pits (33 tiles) and nowhere else', () => {
    const expectedHazardCols = HAZARD_CLUSTERS.flatMap(([from, to]) => rangeInclusive(from, to));
    expect(expectedHazardCols).toHaveLength(33);
    expect(new Set(expectedHazardCols).size).toBe(33);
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

  it('shapes the service bay D0, ceilings and lobby F1 without accidental blocking walls', () => {
    // Service bay D0: cols 1-12 rows 43-47 solid, open room rows 34-42, ceiling row 33.
    for (let tx = 1; tx <= 12; tx += 1) {
      for (let ty = 43; ty <= 47; ty += 1) {
        expect(grid.isSolid(tx, ty), `D0 solid (${tx},${ty})`).toBe(true);
      }
      for (let ty = 34; ty <= 42; ty += 1) {
        expect(grid.tileAt(tx, ty), `D0 room air (${tx},${ty})`).toBe(TileKind.Empty);
      }
      expect(grid.tileAt(tx, 33), `D0 ceiling (${tx},33)`).toBe(TileKind.Solid);
      for (let ty = 0; ty <= 32; ty += 1) {
        expect(grid.tileAt(tx, ty), `D0 upper air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    // Lobby F1: cols 23-55 rows 40-47 solid, open hall rows 32-39 (except ledge/ceiling).
    for (let tx = 23; tx <= 55; tx += 1) {
      for (let ty = 40; ty <= 47; ty += 1) {
        expect(grid.isSolid(tx, ty), `F1 solid (${tx},${ty})`).toBe(true);
      }
      for (let ty = 0; ty <= 30; ty += 1) {
        expect(grid.tileAt(tx, ty), `F1 upper air (${tx},${ty})`).toBe(TileKind.Empty);
      }
      expect(grid.tileAt(tx, 31), `F1 ceiling row 31 (${tx})`).toBe(
        tx >= 26 && tx <= 38 ? TileKind.Solid : TileKind.Empty,
      );
      for (let ty = 32; ty <= 37; ty += 1) {
        expect(grid.tileAt(tx, ty), `F1 hall air (${tx},${ty})`).toBe(TileKind.Empty);
      }
      for (const ty of [38, 39]) {
        expect(grid.tileAt(tx, ty), `F1 row ${ty} (${tx})`).toBe(
          tx >= 45 && tx <= 49 ? TileKind.Solid : TileKind.Empty,
        );
      }
    }
    expect(grid.tileAt(56, 40), 'F1 right edge opens to the atrium').toBe(TileKind.Empty);
    expect(grid.tileAt(22, 40)).toBe(TileKind.Empty);
    expect(grid.tileAt(23, 40)).toBe(TileKind.Solid);
  });

  it('shapes server deck F2, the upper scaffold F3 and top deck F4 without softlocks', () => {
    // F2 block cols 64-83 rows 29-47 solid; ledge cols 78-82 rows 27-28.
    for (let tx = 64; tx <= 83; tx += 1) {
      for (let ty = 29; ty <= 47; ty += 1) {
        expect(grid.isSolid(tx, ty), `F2 core (${tx},${ty})`).toBe(true);
      }
      for (let ty = 0; ty <= 21; ty += 1) {
        expect(grid.tileAt(tx, ty), `F2 upper air (${tx},${ty})`).toBe(
          tx === 80 && ty === 8 ? TileKind.Anchor : TileKind.Empty,
        );
      }
      for (let ty = 22; ty <= 24; ty += 1) {
        expect(grid.tileAt(tx, ty), `F2 row ${ty} (${tx})`).toBe(
          tx === 65 && ty === 23 ? TileKind.Anchor : TileKind.Empty,
        );
      }
      for (let ty = 25; ty <= 26; ty += 1) {
        expect(grid.tileAt(tx, ty), `F2 row ${ty} (${tx})`).toBe(TileKind.Empty);
      }
      for (const ty of [27, 28]) {
        expect(grid.tileAt(tx, ty), `F2 ledge (${tx},${ty})`).toBe(
          tx >= 78 && tx <= 82 ? TileKind.Solid : TileKind.Empty,
        );
      }
    }
    expect(grid.tileAt(63, 29)).toBe(TileKind.Empty);
    expect(grid.tileAt(84, 29)).toBe(TileKind.Empty);

    // Upper scaffold F3 slab cols 91-97 rows 19-21 solid.
    for (let tx = 91; tx <= 97; tx += 1) {
      for (const ty of [19, 20, 21]) {
        expect(grid.isSolid(tx, ty), `F3 slab (${tx},${ty})`).toBe(true);
      }
      for (let ty = 0; ty <= 18; ty += 1) {
        const f4Overhang = ty >= 7 && ty <= 9;
        const expected = tx === 91 && ty === 14
          ? TileKind.Anchor
          : f4Overhang
            ? TileKind.Solid
            : tx === 96 && ty === 6
              ? TileKind.Goal
              : TileKind.Empty;
        expect(grid.tileAt(tx, ty), `F3 headroom (${tx},${ty})`).toBe(expected);
      }
      for (let ty = 22; ty <= 46; ty += 1) {
        expect(grid.tileAt(tx, ty), `F3 below air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    expect(grid.tileAt(90, 19)).toBe(TileKind.Empty);
    expect(grid.tileAt(98, 19)).toBe(TileKind.Empty);

    // Top deck F4 slab cols 86-98 rows 7-9 solid; sky/atrium tiles above/below exact.
    for (let tx = 86; tx <= 98; tx += 1) {
      for (const ty of [7, 8, 9]) {
        expect(grid.isSolid(tx, ty), `F4 slab (${tx},${ty})`).toBe(true);
      }
      for (let ty = 0; ty <= 6; ty += 1) {
        let expected: TileKind = TileKind.Empty;
        if (tx === 88 && ty === 2) expected = TileKind.Anchor;
        if (tx === 96 && ty === 6) expected = TileKind.Goal;
        expect(grid.tileAt(tx, ty), `F4 sky (${tx},${ty})`).toBe(expected);
      }
    }
    // Right-hand shaft columns 84-90 rows 0-46 are open shaft air over the
    // hazard pit, apart from shaft anchors and F4's slab overhang (cols 86-90,
    // rows 7-9).
    for (let tx = 84; tx <= 90; tx += 1) {
      for (let ty = 0; ty <= 46; ty += 1) {
        const overhang = tx >= 86 && ty >= 7 && ty <= 9;
        const expected = COMBAT_ANCHOR_TILES.has(`${tx},${ty}`)
          ? TileKind.Anchor
          : overhang
            ? TileKind.Solid
            : TileKind.Empty;
        expect(grid.tileAt(tx, ty), `right shaft (${tx},${ty})`).toBe(expected);
      }
    }
    // Columns 86-98 between F4 and F3 (rows 10-18) only hold C1/B3 anchors.
    for (let tx = 86; tx <= 98; tx += 1) {
      for (let ty = 10; ty <= 18; ty += 1) {
        const anchorHere =
          (tx === 88 && ty === 16) || (tx === 91 && ty === 14);
        expect(grid.tileAt(tx, ty), `atrium between F3/F4 (${tx},${ty})`).toBe(
          anchorHere ? TileKind.Anchor : TileKind.Empty,
        );
      }
    }
    expect(grid.tileAt(85, 7)).toBe(TileKind.Empty);
    expect(grid.tileAt(85, 9)).toBe(TileKind.Empty);
    expect(grid.tileAt(99, 7)).toBe(TileKind.Solid);
    for (let ty = 10; ty <= 46; ty += 1) {
      expect(grid.tileAt(98, ty), `right shaft edge col 98 row ${ty}`).toBe(TileKind.Empty);
    }
  });
});
