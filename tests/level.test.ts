import { describe, expect, it } from 'vitest';
import {
  HOOK_ANCHOR_RANGE,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  TILE_SIZE,
} from '../src/gameplay/constants';
import { TileGrid, TileKind } from '../src/gameplay/collision/TileGrid';
import {
  TEST_LEVEL_ROWS,
  createTestLevel,
  type LevelCheckpoint,
  type LevelData,
} from '../src/gameplay/level/testLevel';

const COLS = 64;
const ROWS = 30;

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
  { id: 'start', col: 3, groundRow: 24, x: 56, y: 373 },
  { id: 'cp1', col: 23, groundRow: 22, x: 376, y: 341 },
  { id: 'cp2', col: 48, groundRow: 21, x: 776, y: 325 },
];

function rangeInclusive(from: number, to: number): number[] {
  const values: number[] = [];
  for (let value = from; value <= to; value += 1) values.push(value);
  return values;
}

describe('test level layout', () => {
  it('has 30 ASCII rows of 64 characters each', () => {
    expect(TEST_LEVEL_ROWS).toHaveLength(ROWS);
    for (let index = 0; index < TEST_LEVEL_ROWS.length; index += 1) {
      expect(TEST_LEVEL_ROWS[index].length, `row ${index}`).toBe(COLS);
    }
  });

  it('builds a 64x30 grid measuring 1024x480 px', () => {
    const level: LevelData = createTestLevel();
    expect(level.id).toBe('m1-test-room');
    expect(level.name.length).toBeGreaterThan(0);
    expect(level.grid).toBeInstanceOf(TileGrid);
    expect(level.grid.cols).toBe(COLS);
    expect(level.grid.rows).toBe(ROWS);
    expect(level.grid.tileSize).toBe(TILE_SIZE);
    expect(level.widthPx).toBe(level.grid.widthPx);
    expect(level.heightPx).toBe(level.grid.heightPx);
    expect(level.widthPx).toBe(COLS * TILE_SIZE);
    expect(level.widthPx).toBe(1024);
    expect(level.heightPx).toBe(ROWS * TILE_SIZE);
    expect(level.heightPx).toBe(480);
  });

  it('returns independent level instances per call', () => {
    const first = createTestLevel();
    const second = createTestLevel();
    expect(first).not.toBe(second);
    expect(first.grid).not.toBe(second.grid);
    expect(first.spawn).not.toBe(second.spawn);
    expect(first.checkpoints).not.toBe(second.checkpoints);
    expect(first.goalTile).not.toBe(second.goalTile);
    expect(second.grid.tileAt(0, 24)).toBe(first.grid.tileAt(0, 24));
  });
});

describe('test level tiles', () => {
  const level = createTestLevel();
  const { grid } = level;

  it('maps every ASCII character to the matching TileKind', () => {
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const char = TEST_LEVEL_ROWS[ty][tx];
        const expected = CHAR_KIND[char];
        expect(expected, `unmapped char '${char}' at (${tx},${ty})`).toBeDefined();
        expect(grid.tileAt(tx, ty), `tile (${tx},${ty}) '${char}'`).toBe(expected);
      }
    }
  });

  it('parses representative coordinates for each tile kind', () => {
    expect(grid.tileAt(0, 0)).toBe(TileKind.Empty);
    expect(grid.tileAt(0, 24)).toBe(TileKind.Solid);
    expect(grid.tileAt(23, 22)).toBe(TileKind.Solid);
    expect(grid.tileAt(59, 7)).toBe(TileKind.Anchor);
    expect(grid.tileAt(11, 29)).toBe(TileKind.Hazard);
    expect(grid.tileAt(60, 12)).toBe(TileKind.Goal);
  });

  it('contains the expected tile counts derived from the ASCII rows', () => {
    const charCounts: Record<string, number> = {};
    for (const row of TEST_LEVEL_ROWS) {
      for (const char of row) {
        charCounts[char] = (charCounts[char] ?? 0) + 1;
      }
    }
    expect(charCounts['.']).toBe(1507);
    expect(charCounts['#']).toBe(376);
    expect(charCounts['A']).toBe(6);
    expect(charCounts['^']).toBe(30);
    expect(charCounts['G']).toBe(1);

    const kindCounts = new Map<TileKind, number>();
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const kind = grid.tileAt(tx, ty);
        kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
      }
    }
    expect(kindCounts.get(TileKind.Empty)).toBe(charCounts['.']);
    expect(kindCounts.get(TileKind.Solid)).toBe(charCounts['#']);
    expect(kindCounts.get(TileKind.Anchor)).toBe(charCounts['A']);
    expect(kindCounts.get(TileKind.Hazard)).toBe(charCounts['^']);
    expect(kindCounts.get(TileKind.Goal)).toBe(charCounts['G']);
    expect(kindCounts.get(TileKind.Empty)).toBe(1507);
    expect(kindCounts.get(TileKind.Solid)).toBe(376);
    expect(kindCounts.get(TileKind.Anchor)).toBe(6);
    expect(kindCounts.get(TileKind.Hazard)).toBe(30);
    expect(kindCounts.get(TileKind.Goal)).toBe(1);
    const total = Array.from(kindCounts.values()).reduce((sum, count) => sum + count, 0);
    expect(total).toBe(COLS * ROWS);
  });
});

