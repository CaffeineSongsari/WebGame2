import { describe, expect, it } from 'vitest';
import {
  DASH_DURATION,
  DASH_END_SPEED,
  DASH_SPEED,
  GRAVITY,
  HOOK_ANCHOR_CONE,
  HOOK_ANCHOR_RANGE,
  HOOK_SURFACE_OFFSET,
  HOOK_SURFACE_RANGE,
  JUMP_SPEED,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  ROPE_MIN_LENGTH,
  TILE_SIZE,
} from '../src/gameplay/constants';
import { TileGrid, TileKind } from '../src/gameplay/collision/TileGrid';
import {
  findGrappleTarget,
  type GrappleTarget,
} from '../src/gameplay/grapple/targeting';
import {
  SWING_LEVEL_ANCHORS,
  SWING_LEVEL_ENEMIES,
  SWING_LEVEL_ROWS,
  createSwingLevel,
} from '../src/gameplay/level/swingLevel';
import type { EnemySpawn, LevelCheckpoint, LevelData } from '../src/gameplay/level/types';

const COLS = 88;
const ROWS = 32;
const WIDTH_PX = 1408;
const HEIGHT_PX = 512;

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
  { id: 'start', col: 3, groundRow: 26, x: 56, y: 405 },
  { id: 'cp1', col: 23, groundRow: 24, x: 376, y: 373 },
  { id: 'cp2', col: 60, groundRow: 24, x: 968, y: 373 },
  { id: 'cp3', col: 73, groundRow: 12, x: 1176, y: 181 },
];

const EXPECTED_ANCHORS: readonly { tx: number; ty: number; x: number; y: number }[] = [
  { tx: 83, ty: 2, x: 1336, y: 40 }, // F2: final goal-platform drop anchor
  { tx: 78, ty: 6, x: 1256, y: 104 }, // F1: lift off tower D
  { tx: 71, ty: 7, x: 1144, y: 120 }, // D3: top of the tower D shaft
  { tx: 45, ty: 10, x: 728, y: 168 }, // A3: gap B arc
  { tx: 42, ty: 12, x: 680, y: 200 }, // A2: gap B arc
  { tx: 69, ty: 12, x: 1112, y: 200 }, // D2: tower D climb
  { tx: 48, ty: 13, x: 776, y: 216 }, // A4: gap B arc exit
  { tx: 39, ty: 15, x: 632, y: 248 }, // A1: gap B arc entry
  { tx: 67, ty: 17, x: 1080, y: 280 }, // D1: tower D climb entry
];

const EXPECTED_ENEMIES: readonly EnemySpawn[] = [
  { type: 'crawler', x: 520, y: 377, patrolMinX: 500, patrolMaxX: 544 },
  { type: 'turret', x: 600, y: 342 },
  { type: 'moth', x: 720, y: 400, homeX: 720, homeY: 400 },
  { type: 'crawler', x: 826, y: 377, patrolMinX: 812, patrolMaxX: 840 },
  { type: 'moth', x: 960, y: 240, homeX: 960, homeY: 240 },
];

/** Half extents from ENEMY_CONFIGS (crawler 7x7, turret 8x10, moth 7x6). */
const ENEMY_HALF_EXTENTS: Readonly<Record<EnemySpawn['type'], { halfW: number; halfH: number }>> = {
  crawler: { halfW: 7, halfH: 7 },
  turret: { halfW: 8, halfH: 10 },
  moth: { halfW: 7, halfH: 6 },
  drone: { halfW: 7, halfH: 6 },
};

/** Hazard clusters, all on the bottom row (row 31): [fromCol, toCol] inclusive. */
const HAZARD_CLUSTERS: readonly (readonly [number, number])[] = [
  [11, 20], // gap A (under the broken slab)
  [38, 49], // gap B (anchor chain over the pit)
  [66, 70], // pit D (between terrace C and tower D)
  [80, 81], // last gap (between tower D and goal platform E)
];

/** Horizontal run-jump drift and vertical jump apex used for "generous" launch checks. */
const JUMP_APEX_DRIFT_X = 34;
const JUMP_APEX_RISE_Y = 41;

/** Hang-side release point on the minimum-rope circle: 60 degrees below-right of anchor. */
const CHAIN_RELEASE_DEG = 60;

function rangeInclusive(from: number, to: number): number[] {
  const values: number[] = [];
  for (let value = from; value <= to; value += 1) values.push(value);
  return values;
}

function tileColumnsForSpan(x: number, halfW: number): number[] {
  const minTx = Math.floor((x - halfW) / TILE_SIZE);
  const maxTx = Math.floor((x + halfW - 1e-6) / TILE_SIZE);
  return rangeInclusive(minTx, maxTx);
}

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

function jumpApex(stand: { x: number; y: number }): { x: number; y: number } {
  return { x: stand.x + JUMP_APEX_DRIFT_X, y: stand.y - JUMP_APEX_RISE_Y };
}

function queryGrapple(
  grid: TileGrid,
  origin: { x: number; y: number },
  aimPoint: { x: number; y: number },
): GrappleTarget | null {
  return findGrappleTarget({
    grid,
    originX: origin.x,
    originY: origin.y,
    dirX: aimPoint.x - origin.x,
    dirY: aimPoint.y - origin.y,
    surfaceRange: HOOK_SURFACE_RANGE,
    anchorRange: HOOK_ANCHOR_RANGE,
    anchorCone: HOOK_ANCHOR_CONE,
    surfaceOffset: HOOK_SURFACE_OFFSET,
  });
}

function hangSidePoint(
  anchor: { x: number; y: number },
  degrees: number,
): { x: number; y: number } {
  const radians = (degrees * Math.PI) / 180;
  return {
    x: anchor.x + ROPE_MIN_LENGTH * Math.cos(radians),
    y: anchor.y + ROPE_MIN_LENGTH * Math.sin(radians),
  };
}

