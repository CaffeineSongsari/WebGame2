import { describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  GRAVITY,
  HOOK_ANCHOR_RANGE,
  JUMP_SPEED,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  RUN_SPEED,
  TILE_SIZE,
} from '../src/gameplay/constants';
import { TileGrid, TileKind } from '../src/gameplay/collision/TileGrid';
import {
  BOSS_ARENA,
  BOSS_LEVEL_ROWS,
  BOSS_SPAWN,
  createBossLevel,
} from '../src/gameplay/level/bossLevel';
import type { LevelCheckpoint, LevelData } from '../src/gameplay/level/types';
import { makeFrameInput, Simulation, type SimEvent } from '../src/gameplay/Simulation';

const COLS = 64;
const ROWS = 24;
const WIDTH_PX = 1024;
const HEIGHT_PX = 384;

const ARENA_LEFT_COL = 15;
const ARENA_RIGHT_COL = 60;
const FLOOR_ROW = 20;
const FLOOR_TOP_Y = FLOOR_ROW * TILE_SIZE; // 320
const STAND_Y = FLOOR_TOP_Y - PLAYER_HALF_H; // 309

const CEILING_MIN_COL = 18;
const CEILING_MAX_COL = 46;
const CEILING_ROWS = [5, 6] as const;
const ANCHOR_ROW = 7;
const ANCHOR_COLS = [22, 32, 42] as const;

const LEFT_PLATFORM = { minCol: 16, maxCol: 20, row: 15 } as const;
const RIGHT_PLATFORM = { minCol: 46, maxCol: 50, row: 15 } as const;

const GOAL_TX = 56;
const GOAL_TY = 19;
const GOAL_X = 904;
const GOAL_Y = 312;

const GAP_COLS = [13, 14] as const;
const HAZARD_ROW = 23;

const BOSS_SAMPLE_COLS = [26, 32, 38, 44, 50, 54] as const;

const CHAR_KIND: Readonly<Record<string, TileKind>> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
};

interface CheckpointSpec {
  id: string;
  col: number;
  groundRow: number;
  x: number;
  y: number;
}

const CHECKPOINT_SPECS: readonly CheckpointSpec[] = [
  { id: 'start', col: 3, groundRow: 20, x: 56, y: 309 },
  { id: 'cp_boss', col: 17, groundRow: 20, x: 280, y: 309 },
];

function rangeInclusive(from: number, to: number): number[] {
  const values: number[] = [];
  for (let value = from; value <= to; value += 1) values.push(value);
  return values;
}

/** Tile columns whose interior is overlapped by a body centered at x with half-width halfW. */
function tileColumnsForSpan(x: number, halfW: number): number[] {
  const minTx = Math.floor((x - halfW) / TILE_SIZE);
  const maxTx = Math.floor((x + halfW - 1e-6) / TILE_SIZE);
  return rangeInclusive(minTx, maxTx);
}

/** Tiles overlapped by an axis-aligned body centered at (x, y). */
function bodyTiles(
  x: number,
  y: number,
  halfW: number,
  halfH: number,
): { tx: number; ty: number }[] {
  const minTy = Math.floor((y - halfH) / TILE_SIZE);
  const maxTy = Math.floor((y + halfH - 1e-6) / TILE_SIZE);
  const tiles: { tx: number; ty: number }[] = [];
  for (let ty = minTy; ty <= maxTy; ty += 1) {
    for (const tx of tileColumnsForSpan(x, halfW)) tiles.push({ tx, ty });
  }
  return tiles;
}

function forEachTile(level: LevelData, visit: (tx: number, ty: number, kind: TileKind) => void): void {
  for (let ty = 0; ty < level.grid.rows; ty += 1) {
    for (let tx = 0; tx < level.grid.cols; tx += 1) {
      visit(tx, ty, level.grid.tileAt(tx, ty));
    }
  }
}

describe('boss level layout', () => {
  it('has 24 ASCII rows of 64 characters each', () => {
    expect(BOSS_LEVEL_ROWS).toHaveLength(ROWS);
    for (let index = 0; index < BOSS_LEVEL_ROWS.length; index += 1) {
      expect(BOSS_LEVEL_ROWS[index]!.length, `row ${index}`).toBe(COLS);
    }
  });

  it('builds a 64x24 grid measuring 1024x384 px with the documented id and name', () => {
    const level: LevelData = createBossLevel();
    expect(level.id).toBe('ch1-03');
    expect(level.name).toBe('CH.1-03 수호기계의 방');
    expect(level.grid).toBeInstanceOf(TileGrid);
    expect(level.grid.cols).toBe(COLS);
    expect(level.grid.rows).toBe(ROWS);
    expect(level.grid.tileSize).toBe(TILE_SIZE);
    expect(level.grid.tileSize).toBe(16);
    expect(level.widthPx).toBe(level.grid.widthPx);
    expect(level.heightPx).toBe(level.grid.heightPx);
    expect(level.widthPx).toBe(COLS * TILE_SIZE);
    expect(level.widthPx).toBe(WIDTH_PX);
    expect(level.widthPx).toBe(1024);
    expect(level.heightPx).toBe(ROWS * TILE_SIZE);
    expect(level.heightPx).toBe(HEIGHT_PX);
    expect(level.heightPx).toBe(384);
  });

  it('returns independent level instances per call', () => {
    const first = createBossLevel();
    const second = createBossLevel();
    expect(first).not.toBe(second);
    expect(first.grid).not.toBe(second.grid);
    expect(first.spawn).not.toBe(second.spawn);
    expect(first.checkpoints).not.toBe(second.checkpoints);
    expect(first.goalTile).not.toBe(second.goalTile);
    expect(first.enemies).not.toBe(second.enemies);
    expect(second.spawn).toEqual(first.spawn);
    expect(second.checkpoints).toEqual(first.checkpoints);
    expect(second.goalTile).toEqual(first.goalTile);
    expect(second.enemies).toEqual(first.enemies);
    expect(second.grid.cols).toBe(first.grid.cols);
  });

  it('exports BOSS_ARENA metadata aligned with the map', () => {
    expect(BOSS_ARENA).toEqual({
      leftCol: 15,
      rightCol: 60,
      floorRow: 20,
      bossSpawnCol: 40,
    });
    const { grid } = createBossLevel();
    for (let tx = BOSS_ARENA.leftCol; tx <= BOSS_ARENA.rightCol; tx += 1) {
      for (let ty = BOSS_ARENA.floorRow; ty < ROWS; ty += 1) {
        expect(grid.isSolid(tx, ty), `arena floor (${tx},${ty})`).toBe(true);
      }
    }
    // One column left of the arena floor is the open hazard gap; one column right is wall.
    expect(grid.isSolid(BOSS_ARENA.leftCol - 1, BOSS_ARENA.floorRow)).toBe(false);
    expect(grid.isSolid(BOSS_ARENA.rightCol + 1, BOSS_ARENA.floorRow)).toBe(true);
    expect(BOSS_ARENA.bossSpawnCol).toBeGreaterThanOrEqual(BOSS_ARENA.leftCol);
    expect(BOSS_ARENA.bossSpawnCol).toBeLessThanOrEqual(BOSS_ARENA.rightCol);
  });
});

