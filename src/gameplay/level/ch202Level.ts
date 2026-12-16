import { PLAYER_HALF_H, TILE_SIZE } from '../constants';
import { TileGrid, TileKind } from '../collision/TileGrid';
import type {
  EnemySpawn,
  LevelCheckpoint,
  LevelData,
  LoreTrigger,
} from './types';

/**
 * Campaign CH.2-02 ("CH.2-02 철골 상승"): a tall vertical ascent through the
 * unfinished steel frame of a high-rise construction site.
 *
 * 104 columns x 46 rows of 16px tiles (1664x736 px). World boundaries are the
 * full-height solid walls at cols 0 and 103. The route climbs bottom-left to
 * top-right through four decks and three anchor chains:
 *
 *   start deck D0 (cols 1-14, floor row 41, start cp col 4, standing y=645)
 *   -> gap G0 (cols 15-24, 10 tiles, hazard row 45) under the broken steel
 *      slab (row 31, cols 18-24): jump and hook its underside as a free
 *      SURFACE target, reel to min rope, swing right and drop onto the yard.
 *   -> lower work yard (cols 25-55, floor row 39, standing y=613, cp1 col 28):
 *      lore log at col 32 (x=520, y=613), a ground crawler patrolling cols
 *      39-44 and a turret on the 2-tile raised scaffold ledge (cols 48-51,
 *      rows 37-38, top row 37, turret center (800,582)).
 *   -> climb 1 over the pit cols 56-64 (hazard row 45): anchor chain
 *      A1 (59,35) -> A2 (61,30) -> A3 (65,24). A3 hangs directly above the
 *      left edge of F2 (col 65); a min-rope drop lands on the mid floor.
 *   -> mid floor F2 (cols 65-84, rows 28-45 solid, floor row 28, standing
 *      y=437, cp2 col 66): a guard drone hovers over the left deck near the
 *      checkpoint, a second crawler patrols cols 75-78, and a second turret
 *      stands on the raised ledge (cols 79-82, rows 26-27, top row 26,
 *      turret center (1296,406)).
 *   -> climb 2 over the right-side pit (cols 85-91, hazard row 45):
 *      B1 (87,25) -> B2 (89,20) -> B3 (92,14). A moth hovers in the gap over
 *      the hazard; B3 hangs above F3's left edge (col 92).
 *   -> upper scaffold F3 (cols 92-102, rows 19-21 solid slab, floor row 19,
 *      standing y=293, cp3 col 95): a guard drone hovers above the right end.
 *      From F3's left edge the final chain climbs back left and over F4:
 *      C1 (88,16) -> C2 (83,12) -> C3 (80,8) -> C4 (88,2).
 *   -> top deck F4 (cols 86-102, rows 7-9 solid slab, floor row 7, standing
 *      y=101, cp4 col 89): lore sign at col 92 (x=1480, y=101), a guard
 *      drone hovers above the deck, and the goal tile G sits at (99,6).
 *
 * Hazard cliff clusters (all on bottom row 45): cols 15-24 (gap G0),
 * cols 56-64 (climb 1 pit), cols 85-102 (climb 2 / right vertical pit under
 * F3 and F4). All vertical gaps and missed hooks drop into these hazards.
 * Decorative crane boom: row 1, cols 4-26 (far above the lower route).
 *
 * Anchors in row-major order (10): (88,2), (80,8), (83,12), (92,14),
 * (88,16), (89,20), (65,24), (87,25), (61,30), (59,35).
 * Enemies (8, ids in spawn order): crawler, turret, drone, crawler, turret,
 * moth, drone, drone.
 * Checkpoints (5): start, cp1, cp2, cp3, cp4.
 * Lore triggers (2): ch2-02-log in the lower work yard, ch2-02-sign on F4.
 */
export const CH202_COLS = 104;
export const CH202_ROWS = 46;