describe('anchors', () => {
  it('lists exactly the six anchors in row-major order with pixel centers', () => {
    const { grid } = createTestLevel();
    const expected = [
      { tx: 59, ty: 7 },
      { tx: 36, ty: 10 },
      { tx: 51, ty: 12 },
      { tx: 42, ty: 13 },
      { tx: 12, ty: 14 },
      { tx: 31, ty: 14 },
    ].map(({ tx, ty }) => ({
      tx,
      ty,
      x: tx * TILE_SIZE + TILE_SIZE / 2,
      y: ty * TILE_SIZE + TILE_SIZE / 2,
    }));
    expect(grid.anchors).toHaveLength(6);
    expect(grid.anchors).toEqual(expected);
  });

  it('makes every anchor tile both an anchor and solid', () => {
    const { grid } = createTestLevel();
    for (const anchor of grid.anchors) {
      const label = `anchor (${anchor.tx},${anchor.ty})`;
      expect(grid.tileAt(anchor.tx, anchor.ty), label).toBe(TileKind.Anchor);
      expect(grid.isAnchor(anchor.tx, anchor.ty), label).toBe(true);
      expect(grid.isSolid(anchor.tx, anchor.ty), label).toBe(true);
    }

    // Both predicates agree with the tile kind everywhere on the map.
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const kind = grid.tileAt(tx, ty);
        expect(grid.isAnchor(tx, ty), `isAnchor (${tx},${ty})`).toBe(kind === TileKind.Anchor);
        expect(grid.isSolid(tx, ty), `isSolid (${tx},${ty})`).toBe(
          kind === TileKind.Solid || kind === TileKind.Anchor,
        );
      }
    }
  });
});

describe('spawn and checkpoints', () => {
  it('spawns at the start checkpoint position', () => {
    const level = createTestLevel();
    expect(level.checkpoints).toHaveLength(3);
    expect(level.spawn).toEqual({ x: level.checkpoints[0].x, y: level.checkpoints[0].y });
    expect(level.spawn).toEqual({ x: 56, y: 373 });
  });

  it('places start, cp1 and cp2 at the expected standing positions', () => {
    const level = createTestLevel();
    expect(level.checkpoints).toEqual([
      { id: 'start', x: 56, y: 373 },
      { id: 'cp1', x: 376, y: 341 },
      { id: 'cp2', x: 776, y: 325 },
    ]);
  });

  it('places every checkpoint on solid ground with empty space for the player body', () => {
    const level = createTestLevel();
    for (const spec of CHECKPOINT_SPECS) {
      const checkpoint: LevelCheckpoint | undefined = level.checkpoints.find(
        (candidate) => candidate.id === spec.id,
      );
      expect(checkpoint, spec.id).toBeDefined();
      if (!checkpoint) continue;

      expect(checkpoint.id).toBe(spec.id);
      expect(checkpoint.x).toBe(spec.x);
      expect(checkpoint.y).toBe(spec.y);
      expect(checkpoint.y).toBe(spec.groundRow * TILE_SIZE - PLAYER_HALF_H);

      // x resolves to the intended column, and the full body width stays inside it.
      expect(Math.floor(checkpoint.x / TILE_SIZE), `${spec.id} column`).toBe(spec.col);
      expect(
        Math.floor((checkpoint.x - PLAYER_HALF_W) / TILE_SIZE),
        `${spec.id} left body edge`,
      ).toBe(spec.col);
      expect(
        Math.floor((checkpoint.x + PLAYER_HALF_W) / TILE_SIZE),
        `${spec.id} right body edge`,
      ).toBe(spec.col);

      // The player's feet rest exactly on the top edge of groundRow.
      const topY = checkpoint.y - PLAYER_HALF_H;
      const bottomY = checkpoint.y + PLAYER_HALF_H;
      expect(bottomY, `${spec.id} feet line`).toBe(spec.groundRow * TILE_SIZE);

      // The 22px-tall body occupies exactly two tile rows above the ground line.
      const topRow = Math.floor(topY / TILE_SIZE);
      const bottomRow = Math.floor((bottomY - 1) / TILE_SIZE);
      expect(topRow, `${spec.id} top row`).toBe(spec.groundRow - 2);
      expect(bottomRow, `${spec.id} bottom row`).toBe(spec.groundRow - 1);

      // Tile at the player's feet center is empty.
      expect(
        level.grid.tileAt(spec.col, bottomRow),
        `${spec.id} feet center tile`,
      ).toBe(TileKind.Empty);

      for (const row of [topRow, bottomRow]) {
        for (const offsetX of [-PLAYER_HALF_W, 0, PLAYER_HALF_W]) {
          const tx = Math.floor((checkpoint.x + offsetX) / TILE_SIZE);
          expect(
            level.grid.tileAt(tx, row),
            `${spec.id} body (${tx},${row})`,
          ).toBe(TileKind.Empty);
          expect(level.grid.isSolid(tx, row), `${spec.id} solid (${tx},${row})`).toBe(false);
        }
      }

      // The ground tile directly below the ground line is solid.
      expect(
        level.grid.tileAt(spec.col, spec.groundRow),
        `${spec.id} ground tile`,
      ).toBe(TileKind.Solid);
      expect(
        level.grid.isSolid(spec.col, spec.groundRow),
        `${spec.id} ground solid`,
      ).toBe(true);
    }
  });
});

