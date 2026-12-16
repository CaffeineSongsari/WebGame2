import { describe, expect, it } from 'vitest';
import {
  HOOK_ANCHOR_RANGE,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  TILE_SIZE,
} from '../src/gameplay/constants';
import { TileGrid, TileKind } from '../src/gameplay/collision/TileGrid';
import {
  COMBAT_LEVEL_ANCHORS,
  COMBAT_LEVEL_ENEMIES,
  COMBAT_LEVEL_ROWS,
  createCombatLevel,
} from '../src/gameplay/level/combatLevel';
import type { EnemySpawn, LevelCheckpoint, LevelData } from '../src/gameplay/level/types';

const COLS = 72;
const ROWS = 30;
const WIDTH_PX = 1152;
const HEIGHT_PX = 480;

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
  { id: 'cp1', col: 34, groundRow: 24, x: 552, y: 373 },
  { id: 'cp2', col: 47, groundRow: 22, x: 760, y: 341 },
];

const EXPECTED_ENEMIES: readonly EnemySpawn[] = [
  { type: 'crawler', x: 184, y: 377, patrolMinX: 152, patrolMaxX: 216 },
  { type: 'crawler', x: 440, y: 377, patrolMinX: 392, patrolMaxX: 536 },
  { type: 'turret', x: 280, y: 310 },
  { type: 'moth', x: 680, y: 264, homeX: 680, homeY: 264 },
  { type: 'crawler', x: 840, y: 345, patrolMinX: 824, patrolMaxX: 880 },
  { type: 'turret', x: 936, y: 278 },
  { type: 'moth', x: 1000, y: 248, homeX: 1000, homeY: 248 },
  { type: 'crawler', x: 1064, y: 345, patrolMinX: 1000, patrolMaxX: 1104 },
];

/** Half extents from ENEMY_CONFIGS (crawler 7x7, turret 8x10, moth 7x6). */
const ENEMY_HALF_EXTENTS: Readonly<Record<EnemySpawn['type'], { halfW: number; halfH: number }>> = {
  crawler: { halfW: 7, halfH: 7 },
  turret: { halfW: 8, halfH: 10 },
  moth: { halfW: 7, halfH: 6 },
  drone: { halfW: 7, halfH: 6 },
};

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

describe('combat level layout', () => {
  it('has 30 ASCII rows of 72 characters each', () => {
    expect(COMBAT_LEVEL_ROWS).toHaveLength(ROWS);
    for (let index = 0; index < COMBAT_LEVEL_ROWS.length; index += 1) {
      expect(COMBAT_LEVEL_ROWS[index].length, `row ${index}`).toBe(COLS);
    }
  });

  it('builds a 72x30 grid measuring 1152x480 px', () => {
    const level: LevelData = createCombatLevel();
    expect(level.id).toBe('m2-combat-room');
    expect(level.name).toBe('M2 전투 테스트 무대');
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
    const first = createCombatLevel();
    const second = createCombatLevel();
    expect(first).not.toBe(second);
    expect(first.grid).not.toBe(second.grid);
    expect(first.spawn).not.toBe(second.spawn);
    expect(first.checkpoints).not.toBe(second.checkpoints);
    expect(first.goalTile).not.toBe(second.goalTile);
    expect(first.enemies).not.toBe(second.enemies);
    expect(first.enemies?.[0]).not.toBe(second.enemies?.[0]);
    expect(second.grid.tileAt(0, 24)).toBe(first.grid.tileAt(0, 24));
    expect(second.enemies).toEqual(first.enemies);
  });
});