describe('swing level layout', () => {
  it('has 32 ASCII rows of 88 characters each', () => {
    expect(SWING_LEVEL_ROWS).toHaveLength(ROWS);
    for (let index = 0; index < SWING_LEVEL_ROWS.length; index += 1) {
      expect(SWING_LEVEL_ROWS[index].length, `row ${index}`).toBe(COLS);
    }
  });

  it('builds an 88x32 grid measuring 1408x512 px with the stage id and name', () => {
    const level: LevelData = createSwingLevel();
    expect(level.id).toBe('ch1-02');
    expect(level.name.trim().length).toBeGreaterThan(0);
    expect(level.name).toContain('CH.1-02');
    expect(level.grid).toBeInstanceOf(TileGrid);
    expect(level.grid.cols).toBe(COLS);
    expect(level.grid.rows).toBe(ROWS);
    expect(level.grid.tileSize).toBe(TILE_SIZE);
    expect(level.widthPx).toBe(level.grid.widthPx);
    expect(level.heightPx).toBe(level.grid.heightPx);
    expect(level.widthPx).toBe(COLS * TILE_SIZE);
    expect(level.widthPx).toBe(WIDTH_PX);
    expect(level.heightPx).toBe(ROWS * TILE_SIZE);
    expect(level.heightPx).toBe(HEIGHT_PX);
  });

  it('returns independent level instances per call', () => {
    const first = createSwingLevel();
    const second = createSwingLevel();
    expect(first).not.toBe(second);
    expect(first.grid).not.toBe(second.grid);
    expect(first.spawn).not.toBe(second.spawn);
    expect(first.checkpoints).not.toBe(second.checkpoints);
    expect(first.goalTile).not.toBe(second.goalTile);
    expect(first.enemies).not.toBe(second.enemies);
    expect(first.enemies?.[0]).not.toBe(second.enemies?.[0]);
    expect(second.grid.tileAt(0, 0)).toBe(first.grid.tileAt(0, 0));
    expect(second.enemies).toEqual(first.enemies);
  });

  it('closes the left and right world boundaries with full-height walls', () => {
    const { grid } = createSwingLevel();
    for (let ty = 0; ty < ROWS; ty += 1) {
      expect(grid.isSolid(0, ty), `left wall row ${ty}`).toBe(true);
      expect(grid.isSolid(COLS - 1, ty), `right wall row ${ty}`).toBe(true);
    }
  });
});

describe('swing level tiles', () => {
  const level = createSwingLevel();
  const { grid } = level;

  it('maps every ASCII character to the matching TileKind', () => {
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const char = SWING_LEVEL_ROWS[ty][tx];
        const expected = CHAR_KIND[char];
        expect(expected, `unmapped char '${char}' at (${tx},${ty})`).toBeDefined();
        expect(grid.tileAt(tx, ty), `tile (${tx},${ty}) '${char}'`).toBe(expected);
      }
    }
  });

  it('parses representative coordinates for each tile kind and landmark', () => {
    expect(grid.tileAt(1, 0)).toBe(TileKind.Empty);
    expect(grid.tileAt(1, 26)).toBe(TileKind.Solid); // start terrace
    expect(grid.tileAt(14, 17)).toBe(TileKind.Solid); // broken slab over gap A
    expect(grid.tileAt(37, 22)).toBe(TileKind.Solid); // turret ledge on terrace B
    expect(grid.tileAt(71, 12)).toBe(TileKind.Solid); // tower D top-left
    expect(grid.tileAt(86, 6)).toBe(TileKind.Solid); // goal platform E
    expect(grid.tileAt(83, 2)).toBe(TileKind.Anchor);
    expect(grid.tileAt(11, 31)).toBe(TileKind.Hazard);
    expect(grid.tileAt(84, 5)).toBe(TileKind.Goal);
  });

  it('contains the expected tile counts derived from the ASCII rows', () => {
    const charCounts: Record<string, number> = {};
    for (const row of SWING_LEVEL_ROWS) {
      for (const char of row) {
        charCounts[char] = (charCounts[char] ?? 0) + 1;
      }
    }
    expect(charCounts['.']).toBe(2176);
    expect(charCounts['#']).toBe(601);
    expect(charCounts['A']).toBe(9);
    expect(charCounts['^']).toBe(29);
    expect(charCounts['G']).toBe(1);
    expect(Object.keys(charCounts).sort()).toEqual(['#', '.', 'A', 'G', '^']);
    expect(2176 + 601 + 9 + 29 + 1).toBe(COLS * ROWS);
    expect(COLS * ROWS).toBe(2816);

    const kindCounts = new Map<TileKind, number>();
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const kind = grid.tileAt(tx, ty);
        kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
      }
    }
    expect(kindCounts.get(TileKind.Empty)).toBe(2176);
    expect(kindCounts.get(TileKind.Solid)).toBe(601);
    expect(kindCounts.get(TileKind.Anchor)).toBe(9);
    expect(kindCounts.get(TileKind.Hazard)).toBe(29);
    expect(kindCounts.get(TileKind.Goal)).toBe(1);
    const total = Array.from(kindCounts.values()).reduce((sum, count) => sum + count, 0);
    expect(total).toBe(COLS * ROWS);
  });
});

describe('anchors', () => {
  it('lists exactly nine anchors in row-major order with pixel centers', () => {
    const { grid } = createSwingLevel();
    expect(SWING_LEVEL_ANCHORS).toEqual(
      EXPECTED_ANCHORS.map(({ tx, ty }) => ({ tx, ty })),
    );
    expect(SWING_LEVEL_ANCHORS.length).toBeGreaterThanOrEqual(9);
    expect(SWING_LEVEL_ANCHORS.length).toBeLessThanOrEqual(14);
    for (const anchor of EXPECTED_ANCHORS) {
      expect(anchor.x).toBe(anchor.tx * TILE_SIZE + TILE_SIZE / 2);
      expect(anchor.y).toBe(anchor.ty * TILE_SIZE + TILE_SIZE / 2);
    }
    expect(grid.anchors).toHaveLength(9);
    expect(grid.anchors).toEqual(EXPECTED_ANCHORS);
    expect(grid.anchors.map(({ tx, ty }) => ({ tx, ty }))).toEqual(SWING_LEVEL_ANCHORS);
  });

  it('keeps anchor tiles row-major sorted and both anchor and solid', () => {
    const { grid } = createSwingLevel();
    for (let index = 1; index < grid.anchors.length; index += 1) {
      const prev = grid.anchors[index - 1]!;
      const current = grid.anchors[index]!;
      const inOrder = prev.ty < current.ty || (prev.ty === current.ty && prev.tx < current.tx);
      expect(inOrder, `anchor ${index} row-major order`).toBe(true);
    }
    for (const anchor of grid.anchors) {
      const label = `anchor (${anchor.tx},${anchor.ty})`;
      expect(grid.tileAt(anchor.tx, anchor.ty), label).toBe(TileKind.Anchor);
      expect(grid.isAnchor(anchor.tx, anchor.ty), label).toBe(true);
      expect(grid.isSolid(anchor.tx, anchor.ty), label).toBe(true);
    }
  });
});

