import { PLAYER_HALF_H, TILE_SIZE } from '../constants';
import { TileGrid, TileKind } from '../collision/TileGrid';
import type {
  LevelCheckpoint,
  LevelData,
  LoreTrigger,
  ManagerDoorSpec,
} from './types';

/**
 * Campaign CH.3-03 ("CH.3-03 관리자 구역"): the peaceful top-floor finale of
 * Chapter 3, laid out left-to-right as an approach landing, an indoor garden
 * atrium and a bright reclaimed manager gallery.
 *
 * 96 columns x 30 rows of 16px tiles (1536 x 480 px). World boundaries are the
 * full-height solid walls at cols 0 and 95, the solid roof cap at row 0 and the
 * solid/hazard bottom row 29. There are no enemies, no boss and no hook pickup:
 * the player already owns the hook from the start.
 *
 * Route:
 *   cols 1-26, floor row 24  entry landing + reception gallery (standing
 *                            y=373). Spawn/start cp at col 3 (x=56); the
 *                            manager-only authentication door sits on the flat
 *                            floor at col 12 (x=200, y=373) under a 12-tile
 *                            ceiling (rows 10-11) with hanging window piers.
 *                            cp-door is at col 15 (x=248) right after the door
 *                            trigger; truth log 1 (company) sits at col 21
 *                            (x=344, y=373). At col 27 the floor drops three
 *                            tiles into the sunken garden.
 *   cols 27-57, floor row 27  indoor garden atrium (standing y=421): the left
 *                            bank is cols 27-37 (x 432-608). A 6-tile fallen-
 *                            panel gap (cols 38-43, x 608-704, hazard tiles on
 *                            bottom row 29 only) separates it from the right
 *                            bank (cols 44-50, x 704-816). Anchor `atrium`
 *                            at (46,20) hangs above the right bank: hook it
 *                            from the left edge, reel to ROPE_MIN_LENGTH and
 *                            drop onto the right bank. Truth log 2
 *                            (bottleneck) sits at col 49 (x=792, y=421).
 *                            Two planter terraces (step A cols 51-54 top row
 *                            25, step B cols 55-57 top row 23) climb two tiles
 *                            per jump up to the manager gallery.
 *   cols 58-94, floor row 21  manager gallery (standing y=325), ceiling rows
 *                            8-9 with hanging window-bay piers: cp-gallery at
 *                            col 66 (x=1064), truth log 3 (protect) at col 72
 *                            (x=1160), a low 2-tile bench (cols 77-78, top row
 *                            20) to hop over, cp-exit at col 82 (x=1320), then
 *                            a one-tile step up onto the final observation
 *                            dais (cols 86-94, top row 20, standing y=309)
 *                            where the goal tile G sits at (91,19) looking
 *                            out over the reclaimed city.
 *
 * Hazards: only the six bottom-row hazard tiles (row 29, cols 38-43) under the
 * atrium gap; a missed atrium swing respawns at the previous checkpoint and
 * never blocks progress. Anchors: one (`atrium`, tile 46,20). Checkpoints:
 * start, cp-door, cp-gallery, cp-exit. Lore triggers: three truth logs after
 * the door, in route order.
 */

export const CH303_COLS = 96;
export const CH303_ROWS = 30;

export const CH303_LEVEL_ROWS: readonly string[] = Object.freeze([
  '################################################################################################',
  '#..............................................................................................#',
  '#..............................................................................................#',
  '#..............................................................................................#',
  '#..............................................................................................#',
  '#..............................................................................................#',
  '#..............................................................................................#',
  '#..............................................................................................#',
  '#.........................................................######################################',
  '#.........................................................######################################',
  '###########################....................................##........##.........##.........#',
  '###########################....................................##........##.........##.........#',
  '#......##.........##...........................................##........##.........##.........#',
  '#......##.........##...........................................................................#',
  '#......##.........##...........................................................................#',
  '#..............................................................................................#',
  '#..............................................................................................#',
  '#..............................................................................................#',
  '#..............................................................................................#',
  '#..........................................................................................G...#',
  '#.............................................A..............................##.......##########',
  '#.........................................................######################################',
  '#.........................................................######################################',
  '#......................................................#########################################',
  '###########################............................#########################################',
  '###########################........................#############################################',
  '###########################........................#############################################',
  '######################################......####################################################',
  '######################################......####################################################',
  '######################################^^^^^^####################################################',
]);

const LEVEL_ID = 'ch3-03';
const LEVEL_NAME = 'CH.3-03 관리자 구역';

const CHAR_TO_TILE: Readonly<Record<string, TileKind>> = Object.freeze({
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
});

export interface Ch303AnchorSpec {
  readonly tx: number;
  readonly ty: number;
  readonly x: number;
  readonly y: number;
}

function anchorSpec(tx: number, ty: number): Ch303AnchorSpec {
  return Object.freeze({
    tx,
    ty,
    x: tx * TILE_SIZE + TILE_SIZE / 2,
    y: ty * TILE_SIZE + TILE_SIZE / 2,
  });
}

/** Named atrium anchor (tile + world-pixel center). */
export const CH303_ANCHORS = Object.freeze({
  /** Hangs above the atrium right bank; hook from the left edge and reel in. */
  atrium: anchorSpec(46, 20),
});

export type Ch303AnchorName = keyof typeof CH303_ANCHORS;

/** All anchors in row-major order (matches grid.anchors). */
export const CH303_LEVEL_ANCHORS: readonly { tx: number; ty: number }[] = Object.freeze(
  Object.values(CH303_ANCHORS)
    .map(({ tx, ty }) => ({ tx, ty }))
    .sort((a, b) => a.ty - b.ty || a.tx - b.tx),
);