describe('goal', () => {
  it('places the goal tile at (60, 12) with center (968, 200)', () => {
    const level = createTestLevel();
    expect(level.goalTile).toEqual({ tx: 60, ty: 12, x: 968, y: 200 });
    expect(level.goalTile.x).toBe(level.goalTile.tx * TILE_SIZE + TILE_SIZE / 2);
    expect(level.goalTile.y).toBe(level.goalTile.ty * TILE_SIZE + TILE_SIZE / 2);
  });

  it('is a single non-solid Goal tile resting on solid ground', () => {
    const level = createTestLevel();
    const { tx, ty } = level.goalTile;
    expect(level.grid.tileAt(tx, ty)).toBe(TileKind.Goal);
    expect(level.grid.isSolid(tx, ty)).toBe(false);
    expect(level.grid.tileAt(tx, ty + 1)).toBe(TileKind.Solid);
    expect(level.grid.isSolid(tx, ty + 1)).toBe(true);

    let goalCount = 0;
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if (level.grid.tileAt(x, y) === TileKind.Goal) goalCount += 1;
      }
    }
    expect(goalCount).toBe(1);
  });
});

describe('hazards', () => {
  it('fills the pit row under each gap with non-solid hazard tiles', () => {
    const { grid } = createTestLevel();
    const hazardCols = [
      ...rangeInclusive(11, 19),
      ...rangeInclusive(28, 44),
      ...rangeInclusive(52, 55),
    ];
    expect(rangeInclusive(11, 19)).toHaveLength(9);
    expect(rangeInclusive(28, 44)).toHaveLength(17);
    expect(rangeInclusive(52, 55)).toHaveLength(4);
    expect(hazardCols).toHaveLength(30);

    for (let tx = 0; tx < COLS; tx += 1) {
      const shouldBeHazard = hazardCols.includes(tx);
      expect(grid.isHazard(tx, 29), `row 29 col ${tx}`).toBe(shouldBeHazard);
      expect(grid.tileAt(tx, 29), `row 29 col ${tx}`).toBe(
        shouldBeHazard ? TileKind.Hazard : TileKind.Solid,
      );
      expect(grid.isSolid(tx, 29), `row 29 col ${tx} solid`).toBe(!shouldBeHazard);
    }
  });

  it('marks every hazard tile as a non-solid hazard and keeps all hazards on row 29', () => {
    const { grid } = createTestLevel();
    let hazardCount = 0;
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (TEST_LEVEL_ROWS[ty][tx] === '^') {
          expect(ty, `'^' char at (${tx},${ty})`).toBe(29);
        }
        if (grid.tileAt(tx, ty) === TileKind.Hazard) {
          hazardCount += 1;
          expect(ty, `hazard (${tx},${ty}) row`).toBe(29);
          expect(grid.isHazard(tx, ty), `isHazard (${tx},${ty})`).toBe(true);
          expect(grid.isSolid(tx, ty), `isSolid (${tx},${ty})`).toBe(false);
        }
      }
    }
    expect(hazardCount).toBe(30);
  });
});

describe('swing reach feasibility', () => {
  it('lets the player hook the first gap anchor from the mid platform edge', () => {
    const level = createTestLevel();
    const standY = 22 * TILE_SIZE - PLAYER_HALF_H;
    const midPlatformRightEdgeX = 28 * TILE_SIZE;
    expect(midPlatformRightEdgeX).toBe(448);
    expect(standY).toBe(341);

    const anchor = level.grid.anchors.find((candidate) => candidate.tx === 31 && candidate.ty === 14);
    expect(anchor).toBeDefined();
    if (!anchor) return;
    expect(anchor.x).toBe(31 * TILE_SIZE + TILE_SIZE / 2);
    expect(anchor.y).toBe(14 * TILE_SIZE + TILE_SIZE / 2);
    expect(anchor.x).toBe(504);
    expect(anchor.y).toBe(232);

    const distance = Math.hypot(anchor.x - midPlatformRightEdgeX, anchor.y - standY);
    expect(distance).toBeLessThan(HOOK_ANCHOR_RANGE);
  });
});