describe('spawn and checkpoints', () => {
  it('spawns at the start checkpoint position', () => {
    const level = createSwingLevel();
    expect(level.checkpoints).toHaveLength(4);
    expect(level.spawn).toEqual({ x: level.checkpoints[0]!.x, y: level.checkpoints[0]!.y });
    expect(level.spawn).toEqual({ x: 56, y: 405 });
  });

  it('places start, cp1, cp2 and cp3 in left-to-right progression order', () => {
    const level = createSwingLevel();
    expect(level.checkpoints).toEqual([
      { id: 'start', x: 56, y: 405 },
      { id: 'cp1', x: 376, y: 373 },
      { id: 'cp2', x: 968, y: 373 },
      { id: 'cp3', x: 1176, y: 181 },
    ]);
    for (let index = 1; index < level.checkpoints.length; index += 1) {
      expect(level.checkpoints[index]!.x, `checkpoint ${index} x order`).toBeGreaterThan(
        level.checkpoints[index - 1]!.x,
      );
    }
  });

  it('places every checkpoint on solid ground with empty space for the player body', () => {
    const level = createSwingLevel();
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

      // x resolves to the intended column, and the full body width stays inside it.
      expect(Math.floor(checkpoint.x / TILE_SIZE), `${spec.id} column`).toBe(spec.col);
      const bodyCols = tileColumnsForSpan(checkpoint.x, PLAYER_HALF_W);
      expect(bodyCols, `${spec.id} body columns`).toEqual([spec.col]);

      // The player's feet rest exactly on the top edge of groundRow.
      const topY = checkpoint.y - PLAYER_HALF_H;
      const bottomY = checkpoint.y + PLAYER_HALF_H;
      expect(bottomY, `${spec.id} feet line`).toBe(spec.groundRow * TILE_SIZE);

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

      // At least two tiles of solid floor extend below the ground line.
      for (const depth of [1, 2]) {
        expect(
          level.grid.isSolid(spec.col, spec.groundRow + depth),
          `${spec.id} floor depth ${depth}`,
        ).toBe(true);
      }
    }
  });
});

describe('goal', () => {
  it('places the goal tile at (84, 5) with center (1352, 88)', () => {
    const level = createSwingLevel();
    expect(level.goalTile).toEqual({ tx: 84, ty: 5, x: 1352, y: 88 });
    expect(level.goalTile.x).toBe(level.goalTile.tx * TILE_SIZE + TILE_SIZE / 2);
    expect(level.goalTile.y).toBe(level.goalTile.ty * TILE_SIZE + TILE_SIZE / 2);
  });

  it('is a single non-solid Goal tile one row above the high platform ground', () => {
    const level = createSwingLevel();
    const { tx, ty } = level.goalTile;
    expect(level.grid.tileAt(tx, ty)).toBe(TileKind.Goal);
    expect(level.grid.isSolid(tx, ty)).toBe(false);
    expect(level.grid.tileAt(tx, ty + 1)).toBe(TileKind.Solid);
    expect(level.grid.isSolid(tx, ty + 1)).toBe(true);

    let goalCount = 0;
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if (level.grid.tileAt(x, y) === TileKind.Goal) {
          goalCount += 1;
          expect({ x, y }).toEqual({ x: 84, y: 5 });
        }
      }
    }
    expect(goalCount).toBe(1);
  });

  it('is overlapped by a player standing on the high goal platform', () => {
    const level = createSwingLevel();
    const { tx, ty } = level.goalTile;
    const groundRow = ty + 1;
    expect(groundRow).toBe(6);
    const groundTopY = groundRow * TILE_SIZE;
    const standY = groundTopY - PLAYER_HALF_H;

    // The whole goal platform strip (cols 82..86, rows 6..9) is solid ground/ledge; the
    // row above it is open air except for the single non-solid goal tile at (84,5).
    for (let cx = 82; cx <= 86; cx += 1) {
      expect(level.grid.isSolid(cx, groundRow), `goal platform top (${cx},${groundRow})`).toBe(
        true,
      );
      expect(level.grid.tileAt(cx, ty), `goal row (${cx},${ty})`).toBe(
        cx === tx ? TileKind.Goal : TileKind.Empty,
      );
      expect(level.grid.tileAt(cx, groundRow - 2), `goal approach (${cx},${groundRow - 2})`).toBe(
        TileKind.Empty,
      );
    }

    // Standing centered on the goal column puts the 10x22 body over the goal tile.
    const standX = tx * TILE_SIZE + TILE_SIZE / 2;
    expect(Math.abs(standX - level.goalTile.x)).toBeLessThanOrEqual(PLAYER_HALF_W);
    const bodyLeft = standX - PLAYER_HALF_W;
    const bodyRight = standX + PLAYER_HALF_W;
    const bodyTop = standY - PLAYER_HALF_H;
    const bodyBottom = standY + PLAYER_HALF_H;
    expect(bodyBottom).toBe(groundTopY);
    expect(bodyRight).toBeGreaterThan(tx * TILE_SIZE);
    expect(bodyLeft).toBeLessThan((tx + 1) * TILE_SIZE);
    expect(bodyTop).toBeLessThan((ty + 1) * TILE_SIZE);
    expect(bodyBottom).toBeGreaterThan(ty * TILE_SIZE);
    // The player's body cells at the goal column are clear of solids.
    for (const { tx: cx, ty: cy } of bodyTiles(standX, standY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(level.grid.isSolid(cx, cy), `goal stand solid (${cx},${cy})`).toBe(false);
    }
  });
});

