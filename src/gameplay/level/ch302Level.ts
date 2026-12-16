import { PLAYER_HALF_H, TILE_SIZE } from '../constants';
import { TileGrid, TileKind } from '../collision/TileGrid';
import type {
  EnemySpawn,
  LevelCheckpoint,
  LevelData,
  LoreTrigger,
} from './types';

/**
 * Campaign CH.3-02 ("CH.3-02 관리되는 층"): a tall vertical ascent through the
 * upper managed floors of the company tower — corporate lobby / server decks
 * reclaimed by vines, an elevator atrium shaft, and the manager-only top floor.
 *
 * 100 columns x 48 rows of 16px tiles (1600x768 px). World boundaries are the
 * full-height solid walls at cols 0 and 99. The route climbs bottom-left to
 * top-right through four managed floors and three anchor chains (11 anchors):
 *
 *   service floor D0 (cols 1-12, floor row 43, start cp col 4, standing y=677):
 *     a low-ceilinged service bay (decorative ceiling row 33, cols 1-12).
 *   -> gap G0 (cols 13-22, 10 tiles, hazard row 47) under the cracked glass
 *      skybridge canopy (row 33, cols 16-22): jump from the bay lip and hook
 *      the canopy underside as a free SURFACE target, reel to min rope, swing
 *      right and drop onto the lobby floor F1.
 *   -> lower lobby / server hall F1 (cols 23-55, rows 40-47 solid, floor row
 *      40, standing y=629, cp1 col 26): lore log at col 30 (x=488, y=629),
 *      a decorative ceiling slab at row 31 (cols 26-38), a ground crawler
 *      patrolling cols 34-39 and a turret on the raised server-rack ledge
 *      (cols 45-49, rows 38-39, top row 38, turret center (760,598)).
 *   -> elevator atrium climb 1 over the shaft pit cols 56-63 (hazard row 47):
 *      a four-anchor chain A1 (58,36) -> A2 (60,32) -> A3 (62,27) ->
 *      A4 (65,23). A4 hangs directly above F2's left deck (col 65); a min-rope
 *      drop lands on the server deck.
 *   -> server deck F2 (cols 64-83, rows 29-47 solid, floor row 29, standing
 *      y=453, cp2 col 66): a security drone hovers over the left deck near
 *      cp2, a second crawler patrols cols 74-77, and a second turret stands on
 *      the raised ledge (cols 78-82, rows 27-28, top row 27, turret center
 *      (1288,422)).
 *   -> climbing shaft 2 over the pit cols 84-90 (hazard row 47): B1 (86,25) ->
 *      B2 (88,20) -> B3 (91,14). A moth hovers in the gap over the hazard;
 *      B3 hangs above F3's left edge (col 91).
 *   -> upper scaffold F3 (cols 91-97, rows 19-21 solid slab, floor row 19,
 *      standing y=293, cp3 col 94): a security drone hovers under the top
 *      floor above the deck's right end. From F3's left edge the final chain
 *      climbs left and back over F4: C1 (88,16) -> C2 (84,12) -> C3 (80,8) ->
 *      C4 (88,2).
 *   -> top deck F4 (cols 86-98, rows 7-9 solid slab, floor row 7, standing
 *      y=101, cp4 col 89): lore sign at col 93 (x=1496, y=101), a third drone
 *      hovers above the goal approach, and the goal tile G sits at (96,6) near
 *      the high deck's right end, foreshadowing the manager-only top floor.
 *
 * Hazard clusters (all on bottom row 47): cols 13-22 (gap G0), cols 56-63
 * (elevator shaft pit), cols 84-98 (climb 2 / right vertical pit under F3 and
 * F4). All vertical gaps and missed hooks drop into these hazards.
 *
 * Anchors in row-major order (11): (88,2), (80,8), (84,12), (91,14), (88,16),
 * (88,20), (65,23), (86,25), (62,27), (60,32), (58,36).
 * Enemies (8, ids in spawn order): crawler, turret, drone, crawler, turret,
 * moth, drone, drone.
 * Checkpoints (5): start, cp1, cp2, cp3, cp4.
 * Lore triggers (2): ch3-02-log on F1, ch3-02-sign on F4.
 */
export const CH302_COLS = 100;
export const CH302_ROWS = 48;

