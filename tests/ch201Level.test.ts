import { describe, expect, it } from 'vitest';
import { ENEMY_CONFIGS } from '../src/gameplay/combat/enemies';
import { TileGrid, TileKind, raycastSolid } from '../src/gameplay/collision/TileGrid';
import {
  AIR_ACCEL,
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
  CH201_ANCHORS,
  CH201_CHECKPOINT_SPECS,
  CH201_COLS,
  CH201_HAZARD_CLUSTERS,
  CH201_LEVEL_ANCHORS,
  CH201_LEVEL_ENEMIES,
  CH201_LEVEL_LORE,
  CH201_LEVEL_ROWS,
  CH201_ROWS,
  createCh201Level,
} from '../src/gameplay/level/ch201Level';
import type { EnemySpawn, LevelCheckpoint, LevelData } from '../src/gameplay/level/types';

const COLS = 120;
const ROWS = 34;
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
  { tx: 115, ty: 4, x: 1848, y: 72 },
  { tx: 110, ty: 8, x: 1768, y: 136 },
  { tx: 103, ty: 9, x: 1656, y: 152 },
  { tx: 61, ty: 14, x: 984, y: 232 },
  { tx: 101, ty: 14, x: 1624, y: 232 },
  { tx: 57, ty: 16, x: 920, y: 264 },
  { tx: 68, ty: 16, x: 1096, y: 264 },
  { tx: 54, ty: 19, x: 872, y: 312 },
  { tx: 99, ty: 19, x: 1592, y: 312 },
  { tx: 37, ty: 22, x: 600, y: 360 },
];

const EXPECTED_CHECKPOINTS: readonly LevelCheckpoint[] = [
  { id: 'start', x: 40, y: 469 },
  { id: 'cp1', x: 648, y: 437 },
  { id: 'cp2', x: 1160, y: 405 },
  { id: 'cp3', x: 1672, y: 213 },
];

const EXPECTED_ENEMIES: readonly EnemySpawn[] = [
  { type: 'drone', x: 240, y: 420, homeX: 240, homeY: 420 },
  { type: 'crawler', x: 784, y: 441, patrolMinX: 768, patrolMaxX: 800 },
  { type: 'moth', x: 1272, y: 320, homeX: 1272, homeY: 320 },
  { type: 'crawler', x: 1360, y: 409, patrolMinX: 1344, patrolMaxX: 1376 },
  { type: 'turret', x: 1448, y: 342 },
  { type: 'drone', x: 1712, y: 170, homeX: 1712, homeY: 170 },
  { type: 'drone', x: 1756, y: 166, homeX: 1756, homeY: 166 },
];

const EXPECTED_LORE = [
  {
    id: 'ch2-01-sign',
    kind: 'sign' as const,
    text: '관리 시설 확장 현장 — 관리 범위 확대',
    x: 88,
    y: 469,
  },
  {
    id: 'ch2-01-log',
    kind: 'log' as const,
    text: '작업 로그: 지하 보호 구역 공사 완료. 지상 출입 제한.',
    x: 1208,
    y: 405,
  },
];