describe('hazards', () => {
  const expectedHazardCols = HAZARD_CLUSTERS.flatMap(([from, to]) => rangeInclusive(from, to));

  it('lists four separate hazard clusters on the bottom row (29 tiles total)', () => {
    expect(HAZARD_CLUSTERS).toHaveLength(4);
    expect(HAZARD_CLUSTERS[0]).toEqual([11, 20]);
    expect(HAZARD_CLUSTERS[1]).toEqual([38, 49]);
    expect(HAZARD_CLUSTERS[2]).toEqual([66, 70]);
    expect(HAZARD_CLUSTERS[3]).toEqual([80, 81]);
    expect(expectedHazardCols).toHaveLength(29);
    expect(new Set(expectedHazardCols).size).toBe(29);
    // Clusters are separated by solid ground columns.
    for (let index = 1; index < HAZARD_CLUSTERS.length; index += 1) {
      expect(HAZARD_CLUSTERS[index]![0]).toBeGreaterThan(HAZARD_CLUSTERS[index - 1]![1] + 1);
    }
  });

  it('puts every hazard tile on row 31 in the listed clusters and nowhere else', () => {
    const { grid } = createSwingLevel();
    const hazards: { tx: number; ty: number }[] = [];
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const kind = grid.tileAt(tx, ty);
        if (kind === TileKind.Hazard) {
          hazards.push({ tx, ty });
          expect(ty, `hazard (${tx},${ty}) row`).toBe(31);
          expect(grid.isHazard(tx, ty), `isHazard (${tx},${ty})`).toBe(true);
          expect(grid.isSolid(tx, ty), `isSolid (${tx},${ty})`).toBe(false);
        }
        if (SWING_LEVEL_ROWS[ty][tx] === '^') {
          expect(ty, `'^' char at (${tx},${ty}) row`).toBe(31);
        }
      }
    }
    expect(hazards.map(({ tx }) => tx)).toEqual(expectedHazardCols);
    for (const [from, to] of HAZARD_CLUSTERS) {
      for (let tx = from; tx <= to; tx += 1) {
        expect(grid.tileAt(tx, 31), `hazard (${tx},31)`).toBe(TileKind.Hazard);
        // Open air above each hazard cluster: the pit is a real fall hazard.
        for (let ty = 24; ty <= 30; ty += 1) {
          const txCol = tx;
          // Tower D / terraces only border pits; inside a pit no solids exist above row 31.
          if (tx >= 38 && tx <= 49) {
            expect(grid.tileAt(txCol, ty), `gap B air (${txCol},${ty})`).toBe(TileKind.Empty);
          }
          if (tx >= 11 && tx <= 20) {
            expect(grid.isSolid(txCol, ty), `gap A air (${txCol},${ty})`).toBe(false);
          }
          if (tx >= 66 && tx <= 70) {
            expect(grid.isSolid(txCol, ty), `pit D air (${txCol},${ty})`).toBe(false);
          }
          if (tx >= 80 && tx <= 81) {
            expect(grid.isSolid(txCol, ty), `last gap air (${txCol},${ty})`).toBe(false);
          }
        }
      }
    }
  });

  it('never places a hazard tile in the column of a checkpoint or the goal', () => {
    const { grid } = createSwingLevel();
    const protectedCols = [
      ...CHECKPOINT_SPECS.map((spec) => spec.col),
      84, // goal tile column
    ];
    for (const col of protectedCols) {
      for (let ty = 0; ty < ROWS; ty += 1) {
        expect(grid.isHazard(col, ty), `protected col ${col} row ${ty}`).toBe(false);
      }
    }
    // The supporting ground rows below checkpoints and goal are solid, not hazardous.
    for (const spec of CHECKPOINT_SPECS) {
      expect(grid.tileAt(spec.col, spec.groundRow)).toBe(TileKind.Solid);
    }
    expect(grid.tileAt(84, 6)).toBe(TileKind.Solid);
  });

  it('keeps the goal-platform pit (cols 82..86) open below the platform so falls respawn', () => {
    const { grid } = createSwingLevel();
    for (let tx = 82; tx <= 86; tx += 1) {
      for (let ty = 10; ty <= 31; ty += 1) {
        expect(grid.isSolid(tx, ty), `void (${tx},${ty})`).toBe(false);
      }
    }
  });
});