export const CH202_LEVEL_ROWS: readonly string[] = Object.freeze([
  '#......................................................................................................#',
  '#...#######################............................................................................#',
  '#.......................................................................................A..............#',
  '#......................................................................................................#',
  '#......................................................................................................#',
  '#......................................................................................................#',
  '#..................................................................................................G...#',
  '#.....................................................................................##################',
  '#...............................................................................A.....##################',
  '#.....................................................................................##################',
  '#......................................................................................................#',
  '#......................................................................................................#',
  '#..................................................................................A...................#',
  '#......................................................................................................#',
  '#...........................................................................................A..........#',
  '#......................................................................................................#',
  '#.......................................................................................A..............#',
  '#......................................................................................................#',
  '#......................................................................................................#',
  '#...........................................................................................############',
  '#........................................................................................A..############',
  '#...........................................................................................############',
  '#......................................................................................................#',
  '#......................................................................................................#',
  '#................................................................A.....................................#',
  '#......................................................................................A...............#',
  '#..............................................................................####....................#',
  '#..............................................................................####....................#',
  '#................................................................####################..................#',
  '#................................................................####################..................#',
  '#............................................................A...####################..................#',
  '#.................#######........................................####################..................#',
  '#................................................................####################..................#',
  '#................................................................####################..................#',
  '#................................................................####################..................#',
  '#..........................................................A.....####################..................#',
  '#................................................................####################..................#',
  '#...............................................####.............####################..................#',
  '#...............................................####.............####################..................#',
  '#........................###############################.........####################..................#',
  '#........................###############################.........####################..................#',
  '###############..........###############################.........####################..................#',
  '###############..........###############################.........####################..................#',
  '###############..........###############################.........####################..................#',
  '###############..........###############################.........####################..................#',
  '###############^^^^^^^^^^###############################^^^^^^^^^####################^^^^^^^^^^^^^^^^^^#',
]);

const LEVEL_ID = 'ch2-02';
const LEVEL_NAME = 'CH.2-02 철골 상승';

const CHAR_TO_TILE: Readonly<Record<string, TileKind>> = Object.freeze({
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
  B: TileKind.Breakable,
});

/** Anchor tile coordinates in row-major order (matches grid.anchors). */
export const CH202_LEVEL_ANCHORS: readonly { tx: number; ty: number }[] = Object.freeze([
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
]);

/** Named route anchors (tile coordinates + world-pixel tile centers). */
export const CH202_ROUTE_ANCHORS = Object.freeze({
  /** Climb 1 (yard -> F2): entry, mid, landing above F2's left edge. */
  a1: { tx: 59, ty: 35, x: 59 * TILE_SIZE + 8, y: 35 * TILE_SIZE + 8 },
  a2: { tx: 61, ty: 30, x: 61 * TILE_SIZE + 8, y: 30 * TILE_SIZE + 8 },
  a3: { tx: 65, ty: 24, x: 65 * TILE_SIZE + 8, y: 24 * TILE_SIZE + 8 },
  /** Climb 2 (F2 -> F3): entry, mid, landing above F3's left edge. */
  b1: { tx: 87, ty: 25, x: 87 * TILE_SIZE + 8, y: 25 * TILE_SIZE + 8 },
  b2: { tx: 89, ty: 20, x: 89 * TILE_SIZE + 8, y: 20 * TILE_SIZE + 8 },
  b3: { tx: 92, ty: 14, x: 92 * TILE_SIZE + 8, y: 14 * TILE_SIZE + 8 },
  /** Final chain (F3 -> F4): exit-left, climb, turn, drop above F4. */
  c1: { tx: 88, ty: 16, x: 88 * TILE_SIZE + 8, y: 16 * TILE_SIZE + 8 },
  c2: { tx: 83, ty: 12, x: 83 * TILE_SIZE + 8, y: 12 * TILE_SIZE + 8 },
  c3: { tx: 80, ty: 8, x: 80 * TILE_SIZE + 8, y: 8 * TILE_SIZE + 8 },
  c4: { tx: 88, ty: 2, x: 88 * TILE_SIZE + 8, y: 2 * TILE_SIZE + 8 },
});

export type Ch202RouteAnchorName = keyof typeof CH202_ROUTE_ANCHORS;

/** Breakable tile coordinates (this stage has no breakable barricade). */
export const CH202_BREAKABLES: readonly { tx: number; ty: number }[] = Object.freeze([]);

