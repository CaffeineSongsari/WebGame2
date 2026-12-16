import { PLAYER_HALF_H, TILE_SIZE } from '../constants';
import { TileGrid, TileKind } from '../collision/TileGrid';
import type { EnemySpawn, LevelCheckpoint, LevelData, LoreTrigger } from './types';

/**
 * Campaign CH.2-01 ("CH.2-01 멈춘 공사장"): the first surface stage of
 * Chapter 2, a halted overgrown construction yard laid out as a left-to-right
 * swing / exploration course. 120 columns x 34 rows of 16px tiles
 * (1920 x 544 px).
 *
 * Route, from the bottom-left excavation hatch to the high steel lift:
 *   cols 1-24, ground row 30   site entrance yard: spawn (col 2), lore sign
 *                              (col 5), 2-tile rusted barricade (cols 9-10),
 *                              first security drone hovering at (240,420),
 *                              and a 3-tile run/jump pit (cols 19-21,
 *                              hazard row 33).
 *   cols 25-37, hazard row 33  gap A: broken overhead deck slab (solid rows
 *                              20-21, cols 28-34) crossed with a jump +
 *                              SURFACE hook + swing, then anchor A0 (37,22)
 *                              chained mid-swing to drop onto T1.
 *   cols 38-51, ground row 28  terrace T1: cp1 (col 40), ground crawler
 *                              patrolling cols 47-50 around x=784.
 *   cols 52-69, hazard row 33  gap B: steel-frame anchor chain
 *                              A1 (54,19) -> A2 (57,16) -> A3 (61,14) ->
 *                              A4 (68,16), reel-and-transfer swings over an
 *                              18-tile pit, dropping right onto T2.
 *   cols 70-97, ground row 26  mid work yard T2: landing + cp2 (col 72),
 *                              lore log (col 75), hovering moth (col 79),
 *                              yard crawler (cols 83-86), and a two-tier
 *                              turret post: raised ledge (cols 88-91, top
 *                              row 22) holding the turret at x=1448, open
 *                              alley cols 92-93 below/right of it, and the
 *                              bait step (cols 94-96, top row 24) on the
 *                              right (same geometry as the M2 turret bait:
 *                              stand on the step, bait the shot, jump left
 *                              onto the ledge and break its guard). A steel
 *                              shield wall (cols 85-86, rows 16-23) hangs
 *                              from an overhead beam (row 16, cols 85-92)
 *                              left of the turret, blocking its sight line
 *                              across the yard airspace while leaving the
 *                              ground route below and the bait step open.
 *   cols 98-102, hazard row 33 pit C: launch from the yard's right edge or
 *                              the step edge, chain D1 (99,19) -> D2
 *                              (101,14) -> D3 (103,9), release straight down
 *                              onto the tower deck.
 *   cols 103-111, rows 14-33  unfinished steel deck / tower: drop lands on
 *                              the deck (top row 14), cp3 (col 104), two
 *                              security drones guarding the deck (homes
 *                              x=1712 and x=1756). Overhead tower crane:
 *                              mast col 103 rows 1-8, jib row 1 cols
 *                              103-116, hangers col 110 rows 2-7 and col 115
 *                              rows 2-3.
 *   cols 112-118, hazard row 33 final gap + goal lift: crane anchors
 *                              F1 (110,8) -> F2 (115,4), drop onto the
 *                              half-built steel lift platform (cols 114-118,
 *                              rows 8-10, top row 8) and walk right into the
 *                              goal tile G at (116,7).
 *
 * Surface hooks are required over gap A (the 13-tile gap has no anchor in
 * range of the launch edge; the slab underside is the only surface target).
 * The gap B, pit C and tower-crane chains are reel-and-transfer climbs whose
 * hops sit well inside the 220px anchor range with clear line of sight. All
 * hazards sit on the bottom row (row 33) inside pits below gaps. Decorative
 * entrance / yard crane jibs (row 2) sit far above the play path. There is
 * no hook pickup, no boss and no breakable tile.
 */

export const CH201_COLS = 120;
export const CH201_ROWS = 34;