describe('enemies', () => {
  it('defines exactly the five documented spawns in order with mixed types', () => {
    expect(SWING_LEVEL_ENEMIES).toHaveLength(5);
    expect(SWING_LEVEL_ENEMIES).toEqual(EXPECTED_ENEMIES);
    const level = createSwingLevel();
    expect(level.enemies).toHaveLength(5);
    expect(level.enemies).toEqual(EXPECTED_ENEMIES);

    const typeCounts: Record<EnemySpawn['type'], number> = { crawler: 0, turret: 0, moth: 0, drone: 0 };
    for (const spawn of SWING_LEVEL_ENEMIES) typeCounts[spawn.type] += 1;
    expect(typeCounts.crawler).toBeGreaterThanOrEqual(2);
    expect(typeCounts.turret).toBeGreaterThanOrEqual(1);
    expect(typeCounts.moth).toBeGreaterThanOrEqual(2);
    expect(typeCounts).toEqual({ crawler: 2, turret: 1, moth: 2, drone: 0 });
  });

  it('keeps every enemy body inside empty tiles and in bounds', () => {
    const level = createSwingLevel();
    for (const spawn of level.enemies ?? []) {
      const { halfW, halfH } = ENEMY_HALF_EXTENTS[spawn.type];
      const label = `${spawn.type} (${spawn.x},${spawn.y})`;
      const tiles = bodyTiles(spawn.x, spawn.y, halfW, halfH);
      expect(tiles.length, `${label} body tile count`).toBeGreaterThan(0);
      for (const { tx, ty } of tiles) {
        expect(level.grid.inBounds(tx, ty), `${label} tile (${tx},${ty}) in bounds`).toBe(true);
        expect(level.grid.tileAt(tx, ty), `${label} body tile (${tx},${ty})`).toBe(TileKind.Empty);
        expect(level.grid.isSolid(tx, ty), `${label} body solid (${tx},${ty})`).toBe(false);
      }
    }
  });

  it('keeps every enemy at least 110px away from every checkpoint', () => {
    const level = createSwingLevel();
    for (const spawn of level.enemies ?? []) {
      for (const checkpoint of level.checkpoints) {
        const distance = Math.hypot(spawn.x - checkpoint.x, spawn.y - checkpoint.y);
        expect(
          distance,
          `${spawn.type} (${spawn.x},${spawn.y}) vs ${checkpoint.id}`,
        ).toBeGreaterThanOrEqual(110);
      }
    }
  });

  it('keeps ground enemies from aggroing a player standing at any checkpoint', () => {
    const level = createSwingLevel();
    for (const spawn of level.enemies ?? []) {
      const { halfW } = ENEMY_HALF_EXTENTS[spawn.type];
      for (const checkpoint of level.checkpoints) {
        if (spawn.type === 'crawler') {
          // Crawler aggro box: |dx| <= 112 and |dy| <= 34. Patrol bounds must stay outside it too.
          const minX = spawn.patrolMinX as number;
          const maxX = spawn.patrolMaxX as number;
          const nearestX = Math.min(Math.max(checkpoint.x, minX), maxX);
          const dx = Math.abs(nearestX - checkpoint.x);
          const dy = Math.abs(spawn.y - checkpoint.y);
          const safe = dx > 112 || dy > 34;
          expect(safe, `${spawn.type} vs ${checkpoint.id}`).toBe(true);
          expect(halfW).toBe(7);
        } else if (spawn.type === 'turret') {
          // Turret range: |dx| <= 210 and |dy| <= 80 (center to center).
          const dx = Math.abs(checkpoint.x - spawn.x);
          const dy = Math.abs(checkpoint.y - spawn.y);
          const inRange = dx <= 210 && dy <= 80;
          expect(inRange, `${spawn.type} range to ${checkpoint.id}`).toBe(false);
          const { halfH } = ENEMY_HALF_EXTENTS.turret;
          expect(halfH).toBe(10);
        } else {
          // Moth aggro triggers only when the player comes within 125px of the hovering enemy.
          const distance = Math.hypot(spawn.x - checkpoint.x, spawn.y - checkpoint.y);
          expect(distance, `${spawn.type} vs ${checkpoint.id}`).toBeGreaterThan(125);
        }
      }
    }
  });

  it('places every crawler with feet on solid floor and patrol bounds over continuous ground', () => {
    const level = createSwingLevel();
    const crawlers = (level.enemies ?? []).filter((spawn) => spawn.type === 'crawler');
    expect(crawlers).toHaveLength(2);
    for (const spawn of crawlers) {
      const { halfW, halfH } = ENEMY_HALF_EXTENTS.crawler;
      expect(halfW).toBe(7);
      expect(halfH).toBe(7);
      const label = `crawler (${spawn.x},${spawn.y})`;

      const feetY = spawn.y + halfH;
      expect(feetY % TILE_SIZE, `${label} feet on tile top`).toBe(0);
      const groundRow = feetY / TILE_SIZE;
      expect(groundRow, `${label} ground row`).toBe(24);
      expect(spawn.y, `${label} y matches ground row`).toBe(groundRow * TILE_SIZE - halfH);

      for (const tx of tileColumnsForSpan(spawn.x, halfW)) {
        expect(level.grid.tileAt(tx, groundRow), `${label} floor (${tx},${groundRow})`).toBe(
          TileKind.Solid,
        );
        expect(level.grid.isSolid(tx, groundRow), `${label} floor solid (${tx},${groundRow})`).toBe(
          true,
        );
      }

      expect(spawn.patrolMinX, `${label} patrolMinX`).toBeTypeOf('number');
      expect(spawn.patrolMaxX, `${label} patrolMaxX`).toBeTypeOf('number');
      const minX = spawn.patrolMinX as number;
      const maxX = spawn.patrolMaxX as number;
      expect(minX, `${label} patrol min <= x`).toBeLessThanOrEqual(spawn.x);
      expect(maxX, `${label} patrol max >= x`).toBeGreaterThanOrEqual(spawn.x);
      expect(minX - halfW, `${label} patrol min inside level`).toBeGreaterThanOrEqual(0);
      expect(maxX + halfW, `${label} patrol max inside level`).toBeLessThanOrEqual(level.widthPx);

      // Continuous solid floor across the entire patrol span and under both bounds.
      const firstCol = Math.floor((minX - halfW) / TILE_SIZE);
      const lastCol = Math.floor((maxX + halfW - 1e-6) / TILE_SIZE);
      for (let tx = firstCol; tx <= lastCol; tx += 1) {
        expect(
          level.grid.isSolid(tx, groundRow),
          `${label} patrol floor (${tx},${groundRow})`,
        ).toBe(true);
      }
      for (const boundX of [minX, maxX]) {
        for (const tx of tileColumnsForSpan(boundX, halfW)) {
          expect(
            level.grid.isSolid(tx, groundRow),
            `${label} patrol bound (${boundX}) floor (${tx},${groundRow})`,
          ).toBe(true);
        }
      }
    }
  });

  it('places the turret on the raised ledge of terrace B with empty body tiles', () => {
    const level = createSwingLevel();
    const turrets = (level.enemies ?? []).filter((spawn) => spawn.type === 'turret');
    expect(turrets).toEqual([{ type: 'turret', x: 600, y: 342 }]);
    const spawn = turrets[0]!;
    const { halfW, halfH } = ENEMY_HALF_EXTENTS.turret;
    expect(halfW).toBe(8);
    expect(halfH).toBe(10);
    const label = `turret (${spawn.x},${spawn.y})`;

    // Ledge cols 35..37, rows 22..23: top row 22 (y=352), so feet y = 352 -> center y=342.
    const feetY = spawn.y + halfH;
    expect(feetY).toBe(352);
    expect(feetY / TILE_SIZE).toBe(22);
    expect(spawn.y).toBe(22 * TILE_SIZE - halfH);

    for (let tx = 35; tx <= 37; tx += 1) {
      for (const ty of [22, 23]) {
        expect(level.grid.isSolid(tx, ty), `${label} ledge (${tx},${ty})`).toBe(true);
      }
      // Headroom above the ledge top stays open.
      expect(level.grid.tileAt(tx, 21), `${label} headroom (${tx},21)`).toBe(TileKind.Empty);
    }
    for (const tx of tileColumnsForSpan(spawn.x, halfW)) {
      expect(level.grid.isSolid(tx, 22), `${label} floor under body (${tx},22)`).toBe(true);
      for (const ty of [20, 21]) {
        expect(level.grid.tileAt(tx, ty), `${label} body clearance (${tx},${ty})`).toBe(
          TileKind.Empty,
        );
      }
    }
    // The turret ledge is raised two tiles above terrace B's ground row 24.
    expect((24 - 22) * TILE_SIZE).toBe(32);
    // Terrace B ground continues under/left of the ledge.
    for (let tx = 21; tx <= 37; tx += 1) {
      expect(level.grid.isSolid(tx, 24), `terrace B floor (${tx},24)`).toBe(true);
    }
  });

  it('places every moth with an empty, in-bounds home tile matching its spawn', () => {
    const level = createSwingLevel();
    const moths = (level.enemies ?? []).filter((spawn) => spawn.type === 'moth');
    expect(moths).toHaveLength(2);
    for (const spawn of moths) {
      const { halfW, halfH } = ENEMY_HALF_EXTENTS.moth;
      expect(halfW).toBe(7);
      expect(halfH).toBe(6);
      const label = `moth (${spawn.x},${spawn.y})`;
      expect(spawn.homeX, `${label} homeX`).toBeTypeOf('number');
      expect(spawn.homeY, `${label} homeY`).toBeTypeOf('number');
      const homeX = spawn.homeX as number;
      const homeY = spawn.homeY as number;
      expect(homeX, `${label} home = spawn x`).toBe(spawn.x);
      expect(homeY, `${label} home = spawn y`).toBe(spawn.y);

      // Home plus the full hover envelope (+/-8px x, +/-6px y) and body stay in bounds and empty.
      expect(homeX - 8 - halfW, `${label} hover left in bounds`).toBeGreaterThanOrEqual(0);
      expect(homeX + 8 + halfW, `${label} hover right in bounds`).toBeLessThanOrEqual(
        level.widthPx,
      );
      expect(homeY - 6 - halfH, `${label} hover top in bounds`).toBeGreaterThanOrEqual(0);
      expect(homeY + 6 + halfH, `${label} hover bottom in bounds`).toBeLessThanOrEqual(
        level.heightPx,
      );
      const minTx = Math.floor((homeX - 8 - halfW) / TILE_SIZE);
      const maxTx = Math.floor((homeX + 8 + halfW - 1e-6) / TILE_SIZE);
      const minTy = Math.floor((homeY - 6 - halfH) / TILE_SIZE);
      const maxTy = Math.floor((homeY + 6 + halfH - 1e-6) / TILE_SIZE);
      for (let ty = minTy; ty <= maxTy; ty += 1) {
        for (let tx = minTx; tx <= maxTx; tx += 1) {
          expect(level.grid.tileAt(tx, ty), `${label} hover envelope (${tx},${ty})`).toBe(
            TileKind.Empty,
          );
        }
      }

      // Moths hover away from the spawn terrace, over gaps/arenas.
      expect(Math.hypot(homeX - level.spawn.x, homeY - level.spawn.y)).toBeGreaterThan(200);
    }
  });
});