describe('boss level tiles', () => {
  const level = createBossLevel();
  const { grid } = level;

  it('maps every ASCII character to the matching TileKind', () => {
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const char = BOSS_LEVEL_ROWS[ty]![tx]!;
        const expected = CHAR_KIND[char];
        expect(expected, `unmapped char '${char}' at (${tx},${ty})`).toBeDefined();
        expect(grid.tileAt(tx, ty), `tile (${tx},${ty}) '${char}'`).toBe(expected);
      }
    }
  });

  it('parses representative coordinates for each tile kind', () => {
    expect(grid.tileAt(10, 2)).toBe(TileKind.Empty);
    expect(grid.tileAt(0, 12)).toBe(TileKind.Solid);
    expect(grid.tileAt(18, 5)).toBe(TileKind.Solid);
    expect(grid.tileAt(22, 7)).toBe(TileKind.Anchor);
    expect(grid.tileAt(13, 23)).toBe(TileKind.Hazard);
    expect(grid.tileAt(56, 19)).toBe(TileKind.Goal);
    expect(grid.tileAt(15, 15)).toBe(TileKind.Empty);
    expect(grid.tileAt(16, 15)).toBe(TileKind.Solid);
    expect(grid.tileAt(20, 15)).toBe(TileKind.Solid);
    expect(grid.tileAt(21, 15)).toBe(TileKind.Empty);
  });

  it('contains the expected tile counts derived from the ASCII rows', () => {
    const charCounts: Record<string, number> = {};
    for (const row of BOSS_LEVEL_ROWS) {
      for (const char of row) {
        charCounts[char] = (charCounts[char] ?? 0) + 1;
      }
    }
    expect(charCounts['.']).toBe(1134);
    expect(charCounts['#']).toBe(396);
    expect(charCounts['A']).toBe(3);
    expect(charCounts['^']).toBe(2);
    expect(charCounts['G']).toBe(1);
    expect(Object.keys(charCounts).sort()).toEqual(['#', '.', 'A', 'G', '^']);

    const kindCounts = new Map<TileKind, number>();
    forEachTile(level, (_tx, _ty, kind) => {
      kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
    });
    expect(kindCounts.get(TileKind.Empty)).toBe(charCounts['.']);
    expect(kindCounts.get(TileKind.Solid)).toBe(charCounts['#']);
    expect(kindCounts.get(TileKind.Anchor)).toBe(charCounts['A']);
    expect(kindCounts.get(TileKind.Hazard)).toBe(charCounts['^']);
    expect(kindCounts.get(TileKind.Goal)).toBe(charCounts['G']);
    expect(kindCounts.get(TileKind.Empty)).toBe(1134);
    expect(kindCounts.get(TileKind.Solid)).toBe(396);
    expect(kindCounts.get(TileKind.Anchor)).toBe(3);
    expect(kindCounts.get(TileKind.Hazard)).toBe(2);
    expect(kindCounts.get(TileKind.Goal)).toBe(1);
    const total = Array.from(kindCounts.values()).reduce((sum, count) => sum + count, 0);
    expect(total).toBe(COLS * ROWS);
    expect(total).toBe(1536);
  });
});