describe('combat level tiles', () => {
  const level = createCombatLevel();
  const { grid } = level;

  it('maps every ASCII character to the matching TileKind', () => {
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const char = COMBAT_LEVEL_ROWS[ty][tx];
        const expected = CHAR_KIND[char];
        expect(expected, `unmapped char '${char}' at (${tx},${ty})`).toBeDefined();
        expect(grid.tileAt(tx, ty), `tile (${tx},${ty}) '${char}'`).toBe(expected);
      }
    }
  });

  it('parses representative coordinates for each tile kind', () => {
    expect(grid.tileAt(0, 0)).toBe(TileKind.Empty);
    expect(grid.tileAt(0, 24)).toBe(TileKind.Solid);
    expect(grid.tileAt(15, 20)).toBe(TileKind.Solid);
    expect(grid.tileAt(21, 22)).toBe(TileKind.Solid);
    expect(grid.tileAt(56, 18)).toBe(TileKind.Solid);
    expect(grid.tileAt(71, 13)).toBe(TileKind.Solid);
    expect(grid.tileAt(65, 8)).toBe(TileKind.Anchor);
    expect(grid.tileAt(37, 29)).toBe(TileKind.Hazard);
    expect(grid.tileAt(68, 21)).toBe(TileKind.Goal);
  });

  it('contains the expected tile counts derived from the ASCII rows', () => {
    const charCounts: Record<string, number> = {};
    for (const row of COMBAT_LEVEL_ROWS) {
      for (const char of row) {
        charCounts[char] = (charCounts[char] ?? 0) + 1;
      }
    }
    expect(charCounts['.']).toBe(1620);
    expect(charCounts['#']).toBe(525);
    expect(charCounts['A']).toBe(5);
    expect(charCounts['^']).toBe(9);
    expect(charCounts['G']).toBe(1);
    expect(Object.keys(charCounts).sort()).toEqual(['#', '.', 'A', 'G', '^']);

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
    expect(kindCounts.get(TileKind.Empty)).toBe(1620);
    expect(kindCounts.get(TileKind.Solid)).toBe(525);
    expect(kindCounts.get(TileKind.Anchor)).toBe(5);
    expect(kindCounts.get(TileKind.Hazard)).toBe(9);
    expect(kindCounts.get(TileKind.Goal)).toBe(1);
    const total = Array.from(kindCounts.values()).reduce((sum, count) => sum + count, 0);
    expect(total).toBe(COLS * ROWS);
    expect(total).toBe(2160);
  });
});

describe('anchors', () => {
  it('lists exactly the five anchors in row-major order with pixel centers', () => {
    const { grid } = createCombatLevel();
    expect(COMBAT_LEVEL_ANCHORS).toEqual([
      { tx: 65, ty: 8 },
      { tx: 28, ty: 9 },
      { tx: 53, ty: 9 },
      { tx: 13, ty: 10 },
      { tx: 41, ty: 11 },
    ]);
    const expected = [
      { tx: 65, ty: 8, x: 1048, y: 136 },
      { tx: 28, ty: 9, x: 456, y: 152 },
      { tx: 53, ty: 9, x: 856, y: 152 },
      { tx: 13, ty: 10, x: 216, y: 168 },
      { tx: 41, ty: 11, x: 664, y: 184 },
    ];
    for (const anchor of expected) {
      expect(anchor.x).toBe(anchor.tx * TILE_SIZE + TILE_SIZE / 2);
      expect(anchor.y).toBe(anchor.ty * TILE_SIZE + TILE_SIZE / 2);
    }
    expect(grid.anchors).toHaveLength(5);
    expect(grid.anchors).toEqual(expected);
    expect(grid.anchors.map(({ tx, ty }) => ({ tx, ty }))).toEqual(COMBAT_LEVEL_ANCHORS);
  });

  it('makes every anchor tile both an anchor and solid', () => {
    const { grid } = createCombatLevel();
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
        expect(grid.isHazard(tx, ty), `isHazard (${tx},${ty})`).toBe(kind === TileKind.Hazard);
      }
    }
  });
});