export const CH302_LEVEL_ROWS: readonly string[] = Object.freeze([
  '#..................................................................................................#',
  '#..................................................................................................#',
  '#.......................................................................................A..........#',
  '#..................................................................................................#',
  '#..................................................................................................#',
  '#..................................................................................................#',
  '#...............................................................................................G..#',
  '#.....................................................................................##############',
  '#...............................................................................A.....##############',
  '#.....................................................................................##############',
  '#..................................................................................................#',
  '#..................................................................................................#',
  '#...................................................................................A..............#',
  '#..................................................................................................#',
  '#..........................................................................................A.......#',
  '#..................................................................................................#',
  '#.......................................................................................A..........#',
  '#..................................................................................................#',
  '#..................................................................................................#',
  '#..........................................................................................#######.#',
  '#.......................................................................................A..#######.#',
  '#..........................................................................................#######.#',
  '#..................................................................................................#',
  '#................................................................A.................................#',
  '#..................................................................................................#',
  '#.....................................................................................A............#',
  '#..................................................................................................#',
  '#.............................................................A...............#####................#',
  '#.............................................................................#####................#',
  '#...............................................................####################...............#',
  '#...............................................................####################...............#',
  '#.........................#############.........................####################...............#',
  '#...........................................................A...####################...............#',
  '#############...#######.........................................####################...............#',
  '#...............................................................####################...............#',
  '#...............................................................####################...............#',
  '#.........................................................A.....####################...............#',
  '#...............................................................####################...............#',
  '#............................................#####..............####################...............#',
  '#............................................#####..............####################...............#',
  '#......................#################################........####################...............#',
  '#......................#################################........####################...............#',
  '#......................#################################........####################...............#',
  '#############..........#################################........####################...............#',
  '#############..........#################################........####################...............#',
  '#############..........#################################........####################...............#',
  '#############..........#################################........####################...............#',
  '#############^^^^^^^^^^#################################^^^^^^^^####################^^^^^^^^^^^^^^^#',
]);

const LEVEL_ID = 'ch3-02';
const LEVEL_NAME = 'CH.3-02 관리되는 층';

const CHAR_TO_TILE: Readonly<Record<string, TileKind>> = Object.freeze({
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
  B: TileKind.Breakable,
});

/** Anchor tile coordinates in row-major order (matches grid.anchors). */
export const CH302_LEVEL_ANCHORS: readonly { tx: number; ty: number }[] = Object.freeze([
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
]);

/** Named route anchors (tile coordinates + world-pixel tile centers). */
export const CH302_ROUTE_ANCHORS = Object.freeze({
  /** Elevator atrium climb 1 (lobby F1 -> server deck F2): entry, shaft, landing above F2. */
  a1: { tx: 58, ty: 36, x: 58 * TILE_SIZE + 8, y: 36 * TILE_SIZE + 8 },
  a2: { tx: 60, ty: 32, x: 60 * TILE_SIZE + 8, y: 32 * TILE_SIZE + 8 },
  a3: { tx: 62, ty: 27, x: 62 * TILE_SIZE + 8, y: 27 * TILE_SIZE + 8 },
  a4: { tx: 65, ty: 23, x: 65 * TILE_SIZE + 8, y: 23 * TILE_SIZE + 8 },
  /** Climb 2 (F2 -> F3): entry, mid, landing above F3's left edge. */
  b1: { tx: 86, ty: 25, x: 86 * TILE_SIZE + 8, y: 25 * TILE_SIZE + 8 },
  b2: { tx: 88, ty: 20, x: 88 * TILE_SIZE + 8, y: 20 * TILE_SIZE + 8 },
  b3: { tx: 91, ty: 14, x: 91 * TILE_SIZE + 8, y: 14 * TILE_SIZE + 8 },
  /** Final chain (F3 -> F4 top deck): exit-left, climb, turn, drop above F4. */
  c1: { tx: 88, ty: 16, x: 88 * TILE_SIZE + 8, y: 16 * TILE_SIZE + 8 },
  c2: { tx: 84, ty: 12, x: 84 * TILE_SIZE + 8, y: 12 * TILE_SIZE + 8 },
  c3: { tx: 80, ty: 8, x: 80 * TILE_SIZE + 8, y: 8 * TILE_SIZE + 8 },
  c4: { tx: 88, ty: 2, x: 88 * TILE_SIZE + 8, y: 2 * TILE_SIZE + 8 },
});

export type Ch302RouteAnchorName = keyof typeof CH302_ROUTE_ANCHORS;

/** Breakable tile coordinates (this stage has no breakable barricade). */
export const CH302_BREAKABLES: readonly { tx: number; ty: number }[] = Object.freeze([]);