describe('critical path reachability', () => {
  const level = createSwingLevel();
  const { grid } = level;
  const anchorByTile = (tx: number, ty: number) => {
    const anchor = grid.anchors.find((candidate) => candidate.tx === tx && candidate.ty === ty);
    if (!anchor) throw new Error(`missing anchor (${tx},${ty})`);
    return anchor;
  };

  it('requires the free slab surface over gap A: too wide for a jump + air dash and no anchor in range', () => {
    // Gap A spans cols 11..20 (x 176..336); start terrace row 26 is 2 tiles below B's row 24.
    const startGroundRightEdge = 11 * TILE_SIZE;
    const landingLeftEdge = 21 * TILE_SIZE;
    expect(startGroundRightEdge).toBe(176);
    expect(landingLeftEdge).toBe(336);
    const launchX = startGroundRightEdge - PLAYER_HALF_W; // 171: rightmost standing center
    const landingX = landingLeftEdge + PLAYER_HALF_W; // 341: leftmost center landing on B
    expect(launchX).toBe(171);
    expect(landingX).toBe(341);
    const requiredTravel = landingX - launchX;
    expect(requiredTravel).toBe(170);

    // Generous upper bound for ground dash -> jump (retains 150px/s) -> single air dash to
    // land 2 tiles higher: ground dash + air time outside the air dash + air dash.
    const apexHeight = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY);
    const rise = 2 * TILE_SIZE;
    expect(apexHeight).toBeGreaterThan(rise);
    const riseTime = JUMP_SPEED / GRAVITY;
    const fallTime = Math.sqrt((2 * (apexHeight - rise)) / GRAVITY);
    const dashDistance = DASH_SPEED * DASH_DURATION;
    const maxJumpDashTravel = dashDistance + DASH_END_SPEED * (riseTime + fallTime) + dashDistance;
    expect(maxJumpDashTravel).toBeLessThan(150);
    expect(maxJumpDashTravel).toBeLessThan(requiredTravel - 20);

    // No anchor is within anchor range of the launch point or its jump apex.
    const stand = { x: launchX, y: 26 * TILE_SIZE - PLAYER_HALF_H };
    const apex = jumpApex(stand);
    expect(stand.y).toBe(405);
    expect(apex).toEqual({ x: 205, y: 364 });
    for (const anchor of grid.anchors) {
      expect(Math.hypot(anchor.x - apex.x, anchor.y - apex.y)).toBeGreaterThan(HOOK_ANCHOR_RANGE);
    }
    // Gap A contains no anchor tiles at all (cols 11..20).
    for (const anchor of grid.anchors) {
      expect(anchor.tx).toBeGreaterThan(20);
    }
  });

  it('lets the player jump and hook the broken slab underside over gap A as a surface target', () => {
    const stand = { x: 11 * TILE_SIZE - PLAYER_HALF_W, y: 26 * TILE_SIZE - PLAYER_HALF_H };
    const apex = jumpApex(stand);

    // Aiming up-right from the jump apex at slab tile (17,17) resolves to a surface hook.
    const target = queryGrapple(grid, apex, { x: 280, y: 280 });
    expect(target).not.toBeNull();
    if (!target) return;
    expect(target.kind).toBe('surface');
    expect(target.tx).toBe(17);
    expect(target.ty).toBe(17);
    expect(target.ny).toBe(1); // hit the underside, normal points down toward the player
    expect(target.y).toBe(17 * TILE_SIZE + TILE_SIZE + HOOK_SURFACE_OFFSET);
    expect(target.distance).toBeLessThanOrEqual(HOOK_SURFACE_RANGE);
    expect(target.distance).toBeLessThan(150);

    // The slab is a free solid surface: solid row 17 tile with open air above and below.
    for (let tx = 14; tx <= 20; tx += 1) {
      expect(grid.tileAt(tx, 17), `slab (${tx},17)`).toBe(TileKind.Solid);
      expect(grid.isAnchor(tx, 17), `slab not anchor (${tx},17)`).toBe(false);
      expect(grid.tileAt(tx, 16), `air above slab (${tx},16)`).toBe(TileKind.Empty);
      expect(grid.tileAt(tx, 18), `air below slab (${tx},18)`).toBe(TileKind.Empty);
    }
    expect(grid.isAnchor(target.tx, target.ty)).toBe(false);

    // Even without jumping, the slab underside is inside surface range from the standing edge.
    const standingTarget = queryGrapple(grid, stand, { x: 248, y: 280 });
    expect(standingTarget).not.toBeNull();
    if (standingTarget) {
      expect(standingTarget.kind).toBe('surface');
      expect(standingTarget.distance).toBeLessThanOrEqual(HOOK_SURFACE_RANGE);
    }

    // Hanging at minimum rope from the attach point stays clear above terrace B's floor.
    const hangY = target.y + ROPE_MIN_LENGTH - HOOK_SURFACE_OFFSET + 0; // attach y + min rope
    expect(target.y + ROPE_MIN_LENGTH).toBeGreaterThan(17 * TILE_SIZE + TILE_SIZE); // below slab
    expect(17 * TILE_SIZE + TILE_SIZE - 0).toBe(288);
    expect(hangY).toBeGreaterThan(288);
    // Terrace B top row 24 is solid where the slab swing releases toward it (cols 21..24).
    for (let tx = 21; tx <= 24; tx += 1) {
      expect(grid.isSolid(tx, 24), `B landing floor (${tx},24)`).toBe(true);
    }
  });

  it('jumps onto the raised turret ledge on terrace B (2-tile step-up within jump apex)', () => {
    // Terrace B ground row 24 -> ledge top row 22: 32px rise, jump apex rises ~41px.
    const groundStandY = 24 * TILE_SIZE - PLAYER_HALF_H;
    const ledgeStandY = 22 * TILE_SIZE - PLAYER_HALF_H;
    expect(groundStandY).toBe(373);
    expect(ledgeStandY).toBe(341);
    const rise = groundStandY - ledgeStandY;
    expect(rise).toBe(32);
    const apexRise = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY);
    expect(apexRise).toBeGreaterThan(rise + 8);
    // Ledge cols 35..37 and ground approach cols 31..34 are open and solid respectively.
    for (let tx = 31; tx <= 34; tx += 1) {
      expect(grid.isSolid(tx, 24), `B approach floor (${tx},24)`).toBe(true);
      expect(grid.tileAt(tx, 23), `B approach air (${tx},23)`).toBe(TileKind.Empty);
    }
    expect(grid.isSolid(35, 22)).toBe(true);
    expect(grid.tileAt(35, 21)).toBe(TileKind.Empty);
    // The ledge right edge touches the gap B takeoff column.
    expect(grid.tileAt(38, 22)).toBe(TileKind.Empty);
    expect(grid.tileAt(38, 23)).toBe(TileKind.Empty);
  });

  it('hooks gap B anchor A1 from terrace B ledge edge (standing or jump apex)', () => {
    const a1 = anchorByTile(39, 15);
    expect(a1).toMatchObject({ x: 632, y: 248 });
    const stand = { x: 37 * TILE_SIZE + TILE_SIZE - PLAYER_HALF_W, y: 22 * TILE_SIZE - PLAYER_HALF_H };
    expect(stand).toEqual({ x: 603, y: 341 });
    const apex = jumpApex(stand);

    for (const [label, origin] of [
      ['standing', stand],
      ['jump apex', apex],
    ] as const) {
      const target = queryGrapple(grid, origin, a1);
      expect(target, `${label} -> A1`).not.toBeNull();
      if (!target) continue;
      expect(target.kind, `${label} kind`).toBe('anchor');
      expect({ tx: target.tx, ty: target.ty }).toEqual({ tx: 39, ty: 15 });
      expect(target.distance).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);
      expect(target.distance).toBeLessThanOrEqual(210);
    }
    expect(Math.hypot(a1.x - apex.x, a1.y - apex.y)).toBeLessThan(100);
  });

  it('chains the four gap B anchors A1 -> A2 -> A3 -> A4 with every step within range', () => {
    const chain = [anchorByTile(39, 15), anchorByTile(42, 12), anchorByTile(45, 10), anchorByTile(48, 13)];
    for (let index = 0; index < chain.length - 1; index += 1) {
      const from = chain[index]!;
      const to = chain[index + 1]!;
      const centerDistance = Math.hypot(to.x - from.x, to.y - from.y);
      expect(centerDistance, `anchor ${index} -> ${index + 1} distance`).toBeLessThanOrEqual(200);
      expect(centerDistance).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);

      // Release from the lower-right of the min-rope circle around `from` and re-hook `to`.
      const releasePoint = hangSidePoint(from, CHAIN_RELEASE_DEG);
      const target = queryGrapple(grid, releasePoint, to);
      expect(target, `chain ${index} grapple`).not.toBeNull();
      if (!target) continue;
      expect(target.kind).toBe('anchor');
      expect({ tx: target.tx, ty: target.ty }).toEqual({ tx: to.tx, ty: to.ty });
      expect(target.distance).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);
      expect(target.distance).toBeLessThanOrEqual(150);

      // Open air between consecutive anchors (no solid tile blocking the transfer).
      expect(grid.tileAt(to.tx, to.ty)).toBe(TileKind.Anchor);
    }
    // A4 hangs over terrace C's landing zone: anchor center x=776, C floor starts col 50 (x=800).
    const a4 = chain[3]!;
    expect(a4.x).toBe(776);
    expect(a4.y).toBe(216);
    expect(50 * TILE_SIZE).toBe(800);
    for (let tx = 50; tx <= 65; tx += 1) {
      expect(grid.isSolid(tx, 24), `C landing floor (${tx},24)`).toBe(true);
      expect(grid.tileAt(tx, 23), `C landing air (${tx},23)`).toBe(TileKind.Empty);
    }
    // Falling from the A4 hang point (y = 216 + 30 = 246) to C's stand height (373) stays in bounds.
    const hangY = a4.y + ROPE_MIN_LENGTH;
    expect(hangY).toBe(246);
    expect(24 * TILE_SIZE - PLAYER_HALF_H).toBe(373);
    expect(hangY).toBeLessThan(373);
  });

  it('hooks tower D anchor D1 from terrace C right edge (standing or jump apex)', () => {
    const d1 = anchorByTile(67, 17);
    expect(d1).toMatchObject({ x: 1080, y: 280 });
    const stand = { x: 66 * TILE_SIZE - PLAYER_HALF_W, y: 24 * TILE_SIZE - PLAYER_HALF_H };
    expect(stand).toEqual({ x: 1051, y: 373 });
    const apex = jumpApex(stand);

    for (const [label, origin] of [
      ['standing', stand],
      ['jump apex', apex],
    ] as const) {
      const target = queryGrapple(grid, origin, d1);
      expect(target, `${label} -> D1`).not.toBeNull();
      if (!target) continue;
      expect(target.kind, `${label} kind`).toBe('anchor');
      expect({ tx: target.tx, ty: target.ty }).toEqual({ tx: 67, ty: 17 });
      expect(target.distance).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);
      expect(target.distance).toBeLessThanOrEqual(210);
    }
    // Terrace C ground reaches the takeoff edge at col 65 (x 1040..1056); pit D begins at col 66.
    expect(grid.isSolid(65, 24)).toBe(true);
    expect(grid.isSolid(66, 24)).toBe(false);
    expect(grid.isHazard(66, 31)).toBe(true);
  });

  it('climbs the 12-tile tower D shaft by chaining D1 -> D2 -> D3 and dropping onto the tower', () => {
    const d1 = anchorByTile(67, 17);
    const d2 = anchorByTile(69, 12);
    const d3 = anchorByTile(71, 7);
    const chain = [d1, d2, d3];
    for (let index = 0; index < chain.length - 1; index += 1) {
      const from = chain[index]!;
      const to = chain[index + 1]!;
      const centerDistance = Math.hypot(to.x - from.x, to.y - from.y);
      expect(centerDistance, `D chain ${index} distance`).toBeLessThanOrEqual(200);

      // Release from the lower-right of the min-rope circle (clear of tower D's left wall).
      const releasePoint = hangSidePoint(from, CHAIN_RELEASE_DEG);
      expect(releasePoint.x + PLAYER_HALF_W, `D chain ${index} clear of tower`).toBeLessThanOrEqual(
        71 * TILE_SIZE,
      );
      const target = queryGrapple(grid, releasePoint, to);
      expect(target, `D chain ${index} grapple`).not.toBeNull();
      if (!target) continue;
      expect(target.kind).toBe('anchor');
      expect({ tx: target.tx, ty: target.ty }).toEqual({ tx: to.tx, ty: to.ty });
      expect(target.distance).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);
      expect(target.distance).toBeLessThanOrEqual(150);
    }

    // Vertical climb from terrace C top (row 24) to tower D top (row 12) is 12 tiles (> 8).
    const climbTiles = 24 - 12;
    expect(climbTiles).toBe(12);
    expect(climbTiles).toBeGreaterThan(8);
    expect(climbTiles * TILE_SIZE).toBe(192);

    // Tower D is a solid 9-column tower (cols 71..79, rows 12..31) with its top at row 12.
    for (let tx = 71; tx <= 79; tx += 1) {
      expect(grid.isSolid(tx, 12), `tower top (${tx},12)`).toBe(true);
      expect(grid.tileAt(tx, 11), `tower air (${tx},11)`).toBe(TileKind.Empty);
    }

    // Dropping from D3's min-rope hang point lands on the tower top inside column 71.
    expect(d3).toMatchObject({ x: 1144, y: 120 });
    const hangY = d3.y + ROPE_MIN_LENGTH;
    const feetY = hangY + PLAYER_HALF_H;
    const towerTopY = 12 * TILE_SIZE;
    expect(towerTopY).toBe(192);
    expect(feetY).toBe(161);
    expect(feetY).toBeLessThan(towerTopY);
    expect(towerTopY - feetY).toBe(31);
    // The landing column is col 71; the whole player width stays on tower columns 71..79.
    const bodyCols = tileColumnsForSpan(d3.x, PLAYER_HALF_W);
    expect(bodyCols).toEqual([71]);
    for (const tx of bodyCols) {
      expect(grid.isSolid(tx, 12), `tower landing floor (${tx},12)`).toBe(true);
      // Headroom between the tower top and D3's anchor tile is clear.
      expect(grid.tileAt(tx, 11), `landing headroom (${tx},11)`).toBe(TileKind.Empty);
      expect(grid.tileAt(tx, 10), `landing headroom (${tx},10)`).toBe(TileKind.Empty);
      expect(grid.tileAt(tx, 9), `landing headroom (${tx},9)`).toBe(TileKind.Empty);
      expect(grid.tileAt(tx, 8), `landing headroom (${tx},8)`).toBe(TileKind.Empty);
    }
    // cp3 sits on tower D's top; column 73 is clear and solid below.
    expect(grid.isSolid(73, 12)).toBe(true);
    expect(grid.tileAt(73, 11)).toBe(TileKind.Empty);
    expect(grid.tileAt(73, 10)).toBe(TileKind.Empty);
  });

  it('launches the final swing-up with F1 from checkpoint 3 on tower D', () => {
    const f1 = anchorByTile(78, 6);
    expect(f1).toMatchObject({ x: 1256, y: 104 });
    const cp3 = level.checkpoints.find((checkpoint) => checkpoint.id === 'cp3')!;
    const stand = { x: cp3.x, y: cp3.y };
    expect(stand).toEqual({ x: 1176, y: 181 });
    const apex = jumpApex(stand);

    for (const [label, origin] of [
      ['standing', stand],
      ['jump apex', apex],
    ] as const) {
      const target = queryGrapple(grid, origin, f1);
      expect(target, `${label} -> F1`).not.toBeNull();
      if (!target) continue;
      expect(target.kind, `${label} kind`).toBe('anchor');
      expect({ tx: target.tx, ty: target.ty }).toEqual({ tx: 78, ty: 6 });
      expect(target.distance).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);
      expect(target.distance).toBeLessThanOrEqual(210);
    }

    // Reeling to F1 keeps the player clear above the tower top while hanging under F1.
    const hangY = f1.y + ROPE_MIN_LENGTH;
    expect(hangY).toBe(134);
    expect(hangY + PLAYER_HALF_H).toBeLessThan(12 * TILE_SIZE);
  });

  it('transfers F1 -> F2 over the goal platform edge and drops onto the goal platform', () => {
    const f1 = anchorByTile(78, 6);
    const f2 = anchorByTile(83, 2);
    expect(f2).toMatchObject({ x: 1336, y: 40 });
    const centerDistance = Math.hypot(f2.x - f1.x, f2.y - f1.y);
    expect(centerDistance).toBeLessThanOrEqual(200);

    // From the lower-right of F1's min-rope circle, F2 is a clean anchor target over E's corner.
    const releasePoint = hangSidePoint(f1, CHAIN_RELEASE_DEG);
    const target = queryGrapple(grid, releasePoint, f2);
    expect(target).not.toBeNull();
    if (!target) return;
    expect(target.kind).toBe('anchor');
    expect({ tx: target.tx, ty: target.ty }).toEqual({ tx: 83, ty: 2 });
    expect(target.distance).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);
    expect(target.distance).toBeLessThanOrEqual(150);

    // The line from F1's hang point to F2 passes above the goal platform's top-left corner.
    const hang = { x: f1.x, y: f1.y + ROPE_MIN_LENGTH };
    const edgeX = 82 * TILE_SIZE;
    const edgeY = 6 * TILE_SIZE;
    expect(edgeX).toBe(1312);
    expect(edgeY).toBe(96);
    const t = (edgeX - hang.x) / (f2.x - hang.x);
    const lineYAtEdge = hang.y + (f2.y - hang.y) * t;
    expect(lineYAtEdge).toBeLessThan(edgeY);

    // Hanging at min rope under F2 leaves the player just above the goal platform top (y=96).
    const f2HangY = f2.y + ROPE_MIN_LENGTH;
    const feetY = f2HangY + PLAYER_HALF_H;
    expect(f2HangY).toBe(70);
    expect(feetY).toBe(81);
    expect(feetY).toBeLessThan(edgeY);

    // The hang position is inside the goal platform's columns (cols 82..86) and clear of solids
    // and of the goal tile itself (goal is col 84, row 5).
    const bodyCols = tileColumnsForSpan(f2.x, PLAYER_HALF_W);
    expect(bodyCols).toEqual([83]);
    for (const { tx, ty } of bodyTiles(f2.x, f2HangY, PLAYER_HALF_W, PLAYER_HALF_H)) {
      expect(grid.isSolid(tx, ty), `F2 hang solid (${tx},${ty})`).toBe(false);
      expect(grid.tileAt(tx, ty), `F2 hang goal overlap (${tx},${ty})`).not.toBe(TileKind.Goal);
    }
    for (let tx = 82; tx <= 86; tx += 1) {
      expect(grid.isSolid(tx, 6), `E top (${tx},6)`).toBe(true);
    }
    // After dropping 15px the player stands at y=85 on row 6 and reaches the goal at col 84.
    expect(edgeY - PLAYER_HALF_H).toBe(85);
    expect(level.goalTile.tx).toBe(84);
    expect(level.goalTile.tx - 83).toBe(1);
  });
});
