import { PLAYER_HALF_H, TILE_SIZE } from '../constants';
import { TileGrid, TileKind } from '../collision/TileGrid';
import type { LevelCheckpoint, LevelData } from './types';

/**
 * M3 chapter 1 stage 3 boss arena: 64 columns x 24 rows of 16px tiles (1024x384 px).
 * Layout:
 *   entry safe zone (cols 0-12, floor top row 20, spawn col 3 -> (56, 309))
 *   -> hazard gap (cols 13-14, empty rows 20-22, hazard '^' on bottom row 23)
 *   -> boss arena (floor cols 15-60, rows 20-23, top y=320; cp_boss at col 17)
 *   with an overhead ceiling slab (cols 18-46, rows 5-6) carrying three hanging
 *   anchors 'A' on row 7 at cols 22, 32, 42 -> centers (360,120), (520,120), (680,120),
 *   two side platforms on row 15 (cols 16-20 left, cols 46-50 right) and the goal 'G'
 *   at (56, 19) on the arena floor near the right wall (cols 61-63, rows 0-23).
 *   The left boundary wall is col 0 (rows 0-23). The central arena volume
 *   (cols 24-44, rows 10-19) is empty so the 64x52 boss fits at spawn (648, 294)
 *   and across the arena floor.
 * Tile counts: Empty 1134, Solid 396, Anchor 3, Hazard 2, Goal 1 (total 1536).
 * No regular enemy spawns; the boss is owned by the boss simulation/AI.
 */
export const BOSS_LEVEL_ROWS: readonly string[] = Object.freeze([
  '#............................................................###',
  '#............................................................###',
  '#............................................................###',
  '#............................................................###',
  '#............................................................###',
  '#.................#############################..............###',
  '#.................#############################..............###',
  '#.....................A.........A.........A..................###',
  '#............................................................###',
  '#............................................................###',
  '#............................................................###',
  '#............................................................###',
  '#............................................................###',
  '#............................................................###',
  '#............................................................###',
  '#...............#####.........................#####..........###',
  '#............................................................###',
  '#............................................................###',
  '#............................................................###',
  '#.......................................................G....###',
  '#############..#################################################',
  '#############..#################################################',
  '#############..#################################################',
  '#############^^#################################################',
]);

/** Arena bounds in tile coordinates (informative; aligns with the map above). */
export const BOSS_ARENA = {
  leftCol: 15,
  rightCol: 60,
  floorRow: 20,
  bossSpawnCol: 40,
} as const;

/** Boss body center, half extents and spawn point resting on the arena floor (648, 294). */
export const BOSS_SPAWN: Readonly<{ x: number; y: number; halfW: number; halfH: number }> =
  Object.freeze({
    x: BOSS_ARENA.bossSpawnCol * TILE_SIZE + TILE_SIZE / 2,
    y: BOSS_ARENA.floorRow * TILE_SIZE - 26,
    halfW: 32,
    halfH: 26,
  });

const LEVEL_ID = 'ch1-03';
const LEVEL_NAME = 'CH.1-03 수호기계의 방';

const LEVEL_COLS = 64;
const LEVEL_ROWS = 24;

const CHAR_TO_TILE: Readonly<Record<string, TileKind>> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
};

/** Checkpoint columns and the solid ground row each player stands on. */
const CHECKPOINT_SPECS: readonly { id: string; col: number; groundRow: number }[] = [
  { id: 'start', col: 3, groundRow: 20 },
  { id: 'cp_boss', col: 17, groundRow: 20 },
];

function parseRows(rows: readonly string[]): { cols: number; tiles: TileKind[] } {
  if (rows.length !== LEVEL_ROWS) {
    throw new Error(`Boss level must have ${LEVEL_ROWS} rows, got ${rows.length}`);
  }
  const cols = rows[0].length;
  if (cols !== LEVEL_COLS) {
    throw new Error(`Boss level must have ${LEVEL_COLS} columns, got ${cols}`);
  }
  const tiles: TileKind[] = [];
  for (let ty = 0; ty < rows.length; ty += 1) {
    const row = rows[ty];
    if (row.length !== cols) {
      throw new Error(`Boss level row ${ty} has length ${row.length}, expected ${cols}`);
    }
    for (let tx = 0; tx < row.length; tx += 1) {
      const char = row[tx];
      const kind = CHAR_TO_TILE[char];
      if (kind === undefined) {
        throw new Error(`Unknown boss level tile '${char}' at (${tx}, ${ty})`);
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
        throw new Error('Boss level must contain exactly one Goal tile');
      }
      goalIndex = i;
    }
  }
  if (goalIndex === -1) {
    throw new Error('Boss level must contain exactly one Goal tile');
  }
  return { tx: goalIndex % cols, ty: Math.floor(goalIndex / cols) };
}

export function createBossLevel(): LevelData {
  const { cols, tiles } = parseRows(BOSS_LEVEL_ROWS);
  const rows = BOSS_LEVEL_ROWS.length;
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
    enemies: [],
    boss: {
      ...BOSS_SPAWN,
      maxHp: 24,
      floorY: BOSS_ARENA.floorRow * TILE_SIZE,
      minX: BOSS_ARENA.leftCol * TILE_SIZE + BOSS_SPAWN.halfW,
      maxX: (BOSS_ARENA.rightCol + 1) * TILE_SIZE - BOSS_SPAWN.halfW,
    },
  };
}
