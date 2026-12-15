import { PLAYER_HALF_H, TILE_SIZE } from '../constants';
import { TileGrid, TileKind } from '../collision/TileGrid';
import type { EnemySpawn, LevelCheckpoint, LevelData } from './types';

export type { EnemySpawn, LevelCheckpoint, LevelData } from './types';

/**
 * M2 combat test stage: 72 columns x 30 rows of 16px tiles (1152x480 px).
 * Layout, from left to right:
 *   start ground (cols 0-36, row 24) with a raised brick ledge (cols 15-18, rows 20-21)
 *   -> hazard gap (cols 37-45, hazard on row 29) -> final arena (cols 46-71, row 22)
 *   with a raised ledge (cols 56-60, rows 18-19), a side pillar (col 71, rows 13-21)
 *   and the goal at (68, 21). A stepped ledge (cols 21-23, rows 22-23) sits on the
 *   start ground, and upper decorations (rows 6-11) carry the anchors.
 * Enemy spawns: crawlers 4, turrets 2, moths 2. Checkpoints: start, cp1, cp2.
 */
export const COMBAT_LEVEL_ROWS: readonly string[] = Object.freeze([
  '........................................................................',
  '........................................................................',
  '........................................................................',
  '........................................................................',
  '........................................................................',
  '........................................................................',
  '..............................................................#######...',
  '.........................#######..................######......#######...',
  '..........######.........#######..................######.........A......',
  '..........######............A..........#####.........A..................',
  '.............A.........................#####............................',
  '.........................................A..............................',
  '........................................................................',
  '.......................................................................#',
  '.......................................................................#',
  '.......................................................................#',
  '.......................................................................#',
  '.......................................................................#',
  '........................................................#####..........#',
  '........................................................#####..........#',
  '...............####....................................................#',
  '...............####.................................................G..#',
  '.....................###......................##########################',
  '.....................###......................##########################',
  '#####################################.........##########################',
  '#####################################.........##########################',
  '#####################################.........##########################',
  '#####################################.........##########################',
  '#####################################.........##########################',
  '#####################################^^^^^^^^^##########################',
]);

const LEVEL_ID = 'm2-combat-room';
const LEVEL_NAME = 'M2 전투 테스트 무대';

const CHAR_TO_TILE: Readonly<Record<string, TileKind>> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
};

/** Anchor tile coordinates in row-major order (matches grid.anchors). */
export const COMBAT_LEVEL_ANCHORS: readonly { tx: number; ty: number }[] = Object.freeze([
  { tx: 65, ty: 8 },
  { tx: 28, ty: 9 },
  { tx: 53, ty: 9 },
  { tx: 13, ty: 10 },
  { tx: 41, ty: 11 },
]);

/** Enemy spawns in level order. Coordinates are enemy body centers (px). */
export const COMBAT_LEVEL_ENEMIES: readonly EnemySpawn[] = Object.freeze([
  { type: 'crawler', x: 184, y: 377, patrolMinX: 152, patrolMaxX: 216 },
  { type: 'crawler', x: 440, y: 377, patrolMinX: 392, patrolMaxX: 536 },
  { type: 'turret', x: 280, y: 310 },
  { type: 'moth', x: 680, y: 264, homeX: 680, homeY: 264 },
  { type: 'crawler', x: 840, y: 345, patrolMinX: 824, patrolMaxX: 880 },
  { type: 'turret', x: 936, y: 278 },
  { type: 'moth', x: 1000, y: 248, homeX: 1000, homeY: 248 },
  { type: 'crawler', x: 1064, y: 345, patrolMinX: 1000, patrolMaxX: 1104 },
]);

/** Checkpoint columns and the solid ground row each player stands on. */
const CHECKPOINT_SPECS: readonly { id: string; col: number; groundRow: number }[] = [
  { id: 'start', col: 3, groundRow: 24 },
  { id: 'cp1', col: 34, groundRow: 24 },
  { id: 'cp2', col: 47, groundRow: 22 },
];

function parseRows(rows: readonly string[]): { cols: number; tiles: TileKind[] } {
  if (rows.length === 0) {
    throw new Error('Combat level must have at least one row');
  }
  const cols = rows[0].length;
  const tiles: TileKind[] = [];
  for (let ty = 0; ty < rows.length; ty += 1) {
    const row = rows[ty];
    if (row.length !== cols) {
      throw new Error(
        `Combat level row ${ty} has length ${row.length}, expected ${cols}`,
      );
    }
    for (let tx = 0; tx < row.length; tx += 1) {
      const char = row[tx];
      const kind = CHAR_TO_TILE[char];
      if (kind === undefined) {
        throw new Error(`Unknown combat level tile '${char}' at (${tx}, ${ty})`);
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
        throw new Error('Combat level must contain exactly one Goal tile');
      }
      goalIndex = i;
    }
  }
  if (goalIndex === -1) {
    throw new Error('Combat level must contain exactly one Goal tile');
  }
  return { tx: goalIndex % cols, ty: Math.floor(goalIndex / cols) };
}

export function createCombatLevel(): LevelData {
  const { cols, tiles } = parseRows(COMBAT_LEVEL_ROWS);
  const rows = COMBAT_LEVEL_ROWS.length;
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
    enemies: COMBAT_LEVEL_ENEMIES.map((spawn) => ({ ...spawn })),
  };
}
