import { PLAYER_HALF_H, TILE_SIZE } from '../constants';
import { TileGrid, TileKind } from '../collision/TileGrid';
import type { EnemySpawn, LevelCheckpoint, LevelData, LoreTrigger } from './types';

/**
 * Campaign CH.3-01 ("CH.3-01 본사 타워"): the Chapter 3 opener set inside the
 * sleek, overgrown company headquarters tower. 112 columns x 42 rows of 16px
 * tiles (1792 x 672 px). The tower is a fully enclosed interior: solid outer
 * walls at cols 0/111, a solid ceiling row 0 and a bottom floor/hazard row 41.
 *
 * Route (a switchback stair through the tower atrium):
 *   cols 1-20, floor row 37   lower maintenance lobby (spawn col 3, lore sign
 *                              col 5). A security drone (id 1) hovers in the
 *                              lobby airspace around col 16.
 *   cols 21-32, hazard row 41  gap A: 12-tile atrium opening under a broken
 *                              glass canopy (solid rows 27-28, cols 26-33).
 *                              There is no anchor in range of the lobby edge;
 *                              jump and SURFACE-hook the canopy underside, reel
 *                              to min rope, swing right and drop onto F1.
 *   cols 33-86, floor row 36   F1 security office deck (cp1 col 35): ground
 *                              crawler (id 2) patrolling cols 47-50 and an
 *                              armored turret (id 3) on the raised planter
 *                              ledge (cols 62-65, rows 34-35, top row 34,
 *                              turret center (1000,534)) with a right-side bait
 *                              run-up. The F2 balcony slab (rows 24-25, cols
 *                              44-82) forms the F1 ceiling over the middle of
 *                              the deck.
 *   cols 87-110, hazard row 41 right atrium void / climb 1: from F1's right
 *                              edge, chain five hanging-cable anchors
 *                              a1 (88,31) -> a2 (92,28) -> a3 (88,25) ->
 *                              a4 (84,22) -> a5 (81,20). a5 hangs directly
 *                              above the F2 balcony's right end; reeling to
 *                              min rope and releasing drops onto F2 (col 81).
 *   cols 44-82, floor row 24   F2 mezzanine, walked right-to-left (zig-zag):
 *                              cp2 (col 79) just inside the right end, lore log
 *                              (col 75) at the mid-route security checkpoint,
 *                              security drone (id 4) hovering in the atrium
 *                              airspace at col 66, mezzanine crawler (id 5)
 *                              patrolling cols 59-62, and a second armored
 *                              turret (id 6) on the raised ledge (cols 49-52,
 *                              rows 22-23, top row 22, turret center (840,342))
 *                              with a left-side bait run-up. F3's upper slab
 *                              (rows 12-13, cols 33-110) is the mezzanine
 *                              ceiling.
 *   climb 2 over the left atrium gap (open shaft cols 1-43): from F2's left
 *                              edge (col 44) a moth (id 7) hovers in the gap at
 *                              col 39; zip-slash it and chain five anchors
 *                              b1 (37,21) -> b2 (30,18) -> b3 (26,14) ->
 *                              b4 (21,10) -> b5 (33,8). b4 hangs in the open
 *                              shaft left of F3's edge and b5 hangs above F3's
 *                              left end; reel to min rope and drop onto F3
 *                              (col 33).
 *   cols 33-110, floor row 12  F3 upper office / transfer deck, walked
 *                              left-to-right: cp3 (col 37), the last security
 *                              drone (id 8) guarding the corridor airspace at
 *                              col 84, and the upper transfer/elevator deck
 *                              goal tile G at (105,11) near the right wall.
 *
 * Hazards sit only on bottom row 41 inside the two bounded pits:
 * gap A cols 21-32 and the right atrium void cols 87-110. All drops from the
 * canopy swing / anchor chains land on solid floor or checkpoint decks.
 * Anchors (10, row-major): (33,8), (21,10), (26,14), (30,18), (81,20),
 * (37,21), (84,22), (88,25), (92,28), (88,31).
 * Enemies (8, ids in spawn order): drone, crawler, turret, drone, crawler,
 * turret, moth, drone.
 * Checkpoints (4): start (lobby), cp1 (F1), cp2 (F2), cp3 (F3).
 * Lore (2): ch3-01-sign in the lobby, ch3-01-log on F2 by cp2.
 * No hook pickup, boss, manager door or breakable tiles.
 */

export const CH301_COLS = 112;
export const CH301_ROWS = 42;

