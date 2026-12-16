import { PLAYER_HALF_H, TILE_SIZE } from '../constants';
import { TileGrid, TileKind } from '../collision/TileGrid';
import type { EnemySpawn, LevelCheckpoint, LevelData, LoreTrigger } from './types';

/**
 * M5 chapter 2 stage 3: steel supervisor boss arena, 64x24 tiles (1024x384 px).
 *
 * Same readable arena contract as chapter 1's boss room (so the shared boss AI
 * and tests apply unchanged), staged as an unfinished open-air top deck:
 *   - entry safe zone cols 0-12 (floor top row 20, spawn col 3 -> (56, 309))
 *   - hazard gap cols 13-14 (hazard row 23)
 *   - arena floor cols 15-60 rows 20-23 (top y=320), cp-boss at col 17
 *   - overhead steel gantry slab cols 18-46 rows 5-6 with three hanging
 *     anchors on row 7 at cols 22, 32, 42
 *   - side scaffold ledges on row 15 (cols 16-20 and 46-50)
 *   - goal tile G at (56, 19) near the right wall (cols 61-63).
 * Boss: "철골 감독기계" (kind steelSupervisor), HP 30, spawn (648, 294).
 */
export const CH203_LEVEL_ROWS: readonly string[] = Object.freeze([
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

export const CH203_COLS = 64;
export const CH203_ROWS = 24;
export const CH203_LEVEL_ANCHORS: readonly { tx: number; ty: number }[] = Object.freeze([
  { tx: 22, ty: 7 },
  { tx: 32, ty: 7 },
  { tx: 42, ty: 7 },
]);

export const CH203_BOSS_SPAWN = Object.freeze({
  x: 40 * TILE_SIZE + TILE_SIZE / 2,
  y: 20 * TILE_SIZE - 26,
  halfW: 32,
  halfH: 26,
  maxHp: 30,
  floorY: 20 * TILE_SIZE,
  minX: 15 * TILE_SIZE + 32,
  maxX: 61 * TILE_SIZE - 32,
  kind: 'steelSupervisor' as const,
});

export const CH203_LEVEL_LORE: readonly LoreTrigger[] = Object.freeze([
  {
    id: 'ch2-03-sign',
    x: 8 * TILE_SIZE + TILE_SIZE / 2,
    y: 20 * TILE_SIZE - PLAYER_HALF_H,
    kind: 'sign',
    text: '관리 시설 확장 — 사용 승인 대기',
  },
]);

const LEVEL_ID = 'ch2-03';
const LEVEL_NAME = 'CH.2-03 감독기계의 자리';

const CHAR_TO_TILE: Readonly<Record<string, TileKind>> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
};

const CHECKPOINT_SPECS: readonly { id: string; col: number; groundRow: number }[] = [
  { id: 'start', col: 3, groundRow: 20 },
  { id: 'cp-boss', col: 17, groundRow: 20 },
];

function parseRows(rows: readonly string[]): { cols: number; tiles: TileKind[] } {
  if (rows.length !== CH203_ROWS) {
    throw new Error(`CH.2-03 must have ${CH203_ROWS} rows, got ${rows.length}`);
  }
  const cols = rows[0]!.length;
  if (cols !== CH203_COLS) {
    throw new Error(`CH.2-03 must have ${CH203_COLS} columns, got ${cols}`);
  }
  const tiles: TileKind[] = [];
  for (let ty = 0; ty < rows.length; ty += 1) {
    const row = rows[ty]!;
    if (row.length !== cols) {
      throw new Error(`CH.2-03 row ${ty} has length ${row.length}, expected ${cols}`);
    }
    for (const ch of row) {
      const kind = CHAR_TO_TILE[ch];
      if (kind === undefined) throw new Error(`Unknown CH.2-03 tile '${ch}'`);
      tiles.push(kind);
    }
  }
  return { cols, tiles };
}

function findGoalTile(tiles: readonly TileKind[], cols: number): { tx: number; ty: number } {
  let goalIndex = -1;
  for (let i = 0; i < tiles.length; i += 1) {
    if (tiles[i] !== TileKind.Goal) continue;
    if (goalIndex !== -1) throw new Error('CH.2-03 must contain exactly one Goal tile');
    goalIndex = i;
  }
  if (goalIndex === -1) throw new Error('CH.2-03 must contain exactly one Goal tile');
  return { tx: goalIndex % cols, ty: Math.floor(goalIndex / cols) };
}

export function createCh203Level(): LevelData {
  const { cols, tiles } = parseRows(CH203_LEVEL_ROWS);
  const grid = new TileGrid(cols, CH203_ROWS, tiles, TILE_SIZE);

  const checkpoints: LevelCheckpoint[] = CHECKPOINT_SPECS.map((spec) => ({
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

  const enemies: EnemySpawn[] = [];
  return {
    id: LEVEL_ID,
    name: LEVEL_NAME,
    grid,
    spawn: { x: firstCheckpoint.x, y: firstCheckpoint.y },
    checkpoints,
    goalTile,
    widthPx: grid.widthPx,
    heightPx: grid.heightPx,
    enemies,
    boss: { ...CH203_BOSS_SPAWN },
    lore: CH203_LEVEL_LORE.map((entry) => ({ ...entry })),
  };
}
