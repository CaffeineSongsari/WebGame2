import { PLAYER_HALF_H, TILE_SIZE } from '../constants';
import { TileGrid, TileKind } from '../collision/TileGrid';
import type { EnemySpawn, LevelCheckpoint, LevelData } from './types';

export type { EnemySpawn, LevelCheckpoint, LevelData } from './types';

/**
 * Chapter 1 stage 2 ("CH.1-02 잠식된 수로"): a swing / traversal stage,
 * 88 columns x 32 rows of 16px tiles (1408x512 px).
 *
 * Route, from left to right:
 *   start terrace (cols 1-10, ground row 26, start checkpoint at col 3)
 *   -> gap A (cols 11-20, 10 tiles wide, hazard row 31) under a hanging broken
 *      aqueduct slab (solid row 17, cols 14-20) with NO anchor: the player must
 *      jump and hook the slab's underside surface to cross (a plain jump +
 *      air dash cannot clear the gap).
 *   -> terrace B (cols 21-37, ground row 24, cp1 at col 23): ground crawler and
 *      a turret on a 2-tile-high brick ledge (cols 35-37, rows 22-23, top row 22).
 *   -> gap B (cols 38-49, 12 tiles wide, hazard row 31): four floating anchors
 *      A1 (39,15) -> A2 (42,12) -> A3 (45,10) -> A4 (48,13) form a chain of
 *      reel-up and transfer swings over the pit.
 *   -> terrace C (cols 50-65, ground row 24, cp2 at col 60): entrance crawler
 *      and a moth hovering above the arena.
 *   -> pit D (cols 66-70, hazard row 31) and the tall tower D (cols 71-79,
 *      rows 12-31, top row 12, cp3 at col 73): a 12-tile (192px) vertical climb
 *      that chains three anchors D1 (67,17) -> D2 (69,12) -> D3 (71,7).
 *   -> final swing-up from tower D over the last pit (cols 80-81 hazard,
 *      cols 82-86 open void): F1 (78,6) -> F2 (83,2), reeling up and dropping
 *      onto the high goal platform E (cols 82-86, rows 6-9, top row 6) where
 *      the single goal tile G sits at (84,5), one row above the ground.
 *
 * Critical path (world-pixel centers; anchor tiles are the 16px tile centers):
 *   start (56,405) -> launch edge (171,405) -> jump apex (~205,364)
 *   -> surface hook on slab underside (tile ~(18,17), attach y=290)
 *   -> land on B / cp1 (376,373) -> jump onto turret ledge (top row 22)
 *   -> launch edge (603,341) -> A1 (632,248) -> A2 (680,200) -> A3 (728,168)
 *   -> A4 (776,216) -> land on C, cp2 (968,373)
 *   -> launch edge (1051,373) -> D1 (1080,280) -> D2 (1112,200) -> D3 (1144,120)
 *   -> drop onto tower D top (col 71, stand y=181), cp3 (1176,181)
 *   -> F1 (1256,104) -> F2 (1336,40) -> drop onto platform E (stand y=85)
 *   -> goal tile (84,5) at (1352,88).
 *
 * Hazards sit on the bottom row (row 31) of the four pits:
 *   cols 11-20, 38-49, 66-70 and 80-81 (cols 82-86 are an open void below E).
 * Enemies (5): crawler on B, turret on B's ledge, moth in gap B's airspace,
 *   crawler on C's left entrance, moth hovering above C.
 */
export const SWING_LEVEL_ROWS: readonly string[] = Object.freeze([
  '#......................................................................................#',
  '#......................................................................................#',
  '#..................................................................................A...#',
  '#......................................................................................#',
  '#......................................................................................#',
  '#...................................................................................G..#',
  '#.............................................................................A...######',
  '#......................................................................A..........######',
  '#.................................................................................######',
  '#.................................................................................######',
  '#............................................A.........................................#',
  '#......................................................................................#',
  '#.........................................A..........................A.#########.......#',
  '#...............................................A......................#########.......#',
  '#......................................................................#########.......#',
  '#......................................A...............................#########.......#',
  '#......................................................................#########.......#',
  '#.............#######..............................................A...#########.......#',
  '#......................................................................#########.......#',
  '#......................................................................#########.......#',
  '#......................................................................#########.......#',
  '#......................................................................#########.......#',
  '#..................................###.................................#########.......#',
  '#..................................###.................................#########.......#',
  '#....................#################............################.....#########.......#',
  '#....................#################............################.....#########.......#',
  '###########..........#################............################.....#########.......#',
  '###########..........#################............################.....#########.......#',
  '###########..........#################............################.....#########.......#',
  '###########..........#################............################.....#########.......#',
  '###########..........#################............################.....#########.......#',
  '###########^^^^^^^^^^#################^^^^^^^^^^^^################^^^^^#########^^.....#',
]);