export const CH301_LEVEL_ROWS: readonly string[] = Object.freeze([
  '################################################################################################################',
  '#..............................................................................................................#',
  '#..............................................................................................................#',
  '#..............................................................................................................#',
  '#..............................................................................................................#',
  '#..............................................................................................................#',
  '#..............................................................................................................#',
  '#..............................................................................................................#',
  '#................................A.............................................................................#',
  '#..............................................................................................................#',
  '#....................A.........................................................................................#',
  '#........................................................................................................G.....#',
  '#................................###############################################################################',
  '#................................###############################################################################',
  '#.........................A....................................................................................#',
  '#..............................................................................................................#',
  '#..............................................................................................................#',
  '#..............................................................................................................#',
  '#.............................A................................................................................#',
  '#..............................................................................................................#',
  '#................................................................................A.............................#',
  '#....................................A.........................................................................#',
  '#................................................####...............................A..........................#',
  '#................................................####..........................................................#',
  '#...........................................#######################################............................#',
  '#...........................................#######################################.....A......................#',
  '#..............................................................................................................#',
  '#.........................########.............................................................................#',
  '#.........................########..........................................................A..................#',
  '#..............................................................................................................#',
  '#..............................................................................................................#',
  '#.......................................................................................A......................#',
  '#..............................................................................................................#',
  '#..............................................................................................................#',
  '#.............................................................####.............................................#',
  '#.............................................................####.............................................#',
  '#................................######################################################........................#',
  '#####################............######################################################........................#',
  '#####################............######################################################........................#',
  '#####################............######################################################........................#',
  '#####################............######################################################........................#',
  '#####################^^^^^^^^^^^^######################################################^^^^^^^^^^^^^^^^^^^^^^^^#',
]);

const LEVEL_ID = 'ch3-01';
const LEVEL_NAME = 'CH.3-01 본사 타워';

const CHAR_TO_TILE: Readonly<Record<string, TileKind>> = Object.freeze({
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
});

export interface Ch301AnchorSpec {
  readonly tx: number;
  readonly ty: number;
  readonly x: number;
  readonly y: number;
}

function anchorSpec(tx: number, ty: number): Ch301AnchorSpec {
  return Object.freeze({
    tx,
    ty,
    x: tx * TILE_SIZE + TILE_SIZE / 2,
    y: ty * TILE_SIZE + TILE_SIZE / 2,
  });
}

/** Named route anchors (tile + world-pixel centers), listed in climb order. */
export const CH301_ANCHORS = Object.freeze({
  /** Climb 1 (F1 right edge -> F2 balcony right end); a5 hangs above F2 col 81. */
  a1: anchorSpec(88, 31),
  a2: anchorSpec(92, 28),
  a3: anchorSpec(88, 25),
  a4: anchorSpec(84, 22),
  a5: anchorSpec(81, 20),
  /** Climb 2 (F2 left edge -> F3 left end); b5 hangs above F3 col 33. */
  b1: anchorSpec(37, 21),
  b2: anchorSpec(30, 18),
  b3: anchorSpec(26, 14),
  b4: anchorSpec(21, 10),
  b5: anchorSpec(33, 8),
});

export type Ch301AnchorName = keyof typeof CH301_ANCHORS;

/** Ordered climb 1 anchor names for the route bot / reachability checks. */
export const CH301_CLIMB1_ANCHORS: readonly Ch301AnchorName[] = Object.freeze([
  'a1',
  'a2',
  'a3',
  'a4',
  'a5',
] as const);

/** Ordered climb 2 anchor names for the route bot / reachability checks. */
export const CH301_CLIMB2_ANCHORS: readonly Ch301AnchorName[] = Object.freeze([
  'b1',
  'b2',
  'b3',
  'b4',
  'b5',
] as const);

/** All anchors in row-major order (matches grid.anchors). */
export const CH301_LEVEL_ANCHORS: readonly { tx: number; ty: number }[] = Object.freeze(
  Object.values(CH301_ANCHORS)
    .map(({ tx, ty }) => ({ tx, ty }))
    .sort((a, b) => a.ty - b.ty || a.tx - b.tx),
);

/** Broken glass canopy over gap A: solid tile rectangle (inclusive cols/rows). */
export const CH301_CANOPY_SLAB = Object.freeze({
  minCol: 26,
  maxCol: 33,
  minRow: 27,
  maxRow: 28,
});

/** Hazard clusters on the bottom row (row 41), inclusive column ranges. */
export const CH301_HAZARD_CLUSTERS: readonly (readonly [number, number])[] = Object.freeze([
  [21, 32], // gap A under the broken glass canopy
  [87, 110], // right atrium void under the climb-1 shaft / F3 overhang
]);

export interface Ch301CheckpointSpec {
  readonly id: string;
  readonly col: number;
  readonly groundRow: number;
}

/** Checkpoints in route order (start = spawn). */
export const CH301_CHECKPOINT_SPECS: readonly Ch301CheckpointSpec[] = Object.freeze([
  { id: 'start', col: 3, groundRow: 37 },
  { id: 'cp1', col: 35, groundRow: 36 },
  { id: 'cp2', col: 79, groundRow: 24 },
  { id: 'cp3', col: 37, groundRow: 12 },
]);