describe('anchors and ceiling slab', () => {
  const level = createBossLevel();
  const { grid } = level;

  it('lists exactly the three hanging anchors in row-major order with pixel centers', () => {
    const expected = [
      { tx: 22, ty: 7, x: 360, y: 120 },
      { tx: 32, ty: 7, x: 520, y: 120 },
      { tx: 42, ty: 7, x: 680, y: 120 },
    ];
    for (const anchor of expected) {
      expect(anchor.tx).toBeGreaterThanOrEqual(CEILING_MIN_COL);
      expect(anchor.tx).toBeLessThanOrEqual(CEILING_MAX_COL);
      expect(anchor.ty).toBe(ANCHOR_ROW);
      expect(anchor.x).toBe(anchor.tx * TILE_SIZE + TILE_SIZE / 2);
      expect(anchor.y).toBe(anchor.ty * TILE_SIZE + TILE_SIZE / 2);
    }
    expect(expected.map(({ x, y }) => ({ x, y }))).toEqual([
      { x: 360, y: 120 },
      { x: 520, y: 120 },
      { x: 680, y: 120 },
    ]);
    expect(grid.anchors).toHaveLength(3);
    expect(grid.anchors).toEqual(expected);
    expect(grid.anchors.map(({ tx, ty }) => ({ tx, ty }))).toEqual(
      ANCHOR_COLS.map((tx) => ({ tx, ty: ANCHOR_ROW })),
    );

    // Anchor characters appear only at those three coordinates.
    const anchorChars: { tx: number; ty: number }[] = [];
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (BOSS_LEVEL_ROWS[ty]![tx] === 'A') anchorChars.push({ tx, ty });
      }
    }
    expect(anchorChars).toEqual(expected.map(({ tx, ty }) => ({ tx, ty })));
  });

  it('hangs every anchor directly below a solid ceiling tile', () => {
    for (const anchor of grid.anchors) {
      const label = `anchor (${anchor.tx},${anchor.ty})`;
      expect(grid.tileAt(anchor.tx, anchor.ty), label).toBe(TileKind.Anchor);
      expect(grid.isAnchor(anchor.tx, anchor.ty), label).toBe(true);
      expect(grid.isSolid(anchor.tx, anchor.ty), `${label} solid`).toBe(true);
      expect(grid.tileAt(anchor.tx, anchor.ty - 1), `${label} support tile`).toBe(TileKind.Solid);
      expect(grid.isSolid(anchor.tx, anchor.ty - 1), `${label} support solid`).toBe(true);
      // Neighbours on row 7 are empty (only the anchor hangs from the slab).
      for (const tx of [anchor.tx - 1, anchor.tx + 1]) {
        expect(grid.tileAt(tx, anchor.ty), `anchor neighbour (${tx},${anchor.ty})`).toBe(
          TileKind.Empty,
        );
      }
    }

    // Both predicates agree with the tile kind everywhere on the map.
    forEachTile(level, (tx, ty, kind) => {
      expect(grid.isAnchor(tx, ty), `isAnchor (${tx},${ty})`).toBe(kind === TileKind.Anchor);
      expect(grid.isSolid(tx, ty), `isSolid (${tx},${ty})`).toBe(
        kind === TileKind.Solid || kind === TileKind.Anchor,
      );
      expect(grid.isHazard(tx, ty), `isHazard (${tx},${ty})`).toBe(kind === TileKind.Hazard);
    });
  });

  it('builds the overhead ceiling slab at cols 18..46 on rows 5..6 only', () => {
    for (const ty of CEILING_ROWS) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const inSlab = tx >= CEILING_MIN_COL && tx <= CEILING_MAX_COL;
        const isWall = tx === 0 || tx >= 61;
        if (inSlab) {
          expect(grid.tileAt(tx, ty), `slab (${tx},${ty})`).toBe(TileKind.Solid);
          expect(grid.isSolid(tx, ty), `slab solid (${tx},${ty})`).toBe(true);
        } else {
          expect(grid.tileAt(tx, ty), `outside slab (${tx},${ty})`).toBe(
            isWall ? TileKind.Solid : TileKind.Empty,
          );
        }
      }
    }
    expect(CEILING_MAX_COL - CEILING_MIN_COL + 1).toBe(29);
    // Rows directly above and below the slab are open except for the walls/anchors.
    for (let tx = 1; tx <= 60; tx += 1) {
      expect(grid.tileAt(tx, 4), `above slab (${tx},4)`).toBe(TileKind.Empty);
      if (
        tx >= CEILING_MIN_COL &&
        tx <= CEILING_MAX_COL &&
        ANCHOR_COLS.some((anchorCol) => anchorCol === tx)
      ) {
        expect(grid.tileAt(tx, 7), `anchor row (${tx},7)`).toBe(TileKind.Anchor);
      } else {
        expect(grid.tileAt(tx, 7), `below slab (${tx},7)`).toBe(TileKind.Empty);
      }
    }
  });
});

describe('spawn and checkpoints', () => {
  it('spawns at the start checkpoint on the entry ground', () => {
    const level = createBossLevel();
    expect(level.checkpoints).toHaveLength(2);
    expect(level.spawn).toEqual({ x: level.checkpoints[0]!.x, y: level.checkpoints[0]!.y });
    expect(level.spawn).toEqual({ x: 56, y: 309 });
    const xs = level.checkpoints.map((checkpoint) => checkpoint.x);
    expect(xs[0]).toBeLessThan(xs[1]);
  });

  it('places start and cp_boss at the expected standing positions left to right', () => {
    const level = createBossLevel();
    expect(level.checkpoints).toEqual([
      { id: 'start', x: 56, y: 309 },
      { id: 'cp_boss', x: 280, y: 309 },
    ]);
    expect(level.checkpoints.map((checkpoint) => checkpoint.id)).toEqual(['start', 'cp_boss']);
  });

  it('places every checkpoint on solid ground with empty space for the player body', () => {
    const level = createBossLevel();
    for (const spec of CHECKPOINT_SPECS) {
      const checkpoint: LevelCheckpoint | undefined = level.checkpoints.find(
        (candidate) => candidate.id === spec.id,
      );
      expect(checkpoint, spec.id).toBeDefined();
      if (!checkpoint) continue;

      expect(checkpoint.id).toBe(spec.id);
      expect(checkpoint.x).toBe(spec.x);
      expect(checkpoint.y).toBe(spec.y);
      expect(checkpoint.x).toBe(spec.col * TILE_SIZE + TILE_SIZE / 2);
      expect(checkpoint.y).toBe(spec.groundRow * TILE_SIZE - PLAYER_HALF_H);
      expect(spec.groundRow).toBe(FLOOR_ROW);
      expect(checkpoint.y).toBe(STAND_Y);

      // x resolves to the intended column, and the full body width stays inside it.
      expect(Math.floor(checkpoint.x / TILE_SIZE), `${spec.id} column`).toBe(spec.col);
      const bodyCols = tileColumnsForSpan(checkpoint.x, PLAYER_HALF_W);
      expect(bodyCols, `${spec.id} body columns`).toEqual([spec.col]);

      // The player's feet rest exactly on the top edge of groundRow.
      const topY = checkpoint.y - PLAYER_HALF_H;
      const bottomY = checkpoint.y + PLAYER_HALF_H;
      expect(bottomY, `${spec.id} feet line`).toBe(spec.groundRow * TILE_SIZE);
      expect(bottomY).toBe(FLOOR_TOP_Y);

      // The 22px-tall body occupies exactly two tile rows above the ground line.
      const topRow = Math.floor(topY / TILE_SIZE);
      const bottomRow = Math.floor((bottomY - 1e-6) / TILE_SIZE);
      expect(topRow, `${spec.id} top row`).toBe(spec.groundRow - 2);
      expect(bottomRow, `${spec.id} bottom row`).toBe(spec.groundRow - 1);

      for (const row of [topRow, bottomRow]) {
        for (const tx of bodyCols) {
          expect(level.grid.tileAt(tx, row), `${spec.id} body (${tx},${row})`).toBe(
            TileKind.Empty,
          );
          expect(level.grid.isSolid(tx, row), `${spec.id} solid (${tx},${row})`).toBe(false);
        }
      }
      for (const tile of bodyTiles(checkpoint.x, checkpoint.y, PLAYER_HALF_W, PLAYER_HALF_H)) {
        expect(level.grid.isSolid(tile.tx, tile.ty), `${spec.id} body tile`).toBe(false);
      }
      expect(level.grid.isHazard(spec.col, spec.groundRow), `${spec.id} ground hazard`).toBe(false);

      // The ground tile directly below the ground line and adjacent floor tiles are solid.
      expect(level.grid.tileAt(spec.col, spec.groundRow), `${spec.id} ground tile`).toBe(
        TileKind.Solid,
      );
      expect(level.grid.isSolid(spec.col, spec.groundRow), `${spec.id} ground solid`).toBe(true);
      for (const tx of [spec.col - 1, spec.col + 1]) {
        expect(
          level.grid.isSolid(tx, spec.groundRow),
          `${spec.id} adjacent floor (${tx},${spec.groundRow})`,
        ).toBe(true);
      }
      for (const tx of bodyCols) {
        expect(
          level.grid.isSolid(tx, spec.groundRow),
          `${spec.id} floor under body (${tx},${spec.groundRow})`,
        ).toBe(true);
      }
    }
  });
});