export const CH201_LEVEL_ROWS: readonly string[] = Object.freeze([
  '#......................................................................................................................#',
  '#......................................................................................................##############..#',
  '#..################.....................................................#####################..........#......#....#...#',
  '#..##...................................................................##.............................#......#....#...#',
  '#..##...................................................................##.............................#......#....A...#',
  '#..##...................................................................##.............................#......#........#',
  '#..##...................................................................##.............................#......#........#',
  '#..##...................................................................##.............................#......#.....G..#',
  '#..##...................................................................##.............................#......A...######',
  '#..##...................................................................##.............................A..........######',
  '#.................................................................................................................######',
  '#......................................................................................................................#',
  '#......................................................................................................................#',
  '#......................................................................................................................#',
  '#............................................................A.......................................A.#########.......#',
  '#......................................................................................................#########.......#',
  '#........................................................A..........A................########..........#########.......#',
  '#....................................................................................##................#########.......#',
  '#....................................................................................##................#########.......#',
  '#.....................................................A..............................##............A...#########.......#',
  '#...........................#######..................................................##................#########.......#',
  '#...........................#######..................................................##................#########.......#',
  '#....................................A...............................................##.####...........#########.......#',
  '#....................................................................................##.####...........#########.......#',
  '#.............................................................................................###......#########.......#',
  '#.............................................................................................###......#########.......#',
  '#.....................................................................############################.....#########.......#',
  '#.....................................................................############################.....#########.......#',
  '#........##...........................##############..................############################.....#########.......#',
  '#........##...........................##############..................############################.....#########.......#',
  '###################...###.............##############..................############################.....#########.......#',
  '###################...###.............##############..................############################.....#########.......#',
  '###################...###.............##############..................############################.....#########.......#',
  '###################^^^###^^^^^^^^^^^^^##############^^^^^^^^^^^^^^^^^^############################^^^^^#########^^^^^^^#',
]);

const LEVEL_ID = 'ch2-01';
const LEVEL_NAME = 'CH.2-01 멈춘 공사장';

const CHAR_TO_TILE: Readonly<Record<string, TileKind>> = Object.freeze({
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
});

export interface Ch201AnchorSpec {
  readonly tx: number;
  readonly ty: number;
  readonly x: number;
  readonly y: number;
}

function anchorSpec(tx: number, ty: number): Ch201AnchorSpec {
  return Object.freeze({
    tx,
    ty,
    x: tx * TILE_SIZE + TILE_SIZE / 2,
    y: ty * TILE_SIZE + TILE_SIZE / 2,
  });
}

/** Named route anchors (tile + world-pixel centers), listed in route order. */
export const CH201_ANCHORS = Object.freeze({
  /** Gap A anchor chained from the broken deck slab swing. */
  a0: anchorSpec(37, 22),
  /** Gap B crane/steel-frame chain. */
  a1: anchorSpec(54, 19),
  a2: anchorSpec(57, 16),
  a3: anchorSpec(61, 14),
  a4: anchorSpec(68, 16),
  /** Pit C climb onto the unfinished tower deck. */
  d1: anchorSpec(99, 19),
  d2: anchorSpec(101, 14),
  d3: anchorSpec(103, 9),
  /** Tower-crane chain to the goal lift. */
  f1: anchorSpec(110, 8),
  f2: anchorSpec(115, 4),
});

/** All anchors in row-major order (matches grid.anchors). */
export const CH201_LEVEL_ANCHORS: readonly { tx: number; ty: number }[] = Object.freeze(
  Object.values(CH201_ANCHORS)
    .map(({ tx, ty }) => ({ tx, ty }))
    .sort((a, b) => a.ty - b.ty || a.tx - b.tx),
);

/** Hazard clusters on the bottom row (row 33), inclusive column ranges. */
export const CH201_HAZARD_CLUSTERS: readonly (readonly [number, number])[] = Object.freeze([
  [19, 21], // entrance run/jump pit
  [25, 37], // gap A (under the broken deck slab)
  [52, 69], // gap B (steel-frame anchor chain)
  [98, 102], // pit C (under the tower climb anchors)
  [112, 118], // final gap + below the goal lift platform
]);

export interface Ch201CheckpointSpec {
  readonly id: string;
  readonly col: number;
  readonly groundRow: number;
}

/** Checkpoints in route order (start = spawn). */
export const CH201_CHECKPOINT_SPECS: readonly Ch201CheckpointSpec[] = Object.freeze([
  { id: 'start', col: 2, groundRow: 30 },
  { id: 'cp1', col: 40, groundRow: 28 },
  { id: 'cp2', col: 72, groundRow: 26 },
  { id: 'cp3', col: 104, groundRow: 14 },
]);

