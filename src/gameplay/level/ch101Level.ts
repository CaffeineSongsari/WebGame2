import { PLAYER_HALF_H, TILE_SIZE } from '../constants';
import { TileGrid, TileKind } from '../collision/TileGrid';
import { COMBAT_LEVEL_ENEMIES, COMBAT_LEVEL_ROWS } from './combatLevel';
import type { EnemySpawn, HookPickup, LevelCheckpoint, LevelData } from './types';

/**
 * Campaign CH.1-01 ("CH.1-01 이끼 깃든 회랑") = new hook-less opening + the
 * legacy M2 combat room appended on the right.
 *
 * The level keeps the combat room's 30 rows and shifts it right by
 * INTRO_COLS (96 tiles = 1536 px), so every old combat coordinate only gains
 * that x offset. The intro itself uses cols 0..95, rows 0..29:
 *
 *   cols 0-1, rows 0-29   left boundary wall
 *   cols 2-14, ground 24  wake-up floor: spawn at col 4
 *   cols 15-19, rows 22-23  2-tile step (jump up, drop off to the right)
 *   cols 21-28, rows 0-21   thick ruined gateway wall with a 2-tile-high
 *                         passage (rows 22-23). Breakable roots fill cols
 *                         24-25, rows 22-23: attack to clear the opening.
 *   cols 31-46, rows 0-19   low collapsed tunnel ceiling (4-tile interior,
 *                         rows 20-23). The floor is missing at cols 36-40
 *                         (5 tiles = 80 px) above a hazard row: too wide for
 *                         a jump, even with coyote time; jump + air dash
 *                         crosses it.
 *   cols 47-58, ground 24   hook pickup chamber: wrecked maintenance robot
 *                         and its fallen hook part at col 52 (x=840,
 *                         y=373). Checkpoint "cp-hook" at col 56 preserves
 *                         the hook. Ground ends at col 58.
 *   cols 59-67, rows 24-28  chasm A (9 tiles) with hazard on row 29.
 *                         Anchor A1 (63,18) hangs over the gap.
 *   cols 68-76, rows 22-29  terrace T1 (top row 22): first landing after A1,
 *                         checkpoint "cp-climb" at col 70.
 *   cols 77-85, rows 24-28  chasm B (9 tiles) with hazard on row 29.
 *                         Anchor chain A2 (79,15) -> A3 (82,8) -> A4 (89,5)
 *                         climbs to the hilltop; A4 hangs above T2 so a
 *                         min-rope drop lands safely on top.
 *   cols 86-95, rows 9-29   hilltop terrace T2 (top row 9): checkpoint
 *                         "cp-hill" at col 92. Walking off its right edge
 *                         drops into the old combat room's starting ground.
 *   cols 96-167             legacy combat room (72 cols), including its 5
 *                         anchors, 8 enemies, two checkpoints and goal,
 *                         all shifted +96 columns.
 *
 * Anchors are solid and inert until the hook part is collected: the player
 * starts without a hook, cannot aim/attach, and all anchors light up on pickup.
 */

export const CH101_INTRO_COLS = 96;
export const CH101_ROWS = 30;
export const CH101_COMBAT_X_OFFSET = CH101_INTRO_COLS * TILE_SIZE;

const LEVEL_ID = 'ch1-01';
const LEVEL_NAME = 'CH.1-01 이끼 깃든 회랑';

/** Breakable root tiles blocking the low gateway (row-major). */
export const CH101_BREAKABLES: readonly { tx: number; ty: number }[] = Object.freeze([
  { tx: 24, ty: 22 },
  { tx: 25, ty: 22 },
  { tx: 24, ty: 23 },
  { tx: 25, ty: 23 },
]);

/** All anchors in row-major order (intro A4, A3, A2, A1 + shifted combat anchors). */
export const CH101_LEVEL_ANCHORS: readonly { tx: number; ty: number }[] = Object.freeze([
  { tx: 89, ty: 5 },
  { tx: 82, ty: 8 },
  { tx: 161, ty: 8 },
  { tx: 124, ty: 9 },
  { tx: 149, ty: 9 },
  { tx: 109, ty: 10 },
  { tx: 137, ty: 11 },
  { tx: 79, ty: 15 },
  { tx: 63, ty: 18 },
]);