describe('spawn and checkpoints', () => {
  it('spawns at the start checkpoint position', () => {
    const level = createCombatLevel();
    expect(level.checkpoints).toHaveLength(3);
    expect(level.spawn).toEqual({ x: level.checkpoints[0].x, y: level.checkpoints[0].y });
    expect(level.spawn).toEqual({ x: 56, y: 373 });
  });

  it('places start, cp1 and cp2 at the expected standing positions left to right', () => {
    const level = createCombatLevel();
    expect(level.checkpoints).toEqual([
      { id: 'start', x: 56, y: 373 },
      { id: 'cp1', x: 552, y: 373 },
      { id: 'cp2', x: 760, y: 341 },
    ]);
    const xs = level.checkpoints.map((checkpoint) => checkpoint.x);
    expect(xs[0]).toBeLessThan(xs[1]);
    expect(xs[1]).toBeLessThan(xs[2]);
  });

  it('places every checkpoint on solid ground with empty space for the player body', () => {
    const level = createCombatLevel();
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
      for (const tx of bodyCols) {
        expect(
          level.grid.isSolid(tx, spec.groundRow),
          `${spec.id} floor under body (${tx},${spec.groundRow})`,
        ).toBe(true);
      }
    }
  });
});

describe('goal', () => {
  it('places the goal tile at (68, 21) with center (1096, 344)', () => {
    const level = createCombatLevel();
    expect(level.goalTile).toEqual({ tx: 68, ty: 21, x: 1096, y: 344 });
    expect(level.goalTile.x).toBe(level.goalTile.tx * TILE_SIZE + TILE_SIZE / 2);
    expect(level.goalTile.y).toBe(level.goalTile.ty * TILE_SIZE + TILE_SIZE / 2);
  });

  it('is a single non-solid Goal tile resting on solid ground', () => {
    const level = createCombatLevel();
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
          expect({ x, y }).toEqual({ x: 68, y: 21 });
        }
      }
    }
    expect(goalCount).toBe(1);
  });
});

describe('hazards and gap', () => {
  it('fills only the gap on row 29 with non-solid hazard tiles (cols 37..45)', () => {
    const { grid } = createCombatLevel();
    const hazardCols = rangeInclusive(37, 45);
    expect(hazardCols).toHaveLength(9);

    for (let tx = 0; tx < COLS; tx += 1) {
      const shouldBeHazard = tx >= 37 && tx <= 45;
      expect(grid.isHazard(tx, 29), `row 29 col ${tx}`).toBe(shouldBeHazard);
      expect(grid.tileAt(tx, 29), `row 29 col ${tx}`).toBe(
        shouldBeHazard ? TileKind.Hazard : TileKind.Solid,
      );
      expect(grid.isSolid(tx, 29), `row 29 col ${tx} solid`).toBe(!shouldBeHazard);
    }
  });

  it('marks every hazard tile as a non-solid hazard on row 29 only', () => {
    const { grid } = createCombatLevel();
    let hazardCount = 0;
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (COMBAT_LEVEL_ROWS[ty][tx] === '^') {
          expect(ty, `'^' char at (${tx},${ty})`).toBe(29);
          expect(tx, `'^' char at (${tx},${ty}) column`).toBeGreaterThanOrEqual(37);
          expect(tx, `'^' char at (${tx},${ty}) column`).toBeLessThanOrEqual(45);
        }
        if (grid.tileAt(tx, ty) === TileKind.Hazard) {
          hazardCount += 1;
          expect(ty, `hazard (${tx},${ty}) row`).toBe(29);
          expect(grid.isHazard(tx, ty), `isHazard (${tx},${ty})`).toBe(true);
          expect(grid.isSolid(tx, ty), `isSolid (${tx},${ty})`).toBe(false);
        }
      }
    }
    expect(hazardCount).toBe(9);
  });

  it('has no floor across the gap between cols 37..45 above the hazard row', () => {
    const { grid } = createCombatLevel();
    for (let tx = 37; tx <= 45; tx += 1) {
      for (let ty = 12; ty <= 28; ty += 1) {
        expect(grid.isSolid(tx, ty), `gap tile (${tx},${ty})`).toBe(false);
        expect(grid.tileAt(tx, ty), `gap tile (${tx},${ty}) kind`).toBe(TileKind.Empty);
      }
    }
    // The gap is bounded by solid ground on both sides.
    for (let ty = 24; ty <= 29; ty += 1) {
      expect(grid.isSolid(36, ty), `left gap edge (36,${ty})`).toBe(true);
    }
    for (let ty = 22; ty <= 29; ty += 1) {
      expect(grid.isSolid(46, ty), `right gap edge (46,${ty})`).toBe(true);
    }
  });
});