describe('boundaries, floors and hazard gap', () => {
  const level = createBossLevel();
  const { grid } = level;

  it('encloses the level with solid left and right boundary walls', () => {
    for (let ty = 0; ty < ROWS; ty += 1) {
      // Left boundary wall: col 0 is solid from the top row to the bottom row.
      expect(grid.tileAt(0, ty), `left wall (0,${ty})`).toBe(TileKind.Solid);
      expect(grid.isSolid(0, ty), `left wall solid (0,${ty})`).toBe(true);
      // Right boundary wall: cols 61..63 are solid for the full height.
      for (const tx of [61, 62, 63]) {
        expect(grid.tileAt(tx, ty), `right wall (${tx},${ty})`).toBe(TileKind.Solid);
        expect(grid.isSolid(tx, ty), `right wall solid (${tx},${ty})`).toBe(true);
      }
      // The wall columns are adjacent to open arena space.
      for (const tx of [1, 60]) {
        if (ty < FLOOR_ROW && ty !== 5 && ty !== 6 && ty !== 15) {
          expect(grid.tileAt(tx, ty), `inner wall edge (${tx},${ty})`).toBe(TileKind.Empty);
        }
      }
    }
    // Above the floor the entry zone is open on the right (gap) and boxed on the left.
    for (let ty = 0; ty < FLOOR_ROW; ty += 1) {
      expect(grid.isSolid(0, ty), `left wall upper (0,${ty})`).toBe(true);
    }
  });

  it('floors the entry zone (cols 0..12) and arena (cols 15..60) on rows 20..23', () => {
    for (let ty = FLOOR_ROW; ty < ROWS; ty += 1) {
      for (let tx = 0; tx <= 12; tx += 1) {
        expect(grid.tileAt(tx, ty), `entry floor (${tx},${ty})`).toBe(TileKind.Solid);
        expect(grid.isSolid(tx, ty), `entry floor solid (${tx},${ty})`).toBe(true);
      }
      for (let tx = ARENA_LEFT_COL; tx <= ARENA_RIGHT_COL; tx += 1) {
        expect(grid.tileAt(tx, ty), `arena floor (${tx},${ty})`).toBe(TileKind.Solid);
        expect(grid.isSolid(tx, ty), `arena floor solid (${tx},${ty})`).toBe(true);
      }
    }
    // Entry zone headroom above the floor is empty (except the boundary wall at col 0).
    for (let ty = 16; ty < FLOOR_ROW; ty += 1) {
      for (let tx = 1; tx <= 12; tx += 1) {
        expect(grid.tileAt(tx, ty), `entry headroom (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    // Entry floor ends at col 12; arena floor starts at col 15.
    expect(grid.isSolid(12, FLOOR_ROW)).toBe(true);
    expect(grid.isSolid(13, FLOOR_ROW)).toBe(false);
    expect(grid.isSolid(14, FLOOR_ROW)).toBe(false);
    expect(grid.isSolid(15, FLOOR_ROW)).toBe(true);
  });

  it('places the two hazard tiles only in the gap on bottom row 23', () => {
    expect(GAP_COLS).toEqual([13, 14]);
    expect(HAZARD_ROW).toBe(23);
    for (const tx of GAP_COLS) {
      expect(grid.tileAt(tx, HAZARD_ROW), `hazard (${tx},${HAZARD_ROW})`).toBe(TileKind.Hazard);
      expect(grid.isHazard(tx, HAZARD_ROW), `isHazard (${tx},${HAZARD_ROW})`).toBe(true);
      expect(grid.isSolid(tx, HAZARD_ROW), `hazard solid (${tx},${HAZARD_ROW})`).toBe(false);
    }

    const hazardTiles: { tx: number; ty: number }[] = [];
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (BOSS_LEVEL_ROWS[ty]![tx] === '^') {
          expect(ty, `'^' char at (${tx},${ty})`).toBe(HAZARD_ROW);
          expect(GAP_COLS as readonly number[]).toContain(tx);
        }
        if (grid.tileAt(tx, ty) === TileKind.Hazard) {
          hazardTiles.push({ tx, ty });
          expect(ty, `hazard (${tx},${ty}) row`).toBe(HAZARD_ROW);
          expect(grid.isHazard(tx, ty)).toBe(true);
          expect(grid.isSolid(tx, ty)).toBe(false);
        }
      }
    }
    expect(hazardTiles).toEqual([
      { tx: 13, ty: 23 },
      { tx: 14, ty: 23 },
    ]);
  });

  it('leaves the gap cols 13..14 open above the hazard row (no floor)', () => {
    for (const tx of GAP_COLS) {
      for (let ty = 0; ty < HAZARD_ROW; ty += 1) {
        expect(grid.tileAt(tx, ty), `gap tile (${tx},${ty}) kind`).toBe(TileKind.Empty);
        expect(grid.isSolid(tx, ty), `gap tile (${tx},${ty}) solid`).toBe(false);
      }
      for (const ty of [20, 21, 22]) {
        expect(grid.tileAt(tx, ty), `gap floor row (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    // The gap is bounded by solid ground on both sides (cols 12 and 15, rows 20..23).
    for (let ty = FLOOR_ROW; ty < ROWS; ty += 1) {
      expect(grid.isSolid(12, ty), `left gap edge (12,${ty})`).toBe(true);
      expect(grid.isSolid(15, ty), `right gap edge (15,${ty})`).toBe(true);
    }
  });

  it('makes the gap a feasible 2-tile jump from col 12 to col 15', () => {
    const gapWidthPx = GAP_COLS.length * TILE_SIZE;
    expect(gapWidthPx).toBe(32);
    expect(ARENA_LEFT_COL - (GAP_COLS[1] + 1)).toBe(0);

    // Full jump air time and horizontal reach at running speed.
    const airTime = (2 * JUMP_SPEED) / GRAVITY;
    const horizontalReach = RUN_SPEED * airTime;
    // From standing in col 12 (center x=200) to standing in col 15 (center >= 245).
    const takeoffX = 12 * TILE_SIZE + TILE_SIZE / 2;
    const landingX = ARENA_LEFT_COL * TILE_SIZE + PLAYER_HALF_W;
    const requiredTravel = landingX - takeoffX;
    expect(takeoffX).toBe(200);
    expect(landingX).toBe(245);
    expect(requiredTravel).toBe(45);
    expect(airTime).toBeGreaterThan(0.6);
    expect(horizontalReach).toBeGreaterThan(requiredTravel * 1.4);
    expect(horizontalReach).toBeGreaterThan(gapWidthPx + PLAYER_HALF_W * 2);
  });

  it('lets the player run and jump from spawn across the gap to cp_boss', () => {
    const sim = new Simulation(createBossLevel());
    sim.drainEvents();
    const events: SimEvent[] = [];
    let jumped = false;
    let landed = false;
    let respawned = false;
    const jumpAtX = 185;

    for (let frame = 0; frame < 360; frame += 1) {
      const before = sim.getState();
      const jumpNow = !jumped && before.grounded && before.x >= jumpAtX;
      if (jumpNow) jumped = true;
      sim.advance(
        FIXED_DT,
        makeFrameInput({ moveX: 1, jumpPressed: jumpNow, jumpHeld: jumped && !landed }),
      );
      const after = sim.getState();
      if (jumped && !landed && after.grounded && after.x > ARENA_LEFT_COL * TILE_SIZE) {
        landed = true;
      }
      const frameEvents = sim.drainEvents();
      events.push(...frameEvents);
      if (frameEvents.some((event) => event.type === 'respawn')) respawned = true;
      if (respawned) break;
      if (landed && after.checkpointIndex === 1 && after.x >= 280) break;
    }

    expect(jumped).toBe(true);
    expect(respawned).toBe(false);
    expect(landed).toBe(true);
    expect(events.some((event) => event.type === 'respawn')).toBe(false);
    expect(events.some((event) => event.type === 'checkpoint' && event.index === 1)).toBe(true);
    expect(events.some((event) => event.type === 'goal')).toBe(false);
    const final = sim.getState();
    expect(final.checkpointIndex).toBe(1);
    expect(final.y).toBeCloseTo(STAND_Y, 1);
    expect(final.x).toBeGreaterThanOrEqual(280 - 10);
  });
});

describe('side platforms', () => {
  const level = createBossLevel();
  const { grid } = level;

  it('places two 5-tile platforms on row 15 at cols 16..20 and 46..50', () => {
    expect(LEFT_PLATFORM).toEqual({ minCol: 16, maxCol: 20, row: 15 });
    expect(RIGHT_PLATFORM).toEqual({ minCol: 46, maxCol: 50, row: 15 });
    expect(LEFT_PLATFORM.maxCol - LEFT_PLATFORM.minCol + 1).toBe(5);
    expect(RIGHT_PLATFORM.maxCol - RIGHT_PLATFORM.minCol + 1).toBe(5);

    const platformCols = new Set<number>([
      ...rangeInclusive(LEFT_PLATFORM.minCol, LEFT_PLATFORM.maxCol),
      ...rangeInclusive(RIGHT_PLATFORM.minCol, RIGHT_PLATFORM.maxCol),
    ]);
    expect(platformCols.size).toBe(10);

    for (let tx = 0; tx < COLS; tx += 1) {
      const expectedSolid = tx === 0 || tx >= 61 || platformCols.has(tx);
      expect(grid.tileAt(tx, 15), `row 15 col ${tx}`).toBe(
        expectedSolid ? TileKind.Solid : TileKind.Empty,
      );
      expect(grid.isSolid(tx, 15), `row 15 col ${tx} solid`).toBe(expectedSolid);
    }

    // Both platforms are isolated on row 15: clear above (rows 8..14) and below
    // (rows 16..19) so they do not intrude into the boss travel band.
    for (const tx of platformCols) {
      for (let ty = 8; ty <= 14; ty += 1) {
        expect(grid.tileAt(tx, ty), `above platform (${tx},${ty})`).toBe(TileKind.Empty);
      }
      for (let ty = 16; ty <= 19; ty += 1) {
        expect(grid.tileAt(tx, ty), `below platform (${tx},${ty})`).toBe(TileKind.Empty);
      }
      expect(grid.tileAt(tx, 16), `platform underside (${tx},16)`).toBe(TileKind.Empty);
    }
    // Platforms are horizontally outside the central boss zone (cols 24..44).
    expect(LEFT_PLATFORM.maxCol).toBeLessThan(24);
    expect(RIGHT_PLATFORM.minCol).toBeGreaterThan(44);
  });

  it('lets a standing 10x22 player occupy empty cells on every platform column', () => {
    const standY = 15 * TILE_SIZE - PLAYER_HALF_H;
    expect(standY).toBe(229);
    for (const spec of [LEFT_PLATFORM, RIGHT_PLATFORM]) {
      for (let tx = spec.minCol; tx <= spec.maxCol; tx += 1) {
        const standX = tx * TILE_SIZE + TILE_SIZE / 2;
        const label = `platform stand (${tx},${spec.row})`;
        expect(tileColumnsForSpan(standX, PLAYER_HALF_W), label).toEqual([tx]);
        const tiles = bodyTiles(standX, standY, PLAYER_HALF_W, PLAYER_HALF_H);
        expect(tiles.map((tile) => tile.ty).sort()).toEqual([13, 14]);
        for (const tile of tiles) {
          expect(tile.tx, `${label} body col`).toBe(tx);
          expect(grid.tileAt(tile.tx, tile.ty), `${label} body (${tile.tx},${tile.ty})`).toBe(
            TileKind.Empty,
          );
          expect(grid.isSolid(tile.tx, tile.ty), `${label} body solid`).toBe(false);
        }
        const feetY = standY + PLAYER_HALF_H;
        expect(feetY, `${label} feet line`).toBe(spec.row * TILE_SIZE);
        expect(grid.tileAt(tx, spec.row), `${label} platform tile`).toBe(TileKind.Solid);
        expect(grid.isSolid(tx, spec.row), `${label} platform solid`).toBe(true);
      }
    }
  });
});

describe('boss spawn and arena clearance', () => {
  const level = createBossLevel();
  const { grid } = level;

  it('exports BOSS_SPAWN at (648, 294) with a 64x52 body on the arena floor', () => {
    expect(BOSS_SPAWN).toEqual({ x: 648, y: 294, halfW: 32, halfH: 26 });
    expect(BOSS_SPAWN.halfW * 2).toBe(64);
    expect(BOSS_SPAWN.halfH * 2).toBe(52);
    expect(BOSS_SPAWN.x).toBe(BOSS_ARENA.bossSpawnCol * TILE_SIZE + TILE_SIZE / 2);
    expect(BOSS_SPAWN.x).toBe(40 * TILE_SIZE + 8);
    expect(BOSS_SPAWN.x).toBe(648);
    expect(BOSS_SPAWN.y).toBe(BOSS_ARENA.floorRow * TILE_SIZE - BOSS_SPAWN.halfH);
    expect(BOSS_SPAWN.y).toBe(FLOOR_TOP_Y - 26);
    expect(BOSS_SPAWN.y).toBe(294);
    expect(BOSS_SPAWN.y + BOSS_SPAWN.halfH).toBe(FLOOR_TOP_Y);
    expect(BOSS_SPAWN.x - BOSS_SPAWN.halfW).toBe(616);
    expect(BOSS_SPAWN.x + BOSS_SPAWN.halfW).toBe(680);

    const tiles = bodyTiles(BOSS_SPAWN.x, BOSS_SPAWN.y, BOSS_SPAWN.halfW, BOSS_SPAWN.halfH);
    expect(tiles).toHaveLength(20);
    expect(tiles.map((tile) => tile.tx).sort((a, b) => a - b)).toEqual([
      38, 38, 38, 38, 39, 39, 39, 39, 40, 40, 40, 40, 41, 41, 41, 41, 42, 42, 42, 42,
    ]);
    expect([...new Set(tiles.map((tile) => tile.tx))]).toEqual([38, 39, 40, 41, 42]);
    expect([...new Set(tiles.map((tile) => tile.ty))]).toEqual([16, 17, 18, 19]);
    for (const { tx, ty } of tiles) {
      expect(grid.inBounds(tx, ty), `boss spawn tile (${tx},${ty}) in bounds`).toBe(true);
      expect(grid.tileAt(tx, ty), `boss spawn tile (${tx},${ty})`).toBe(TileKind.Empty);
      expect(grid.isSolid(tx, ty), `boss spawn tile solid (${tx},${ty})`).toBe(false);
    }
    for (const tx of rangeInclusive(38, 42)) {
      expect(grid.isSolid(tx, FLOOR_ROW), `boss floor (${tx},${FLOOR_ROW})`).toBe(true);
    }
  });

  it('keeps the 64x52 boss box clear of solid tiles at spawn and across the arena', () => {
    for (const col of BOSS_SAMPLE_COLS) {
      const centerX = col * TILE_SIZE + TILE_SIZE / 2;
      const tiles = bodyTiles(centerX, BOSS_SPAWN.y, BOSS_SPAWN.halfW, BOSS_SPAWN.halfH);
      const cols = [...new Set(tiles.map((tile) => tile.tx))];
      const rows = [...new Set(tiles.map((tile) => tile.ty))];
      expect(cols, `boss box at col ${col}`).toEqual([col - 2, col - 1, col, col + 1, col + 2]);
      expect(rows, `boss box rows at col ${col}`).toEqual([16, 17, 18, 19]);
      for (const { tx, ty } of tiles) {
        expect(grid.inBounds(tx, ty), `boss clearance (${col}) tile (${tx},${ty}) in bounds`).toBe(
          true,
        );
        expect(grid.isSolid(tx, ty), `boss clearance (${col}) solid (${tx},${ty})`).toBe(false);
        const kind = grid.tileAt(tx, ty);
        expect([TileKind.Empty, TileKind.Goal], `boss clearance (${col}) (${tx},${ty}) kind`).toContain(
          kind,
        );
      }
      for (const tx of cols) {
        expect(grid.isSolid(tx, FLOOR_ROW), `floor under boss at col ${col} (${tx},${FLOOR_ROW})`).toBe(
          true,
        );
      }
    }
    // The boss spawn itself is one of the tested positions (col 40).
    const spawnXs = [BOSS_ARENA.bossSpawnCol, ...BOSS_SAMPLE_COLS].map(
      (col) => col * TILE_SIZE + TILE_SIZE / 2,
    );
    expect(spawnXs).toContain(BOSS_SPAWN.x);
  });

  it('leaves the central arena volume and boss travel band free of solids', () => {
    // Central zone: cols 24..44 from the floor up to at least row 10 is fully empty.
    for (let ty = 10; ty <= 19; ty += 1) {
      for (let tx = 24; tx <= 44; tx += 1) {
        expect(grid.tileAt(tx, ty), `central zone (${tx},${ty})`).toBe(TileKind.Empty);
        expect(grid.isSolid(tx, ty), `central zone solid (${tx},${ty})`).toBe(false);
      }
    }
    // Boss travel band at body height: cols 24..56 (box of the widest sample column 54) rows 16..19.
    for (let ty = 16; ty <= 19; ty += 1) {
      for (let tx = 24; tx <= 56; tx += 1) {
        expect(grid.isSolid(tx, ty), `boss travel band solid (${tx},${ty})`).toBe(false);
        expect(grid.isHazard(tx, ty), `boss travel band hazard (${tx},${ty})`).toBe(false);
        expect(grid.isAnchor(tx, ty), `boss travel band anchor (${tx},${ty})`).toBe(false);
        const kind = grid.tileAt(tx, ty);
        expect([TileKind.Empty, TileKind.Goal], `boss travel band (${tx},${ty}) kind`).toContain(
          kind,
        );
      }
    }
    for (let tx = 24; tx <= 56; tx += 1) {
      expect(grid.isSolid(tx, FLOOR_ROW), `boss travel floor (${tx},${FLOOR_ROW})`).toBe(true);
    }
  });

  it('keeps the ceiling slab and anchors well above the boss box', () => {
    const boxTopY = BOSS_SPAWN.y - BOSS_SPAWN.halfH;
    const boxBottomY = BOSS_SPAWN.y + BOSS_SPAWN.halfH;
    expect(boxTopY).toBe(268);
    expect(boxBottomY).toBe(320);
    expect(boxTopY / TILE_SIZE).toBe(16.75);
    expect(Math.floor(boxTopY / TILE_SIZE)).toBe(16);

    const slabBottomY = (CEILING_ROWS[1] + 1) * TILE_SIZE;
    const slabTopY = CEILING_ROWS[0] * TILE_SIZE;
    expect(slabTopY).toBe(80);
    expect(slabBottomY).toBe(112);
    expect(boxTopY - slabBottomY).toBe(156);
    expect(Math.floor(boxTopY / TILE_SIZE)).toBeGreaterThan(CEILING_ROWS[1]);

    for (const tx of ANCHOR_COLS) {
      const anchorBottomY = (ANCHOR_ROW + 1) * TILE_SIZE;
      expect(anchorBottomY).toBe(128);
      expect(boxTopY).toBeGreaterThan(anchorBottomY);
      expect(grid.isSolid(tx, ANCHOR_ROW)).toBe(true);
    }
    // Every column the boss box can occupy lies under the slab's horizontal span
    // or beyond it to the right where the ceiling is open.
    for (const col of [BOSS_ARENA.bossSpawnCol, ...BOSS_SAMPLE_COLS]) {
      expect(col).toBeGreaterThan(CEILING_MIN_COL);
    }
  });
});

describe('goal', () => {
  const level = createBossLevel();
  const { grid } = level;

  it('places the goal tile at (56, 19) with center (904, 312)', () => {
    expect(GOAL_TX).toBe(56);
    expect(GOAL_TY).toBe(19);
    expect(level.goalTile).toEqual({ tx: 56, ty: 19, x: 904, y: 312 });
    expect(level.goalTile.x).toBe(GOAL_X);
    expect(level.goalTile.y).toBe(GOAL_Y);
    expect(level.goalTile.x).toBe(level.goalTile.tx * TILE_SIZE + TILE_SIZE / 2);
    expect(level.goalTile.y).toBe(level.goalTile.ty * TILE_SIZE + TILE_SIZE / 2);
    // Goal sits inside the arena horizontally and on row 19 directly above the arena floor.
    expect(level.goalTile.tx).toBeGreaterThanOrEqual(BOSS_ARENA.leftCol);
    expect(level.goalTile.tx).toBeLessThanOrEqual(BOSS_ARENA.rightCol);
    expect(level.goalTile.ty).toBe(BOSS_ARENA.floorRow - 1);
  });

  it('is a single non-solid Goal tile resting on solid arena floor', () => {
    const { tx, ty } = level.goalTile;
    expect(grid.tileAt(tx, ty)).toBe(TileKind.Goal);
    expect(grid.isSolid(tx, ty)).toBe(false);
    expect(grid.isHazard(tx, ty)).toBe(false);
    expect(grid.tileAt(tx, ty + 1)).toBe(TileKind.Solid);
    expect(grid.isSolid(tx, ty + 1)).toBe(true);
    // Clear headroom above the goal.
    expect(grid.tileAt(tx, ty - 1)).toBe(TileKind.Empty);
    expect(grid.tileAt(tx, ty - 2)).toBe(TileKind.Empty);
    // Immediate neighbours on the goal row are empty.
    expect(grid.tileAt(tx - 1, ty)).toBe(TileKind.Empty);
    expect(grid.tileAt(tx + 1, ty)).toBe(TileKind.Empty);
    // Floor continues between the goal and the right wall.
    for (let x = tx; x <= ARENA_RIGHT_COL; x += 1) {
      expect(grid.isSolid(x, FLOOR_ROW), `goal-to-wall floor (${x},${FLOOR_ROW})`).toBe(true);
    }

    let goalCount = 0;
    forEachTile(level, (x, y, kind) => {
      if (kind === TileKind.Goal) {
        goalCount += 1;
        expect({ x, y }).toEqual({ x: 56, y: 19 });
      }
    });
    expect(goalCount).toBe(1);
  });

  it('overlaps a standing player box at col 56 (904, 309) on the arena floor', () => {
    const standX = GOAL_TX * TILE_SIZE + TILE_SIZE / 2;
    const standY = FLOOR_TOP_Y - PLAYER_HALF_H;
    expect(standX).toBe(904);
    expect(standY).toBe(309);

    // The player's 10x22 body box: x 899..909, y 298..320.
    const bodyLeft = standX - PLAYER_HALF_W;
    const bodyRight = standX + PLAYER_HALF_W;
    const bodyTop = standY - PLAYER_HALF_H;
    const bodyBottom = standY + PLAYER_HALF_H;
    expect([bodyLeft, bodyRight, bodyTop, bodyBottom]).toEqual([899, 909, 298, 320]);

    // The goal tile rectangle: x 896..912, y 304..320.
    const tileLeft = GOAL_TX * TILE_SIZE;
    const tileRight = tileLeft + TILE_SIZE;
    const tileTop = GOAL_TY * TILE_SIZE;
    const tileBottom = tileTop + TILE_SIZE;
    expect([tileLeft, tileRight, tileTop, tileBottom]).toEqual([896, 912, 304, 320]);

    const overlapX = Math.min(bodyRight, tileRight) - Math.max(bodyLeft, tileLeft);
    const overlapY = Math.min(bodyBottom, tileBottom) - Math.max(bodyTop, tileTop);
    expect(overlapX).toBe(10);
    expect(overlapY).toBe(16);
    expect(overlapX).toBeGreaterThan(0);
    expect(overlapY).toBeGreaterThan(0);

    // Standing body cells are empty except for the non-solid Goal tile itself.
    const tiles = bodyTiles(standX, standY, PLAYER_HALF_W, PLAYER_HALF_H);
    expect(tiles).toEqual([
      { tx: 56, ty: 18 },
      { tx: 56, ty: 19 },
    ]);
    expect(grid.tileAt(56, 18)).toBe(TileKind.Empty);
    expect(grid.tileAt(56, 19)).toBe(TileKind.Goal);
    expect(grid.isSolid(56, 19)).toBe(false);
    expect(grid.isSolid(56, 20)).toBe(true);
    expect(standY + PLAYER_HALF_H).toBe(FLOOR_TOP_Y);
  });
});

describe('reachability heuristics', () => {
  const level = createBossLevel();
  const { grid } = level;

  it('lets the player hook every anchor from the arena floor below it', () => {
    for (const anchor of grid.anchors) {
      const standX = anchor.tx * TILE_SIZE + TILE_SIZE / 2;
      expect(standX).toBe(anchor.x);
      const standY = STAND_Y;
      // The player can stand on the arena floor directly below each anchor.
      for (const tile of bodyTiles(standX, standY, PLAYER_HALF_W, PLAYER_HALF_H)) {
        expect(grid.isSolid(tile.tx, tile.ty), `anchor stand (${anchor.tx}) tile`).toBe(false);
        expect(tile.ty).toBeLessThan(FLOOR_ROW);
      }
      const bodyCols = tileColumnsForSpan(standX, PLAYER_HALF_W);
      for (const tx of bodyCols) {
        expect(grid.isSolid(tx, FLOOR_ROW), `anchor stand floor (${tx},${FLOOR_ROW})`).toBe(true);
      }
      const distance = Math.hypot(anchor.x - standX, anchor.y - standY);
      expect(distance).toBeCloseTo(189, 9); // 309 - 120 = 189
      expect(distance).toBeLessThan(HOOK_ANCHOR_RANGE);
      expect(distance).toBeLessThan(220);
    }
  });

  it('spaces anchors within hook range and makes the first anchor reachable from cp_boss', () => {
    const anchors = level.grid.anchors;
    expect(anchors).toHaveLength(3);
    for (let i = 1; i < anchors.length; i += 1) {
      const previous = anchors[i - 1]!;
      const current = anchors[i]!;
      const spacing = Math.hypot(current.x - previous.x, current.y - previous.y);
      expect(spacing).toBe(160);
      expect(spacing).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);
      expect(spacing).toBeLessThanOrEqual(220);
    }

    const cpBoss = level.checkpoints[1]!;
    expect(cpBoss.id).toBe('cp_boss');
    const firstAnchor = anchors[0]!;
    expect(firstAnchor.x).toBe(360);
    expect(firstAnchor.y).toBe(120);
    const fromCpBoss = Math.hypot(firstAnchor.x - cpBoss.x, firstAnchor.y - cpBoss.y);
    expect(fromCpBoss).toBeCloseTo(Math.hypot(80, 189), 9);
    expect(fromCpBoss).toBeCloseTo(205.23, 1);
    expect(fromCpBoss).toBeLessThan(HOOK_ANCHOR_RANGE);
    expect(fromCpBoss).toBeLessThan(220);

    // Anchors hang above the arena interior, inside the horizontal arena bounds.
    for (const anchor of anchors) {
      expect(anchor.tx).toBeGreaterThan(BOSS_ARENA.leftCol);
      expect(anchor.tx).toBeLessThan(BOSS_ARENA.rightCol);
      expect(anchor.y).toBeLessThan(STAND_Y);
    }
  });
});

describe('enemies', () => {
  it('ships no regular enemy spawns', () => {
    const level = createBossLevel();
    expect(level.enemies === undefined || Array.isArray(level.enemies)).toBe(true);
    expect(level.enemies ?? []).toEqual([]);
  });
});
