import { PLAYER_HALF_H, TILE_SIZE } from '../constants';
import { TileGrid, TileKind } from '../collision/TileGrid';

export interface LevelCheckpoint {
  id: string; // 'start' | 'cp1' | 'cp2'
  /** Player-center x while standing at this checkpoint (px). */
  x: number;
  /** Player-center y while standing (px) = groundTopY - PLAYER_HALF_H. */
  y: number;
}

export interface LevelData {
  id: string;
  name: string;
  grid: TileGrid;
  spawn: { x: number; y: number };
  checkpoints: readonly LevelCheckpoint[];
  goalTile: { tx: number; ty: number; x: number; y: number };
  widthPx: number;
  heightPx: number;
}

/**
 * M1 grey-box test course: 64 columns x 30 rows of 16px tiles (1024x480 px).
 * Layout, from left to right:
 *   start ground (cols 0-10) -> gap 1 (cols 11-19) -> mid ledge (cols 20-27)
 *   -> gap 2 (cols 28-44) with two slabs and three anchors
 *   -> third ledge (cols 45-51) -> final tower climb (cols 56-63) with goal on top.
 * Hazard tiles fill the pit row (row 29) under every gap.
 */
export const TEST_LEVEL_ROWS: readonly string[] = Object.freeze([
  '................................................................',
  '................................................................',
  '................................................................',
  '................................................................',
  '................................................................',
  '................................................................',
  '......................................######....................',
  '......................................######...............A....',
  '.............................#####....######....................',
  '.............................#####..............................',
  '.............................#####..A...........................',
  '.............#######............................................',
  '.............#######...............................A........G...',
  '..........................................A.............########',
  '............A..................A........................########',
  '........................................................########',
  '........................................................########',
  '........................................................########',
  '........................................................########',
  '........................................................########',
  '........................................................########',
  '.............................................#######....########',
  '....................########.................#######....########',
  '....................########.................#######....########',
  '###########.........########.................#######....########',
  '###########.........########.................#######....########',
  '###########.........########.................#######....########',
  '###########.........########.................#######....########',
  '###########.........########.................#######....########',
  '###########^^^^^^^^^########^^^^^^^^^^^^^^^^^#######^^^^########',
]);

const LEVEL_ID = 'm1-test-room';
const LEVEL_NAME = 'M1 테스트 무대';

const CHAR_TO_TILE: Readonly<Record<string, TileKind>> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
};

/** Checkpoint columns and the solid ground row each player stands on. */
const CHECKPOINT_SPECS: readonly { id: string; col: number; groundRow: number }[] = [
  { id: 'start', col: 3, groundRow: 24 },
  { id: 'cp1', col: 23, groundRow: 22 },
  { id: 'cp2', col: 48, groundRow: 21 },
];

function parseRows(rows: readonly string[]): { cols: number; tiles: TileKind[] } {
  if (rows.length === 0) {
    throw new Error('Test level must have at least one row');
  }
  const cols = rows[0].length;
  const tiles: TileKind[] = [];
  for (let ty = 0; ty < rows.length; ty += 1) {
    const row = rows[ty];
    if (row.length !== cols) {
      throw new Error(
        `Test level row ${ty} has length ${row.length}, expected ${cols}`,
      );
    }
    for (let tx = 0; tx < row.length; tx += 1) {
      const char = row[tx];
      const kind = CHAR_TO_TILE[char];
      if (kind === undefined) {
        throw new Error(`Unknown test level tile '${char}' at (${tx}, ${ty})`);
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
        throw new Error('Test level must contain exactly one Goal tile');
      }
      goalIndex = i;
    }
  }
  if (goalIndex === -1) {
    throw new Error('Test level must contain exactly one Goal tile');
  }
  return { tx: goalIndex % cols, ty: Math.floor(goalIndex / cols) };
}

export function createTestLevel(): LevelData {
  const { cols, tiles } = parseRows(TEST_LEVEL_ROWS);
  const rows = TEST_LEVEL_ROWS.length;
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
  };
}