/** Enemy spawns in stage order. Coordinates are enemy body centers (px). */
export const CH302_LEVEL_ENEMIES: readonly EnemySpawn[] = Object.freeze([
  // 1. Lower lobby ground crawler (floor row 40, top y=640 -> center y=633).
  { type: 'crawler', x: 576, y: 633, patrolMinX: 552, patrolMaxX: 632 },
  // 2. Lobby server-rack ledge turret (ledge top row 38, top y=608 -> center y=598).
  { type: 'turret', x: 760, y: 598 },
  // 3. F2 server-deck guard drone hovering above the left deck near cp2.
  { type: 'drone', x: 1136, y: 340, homeX: 1136, homeY: 340 },
  // 4. F2 server-deck ground crawler (floor row 29, top y=464 -> center y=457).
  { type: 'crawler', x: 1210, y: 457, patrolMinX: 1184, patrolMaxX: 1236 },
  // 5. F2 server-rack turret (ledge top row 27, top y=432 -> center y=422).
  { type: 'turret', x: 1288, y: 422 },
  // 6. Moth hovering in the climbing-shaft gap above the right-side hazard pit.
  { type: 'moth', x: 1416, y: 440, homeX: 1416, homeY: 440 },
  // 7. F3 guard drone hovering under the top-floor slab above the deck's right end.
  { type: 'drone', x: 1536, y: 180, homeX: 1536, homeY: 180 },
  // 8. F4 guard drone hovering above the top deck near the goal approach.
  { type: 'drone', x: 1536, y: 52, homeX: 1536, homeY: 52 },
]);

interface CheckpointSpec {
  id: string;
  col: number;
  groundRow: number;
}

/** Checkpoint columns and the solid ground row each player stands on. */
export const CH302_CHECKPOINT_SPECS: readonly CheckpointSpec[] = Object.freeze([
  { id: 'start', col: 4, groundRow: 43 },
  { id: 'cp1', col: 26, groundRow: 40 },
  { id: 'cp2', col: 66, groundRow: 29 },
  { id: 'cp3', col: 94, groundRow: 19 },
  { id: 'cp4', col: 89, groundRow: 7 },
]);

/** Required environmental story triggers (exactly two). */
export const CH302_LORE_TRIGGERS: readonly LoreTrigger[] = Object.freeze([
  {
    id: 'ch3-02-log',
    kind: 'log',
    x: 30 * TILE_SIZE + TILE_SIZE / 2,
    y: 40 * TILE_SIZE - PLAYER_HALF_H,
    text: '관리 시스템: 침입자를 관리자 보호 구역으로 유도 중.',
  },
  {
    id: 'ch3-02-sign',
    kind: 'sign',
    x: 93 * TILE_SIZE + TILE_SIZE / 2,
    y: 7 * TILE_SIZE - PLAYER_HALF_H,
    text: '최상층 — 관리자 전용',
  },
]);

/** Goal tile coordinates on the F4 top deck. */
export const CH302_GOAL_TILE = Object.freeze({ tx: 96, ty: 6 });

function parseRows(rows: readonly string[]): { cols: number; tiles: TileKind[] } {
  if (rows.length === 0) {
    throw new Error('CH.3-02 level must have at least one row');
  }
  const cols = rows[0]!.length;
  const tiles: TileKind[] = [];
  for (let ty = 0; ty < rows.length; ty += 1) {
    const row = rows[ty]!;
    if (row.length !== cols) {
      throw new Error(`CH.3-02 level row ${ty} has length ${row.length}, expected ${cols}`);
    }
    for (let tx = 0; tx < row.length; tx += 1) {
      const char = row[tx]!;
      const kind = CHAR_TO_TILE[char];
      if (kind === undefined) {
        throw new Error(`Unknown CH.3-02 level tile '${char}' at (${tx},${ty})`);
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
    if (goalIndex !== -1) throw new Error('CH.3-02 must contain exactly one Goal tile');
    goalIndex = i;
  }
  if (goalIndex === -1) throw new Error('CH.3-02 must contain exactly one Goal tile');
  return { tx: goalIndex % cols, ty: Math.floor(goalIndex / cols) };
}

export function createCh302Level(): LevelData {
  const { cols, tiles } = parseRows(CH302_LEVEL_ROWS);
  const rows = CH302_LEVEL_ROWS.length;
  const grid = new TileGrid(cols, rows, tiles, TILE_SIZE);

  const checkpoints: LevelCheckpoint[] = CH302_CHECKPOINT_SPECS.map((spec) => ({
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
    enemies: CH302_LEVEL_ENEMIES.map((spawn) => ({ ...spawn })),
    lore: CH302_LORE_TRIGGERS.map((trigger) => ({ ...trigger })),
  };
}