const LEVEL_ID = 'ch1-02';
const LEVEL_NAME = 'CH.1-02 잠식된 수로';

const CHAR_TO_TILE: Readonly<Record<string, TileKind>> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
};

/** Anchor tile coordinates in row-major order (matches grid.anchors). */
export const SWING_LEVEL_ANCHORS: readonly { tx: number; ty: number }[] = Object.freeze([
  { tx: 83, ty: 2 },
  { tx: 78, ty: 6 },
  { tx: 71, ty: 7 },
  { tx: 45, ty: 10 },
  { tx: 42, ty: 12 },
  { tx: 69, ty: 12 },
  { tx: 48, ty: 13 },
  { tx: 39, ty: 15 },
  { tx: 67, ty: 17 },
]);

/** Enemy spawns in stage order. Coordinates are enemy body centers (px). */
export const SWING_LEVEL_ENEMIES: readonly EnemySpawn[] = Object.freeze([
  // Terrace B ground (feet on row 24, y=384 -> center y=377).
  { type: 'crawler', x: 520, y: 377, patrolMinX: 500, patrolMaxX: 544 },
  // Terrace B turret ledge (cols 35-37, rows 22-23, top y=352 -> center y=342).
  { type: 'turret', x: 600, y: 342 },
  // Gap B airspace above the hazard pit.
  { type: 'moth', x: 720, y: 400, homeX: 720, homeY: 400 },
  // Terrace C left entrance (feet on row 24, y=384 -> center y=377).
  { type: 'crawler', x: 826, y: 377, patrolMinX: 812, patrolMaxX: 840 },
  // Hovering above terrace C, out of jump reach.
  { type: 'moth', x: 960, y: 240, homeX: 960, homeY: 240 },
]);

/** Checkpoint columns and the solid ground row each player stands on. */
const CHECKPOINT_SPECS: readonly { id: string; col: number; groundRow: number }[] = [
  { id: 'start', col: 3, groundRow: 26 },
  { id: 'cp1', col: 23, groundRow: 24 },
  { id: 'cp2', col: 60, groundRow: 24 },
  { id: 'cp3', col: 73, groundRow: 12 },
];

function parseRows(rows: readonly string[]): { cols: number; tiles: TileKind[] } {
  if (rows.length === 0) {
    throw new Error('Swing level must have at least one row');
  }
  const cols = rows[0].length;
  const tiles: TileKind[] = [];
  for (let ty = 0; ty < rows.length; ty += 1) {
    const row = rows[ty];
    if (row.length !== cols) {
      throw new Error(`Swing level row ${ty} has length ${row.length}, expected ${cols}`);
    }
    for (let tx = 0; tx < row.length; tx += 1) {
      const char = row[tx];
      const kind = CHAR_TO_TILE[char];
      if (kind === undefined) {
        throw new Error(`Unknown swing level tile '${char}' at (${tx}, ${ty})`);
      }
      tiles.push(kind);
    }
  }
  return { cols, tiles };
}

function findGoalTile(tiles: readonly TileKind[], cols: number): { tx: number; ty: number } {
  let goalIndex = -1;
  for (let i = 0; i < tiles.length; i += 1) {
    if (tiles[i] === TileKind.Goal) {
      if (goalIndex !== -1) {
        throw new Error('Swing level must contain exactly one Goal tile');
      }
      goalIndex = i;
    }
  }
  if (goalIndex === -1) {
    throw new Error('Swing level must contain exactly one Goal tile');
  }
  return { tx: goalIndex % cols, ty: Math.floor(goalIndex / cols) };
}

export function createSwingLevel(): LevelData {
  const { cols, tiles } = parseRows(SWING_LEVEL_ROWS);
  const rows = SWING_LEVEL_ROWS.length;
  const grid = new TileGrid(cols, rows, tiles, TILE_SIZE);

  const checkpoints: LevelCheckpoint[] = CHECKPOINT_SPECS.map((spec) => ({
    id: spec.id,
    x: spec.col * TILE_SIZE + TILE_SIZE / 2,
    y: spec.groundRow * TILE_SIZE - PLAYER_HALF_H,
  }));
  const firstCheckpoint = checkpoints[0];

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
    enemies: SWING_LEVEL_ENEMIES.map((spawn) => ({ ...spawn })),
  };
}