describe('enemies', () => {
  it('defines exactly the eight documented spawns in order', () => {
    expect(COMBAT_LEVEL_ENEMIES).toHaveLength(8);
    expect(COMBAT_LEVEL_ENEMIES).toEqual(EXPECTED_ENEMIES);

    const level = createCombatLevel();
    expect(level.enemies).toHaveLength(8);
    expect(level.enemies).toEqual(EXPECTED_ENEMIES);

    const typeCounts: Record<EnemySpawn['type'], number> = { crawler: 0, turret: 0, moth: 0, drone: 0 };
    for (const spawn of COMBAT_LEVEL_ENEMIES) typeCounts[spawn.type] += 1;
    expect(typeCounts).toEqual({ crawler: 4, turret: 2, moth: 2, drone: 0 });
  });

  it('keeps every enemy body inside empty tiles', () => {
    const level = createCombatLevel();
    for (const spawn of level.enemies ?? []) {
      const { halfW, halfH } = ENEMY_HALF_EXTENTS[spawn.type];
      const label = `${spawn.type} (${spawn.x},${spawn.y})`;
      const tiles = bodyTiles(spawn.x, spawn.y, halfW, halfH);
      expect(tiles.length, `${label} body tile count`).toBeGreaterThan(0);
      for (const { tx, ty } of tiles) {
        expect(level.grid.inBounds(tx, ty), `${label} tile (${tx},${ty}) in bounds`).toBe(true);
        expect(level.grid.tileAt(tx, ty), `${label} body tile (${tx},${ty})`).toBe(TileKind.Empty);
        expect(level.grid.isSolid(tx, ty), `${label} body solid (${tx},${ty})`).toBe(false);
        expect(ty, `${label} body row`).toBeLessThan(29);
      }
    }
  });

  it('places every crawler with feet on solid floor and patrol bounds over solid ground', () => {
    const level = createCombatLevel();
    const crawlers = (level.enemies ?? []).filter((spawn) => spawn.type === 'crawler');
    expect(crawlers).toHaveLength(4);
    for (const spawn of crawlers) {
      const { halfW, halfH } = ENEMY_HALF_EXTENTS.crawler;
      const label = `crawler (${spawn.x},${spawn.y})`;

      // Feet rest exactly on the top edge of a solid ground row (24 or 22).
      const feetY = spawn.y + halfH;
      expect(feetY % TILE_SIZE, `${label} feet on tile top`).toBe(0);
      const groundRow = feetY / TILE_SIZE;
      expect(groundRow, `${label} ground row`).toBeGreaterThanOrEqual(22);
      expect(groundRow, `${label} ground row`).toBeLessThanOrEqual(24);
      expect([22, 24], `${label} ground row allowed`).toContain(groundRow);
      expect(spawn.y, `${label} y matches ground row`).toBe(groundRow * TILE_SIZE - halfH);

      const bodyCols = tileColumnsForSpan(spawn.x, halfW);
      for (const tx of bodyCols) {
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

      // The whole span between the patrol bounds has continuous solid floor.
      const firstCol = Math.floor(minX / TILE_SIZE);
      const lastCol = Math.floor(maxX / TILE_SIZE);
      for (let tx = firstCol; tx <= lastCol; tx += 1) {
        expect(
          level.grid.isSolid(tx, groundRow),
          `${label} patrol floor (${tx},${groundRow})`,
        ).toBe(true);
      }
      for (const boundX of [minX, maxX]) {
        expect(
          level.grid.inBounds(Math.floor(boundX / TILE_SIZE), groundRow),
          `${label} patrol bound (${boundX}) in bounds`,
        ).toBe(true);
        for (const tx of tileColumnsForSpan(boundX, halfW)) {
          expect(
            level.grid.isSolid(tx, groundRow),
            `${label} patrol bound (${boundX}) floor (${tx},${groundRow})`,
          ).toBe(true);
        }
      }
    }
  });

  it('places every turret on a raised ledge with empty body tiles', () => {
    const level = createCombatLevel();
    const turrets = (level.enemies ?? []).filter((spawn) => spawn.type === 'turret');
    expect(turrets).toEqual([
      { type: 'turret', x: 280, y: 310 },
      { type: 'turret', x: 936, y: 278 },
    ]);

    const expectedStands = [
      { x: 280, y: 310, groundRow: 20, ledgeMinCol: 15, ledgeMaxCol: 18 },
      { x: 936, y: 278, groundRow: 18, ledgeMinCol: 56, ledgeMaxCol: 60 },
    ];
    for (let index = 0; index < expectedStands.length; index += 1) {
      const spawn = turrets[index];
      const expected = expectedStands[index];
      const { halfW, halfH } = ENEMY_HALF_EXTENTS.turret;
      const label = `turret (${spawn.x},${spawn.y})`;
      expect(spawn.x, `${label} x`).toBe(expected.x);
      expect(spawn.y, `${label} y`).toBe(expected.y);

      // Feet rest exactly on the top edge of the raised ledge row (20 or 18).
      const feetY = spawn.y + halfH;
      expect(feetY, `${label} feet line`).toBe(expected.groundRow * TILE_SIZE);
      expect(feetY / TILE_SIZE, `${label} ground row`).toBe(expected.groundRow);
      expect(spawn.y, `${label} y matches ground row`).toBe(
        expected.groundRow * TILE_SIZE - halfH,
      );

      for (let tx = expected.ledgeMinCol; tx <= expected.ledgeMaxCol; tx += 1) {
        expect(
          level.grid.isSolid(tx, expected.groundRow),
          `${label} ledge (${tx},${expected.groundRow})`,
        ).toBe(true);
        expect(
          level.grid.tileAt(tx, expected.groundRow - 1),
          `${label} ledge headroom (${tx},${expected.groundRow - 1})`,
        ).toBe(TileKind.Empty);
      }

      for (const tx of tileColumnsForSpan(spawn.x, halfW)) {
        expect(
          level.grid.isSolid(tx, expected.groundRow),
          `${label} floor under body (${tx},${expected.groundRow})`,
        ).toBe(true);
        for (const ty of [expected.groundRow - 2, expected.groundRow - 1]) {
          expect(level.grid.tileAt(tx, ty), `${label} body clearance (${tx},${ty})`).toBe(
            TileKind.Empty,
          );
        }
      }
    }
  });

  it('places every moth with an empty, in-bounds home tile matching its spawn', () => {
    const level = createCombatLevel();
    const moths = (level.enemies ?? []).filter((spawn) => spawn.type === 'moth');
    expect(moths).toEqual([
      { type: 'moth', x: 680, y: 264, homeX: 680, homeY: 264 },
      { type: 'moth', x: 1000, y: 248, homeX: 1000, homeY: 248 },
    ]);

    for (const spawn of moths) {
      const { halfW, halfH } = ENEMY_HALF_EXTENTS.moth;
      const label = `moth (${spawn.x},${spawn.y})`;
      expect(spawn.homeX, `${label} homeX`).toBeTypeOf('number');
      expect(spawn.homeY, `${label} homeY`).toBeTypeOf('number');
      const homeX = spawn.homeX as number;
      const homeY = spawn.homeY as number;
      expect(homeX, `${label} home x matches spawn`).toBe(spawn.x);
      expect(homeY, `${label} home y matches spawn`).toBe(spawn.y);

      expect(homeX - halfW, `${label} home left inside level`).toBeGreaterThanOrEqual(0);
      expect(homeX + halfW, `${label} home right inside level`).toBeLessThanOrEqual(level.widthPx);
      expect(homeY - halfH, `${label} home top inside level`).toBeGreaterThanOrEqual(0);
      expect(homeY + halfH, `${label} home bottom inside level`).toBeLessThanOrEqual(
        level.heightPx,
      );

      const tx = Math.floor(homeX / TILE_SIZE);
      const ty = Math.floor(homeY / TILE_SIZE);
      expect(level.grid.inBounds(tx, ty), `${label} home tile in bounds`).toBe(true);
      expect(level.grid.tileAt(tx, ty), `${label} home tile (${tx},${ty})`).toBe(TileKind.Empty);
      expect(level.grid.isSolid(tx, ty), `${label} home tile solid`).toBe(false);
    }
  });
});

describe('swing reach feasibility', () => {
  it('lets the player hook anchor A3 from the cp1 ledge edge', () => {
    const level = createCombatLevel();
    const standY = 24 * TILE_SIZE - PLAYER_HALF_H;
    const ledgeEdgeX = 37 * TILE_SIZE - PLAYER_HALF_W;
    expect(standY).toBe(level.checkpoints[1].y);
    expect(ledgeEdgeX).toBe(587);
    expect(standY).toBe(373);

    // The player stands on the last solid column before the gap.
    const bodyCols = tileColumnsForSpan(ledgeEdgeX, PLAYER_HALF_W);
    expect(bodyCols).toEqual([36]);
    for (const tx of bodyCols) {
      expect(level.grid.isSolid(tx, 24), `ledge floor (${tx},24)`).toBe(true);
      expect(level.grid.tileAt(tx, 22)).toBe(TileKind.Empty);
      expect(level.grid.tileAt(tx, 23)).toBe(TileKind.Empty);
    }
    expect(level.grid.tileAt(37, 24)).toBe(TileKind.Empty);
    expect(level.grid.isSolid(37, 24)).toBe(false);

    const anchor = level.grid.anchors.find(
      (candidate) => candidate.tx === 41 && candidate.ty === 11,
    );
    expect(anchor).toBeDefined();
    if (!anchor) return;
    expect(anchor.x).toBe(664);
    expect(anchor.y).toBe(184);
    const distance = Math.hypot(anchor.x - ledgeEdgeX, anchor.y - standY);
    expect(distance).toBeCloseTo(204.08, 1);
    expect(distance).toBeLessThan(220);
    expect(distance).toBeLessThan(HOOK_ANCHOR_RANGE);
  });

  it('lets the player hook anchor A4 from the final arena ground near col 53', () => {
    const level = createCombatLevel();
    const standX = 53 * TILE_SIZE + TILE_SIZE / 2;
    const standY = 22 * TILE_SIZE - PLAYER_HALF_H;
    expect(standX).toBe(856);
    expect(standY).toBe(341);

    const bodyCols = tileColumnsForSpan(standX, PLAYER_HALF_W);
    expect(bodyCols).toEqual([53]);
    for (const tx of bodyCols) {
      expect(level.grid.isSolid(tx, 22), `arena floor (${tx},22)`).toBe(true);
      expect(level.grid.isSolid(tx, 23), `arena floor (${tx},23)`).toBe(true);
      expect(level.grid.tileAt(tx, 20)).toBe(TileKind.Empty);
      expect(level.grid.tileAt(tx, 21)).toBe(TileKind.Empty);
    }

    const anchor = level.grid.anchors.find(
      (candidate) => candidate.tx === 53 && candidate.ty === 9,
    );
    expect(anchor).toBeDefined();
    if (!anchor) return;
    expect(anchor.x).toBe(856);
    expect(anchor.y).toBe(152);
    const distance = Math.hypot(anchor.x - standX, anchor.y - standY);
    expect(distance).toBe(189);
    expect(distance).toBeLessThan(220);
    expect(distance).toBeLessThan(HOOK_ANCHOR_RANGE);
  });
});