/** Hook tutorial anchors in route order (anchor tile centers in world px). */
export const CH101_HOOK_ANCHORS = Object.freeze({
  /** Low anchor over chasm A: reachable from P0's edge; reel in to land on T1. */
  a1: { tx: 63, ty: 18, x: 63 * TILE_SIZE + 8, y: 18 * TILE_SIZE + 8 },
  /** First anchor of the hilltop climb over chasm B. */
  a2: { tx: 79, ty: 15, x: 79 * TILE_SIZE + 8, y: 15 * TILE_SIZE + 8 },
  /** Mid-air chain anchor. */
  a3: { tx: 82, ty: 8, x: 82 * TILE_SIZE + 8, y: 8 * TILE_SIZE + 8 },
  /** Final anchor hanging above T2: drop from min rope onto the hilltop. */
  a4: { tx: 89, ty: 5, x: 89 * TILE_SIZE + 8, y: 5 * TILE_SIZE + 8 },
});

/** Fallen maintenance-robot hook part on P0, next to the wrecked robot. */
export const CH101_HOOK_PICKUP: Readonly<HookPickup> = Object.freeze({
  x: 52 * TILE_SIZE + TILE_SIZE / 2,
  y: 24 * TILE_SIZE - PLAYER_HALF_H,
  objective: '높은 곳의 출구로',
});

/** Legacy combat-room spawns shifted right by 96 columns (same order/ids). */
export const CH101_LEVEL_ENEMIES: readonly EnemySpawn[] = Object.freeze(
  COMBAT_LEVEL_ENEMIES.map((spawn) => ({
    ...spawn,
    x: spawn.x + CH101_COMBAT_X_OFFSET,
    ...(spawn.patrolMinX !== undefined
      ? { patrolMinX: spawn.patrolMinX + CH101_COMBAT_X_OFFSET }
      : {}),
    ...(spawn.patrolMaxX !== undefined
      ? { patrolMaxX: spawn.patrolMaxX + CH101_COMBAT_X_OFFSET }
      : {}),
    ...(spawn.homeX !== undefined ? { homeX: spawn.homeX + CH101_COMBAT_X_OFFSET } : {}),
  })),
);

interface CheckpointSpec {
  id: string;
  col: number;
  groundRow: number;
  /** Hook availability on resume: false only for the spawn checkpoint. */
  hookCollected: boolean;
}

/** Checkpoint columns and the solid ground row each player stands on. */
const CHECKPOINT_SPECS: readonly CheckpointSpec[] = Object.freeze([
  { id: 'start', col: 4, groundRow: 24, hookCollected: false },
  { id: 'cp-hook', col: 56, groundRow: 24, hookCollected: true },
  { id: 'cp-climb', col: 70, groundRow: 22, hookCollected: true },
  { id: 'cp-hill', col: 92, groundRow: 9, hookCollected: true },
  // Legacy combat checkpoints (old cols 34 and 47) shifted by 96 columns.
  { id: 'cp-combat-1', col: 130, groundRow: 24, hookCollected: true },
  { id: 'cp-combat-2', col: 143, groundRow: 22, hookCollected: true },
]);

const COMBAT_CHAR_TO_TILE: Readonly<Record<string, TileKind>> = Object.freeze({
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
});