/** Enemy spawns in id order (ids 1..8). Coordinates are body centers (px). */
export const CH301_LEVEL_ENEMIES: readonly EnemySpawn[] = Object.freeze([
  // 1: lobby security drone hovering in the entrance airspace (lobby floor row 37 -> stand y=581).
  { type: 'drone', x: 264, y: 510, homeX: 264, homeY: 510 },
  // 2: F1 security office ground crawler (floor row 36 -> center y=569).
  { type: 'crawler', x: 776, y: 569, patrolMinX: 752, patrolMaxX: 800 },
  // 3: F1 raised planter-ledge turret (ledge top row 34 -> center y=534).
  { type: 'turret', x: 1000, y: 534 },
  // 4: F2 mezzanine security drone hovering in the atrium airspace under F3.
  { type: 'drone', x: 1064, y: 292, homeX: 1064, homeY: 292 },
  // 5: F2 mezzanine ground crawler (floor row 24 -> center y=377).
  { type: 'crawler', x: 976, y: 377, patrolMinX: 952, patrolMaxX: 1000 },
  // 6: F2 raised mezzanine-ledge turret (ledge top row 22 -> center y=342).
  { type: 'turret', x: 840, y: 342 },
  // 7: moth hovering in the left atrium gap left of F2's edge (col 39, over open shaft).
  { type: 'moth', x: 632, y: 366, homeX: 632, homeY: 366 },
  // 8: F3 upper corridor security drone hovering above the transfer-deck approach.
  { type: 'drone', x: 1352, y: 100, homeX: 1352, homeY: 100 },
]);

/** Environmental story triggers in route order (player-center trigger positions). */
export const CH301_LEVEL_LORE: readonly LoreTrigger[] = Object.freeze([
  {
    id: 'ch3-01-sign',
    kind: 'sign',
    text: '회사 본사 — 관계자 외 출입 제한',
    x: 5 * TILE_SIZE + TILE_SIZE / 2,
    y: 37 * TILE_SIZE - PLAYER_HALF_H,
  },
  {
    id: 'ch3-01-log',
    kind: 'log',
    text: '유지보수 로그: 전 층 관리 시스템 정상. 침입자 감지.',
    x: 75 * TILE_SIZE + TILE_SIZE / 2,
    y: 24 * TILE_SIZE - PLAYER_HALF_H,
  },
]);

/** Goal tile on the upper transfer / elevator deck (F3, floor row 12). */
export const CH301_GOAL_TILE = Object.freeze({ tx: 105, ty: 11 });

function parseRows(rows: readonly string[]): { cols: number; tiles: TileKind[] } {
  if (rows.length === 0) {
    throw new Error('CH.3-01 must have at least one row');
  }
  const cols = rows[0]!.length;
  const tiles: TileKind[] = [];
  for (let ty = 0; ty < rows.length; ty += 1) {
    const row = rows[ty]!;
    if (row.length !== cols) {
      throw new Error(`CH.3-01 row ${ty} has length ${row.length}, expected ${cols}`);
    }
    for (let tx = 0; tx < row.length; tx += 1) {
      const char = row[tx]!;
      const kind = CHAR_TO_TILE[char];
      if (kind === undefined) {
        throw new Error(`Unknown CH.3-01 tile '${char}' at (${tx},${ty})`);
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
    if (goalIndex !== -1) throw new Error('CH.3-01 must contain exactly one Goal tile');
    goalIndex = i;
  }
  if (goalIndex === -1) throw new Error('CH.3-01 must contain exactly one Goal tile');
  return { tx: goalIndex % cols, ty: Math.floor(goalIndex / cols) };
}

export function createCh301Level(): LevelData {
  if (CH301_LEVEL_ROWS.length !== CH301_ROWS) {
    throw new Error(`CH.3-01 must have ${CH301_ROWS} rows, got ${CH301_LEVEL_ROWS.length}`);
  }
  const { cols, tiles } = parseRows(CH301_LEVEL_ROWS);
  if (cols !== CH301_COLS) {
    throw new Error(`CH.3-01 must have ${CH301_COLS} columns, got ${cols}`);
  }
  const rows = CH301_LEVEL_ROWS.length;
  const grid = new TileGrid(cols, rows, tiles, TILE_SIZE);

  const checkpoints: LevelCheckpoint[] = CH301_CHECKPOINT_SPECS.map((spec) => ({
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
    enemies: CH301_LEVEL_ENEMIES.map((spawn) => ({ ...spawn })),
    lore: CH301_LEVEL_LORE.map((trigger) => ({ ...trigger })),
  };
}