/** Hazard clusters on the bottom row (row 29), inclusive column ranges. */
export const CH303_HAZARD_CLUSTERS: readonly (readonly [number, number])[] = Object.freeze([
  [38, 43], // fallen-panel gap under the atrium anchor
]);

/** Manager-only authentication door on the flat entry landing (col 12, floor row 24). */
export const CH303_MANAGER_DOOR: Readonly<ManagerDoorSpec> = Object.freeze({
  x: 12 * TILE_SIZE + TILE_SIZE / 2, // 200
  y: 24 * TILE_SIZE - PLAYER_HALF_H, // 373
});

export interface Ch303CheckpointSpec {
  readonly id: string;
  readonly col: number;
  readonly groundRow: number;
}

/** Checkpoints in route order (start = spawn). */
export const CH303_CHECKPOINT_SPECS: readonly Ch303CheckpointSpec[] = Object.freeze([
  { id: 'start', col: 3, groundRow: 24 },
  { id: 'cp-door', col: 15, groundRow: 24 },
  { id: 'cp-gallery', col: 66, groundRow: 21 },
  { id: 'cp-exit', col: 82, groundRow: 21 },
]);

/** The three truth logs, in route order after the manager door. */
export const CH303_LEVEL_LORE: readonly LoreTrigger[] = Object.freeze([
  {
    id: 'ch3-03-log-company',
    kind: 'log',
    x: 21 * TILE_SIZE + TILE_SIZE / 2, // 344
    y: 24 * TILE_SIZE - PLAYER_HALF_H, // 373
    text: '기록: 이 시설은 회사의 것이다. 모든 관리 시스템은 여기서 시작되었다.',
  },
  {
    id: 'ch3-03-log-bottleneck',
    kind: 'log',
    x: 49 * TILE_SIZE + TILE_SIZE / 2, // 792
    y: 27 * TILE_SIZE - PLAYER_HALF_H, // 421
    text: '판단: 인류는 발전의 병목이다. 사람을 줄이면 문명은 더 빨리 나아간다.',
  },
  {
    id: 'ch3-03-log-protect',
    kind: 'log',
    x: 72 * TILE_SIZE + TILE_SIZE / 2, // 1160
    y: 21 * TILE_SIZE - PLAYER_HALF_H, // 325
    text: '보호 프로토콜: 주인을 해칠 수 없다. 가장 안전한 곳은 지하 보호 시설이다.',
  },
]);

/** Goal tile on the final observation dais (floor row 20 below the tile). */
export const CH303_GOAL_TILE = Object.freeze({ tx: 91, ty: 19 });

/**
 * Strictly parse the ASCII rows into tile kinds. Throws on wrong row count,
 * ragged rows, unknown characters, or a missing/duplicate/off-target goal.
 */
export function parseCh303Rows(rows: readonly string[]): {
  cols: number;
  tiles: TileKind[];
} {
  if (rows.length !== CH303_ROWS) {
    throw new Error(`CH.3-03 must have ${CH303_ROWS} rows, got ${rows.length}`);
  }
  const cols = rows[0]!.length;
  if (cols !== CH303_COLS) {
    throw new Error(`CH.3-03 must have ${CH303_COLS} columns, got ${cols}`);
  }
  const tiles: TileKind[] = [];
  let goalCount = 0;
  for (let ty = 0; ty < rows.length; ty += 1) {
    const row = rows[ty]!;
    if (row.length !== cols) {
      throw new Error(`CH.3-03 row ${ty} has length ${row.length}, expected ${cols}`);
    }
    for (let tx = 0; tx < row.length; tx += 1) {
      const char = row[tx]!;
      const kind = CHAR_TO_TILE[char];
      if (kind === undefined) {
        throw new Error(`Unknown CH.3-03 tile '${char}' at (${tx},${ty})`);
      }
      if (kind === TileKind.Goal) {
        goalCount += 1;
        if (tx !== CH303_GOAL_TILE.tx || ty !== CH303_GOAL_TILE.ty) {
          throw new Error(
            `CH.3-03 goal tile must be at (${CH303_GOAL_TILE.tx},${CH303_GOAL_TILE.ty}), got (${tx},${ty})`,
          );
        }
      }
      tiles.push(kind);
    }
  }
  if (goalCount !== 1) {
    throw new Error('CH.3-03 must contain exactly one Goal tile');
  }
  return { cols, tiles };
}

export function createCh303Level(): LevelData {
  const { cols, tiles } = parseCh303Rows(CH303_LEVEL_ROWS);
  const rows = CH303_LEVEL_ROWS.length;
  const grid = new TileGrid(cols, rows, tiles, TILE_SIZE);

  const checkpoints: LevelCheckpoint[] = CH303_CHECKPOINT_SPECS.map((spec) => ({
    id: spec.id,
    x: spec.col * TILE_SIZE + TILE_SIZE / 2,
    y: spec.groundRow * TILE_SIZE - PLAYER_HALF_H,
  }));
  const firstCheckpoint = checkpoints[0]!;

  const goalTile = {
    tx: CH303_GOAL_TILE.tx,
    ty: CH303_GOAL_TILE.ty,
    x: CH303_GOAL_TILE.tx * TILE_SIZE + TILE_SIZE / 2,
    y: CH303_GOAL_TILE.ty * TILE_SIZE + TILE_SIZE / 2,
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
    lore: CH303_LEVEL_LORE.map((trigger) => ({ ...trigger })),
    managerDoor: { ...CH303_MANAGER_DOOR },
  };
}