/** Build the 96x30 hook-less opening + hook tutorial half of the stage. */
function buildIntroTiles(): TileKind[] {
  const tiles: TileKind[] = new Array<TileKind>(CH101_INTRO_COLS * CH101_ROWS).fill(TileKind.Empty);
  const set = (tx: number, ty: number, kind: TileKind): void => {
    tiles[ty * CH101_INTRO_COLS + tx] = kind;
  };
  /** Inclusive filled rectangle. */
  const fillRect = (x0: number, y0: number, x1: number, y1: number, kind: TileKind): void => {
    for (let ty = y0; ty <= y1; ty += 1) {
      for (let tx = x0; tx <= x1; tx += 1) set(tx, ty, kind);
    }
  };

  // Left boundary wall + continuous ground floor (carved below where needed).
  fillRect(0, 0, 1, CH101_ROWS - 1, TileKind.Solid);
  fillRect(0, 24, CH101_INTRO_COLS - 1, CH101_ROWS - 1, TileKind.Solid);

  // Wake-up floor (cols 2-14) -> 2-tile step (cols 15-19, top row 22).
  fillRect(15, 22, 19, 23, TileKind.Solid);

  // Ruined gateway wall with a 2-tile-high passage at rows 22-23.
  fillRect(21, 0, 28, 21, TileKind.Solid);
  fillRect(24, 22, 25, 23, TileKind.Breakable);

  // Low collapsed tunnel (interior rows 20-23) with a 5-tile floor gap.
  fillRect(31, 0, 46, 19, TileKind.Solid);
  fillRect(36, 24, 40, 28, TileKind.Empty);
  fillRect(36, 29, 40, 29, TileKind.Hazard);

  // Chasm A (cols 59-67): pit down to the hazard row.
  fillRect(59, 24, 67, 28, TileKind.Empty);
  fillRect(59, 29, 67, 29, TileKind.Hazard);

  // Terrace T1 (cols 68-76, top row 22).
  fillRect(68, 22, 76, 23, TileKind.Solid);

  // Chasm B (cols 77-85): pit down to the hazard row.
  fillRect(77, 24, 85, 28, TileKind.Empty);
  fillRect(77, 29, 85, 29, TileKind.Hazard);

  // Hilltop terrace T2 (cols 86-95, top row 9).
  fillRect(86, 9, 95, 23, TileKind.Solid);

  // Hook tutorial anchors (solid + inert until collected).
  set(CH101_HOOK_ANCHORS.a1.tx, CH101_HOOK_ANCHORS.a1.ty, TileKind.Anchor);
  set(CH101_HOOK_ANCHORS.a2.tx, CH101_HOOK_ANCHORS.a2.ty, TileKind.Anchor);
  set(CH101_HOOK_ANCHORS.a3.tx, CH101_HOOK_ANCHORS.a3.ty, TileKind.Anchor);
  set(CH101_HOOK_ANCHORS.a4.tx, CH101_HOOK_ANCHORS.a4.ty, TileKind.Anchor);

  return tiles;
}

function buildLevelTiles(): TileKind[] {
  if (COMBAT_LEVEL_ROWS.length !== CH101_ROWS) {
    throw new Error(`Combat level must have ${CH101_ROWS} rows`);
  }
  const intro = buildIntroTiles();
  const combined: TileKind[] = [];
  for (let ty = 0; ty < CH101_ROWS; ty += 1) {
    const row = COMBAT_LEVEL_ROWS[ty]!;
    if (row.length !== 72) throw new Error(`Combat level row ${ty} must be 72 cols`);
    for (let tx = 0; tx < CH101_INTRO_COLS; tx += 1) {
      combined.push(intro[ty * CH101_INTRO_COLS + tx]!);
    }
    for (let tx = 0; tx < row.length; tx += 1) {
      const kind = COMBAT_CHAR_TO_TILE[row[tx]!];
      if (kind === undefined) throw new Error(`Unknown combat tile '${row[tx]}' at (${tx},${ty})`);
      combined.push(kind);
    }
  }
  return combined;
}

function findGoalTile(
  tiles: readonly TileKind[],
  cols: number,
): { tx: number; ty: number } {
  let goalIndex = -1;
  for (let i = 0; i < tiles.length; i += 1) {
    if (tiles[i] !== TileKind.Goal) continue;
    if (goalIndex !== -1) throw new Error('CH.1-01 must contain exactly one Goal tile');
    goalIndex = i;
  }
  if (goalIndex === -1) throw new Error('CH.1-01 must contain exactly one Goal tile');
  return { tx: goalIndex % cols, ty: Math.floor(goalIndex / cols) };
}

export function createCh101Level(): LevelData {
  const cols = CH101_INTRO_COLS + 72;
  const rows = CH101_ROWS;
  const tiles = buildLevelTiles();
  const grid = new TileGrid(cols, rows, tiles, TILE_SIZE);

  const checkpoints: LevelCheckpoint[] = CHECKPOINT_SPECS.map((spec) => ({
    id: spec.id,
    x: spec.col * TILE_SIZE + TILE_SIZE / 2,
    y: spec.groundRow * TILE_SIZE - PLAYER_HALF_H,
    hookCollected: spec.hookCollected,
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
    enemies: CH101_LEVEL_ENEMIES.map((spawn) => ({ ...spawn })),
    hookPickup: { ...CH101_HOOK_PICKUP },
  };
}