const EXPECTED_HAZARD_COLS = CH201_HAZARD_CLUSTERS.flatMap(([from, to]) => {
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

function anchorByTile(grid: TileGrid, tx: number, ty: number) {
  const anchor = grid.anchors.find((candidate) => candidate.tx === tx && candidate.ty === ty);
  if (!anchor) throw new Error(`missing anchor (${tx},${ty})`);
  return anchor;
}

function hangPoint(anchor: { x: number; y: number }, length = ROPE_MIN_LENGTH) {
  return { x: anchor.x, y: anchor.y + length };
}

/** Point on the min-rope circle `degrees` below the rightward +x axis. */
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

/** Horizontal air-control travel from rest when holding right for `airTime` seconds. */
function airDriftRightFromRest(airTime: number): number {
  const ramp = RUN_SPEED / AIR_ACCEL;
  if (airTime <= ramp) return 0.5 * AIR_ACCEL * airTime * airTime;
  return (
    0.5 * AIR_ACCEL * ramp * ramp +
    RUN_SPEED * (airTime - ramp)
  );
}

describe('CH.2-01 level data and tiles', () => {
  it('is a 120x34 (1920x544 px) swing stage with the CH.2-01 id/name and no hook pickup or boss', () => {
    const level: LevelData = createCh201Level();
    expect(level.id).toBe('ch2-01');
    expect(level.name).toBe('CH.2-01 멈춘 공사장');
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
    expect(CH201_COLS).toBe(COLS);
    expect(CH201_ROWS).toBe(ROWS);
  });

  it('returns independent level instances per call', () => {
    const first = createCh201Level();
    const second = createCh201Level();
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
    expect(second.grid.tileAt(0, 0)).toBe(first.grid.tileAt(0, 0));
  });

  it('exports 34 ASCII rows of 120 characters with only the five supported tile characters', () => {
    expect(CH201_LEVEL_ROWS).toHaveLength(ROWS);
    for (let ty = 0; ty < ROWS; ty += 1) {
      expect(CH201_LEVEL_ROWS[ty]!.length, `row ${ty}`).toBe(COLS);
      for (let tx = 0; tx < COLS; tx += 1) {
        const char = CH201_LEVEL_ROWS[ty]![tx]!;
        expect(CHAR_KIND[char], `unknown char '${char}' at (${tx},${ty})`).toBeDefined();
      }
    }
    const chars = new Set(CH201_LEVEL_ROWS.join('').split(''));
    expect([...chars].sort()).toEqual(['#', '.', 'A', 'G', '^']);
  });

  it('maps every ASCII character to the matching TileKind', () => {
    const { grid } = createCh201Level();
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const char = CH201_LEVEL_ROWS[ty]![tx]!;
        expect(grid.tileAt(tx, ty), `tile (${tx},${ty}) '${char}'`).toBe(CHAR_KIND[char]);
      }
    }
  });

  it('matches the expected tile counts and contains no breakable tiles', () => {
    const charCounts: Record<string, number> = {};
    for (const row of CH201_LEVEL_ROWS) {
      for (const char of row) charCounts[char] = (charCounts[char] ?? 0) + 1;
    }
    expect(charCounts['#']).toBe(803);
    expect(charCounts['.']).toBe(3220);
    expect(charCounts['A']).toBe(10);
    expect(charCounts['^']).toBe(46);
    expect(charCounts['G']).toBe(1);
    expect(Object.keys(charCounts).sort()).toEqual(['#', '.', 'A', 'G', '^']);
    expect(3220 + 803 + 10 + 46 + 1).toBe(COLS * ROWS);
    expect(COLS * ROWS).toBe(4080);

    const { grid } = createCh201Level();
    const kindCounts = new Map<TileKind, number>();
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const kind = grid.tileAt(tx, ty);
        kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
      }
    }
    expect(kindCounts.get(TileKind.Empty)).toBe(3220);
    expect(kindCounts.get(TileKind.Solid)).toBe(803);
    expect(kindCounts.get(TileKind.Anchor)).toBe(10);
    expect(kindCounts.get(TileKind.Hazard)).toBe(46);
    expect(kindCounts.get(TileKind.Goal)).toBe(1);
    expect(kindCounts.get(TileKind.Breakable) ?? 0).toBe(0);
  });

  it('closes the left and right boundaries and keeps the interior sky open (no blocking walls)', () => {
    const { grid } = createCh201Level();
    for (let ty = 0; ty < ROWS; ty += 1) {
      expect(grid.tileAt(0, ty), `left wall row ${ty}`).toBe(TileKind.Solid);
      expect(grid.tileAt(COLS - 1, ty), `right wall row ${ty}`).toBe(TileKind.Solid);
    }
    // Row 0 is open sky along the whole interior; every interior column stays open somewhere.
    for (let tx = 1; tx < COLS - 1; tx += 1) {
      expect(grid.tileAt(tx, 0), `open sky (${tx},0)`).toBe(TileKind.Empty);
      let solidCount = 0;
      for (let ty = 0; ty < ROWS; ty += 1) {
        if (grid.isSolid(tx, ty)) solidCount += 1;
      }
      expect(solidCount, `interior column ${tx} is not a full-height wall`).toBeLessThan(ROWS);
    }
  });

  it('keeps all walkable floors continuous and places the documented landmark structures', () => {
    const { grid } = createCh201Level();
    // Entrance yard: cols 1-18 and 22-24 at ground row 30; barricade cols 9-10 rows 28-29.
    for (let tx = 1; tx <= 18; tx += 1) {
      expect(grid.isSolid(tx, 30), `entrance floor ${tx}`).toBe(true);
    }
    for (let tx = 22; tx <= 24; tx += 1) {
      expect(grid.isSolid(tx, 30), `gap-A approach floor ${tx}`).toBe(true);
    }
    for (let ty = 28; ty <= 29; ty += 1) {
      for (let tx = 9; tx <= 10; tx += 1) {
        expect(grid.tileAt(tx, ty), `barricade (${tx},${ty})`).toBe(TileKind.Solid);
      }
    }
    expect(grid.tileAt(8, 28)).toBe(TileKind.Empty);
    expect(grid.tileAt(11, 28)).toBe(TileKind.Empty);
    // Gap A broken deck slab: cols 28-34 rows 20-21, open air above and below.
    for (let tx = 28; tx <= 34; tx += 1) {
      for (const ty of [20, 21]) {
        expect(grid.tileAt(tx, ty), `slab (${tx},${ty})`).toBe(TileKind.Solid);
      }
      expect(grid.tileAt(tx, 19), `air above slab (${tx},19)`).toBe(TileKind.Empty);
      expect(grid.tileAt(tx, 22), `air below slab (${tx},22)`).toBe(TileKind.Empty);
    }
    // Terrace T1 floor row 28 cols 38-51.
    for (let tx = 38; tx <= 51; tx += 1) {
      for (let ty = 28; ty < ROWS; ty += 1) {
        expect(grid.isSolid(tx, ty), `T1 mass (${tx},${ty})`).toBe(true);
      }
      expect(grid.tileAt(tx, 27), `T1 headroom (${tx},27)`).toBe(TileKind.Empty);
    }
    // Mid work yard T2 floor row 26 cols 70-97.
    for (let tx = 70; tx <= 97; tx += 1) {
      for (let ty = 26; ty < ROWS; ty += 1) {
        expect(grid.isSolid(tx, ty), `T2 mass (${tx},${ty})`).toBe(true);
      }
    }
    // Turret ledge cols 88-91 rows 22-23 (floating, alley rows 24-25 open below).
    for (let tx = 88; tx <= 91; tx += 1) {
      for (const ty of [22, 23]) {
        expect(grid.tileAt(tx, ty), `ledge (${tx},${ty})`).toBe(TileKind.Solid);
      }
      for (const ty of [24, 25]) {
        expect(grid.tileAt(tx, ty), `ledge clearance (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    // Bait step cols 94-96 rows 24-25 sitting on the yard floor row 26.
    for (let tx = 94; tx <= 96; tx += 1) {
      expect(grid.tileAt(tx, 24), `step top (${tx},24)`).toBe(TileKind.Solid);
      expect(grid.tileAt(tx, 25), `step body (${tx},25)`).toBe(TileKind.Solid);
      expect(grid.tileAt(tx, 23), `step air (${tx},23)`).toBe(TileKind.Empty);
      expect(grid.tileAt(tx, 26), `step base floor (${tx},26)`).toBe(TileKind.Solid);
    }
    // Alley cols 92-93 stays open between ledge and step.
    for (let tx = 92; tx <= 93; tx += 1) {
      for (let ty = 22; ty <= 25; ty += 1) {
        expect(grid.tileAt(tx, ty), `alley (${tx},${ty})`).toBe(TileKind.Empty);
      }
      expect(grid.tileAt(tx, 26)).toBe(TileKind.Solid);
    }
    // Tower cols 103-111 rows 14-33 solid; deck top row 14 contiguous.
    for (let tx = 103; tx <= 111; tx += 1) {
      expect(grid.tileAt(tx, 14), `tower top (${tx},14)`).toBe(TileKind.Solid);
      for (let ty = 14; ty < ROWS; ty += 1) {
        expect(grid.isSolid(tx, ty), `tower body (${tx},${ty})`).toBe(true);
      }
      expect(grid.tileAt(tx, 13), `tower headroom (${tx},13)`).toBe(TileKind.Empty);
    }
    // Goal lift platform cols 114-118 rows 8-10, open void below.
    for (let tx = 114; tx <= 118; tx += 1) {
      for (const ty of [8, 9, 10]) {
        expect(grid.tileAt(tx, ty), `platform (${tx},${ty})`).toBe(TileKind.Solid);
      }
      for (let ty = 11; ty <= 32; ty += 1) {
        expect(grid.tileAt(tx, ty), `platform void (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    // Overhead construction cranes / hangers (decorative, far above the route).
    for (let tx = 3; tx <= 18; tx += 1) {
      expect(grid.tileAt(tx, 2), `entrance jib (${tx},2)`).toBe(TileKind.Solid);
    }
    for (let tx = 72; tx <= 92; tx += 1) {
      expect(grid.tileAt(tx, 2), `yard jib (${tx},2)`).toBe(TileKind.Solid);
    }
    for (let tx = 103; tx <= 116; tx += 1) {
      expect(grid.tileAt(tx, 1), `tower crane jib (${tx},1)`).toBe(TileKind.Solid);
    }
    for (let ty = 1; ty <= 8; ty += 1) {
      expect(grid.tileAt(103, ty), `crane mast (103,${ty})`).toBe(TileKind.Solid);
    }
    for (let ty = 2; ty <= 7; ty += 1) {
      expect(grid.tileAt(110, ty), `F1 hanger (110,${ty})`).toBe(TileKind.Solid);
    }
    for (let ty = 2; ty <= 3; ty += 1) {
      expect(grid.tileAt(115, ty), `F2 hanger (115,${ty})`).toBe(TileKind.Solid);
    }
  });
});

describe('CH.2-01 anchors', () => {
  it('lists exactly ten anchors in row-major order matching grid.anchors and the named export', () => {
    const { grid } = createCh201Level();
    expect(CH201_LEVEL_ANCHORS).toEqual(EXPECTED_ANCHORS.map(({ tx, ty }) => ({ tx, ty })));
    expect(CH201_LEVEL_ANCHORS).toHaveLength(10);
    expect(grid.anchors).toEqual(EXPECTED_ANCHORS);
    expect(grid.anchors.map(({ tx, ty }) => ({ tx, ty }))).toEqual(CH201_LEVEL_ANCHORS);
    for (let index = 1; index < grid.anchors.length; index += 1) {
      const prev = grid.anchors[index - 1]!;
      const current = grid.anchors[index]!;
      const inOrder = prev.ty < current.ty || (prev.ty === current.ty && prev.tx < current.tx);
      expect(inOrder, `anchor ${index} row-major order`).toBe(true);
    }
    expect(CH201_ANCHORS.a0).toEqual({ tx: 37, ty: 22, x: 600, y: 360 });
    expect(CH201_ANCHORS.a1).toEqual({ tx: 54, ty: 19, x: 872, y: 312 });
    expect(CH201_ANCHORS.a2).toEqual({ tx: 57, ty: 16, x: 920, y: 264 });
    expect(CH201_ANCHORS.a3).toEqual({ tx: 61, ty: 14, x: 984, y: 232 });
    expect(CH201_ANCHORS.a4).toEqual({ tx: 68, ty: 16, x: 1096, y: 264 });
    expect(CH201_ANCHORS.d1).toEqual({ tx: 99, ty: 19, x: 1592, y: 312 });
    expect(CH201_ANCHORS.d2).toEqual({ tx: 101, ty: 14, x: 1624, y: 232 });
    expect(CH201_ANCHORS.d3).toEqual({ tx: 103, ty: 9, x: 1656, y: 152 });
    expect(CH201_ANCHORS.f1).toEqual({ tx: 110, ty: 8, x: 1768, y: 136 });
    expect(CH201_ANCHORS.f2).toEqual({ tx: 115, ty: 4, x: 1848, y: 72 });
  });

  it('keeps every anchor tile solid and hookable', () => {
    const { grid } = createCh201Level();
    for (const anchor of grid.anchors) {
      const label = `anchor (${anchor.tx},${anchor.ty})`;
      expect(grid.tileAt(anchor.tx, anchor.ty), label).toBe(TileKind.Anchor);
      expect(grid.isAnchor(anchor.tx, anchor.ty), label).toBe(true);
      expect(grid.isSolid(anchor.tx, anchor.ty), label).toBe(true);
    }
  });
});

describe('CH.2-01 checkpoints', () => {
  it('spawns at the start checkpoint and lists start, cp1, cp2 and cp3 in ascending order', () => {
    const level = createCh201Level();
    expect(level.checkpoints).toEqual(EXPECTED_CHECKPOINTS);
    expect(level.checkpoints.map((cp) => cp.id)).toEqual(['start', 'cp1', 'cp2', 'cp3']);
    expect(level.spawn).toEqual({ x: level.checkpoints[0]!.x, y: level.checkpoints[0]!.y });
    expect(level.spawn).toEqual({ x: 40, y: 469 });
    expect(CH201_CHECKPOINT_SPECS.map((spec) => spec.id)).toEqual([
      'start',
      'cp1',
      'cp2',
      'cp3',
    ]);
    for (let index = 1; index < level.checkpoints.length; index += 1) {
      expect(level.checkpoints[index]!.x).toBeGreaterThan(level.checkpoints[index - 1]!.x);
      expect(level.checkpoints[index]!.y).toBeLessThan(level.checkpoints[index - 1]!.y);
    }
    for (let index = 1; index < level.checkpoints.length; index += 1) {
      expect(level.checkpoints[index]!.x - level.checkpoints[index - 1]!.x).toBeGreaterThanOrEqual(
        512,
      );
    }
  });

  it('places every checkpoint on solid ground with clear body tiles, feet on the tile top and solid floor below', () => {
    const level = createCh201Level();
    for (const spec of CH201_CHECKPOINT_SPECS) {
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
      const bottomY = checkpoint.y + PLAYER_HALF_H;
      expect(bottomY, `${label} feet line`).toBe(spec.groundRow * TILE_SIZE);
      for (const ty of [spec.groundRow - 2, spec.groundRow - 1]) {
        expect(level.grid.tileAt(spec.col, ty), `${label} body (${spec.col},${ty})`).toBe(
          TileKind.Empty,
        );
        expect(level.grid.isSolid(spec.col, ty), `${label} solid (${spec.col},${ty})`).toBe(false);
      }
      expect(level.grid.tileAt(spec.col, spec.groundRow), `${label} floor`).toBe(TileKind.Solid);
      for (const tx of [spec.col - 1, spec.col + 1]) {
        expect(level.grid.isSolid(tx, spec.groundRow), `${label} adjacent (${tx})`).toBe(true);
      }
      for (const depth of [1, 2]) {
        expect(
          level.grid.isSolid(spec.col, spec.groundRow + depth),
          `${label} floor depth ${depth}`,
        ).toBe(true);
      }
      // Generous empty headroom above each checkpoint.
      for (let ty = spec.groundRow - 6; ty <= spec.groundRow - 1; ty += 1) {
        expect(level.grid.tileAt(spec.col, ty), `${label} headroom (${spec.col},${ty})`).toBe(
          TileKind.Empty,
        );
      }
      // Checkpoint columns never contain hazards.
      for (let ty = 0; ty < ROWS; ty += 1) {
        expect(level.grid.isHazard(spec.col, ty), `${label} hazard-free col row ${ty}`).toBe(
          false,
        );
      }
    }
  });
});

describe('CH.2-01 lore triggers', () => {
  it('exports exactly the two required lore triggers with exact ids, kinds, texts and coordinates', () => {
    const level = createCh201Level();
    expect(level.lore).toEqual(EXPECTED_LORE);
    expect(level.lore).toHaveLength(2);
    expect(CH201_LEVEL_LORE).toEqual(EXPECTED_LORE);
    expect(new Set(EXPECTED_LORE.map((trigger) => trigger.id)).size).toBe(2);
    expect(level.lore!.map((trigger) => trigger.id)).toEqual(['ch2-01-sign', 'ch2-01-log']);
    expect(level.lore!.map((trigger) => trigger.kind)).toEqual(['sign', 'log']);
    expect(level.lore![0]!.text).toBe('관리 시설 확장 현장 — 관리 범위 확대');
    expect(level.lore![1]!.text).toBe('작업 로그: 지하 보호 구역 공사 완료. 지상 출입 제한.');
  });

  it('places both lore triggers at natural walking spots on solid ground before the goal, in route order', () => {
    const level = createCh201Level();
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
    }
    const [sign, log] = level.lore!;
    expect(sign!.x).toBeGreaterThan(level.checkpoints[0]!.x);
    expect(sign!.x).toBeLessThan(level.checkpoints[1]!.x);
    expect(log!.x).toBeGreaterThan(level.checkpoints[2]!.x);
    expect(log!.x).toBeLessThan(level.checkpoints[3]!.x);
    expect(log!.x).toBeGreaterThan(sign!.x);
    expect(log!.x).toBeLessThan(level.goalTile.x);
    // The sign sits just inside the entrance yard, the log just inside the mid yard.
    expect(Math.floor(sign!.x / TILE_SIZE)).toBe(5);
    expect(Math.floor(log!.x / TILE_SIZE)).toBe(75);
  });
});

describe('CH.2-01 enemies', () => {
  it('defines seven enemies in order: drone, crawler, moth, crawler, turret, drone, drone', () => {
    const level = createCh201Level();
    expect(CH201_LEVEL_ENEMIES).toEqual(EXPECTED_ENEMIES);
    expect(level.enemies).toEqual(EXPECTED_ENEMIES);
    expect(level.enemies).toHaveLength(7);
    const typeCounts: Record<EnemySpawn['type'], number> = {
      crawler: 0,
      turret: 0,
      moth: 0,
      drone: 0,
    };
    for (const spawn of level.enemies!) typeCounts[spawn.type] += 1;
    expect(typeCounts).toEqual({ crawler: 2, turret: 1, moth: 1, drone: 3 });
    expect(level.enemies!.map((spawn) => spawn.type)).toEqual([
      'drone',
      'crawler',
      'moth',
      'crawler',
      'turret',
      'drone',
      'drone',
    ]);
    // Enemy ids are assigned 1..7 in this spawn order; verify the relevant configs.
    expect(ENEMY_CONFIGS.drone).toMatchObject({ halfW: 7, halfH: 6, maxHp: 3, grapple: 'light' });
    expect(ENEMY_CONFIGS.crawler).toMatchObject({ halfW: 7, halfH: 7, maxHp: 3 });
    expect(ENEMY_CONFIGS.moth).toMatchObject({ halfW: 7, halfH: 6, maxHp: 2 });
    expect(ENEMY_CONFIGS.turret).toMatchObject({ halfW: 8, halfH: 10, maxHp: 4, guarded: true });
  });

  it('keeps every enemy spawn body inside empty, in-bounds tiles', () => {
    const level = createCh201Level();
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
    const level = createCh201Level();
    for (const spawn of level.enemies!) {
      for (const checkpoint of level.checkpoints) {
        const distance = Math.hypot(spawn.x - checkpoint.x, spawn.y - checkpoint.y);
        expect(
          distance,
          `${spawn.type} (${spawn.x},${spawn.y}) vs ${checkpoint.id}`,
        ).toBeGreaterThanOrEqual(48);
      }
    }
    // The first drone cannot aggro the player standing at the start checkpoint:
    // closest point of its idle hover envelope is still outside the 190px aggro radius.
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
    const cp1 = level.checkpoints[1]!;
    const cp2 = level.checkpoints[2]!;
    expect(Math.abs(crawlers[0]!.patrolMinX! - cp1.x)).toBeGreaterThan(112);
    expect(Math.abs(crawlers[1]!.patrolMinX! - cp2.x)).toBeGreaterThan(112);
    // The turret is out of its 210px range from cp2 and from the log trigger.
    const turret = level.enemies!.find((spawn) => spawn.type === 'turret')!;
    expect(Math.abs(turret.x - cp2.x)).toBeGreaterThan(210);
    expect(Math.abs(turret.x - level.lore![1]!.x)).toBeGreaterThan(210);
  });

  it('places every drone and moth home (plus its idle hover envelope) in empty, in-bounds air', () => {
    const level = createCh201Level();
    const flyers = level.enemies!.filter(
      (spawn) => spawn.type === 'drone' || spawn.type === 'moth',
    );
    expect(flyers).toHaveLength(4);
    for (const spawn of flyers) {
      const cfg = ENEMY_CONFIGS[spawn.type];
      expect(spawn.homeX, `${spawn.type} homeX`).toBe(spawn.x);
      expect(spawn.homeY, `${spawn.type} homeY`).toBe(spawn.y);
      const ampX = spawn.type === 'drone' ? 10 : 8;
      const ampY = spawn.type === 'drone' ? 6 : 6;
      const homeX = spawn.homeX!;
      const homeY = spawn.homeY!;
      const label = `${spawn.type} home (${homeX},${homeY})`;
      expect(homeX - ampX - cfg.halfW, `${label} left bound`).toBeGreaterThanOrEqual(0);
      expect(homeX + ampX + cfg.halfW, `${label} right bound`).toBeLessThanOrEqual(
        level.widthPx,
      );
      expect(homeY - ampY - cfg.halfH, `${label} top bound`).toBeGreaterThanOrEqual(0);
      expect(homeY + ampY + cfg.halfH, `${label} bottom bound`).toBeLessThanOrEqual(
        level.heightPx,
      );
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
  });

  it('places each crawler with feet on solid floor and patrol bounds over continuous ground', () => {
    const level = createCh201Level();
    const crawlers = level.enemies!.filter((spawn) => spawn.type === 'crawler');
    expect(crawlers).toHaveLength(2);
    const expectedGroundRows = [28, 26];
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
        expect(
          level.grid.isSolid(tx, groundRow),
          `${label} patrol floor (${tx},${groundRow})`,
        ).toBe(true);
        // Continuous strip of open walking space above the floor.
        for (const ty of [groundRow - 2, groundRow - 1]) {
          expect(
            level.grid.tileAt(tx, ty),
            `${label} patrol headroom (${tx},${ty})`,
          ).toBe(TileKind.Empty);
        }
      }
      for (const boundX of [minX, maxX]) {
        for (const tx of tileColumnsForSpan(boundX, halfW)) {
          expect(
            level.grid.isSolid(tx, groundRow),
            `${label} patrol bound ${boundX} floor`,
          ).toBe(true);
        }
      }
    }
  });

  it('places the turret on the raised ledge with headroom and a fair baited geometry', () => {
    const level = createCh201Level();
    const { grid } = level;
    const [turret] = level.enemies!.filter((spawn) => spawn.type === 'turret');
    expect(turret).toEqual({ type: 'turret', x: 1448, y: 342 });
    const { halfW, halfH } = ENEMY_CONFIGS.turret;
    // Ledger top row 22 (top y=352) -> turret center y=342.
    expect(turret!.y + halfH).toBe(22 * TILE_SIZE);
    expect(turret!.x).toBe(90 * TILE_SIZE + TILE_SIZE / 2);
    for (const tx of tileColumnsForSpan(turret!.x, halfW)) {
      expect(tx).toBe(90);
      for (const ty of [20, 21]) {
        expect(grid.tileAt(tx, ty), `turret clearance (${tx},${ty})`).toBe(TileKind.Empty);
      }
      for (const ty of [22, 23]) {
        expect(grid.isSolid(tx, ty), `turret ledge (${tx},${ty})`).toBe(true);
      }
    }
    // Ledge spans cols 85-86 shield wall + 87 gap? Ledge cols 88-91; shield wall cols 85-86 rows 16-23.
    for (let tx = 88; tx <= 91; tx += 1) {
      for (const ty of [22, 23]) {
        expect(grid.isSolid(tx, ty), `ledge (${tx},${ty})`).toBe(true);
      }
    }
    for (let tx = 85; tx <= 86; tx += 1) {
      for (let ty = 16; ty <= 23; ty += 1) {
        expect(grid.isSolid(tx, ty), `shield wall (${tx},${ty})`).toBe(true);
      }
      // Ground corridor below the shield wall stays open (rows 24-25, 32px tall).
      for (const ty of [24, 25]) {
        expect(grid.tileAt(tx, ty), `shield ground clearance (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    for (let tx = 85; tx <= 92; tx += 1) {
      expect(grid.tileAt(tx, 16), `shield beam (${tx},16)`).toBe(TileKind.Solid);
    }
    // The shield wall sits left of the ledge (col 87 gap) and never intrudes on the ledge top.
    for (let ty = 17; ty <= 23; ty += 1) {
      expect(grid.tileAt(87, ty), `shield/ledge gap (87,${ty})`).toBe(TileKind.Empty);
    }
    // The ledge top walking strip cols 88-91 is clear at rows 20-21.
    for (let tx = 88; tx <= 91; tx += 1) {
      for (const ty of [20, 21]) {
        expect(grid.tileAt(tx, ty), `ledge walk (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    // Bait step: 2-tile rise (32px) is inside the ~41px jump apex.
    const apex = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY);
    expect(apex).toBeGreaterThan(2 * TILE_SIZE + 6);
    // Turret sight lines: blocked to yard ground/air on the left, clear to the step bait spot.
    const muzzle = { x: turret!.x, y: turret!.y - 2 };
    const logSpot = level.lore![1]!;
    expect(hasClearLine(grid, muzzle, { x: logSpot.x, y: logSpot.y })).toBe(false);
    expect(hasClearLine(grid, muzzle, { x: level.checkpoints[2]!.x, y: level.checkpoints[2]!.y })).toBe(
      false,
    );
    expect(hasClearLine(grid, muzzle, { x: 1272, y: 330 })).toBe(false);
    expect(hasClearLine(grid, muzzle, { x: 1300, y: 405 })).toBe(false);
    expect(hasClearLine(grid, muzzle, { x: 1530, y: 373 })).toBe(true);
    // The step bait spot is inside the turret's 210x80 firing box.
    expect(Math.abs(1530 - turret!.x)).toBeLessThanOrEqual(210);
    expect(Math.abs(373 - turret!.y)).toBeLessThanOrEqual(80);
  });
});

describe('CH.2-01 hazards, goal and critical-path reachability', () => {
  it('places every hazard on row 33 in the five documented pit clusters, with solid floors on both sides', () => {
    const { grid } = createCh201Level();
    expect(CH201_HAZARD_CLUSTERS).toEqual([
      [19, 21],
      [25, 37],
      [52, 69],
      [98, 102],
      [112, 118],
    ]);
    expect(EXPECTED_HAZARD_COLS).toHaveLength(46);
    expect(new Set(EXPECTED_HAZARD_COLS).size).toBe(46);
    const hazards: { tx: number; ty: number }[] = [];
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (grid.isHazard(tx, ty)) hazards.push({ tx, ty });
      }
    }
    expect(hazards.map(({ tx }) => tx)).toEqual(EXPECTED_HAZARD_COLS);
    for (const { tx, ty } of hazards) {
      expect(ty, `hazard (${tx},${ty}) row`).toBe(33);
      expect(grid.isSolid(tx, ty), `hazard (${tx},${ty}) not solid`).toBe(false);
      expect(grid.tileAt(tx, ty)).toBe(TileKind.Hazard);
    }
    for (const [from, to] of CH201_HAZARD_CLUSTERS) {
      // Pit floor edges on both sides are solid columns at the hazard row.
      expect(grid.isSolid(from - 1, 33), `pit left wall col ${from - 1}`).toBe(true);
      expect(grid.isSolid(to + 1, 33), `pit right wall col ${to + 1}`).toBe(true);
      for (let tx = from; tx <= to; tx += 1) {
        expect(grid.tileAt(tx, 33), `hazard (${tx},33)`).toBe(TileKind.Hazard);
      }
    }
    // Checkpoint columns are never hazardous; the goal lift column is open above
    // its platform and only has the documented under-platform pit hazard on row 33.
    for (const col of [2, 40, 72, 104]) {
      for (let ty = 0; ty < ROWS; ty += 1) {
        expect(grid.isHazard(col, ty), `checkpoint col ${col} row ${ty}`).toBe(false);
      }
    }
    for (let ty = 0; ty <= 32; ty += 1) {
      expect(grid.isHazard(116, ty), `goal col 116 row ${ty}`).toBe(false);
    }
    expect(grid.isHazard(116, 33)).toBe(true);
  });

  it('keeps the gap airspaces above the hazard pits free of unintended solid blockers', () => {
    const { grid } = createCh201Level();
    const anchors = new Set(grid.anchors.map((anchor) => `${anchor.tx},${anchor.ty}`));
    const assertPitAirOpen = (cols: readonly [number, number], topRow: number) => {
      for (let tx = cols[0]; tx <= cols[1]; tx += 1) {
        for (let ty = topRow; ty <= 32; ty += 1) {
          if (anchors.has(`${tx},${ty}`)) {
            expect(grid.tileAt(tx, ty), `anchor (${tx},${ty})`).toBe(TileKind.Anchor);
            continue;
          }
          expect(grid.tileAt(tx, ty), `pit air (${tx},${ty})`).toBe(TileKind.Empty);
        }
      }
    };
    // Entrance pit (cols 19-21) open from the ground line down to the hazard row.
    assertPitAirOpen([19, 21], 26);
    // Gap A (cols 25-37): only the broken deck slab (rows 20-21, cols 28-34) and anchor A0 intrude.
    for (let tx = 25; tx <= 37; tx += 1) {
      for (let ty = 0; ty <= 32; ty += 1) {
        const key = `${tx},${ty}`;
        if (anchors.has(key)) continue;
        const isSlab = tx >= 28 && tx <= 34 && (ty === 20 || ty === 21);
        expect(grid.tileAt(tx, ty), `gap A air (${tx},${ty})`).toBe(
          isSlab ? TileKind.Solid : TileKind.Empty,
        );
      }
    }
    // Gap B (cols 52-69) only contains its four solid anchors above hazard row 33.
    assertPitAirOpen([52, 69], 0);
    // Pit C (cols 98-102) only contains D1/D2 anchors.
    assertPitAirOpen([98, 102], 0);
    // Final gap cols 112-113 open below the tower-crane jib (row 1) down to hazard row 33;
    // the platform block cols 114-118 rows 8-10 sits above open void, all below the jib.
    assertPitAirOpen([112, 113], 2);
    expect(grid.tileAt(112, 1)).toBe(TileKind.Solid);
    expect(grid.tileAt(113, 1)).toBe(TileKind.Solid);
    for (let tx = 114; tx <= 118; tx += 1) {
      for (let ty = 0; ty <= 7; ty += 1) {
        const isGoal = tx === 116 && ty === 7;
        const isF2 = tx === 115 && ty === 4;
        const isHanger = tx === 115 && (ty === 2 || ty === 3);
        const isJib = ty === 1 && tx <= 116;
        const expected =
          isF2
            ? TileKind.Anchor
            : isGoal
              ? TileKind.Goal
              : isHanger || isJib
                ? TileKind.Solid
                : TileKind.Empty;
        expect(grid.tileAt(tx, ty), `platform air (${tx},${ty})`).toBe(expected);
      }
    }
  });

  it('places a single goal tile G at (116,7) on the high half-built steel lift platform', () => {
    const level = createCh201Level();
    const { grid } = level;
    expect(level.goalTile).toEqual({ tx: 116, ty: 7, x: 1864, y: 120 });
    expect(level.goalTile.x).toBe(level.goalTile.tx * TILE_SIZE + TILE_SIZE / 2);
    expect(level.goalTile.y).toBe(level.goalTile.ty * TILE_SIZE + TILE_SIZE / 2);
    expect(grid.tileAt(116, 7)).toBe(TileKind.Goal);
    expect(grid.isSolid(116, 7)).toBe(false);
    let goalCount = 0;
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (grid.tileAt(tx, ty) === TileKind.Goal) {
          goalCount += 1;
          expect({ tx, ty }).toEqual({ tx: 116, ty: 7 });
        }
      }
    }
    expect(goalCount).toBe(1);
    // Goal sits on the platform top row 8; whole platform strip cols 114-118 is solid.
    for (let tx = 114; tx <= 118; tx += 1) {
      expect(grid.isSolid(tx, 8), `platform top (${tx},8)`).toBe(true);
      expect(grid.tileAt(tx, 7), `goal row (${tx},7)`).toBe(
        tx === 116 ? TileKind.Goal : TileKind.Empty,
      );
      expect(grid.tileAt(tx, 6), `goal headroom (${tx},6)`).toBe(TileKind.Empty);
    }
    // A player standing at the goal center overlaps the goal tile and stays clear of solids.
    const standX = level.goalTile.x;
    const standY = 8 * TILE_SIZE - PLAYER_HALF_H;
    expect(standY).toBe(117);
    for (const { tx, ty } of bodyTiles(standX, standY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.tileAt(tx, ty), `goal stand (${tx},${ty})`).not.toBe(TileKind.Hazard);
      if (ty === 7 && tx === 116) {
        expect(grid.tileAt(tx, ty)).toBe(TileKind.Goal);
      } else {
        expect(grid.isSolid(tx, ty), `goal stand solid (${tx},${ty})`).toBe(false);
      }
    }
  });

  it('requires the free deck-slab surface hook over gap A: too wide for jump + air dash and no anchor in range at launch', () => {
    const { grid } = createCh201Level();
    const { a0 } = CH201_ANCHORS;
    // Gap A spans cols 25-37 (x 400..608); T1 floor begins at col 38 (x=608).
    const launchX = 25 * TILE_SIZE - PLAYER_HALF_W; // 395: rightmost standing center on col 24
    const landingX = 38 * TILE_SIZE + PLAYER_HALF_W; // 613: leftmost center landing on T1
    expect(launchX).toBe(395);
    expect(landingX).toBe(613);
    const requiredTravel = landingX - launchX; // 218
    expect(requiredTravel).toBe(218);
    // T1 is 2 tiles higher than the entrance yard (row 30 -> row 28).
    const rise = 2 * TILE_SIZE;
    const apexHeight = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY);
    const riseTime = JUMP_SPEED / GRAVITY;
    const fallTime = Math.sqrt((2 * (apexHeight - rise)) / GRAVITY);
    const dashDistance = DASH_SPEED * DASH_DURATION;
    const maxJumpDashTravel =
      dashDistance + DASH_END_SPEED * (riseTime + fallTime) + dashDistance;
    expect(maxJumpDashTravel).toBeLessThan(requiredTravel - 20);
    // No anchor is in anchor range of the launch edge.
    const launchStand = { x: launchX, y: 30 * TILE_SIZE - PLAYER_HALF_H };
    for (const anchor of grid.anchors) {
      expect(
        Math.hypot(anchor.x - launchStand.x, anchor.y - launchStand.y),
        `anchor (${anchor.tx},${anchor.ty}) vs gap A launch stand`,
      ).toBeGreaterThan(HOOK_ANCHOR_RANGE);
    }
    // Standing at the edge and aiming into the slab underside resolves a SURFACE target.
    const slabAim = { x: 480, y: 320 };
    const surfaceTarget = queryGrapple(grid, launchStand, slabAim);
    expect(surfaceTarget).not.toBeNull();
    if (surfaceTarget) {
      expect(surfaceTarget.kind).toBe('surface');
      expect(surfaceTarget.ty).toBe(21);
      expect(surfaceTarget.tx).toBeGreaterThanOrEqual(28);
      expect(surfaceTarget.tx).toBeLessThanOrEqual(34);
      expect(surfaceTarget.ny).toBe(1);
      expect(surfaceTarget.y).toBe(22 * TILE_SIZE + HOOK_SURFACE_OFFSET);
      expect(surfaceTarget.distance).toBeLessThanOrEqual(HOOK_SURFACE_RANGE);
      expect(surfaceTarget.distance).toBeLessThan(150);
      expect(grid.isAnchor(surfaceTarget.tx, surfaceTarget.ty)).toBe(false);
      expect(grid.isSolid(surfaceTarget.tx, surfaceTarget.ty)).toBe(true);
    }
    // During the jump the apex is inside A0's 220px range, yet the same steep aim still
    // resolves the slab surface (A0 is outside the ±0.5rad anchor cone).
    const apex = { x: 430, y: 428 };
    expect(Math.hypot(a0.x - apex.x, a0.y - apex.y)).toBeLessThan(HOOK_ANCHOR_RANGE);
    const apexTarget = queryGrapple(grid, apex, slabAim);
    expect(apexTarget).not.toBeNull();
    if (apexTarget) {
      expect(apexTarget.kind).toBe('surface');
      expect(apexTarget.ty).toBe(21);
      expect(apexTarget.distance).toBeLessThanOrEqual(HOOK_SURFACE_RANGE);
    }
  });

  it('chains the gap A slab swing onto anchor A0 and drops onto terrace T1', () => {
    const { grid } = createCh201Level();
    const a0 = anchorByTile(grid, 37, 22);
    expect(a0).toMatchObject({ x: 600, y: 360 });
    // Rightward release point of the slab min-rope swing (attach near x~462, y=354).
    const slabRelease = { x: 510, y: 385 };
    const target = queryGrapple(grid, slabRelease, a0);
    expect(target).not.toBeNull();
    if (target) {
      expect(target.kind).toBe('anchor');
      expect({ tx: target.tx, ty: target.ty }).toEqual({ tx: 37, ty: 22 });
      expect(target.distance).toBeLessThanOrEqual(150);
    }
    // Hanging at min rope below A0 leaves the player above T1's floor, and dropping
    // right with normal air control lands safely inside T1 (cols 38..51, before cp1).
    const hang = hangPoint(a0);
    expect(hang).toEqual({ x: 600, y: 390 });
    expect(hang.y + PLAYER_HALF_H).toBeLessThan(28 * TILE_SIZE);
    const dropDistance = 28 * TILE_SIZE - PLAYER_HALF_H - hang.y;
    expect(dropDistance).toBe(47);
    const fallTime = Math.sqrt((2 * dropDistance) / GRAVITY);
    const landingX = hang.x + airDriftRightFromRest(fallTime);
    expect(landingX).toBeGreaterThan(38 * TILE_SIZE + PLAYER_HALF_W);
    expect(landingX).toBeLessThan(CH201_CHECKPOINT_SPECS[1]!.col * TILE_SIZE + 8);
    expect(grid.isSolid(Math.floor(landingX / TILE_SIZE), 28)).toBe(true);
  });

  it('hooks gap B anchor A1 from T1 edge and chains A1 -> A2 -> A3 -> A4 within range', () => {
    const { grid } = createCh201Level();
    const chain = [
      anchorByTile(grid, 54, 19),
      anchorByTile(grid, 57, 16),
      anchorByTile(grid, 61, 14),
      anchorByTile(grid, 68, 16),
    ];
    expect(chain.map(({ x, y }) => ({ x, y }))).toEqual([
      { x: 872, y: 312 },
      { x: 920, y: 264 },
      { x: 984, y: 232 },
      { x: 1096, y: 264 },
    ]);
    // Launch from T1's right edge (col 51 ends x=832 -> rightmost center 827, stand y=437).
    const edgeStand = { x: 51 * TILE_SIZE + TILE_SIZE - PLAYER_HALF_W, y: 437 };
    expect(edgeStand).toEqual({ x: 827, y: 437 });
    const first = queryGrapple(grid, edgeStand, chain[0]!);
    expect(first).not.toBeNull();
    if (first) {
      expect(first.kind).toBe('anchor');
      expect({ tx: first.tx, ty: first.ty }).toEqual({ tx: 54, ty: 19 });
      expect(first.distance).toBeLessThanOrEqual(210);
    }
    // Reel to min rope -> hang directly below each anchor; release and hook the next anchor.
    for (let index = 0; index < chain.length - 1; index += 1) {
      const from = chain[index]!;
      const to = chain[index + 1]!;
      const release = hangPoint(from);
      const target = queryGrapple(grid, release, to);
      expect(target, `gap B chain ${index} -> ${index + 1}`).not.toBeNull();
      if (!target) continue;
      expect(target.kind).toBe('anchor');
      expect({ tx: target.tx, ty: target.ty }).toEqual({ tx: to.tx, ty: to.ty });
      expect(target.distance).toBeLessThanOrEqual(150);
      expect(target.distance).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);
    }
    // A4 hangs 1 tile before T2's left edge; dropping right with air control lands on T2
    // before cp2's trigger column.
    const a4 = chain[3]!;
    const hang = hangPoint(a4);
    expect(hang).toEqual({ x: 1096, y: 294 });
    expect(hang.y + PLAYER_HALF_H).toBeLessThan(26 * TILE_SIZE);
    const dropDistance = 26 * TILE_SIZE - PLAYER_HALF_H - hang.y; // 111
    const fallTime = Math.sqrt((2 * dropDistance) / GRAVITY);
    const landingX = hang.x + airDriftRightFromRest(fallTime);
    expect(landingX).toBeGreaterThan(70 * TILE_SIZE + PLAYER_HALF_W);
    expect(landingX).toBeLessThan(CH201_CHECKPOINT_SPECS[2]!.col * TILE_SIZE + 8 - 10);
    for (let tx = 70; tx <= 97; tx += 1) {
      expect(grid.isSolid(tx, 26), `T2 landing floor ${tx}`).toBe(true);
    }
  });

  it('chains D1 -> D2 -> D3 over pit C and drops straight onto the tower deck', () => {
    const { grid } = createCh201Level();
    const d1 = anchorByTile(grid, 99, 19);
    const d2 = anchorByTile(grid, 101, 14);
    const d3 = anchorByTile(grid, 103, 9);
    expect([d1, d2, d3].map(({ x, y }) => ({ x, y }))).toEqual([
      { x: 1592, y: 312 },
      { x: 1624, y: 232 },
      { x: 1656, y: 152 },
    ]);
    // Launch from the yard's right edge (col 97 ends x=1568 -> rightmost center 1563, y=405).
    const yardEdge = { x: 97 * TILE_SIZE + TILE_SIZE - PLAYER_HALF_W, y: 405 };
    expect(yardEdge).toEqual({ x: 1563, y: 405 });
    const first = queryGrapple(grid, yardEdge, d1);
    expect(first).not.toBeNull();
    if (first) {
      expect(first.kind).toBe('anchor');
      expect({ tx: first.tx, ty: first.ty }).toEqual({ tx: 99, ty: 19 });
      expect(first.distance).toBeLessThanOrEqual(150);
    }
    // Also reachable from the bait step top (col 96 ends x=1552 -> center 1547, y=373).
    const stepEdge = { x: 96 * TILE_SIZE + TILE_SIZE - PLAYER_HALF_W, y: 373 };
    const fromStep = queryGrapple(grid, stepEdge, d1);
    expect(fromStep?.kind).toBe('anchor');
    expect({ tx: fromStep?.tx, ty: fromStep?.ty }).toEqual({ tx: 99, ty: 19 });
    // Transfer from the lower-right side (60° below +x) of each min-rope circle, which
    // clears the current anchor tile for the next anchor's line of sight and the tower wall.
    const transfer = (from: typeof d1, to: typeof d1, label: string) => {
      const release = hangSidePoint(from, 60);
      expect(release.x + PLAYER_HALF_W, `${label} release clear of tower`).toBeLessThan(
        103 * TILE_SIZE,
      );
      const target = queryGrapple(grid, release, to);
      expect(target, `${label} grapple`).not.toBeNull();
      if (target) {
        expect(target.kind).toBe('anchor');
        expect({ tx: target.tx, ty: target.ty }).toEqual({ tx: to.tx, ty: to.ty });
        expect(target.distance).toBeLessThanOrEqual(150);
      }
    };
    transfer(d1, d2, 'D1 -> D2');
    transfer(d2, d3, 'D2 -> D3');
    // D3 hangs directly above the tower deck column 103; releasing at min rope drops onto row 14.
    const hang = hangPoint(d3);
    expect(hang).toEqual({ x: 1656, y: 182 });
    const feetY = hang.y + PLAYER_HALF_H;
    expect(feetY).toBeLessThan(14 * TILE_SIZE);
    expect(14 * TILE_SIZE - feetY).toBe(31);
    expect(tileColumnsForSpan(hang.x, PLAYER_HALF_W)).toEqual([103]);
    expect(grid.isSolid(103, 14)).toBe(true);
    for (const ty of [10, 11, 12, 13]) {
      expect(grid.tileAt(103, ty), `D3 hang clearance (103,${ty})`).toBe(TileKind.Empty);
    }
    // cp3 (col 104) sits on the deck with open headroom.
    for (let tx = 103; tx <= 111; tx += 1) {
      expect(grid.isSolid(tx, 14), `tower deck (${tx},14)`).toBe(true);
    }
    for (const ty of [11, 12, 13]) {
      expect(grid.tileAt(104, ty), `cp3 headroom (104,${ty})`).toBe(TileKind.Empty);
    }
  });

  it('launches F1 from the tower deck, chains F2, and drops onto the steel lift platform before the goal', () => {
    const { grid } = createCh201Level();
    const f1 = anchorByTile(grid, 110, 8);
    const f2 = anchorByTile(grid, 115, 4);
    expect(f1).toMatchObject({ x: 1768, y: 136 });
    expect(f2).toMatchObject({ x: 1848, y: 72 });
    const launch = { x: 1704, y: 213 };
    expect(grid.isSolid(Math.floor(launch.x / TILE_SIZE), 14)).toBe(true);
    const targetF1 = queryGrapple(grid, launch, f1);
    expect(targetF1).not.toBeNull();
    if (targetF1) {
      expect(targetF1.kind).toBe('anchor');
      expect({ tx: targetF1.tx, ty: targetF1.ty }).toEqual({ tx: 110, ty: 8 });
      expect(targetF1.distance).toBeLessThanOrEqual(150);
    }
    // F1 hang point is clear above the tower deck; F2 is a clean anchor snap from it.
    const f1Hang = hangPoint(f1);
    expect(f1Hang).toEqual({ x: 1768, y: 166 });
    expect(f1Hang.y + PLAYER_HALF_H).toBeLessThan(14 * TILE_SIZE);
    for (const { tx, ty } of bodyTiles(f1Hang.x, f1Hang.y, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.isSolid(tx, ty), `F1 hang solid (${tx},${ty})`).toBe(false);
    }
    const targetF2 = queryGrapple(grid, f1Hang, f2);
    expect(targetF2).not.toBeNull();
    if (targetF2) {
      expect(targetF2.kind).toBe('anchor');
      expect({ tx: targetF2.tx, ty: targetF2.ty }).toEqual({ tx: 115, ty: 4 });
      expect(targetF2.distance).toBeLessThanOrEqual(150);
    }
    // Hanging at min rope under F2 leaves 15px clearance above the platform top (row 8, y=128).
    const f2Hang = hangPoint(f2);
    expect(f2Hang).toEqual({ x: 1848, y: 102 });
    expect(f2Hang.y + PLAYER_HALF_H).toBe(113);
    expect(8 * TILE_SIZE - (f2Hang.y + PLAYER_HALF_H)).toBe(15);
    expect(tileColumnsForSpan(f2Hang.x, PLAYER_HALF_W)).toEqual([115]);
    for (const { tx, ty } of bodyTiles(f2Hang.x, f2Hang.y, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.isSolid(tx, ty), `F2 hang solid (${tx},${ty})`).toBe(false);
      expect(grid.tileAt(tx, ty), `F2 hang not goal (${tx},${ty})`).not.toBe(TileKind.Goal);
    }
    // Dropping from F2 lands on col 115; walking right reaches the goal tile at col 116.
    expect(grid.isSolid(115, 8)).toBe(true);
    expect(grid.isSolid(116, 8)).toBe(true);
    expect(grid.tileAt(116, 7)).toBe(TileKind.Goal);
    // The goal platform is 5 tiles wide (cols 114-118) with the goal 1 col right of F2's hang column.
    expect(116 - Math.floor(f2Hang.x / TILE_SIZE)).toBe(1);
  });
});