/** Enemy spawns in id order (ids 1..7). Coordinates are body centers (px). */
export const CH201_LEVEL_ENEMIES: readonly EnemySpawn[] = Object.freeze([
  // 1: security drone hovering over the entrance yard (ground row 30 -> stand y=469).
  { type: 'drone', x: 240, y: 420, homeX: 240, homeY: 420 },
  // 2: crawler patrolling terrace T1 (ground row 28, feet y=448 -> center y=441).
  { type: 'crawler', x: 784, y: 441, patrolMinX: 768, patrolMaxX: 800 },
  // 3: moth hovering over the mid work yard entrance airspace.
  { type: 'moth', x: 1272, y: 320, homeX: 1272, homeY: 320 },
  // 4: crawler patrolling the yard floor left of the turret post (row 26 -> center 409).
  { type: 'crawler', x: 1360, y: 409, patrolMinX: 1344, patrolMaxX: 1376 },
  // 5: turret on the raised ledge (cols 88-91, top row 22 -> center y=342).
  { type: 'turret', x: 1448, y: 342 },
  // 6: security drone guarding the left half of the tower deck (top row 14 -> stand y=213).
  { type: 'drone', x: 1712, y: 170, homeX: 1712, homeY: 170 },
  // 7: security drone guarding the right half of the tower deck.
  { type: 'drone', x: 1756, y: 166, homeX: 1756, homeY: 166 },
]);

/** Environmental story triggers in route order (player-center trigger positions). */
export const CH201_LEVEL_LORE: readonly LoreTrigger[] = Object.freeze([
  {
    id: 'ch2-01-sign',
    kind: 'sign',
    text: '관리 시설 확장 현장 — 관리 범위 확대',
    x: 5 * TILE_SIZE + TILE_SIZE / 2,
    y: 30 * TILE_SIZE - PLAYER_HALF_H,
  },
  {
    id: 'ch2-01-log',
    kind: 'log',
    text: '작업 로그: 지하 보호 구역 공사 완료. 지상 출입 제한.',
    x: 75 * TILE_SIZE + TILE_SIZE / 2,
    y: 26 * TILE_SIZE - PLAYER_HALF_H,
  },
]);

function parseRows(rows: readonly string[]): { cols: number; tiles: TileKind[] } {
  if (rows.length === 0) {
    throw new Error('CH.2-01 must have at least one row');
  }
  const cols = rows[0]!.length;
  const tiles: TileKind[] = [];
  for (let ty = 0; ty < rows.length; ty += 1) {
    const row = rows[ty]!;
    if (row.length !== cols) {
      throw new Error(`CH.2-01 row ${ty} has length ${row.length}, expected ${cols}`);
    }
    for (let tx = 0; tx < row.length; tx += 1) {
      const char = row[tx]!;
      const kind = CHAR_TO_TILE[char];
      if (kind === undefined) {
        throw new Error(`Unknown CH.2-01 tile '${char}' at (${tx},${ty})`);
      }
      tiles.push(kind);
    }
  }
  return { cols, tiles };
}

function findGoalTile(
  tiles: readonly TileKind[],
  cols: number,
): { tx: number; ty: number } {
  let goalIndex = -1;
  for (let i = 0; i < tiles.length; i += 1) {
    if (tiles[i] !== TileKind.Goal) continue;
    if (goalIndex !== -1) throw new Error('CH.2-01 must contain exactly one Goal tile');
    goalIndex = i;
  }
  if (goalIndex === -1) throw new Error('CH.2-01 must contain exactly one Goal tile');
  return { tx: goalIndex % cols, ty: Math.floor(goalIndex / cols) };
}

export function createCh201Level(): LevelData {
  if (CH201_LEVEL_ROWS.length !== CH201_ROWS) {
    throw new Error(`CH.2-01 must have ${CH201_ROWS} rows, got ${CH201_LEVEL_ROWS.length}`);
  }
  const { cols, tiles } = parseRows(CH201_LEVEL_ROWS);
  if (cols !== CH201_COLS) {
    throw new Error(`CH.2-01 must have ${CH201_COLS} columns, got ${cols}`);
  }
  const rows = CH201_LEVEL_ROWS.length;
  const grid = new TileGrid(cols, rows, tiles, TILE_SIZE);

  const checkpoints: LevelCheckpoint[] = CH201_CHECKPOINT_SPECS.map((spec) => ({
    id: spec.id,
    x: spec.col * TILE_SIZE + TILE_SIZE / 2,
    y: spec.groundRow * TILE_SIZE - PLAYER_HALF_H,
  }));
  const firstCheckpoint = checkpoints[0]!;

  const goal = findGoalTile(tiles, cols);
  const goalTile = {
    tx: goal.tx,
    ty: goal.ty,
    x: goal.tx * TILE_SIZE + TILE_SIZE / 2,
    y: goal.ty * TILE_SIZE + TILE_SIZE / 2,
  };

  return {
    id: LEVEL_ID,
    name: LEVEL_NAME,
    grid,
    spawn: { x: firstCheckpoint.x, y: firstCheckpoint.y },
    checkpoints,
    goalTile,
    widthPx: grid.widthPx,
    heightPx: grid.heightPx,
    enemies: CH201_LEVEL_ENEMIES.map((spawn) => ({ ...spawn })),
    lore: CH201_LEVEL_LORE.map((trigger) => ({ ...trigger })),
  };
}