/** Enemy spawns in stage order. Coordinates are enemy body centers (px). */
export const CH202_LEVEL_ENEMIES: readonly EnemySpawn[] = Object.freeze([
  // 1. Yard ground crawler (floor row 39, top y=624 -> center y=617).
  { type: 'crawler', x: 648, y: 617, patrolMinX: 636, patrolMaxX: 708 },
  // 2. Yard scaffold-ledge turret (ledge top row 37, top y=592 -> center y=582).
  { type: 'turret', x: 800, y: 582 },
  // 3. F2 guard drone hovering above the left deck near cp2.
  { type: 'drone', x: 1144, y: 336, homeX: 1144, homeY: 336 },
  // 4. F2 ground crawler (floor row 28, top y=448 -> center y=441).
  { type: 'crawler', x: 1226, y: 441, patrolMinX: 1200, patrolMaxX: 1252 },
  // 5. F2 scaffold-ledge turret (ledge top row 26, top y=416 -> center y=406).
  { type: 'turret', x: 1296, y: 406 },
  // 6. Moth hovering in the climb-2 gap above the right-side hazard pit.
  { type: 'moth', x: 1432, y: 440, homeX: 1432, homeY: 440 },
  // 7. F3 guard drone hovering above the right end of the upper scaffold.
  { type: 'drone', x: 1608, y: 208, homeX: 1608, homeY: 208 },
  // 8. F4 guard drone hovering above the top deck near the goal approach.
  { type: 'drone', x: 1530, y: 40, homeX: 1530, homeY: 40 },
]);

interface CheckpointSpec {
  id: string;
  col: number;
  groundRow: number;
}

/** Checkpoint columns and the solid ground row each player stands on. */
export const CH202_CHECKPOINT_SPECS: readonly CheckpointSpec[] = Object.freeze([
  { id: 'start', col: 4, groundRow: 41 },
  { id: 'cp1', col: 28, groundRow: 39 },
  { id: 'cp2', col: 66, groundRow: 28 },
  { id: 'cp3', col: 95, groundRow: 19 },
  { id: 'cp4', col: 89, groundRow: 7 },
]);

/** Required environmental story triggers (exactly two). */
export const CH202_LORE_TRIGGERS: readonly LoreTrigger[] = Object.freeze([
  {
    id: 'ch2-02-log',
    kind: 'log',
    x: 32 * TILE_SIZE + TILE_SIZE / 2,
    y: 39 * TILE_SIZE - PLAYER_HALF_H,
    text: '작업 로그 — 관리 범위 외 생명 반응 감지. 공사 중단.',
  },
  {
    id: 'ch2-02-sign',
    kind: 'sign',
    x: 92 * TILE_SIZE + TILE_SIZE / 2,
    y: 7 * TILE_SIZE - PLAYER_HALF_H,
    text: '상층부 — 관리자 외 접근 금지',
  },
]);

/** Goal tile coordinates on the F4 top deck. */
export const CH202_GOAL_TILE = Object.freeze({ tx: 99, ty: 6 });

function parseRows(rows: readonly string[]): { cols: number; tiles: TileKind[] } {
  if (rows.length === 0) {
    throw new Error('CH.2-02 level must have at least one row');
  }
  const cols = rows[0]!.length;
  const tiles: TileKind[] = [];
  for (let ty = 0; ty < rows.length; ty += 1) {
    const row = rows[ty]!;
    if (row.length !== cols) {
      throw new Error(`CH.2-02 level row ${ty} has length ${row.length}, expected ${cols}`);
    }
    for (let tx = 0; tx < row.length; tx += 1) {
      const char = row[tx]!;
      const kind = CHAR_TO_TILE[char];
      if (kind === undefined) {
        throw new Error(`Unknown CH.2-02 level tile '${char}' at (${tx},${ty})`);
      }
      tiles.push(kind);
    }
  }
  return { cols, tiles };
}

function findGoalTile(tiles: readonly TileKind[], cols: number): { tx: number; ty: number } {
  let goalIndex = -1;
  for (let i = 0; i < tiles.length; i += 1) {
    if (tiles[i] !== TileKind.Goal) continue;
    if (goalIndex !== -1) throw new Error('CH.2-02 must contain exactly one Goal tile');
    goalIndex = i;
  }
  if (goalIndex === -1) throw new Error('CH.2-02 must contain exactly one Goal tile');
  return { tx: goalIndex % cols, ty: Math.floor(goalIndex / cols) };
}

export function createCh202Level(): LevelData {
  const { cols, tiles } = parseRows(CH202_LEVEL_ROWS);
  const rows = CH202_LEVEL_ROWS.length;
  const grid = new TileGrid(cols, rows, tiles, TILE_SIZE);

  const checkpoints: LevelCheckpoint[] = CH202_CHECKPOINT_SPECS.map((spec) => ({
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
    enemies: CH202_LEVEL_ENEMIES.map((spawn) => ({ ...spawn })),
    lore: CH202_LORE_TRIGGERS.map((trigger) => ({ ...trigger })),
  };
}
