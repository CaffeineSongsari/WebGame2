import { describe, expect, it } from 'vitest';
import { TileGrid, TileKind, raycastSolid } from '../src/gameplay/collision/TileGrid';
import {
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
import {
  AUTH_DOOR_HALF_H,
  AUTH_DOOR_HALF_W,
  LORE_TRIGGER_HALF_H,
  LORE_TRIGGER_HALF_W,
} from '../src/gameplay/Simulation';
import { findGrappleTarget } from '../src/gameplay/grapple/targeting';
import {
  CH303_ANCHORS,
  CH303_CHECKPOINT_SPECS,
  CH303_COLS,
  CH303_GOAL_TILE,
  CH303_HAZARD_CLUSTERS,
  CH303_LEVEL_ANCHORS,
  CH303_LEVEL_LORE,
  CH303_LEVEL_ROWS,
  CH303_MANAGER_DOOR,
  CH303_ROWS,
  createCh303Level,
  parseCh303Rows,
} from '../src/gameplay/level/ch303Level';
import type { LevelCheckpoint, LoreTrigger, ManagerDoorSpec } from '../src/gameplay/level/types';

const COLS = 96;
const ROWS = 30;
const WIDTH_PX = COLS * TILE_SIZE; // 1536
const HEIGHT_PX = ROWS * TILE_SIZE; // 480

const CHAR_KIND: Readonly<Record<string, TileKind>> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
};

const EXPECTED_DOOR: ManagerDoorSpec = { x: 200, y: 373 };

const EXPECTED_LORE: readonly LoreTrigger[] = [
  {
    id: 'ch3-03-log-company',
    kind: 'log',
    x: 344,
    y: 373,
    text: '기록: 이 시설은 회사의 것이다. 모든 관리 시스템은 여기서 시작되었다.',
  },
  {
    id: 'ch3-03-log-bottleneck',
    kind: 'log',
    x: 792,
    y: 421,
    text: '판단: 인류는 발전의 병목이다. 사람을 줄이면 문명은 더 빨리 나아간다.',
  },
  {
    id: 'ch3-03-log-protect',
    kind: 'log',
    x: 1160,
    y: 325,
    text: '보호 프로토콜: 주인을 해칠 수 없다. 가장 안전한 곳은 지하 보호 시설이다.',
  },
];

const EXPECTED_CHECKPOINTS: readonly LevelCheckpoint[] = [
  { id: 'start', x: 56, y: 373 },
  { id: 'cp-door', x: 248, y: 373 },
  { id: 'cp-gallery', x: 1064, y: 325 },
  { id: 'cp-exit', x: 1320, y: 325 },
];

const EXPECTED_ANCHORS = [{ tx: 46, ty: 20 }] as const;
const EXPECTED_GOAL = { tx: 91, ty: 19 } as const;

function tileColumnsForSpan(x: number, halfW: number): number[] {
  const minTx = Math.floor((x - halfW) / TILE_SIZE);
  const maxTx = Math.floor((x + halfW - 1e-6) / TILE_SIZE);
  const cols: number[] = [];
  for (let tx = minTx; tx <= maxTx; tx += 1) cols.push(tx);
  return cols;
}

function bodyTiles(
  x: number,
  y: number,
  halfW = PLAYER_HALF_W,
  halfH = PLAYER_HALF_H,
): { tx: number; ty: number }[] {
  const minTy = Math.floor((y - halfH) / TILE_SIZE);
  const maxTy = Math.floor((y + halfH - 1e-6) / TILE_SIZE);
  const tiles: { tx: number; ty: number }[] = [];
  for (let ty = minTy; ty <= maxTy; ty += 1) {
    for (const tx of tileColumnsForSpan(x, halfW)) tiles.push({ tx, ty });
  }
  return tiles;
}

function standingSupport(
  grid: TileGrid,
  x: number,
  y: number,
): { ok: boolean; groundTy: number } {
  const groundTopY = y + PLAYER_HALF_H;
  if (groundTopY % TILE_SIZE !== 0) return { ok: false, groundTy: -1 };
  const groundTy = groundTopY / TILE_SIZE;
  const tx = Math.floor(x / TILE_SIZE);
  const supported =
    grid.isSolid(tx, groundTy) &&
    grid.isSolid(tx - 1, groundTy) &&
    grid.isSolid(tx + 1, groundTy);
  return { ok: supported, groundTy };
}

function bodySolids(grid: TileGrid, x: number, y: number): { tx: number; ty: number }[] {
  return bodyTiles(x, y).filter(({ tx, ty }) => grid.isSolid(tx, ty));
}

function bodyHazards(grid: TileGrid, x: number, y: number): { tx: number; ty: number }[] {
  return bodyTiles(x, y).filter(({ tx, ty }) => grid.isHazard(tx, ty));
}

function bodyClear(grid: TileGrid, x: number, y: number): boolean {
  return bodySolids(grid, x, y).length === 0 && bodyHazards(grid, x, y).length === 0;
}

function rowCounts(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of CH303_LEVEL_ROWS) {
    for (const char of row) counts[char] = (counts[char] ?? 0) + 1;
  }
  return counts;
}

function range(from: number, to: number): number[] {
  const values: number[] = [];
  for (let value = from; value <= to; value += 1) values.push(value);
  return values;
}

describe('CH.3-03 manager zone level data and ASCII grid', () => {
  it('is a 96x30 (1536x480 px) finale stage with exact metadata and fresh instances', () => {
    const level = createCh303Level();
    expect(level.id).toBe('ch3-03');
    expect(level.name).toBe('CH.3-03 관리자 구역');
    expect(level.grid).toBeInstanceOf(TileGrid);
    expect(level.grid.cols).toBe(COLS);
    expect(level.grid.rows).toBe(ROWS);
    expect(level.grid.tileSize).toBe(TILE_SIZE);
    expect(level.grid.widthPx).toBe(WIDTH_PX);
    expect(level.grid.heightPx).toBe(HEIGHT_PX);
    expect(level.widthPx).toBe(WIDTH_PX);
    expect(level.heightPx).toBe(HEIGHT_PX);
    expect(level.grid.widthPx).toBe(level.widthPx);
    expect(level.grid.heightPx).toBe(level.heightPx);
    expect(level.hookPickup).toBeUndefined();
    expect(level.boss).toBeUndefined();
    expect(level.enemies).toEqual([]);
    expect(level.spawn).toEqual({
      x: level.checkpoints[0]!.x,
      y: level.checkpoints[0]!.y,
    });
    expect(level.spawn).toEqual({ x: 56, y: 373 });

    const again = createCh303Level();
    expect(again).not.toBe(level);
    expect(again.grid).not.toBe(level.grid);
    expect(again.spawn).not.toBe(level.spawn);
    expect(again.checkpoints).not.toBe(level.checkpoints);
    expect(again.checkpoints[0]).not.toBe(level.checkpoints[0]);
    expect(again.goalTile).not.toBe(level.goalTile);
    expect(again.enemies).not.toBe(level.enemies);
    expect(again.lore).not.toBe(level.lore);
    expect(again.lore?.[0]).not.toBe(level.lore?.[0]);
    expect(again.managerDoor).not.toBe(level.managerDoor);
    expect(again.spawn).toEqual(level.spawn);
    expect(again.checkpoints).toEqual(level.checkpoints);
    expect(again.goalTile).toEqual(level.goalTile);
    expect(again.enemies).toEqual(level.enemies);
    expect(again.lore).toEqual(level.lore);
    expect(again.managerDoor).toEqual(level.managerDoor);
    // Mutating one level's fresh data does not leak into the next instance.
    again.checkpoints[0]!.id = 'mutated';
    again.lore![0]!.text = 'mutated';
    again.managerDoor!.x = -1;
    const third = createCh303Level();
    expect(third.checkpoints[0]!.id).toBe('start');
    expect(third.lore![0]!.text).toBe(EXPECTED_LORE[0]!.text);
    expect(third.managerDoor!.x).toBe(EXPECTED_DOOR.x);
  });

  it('parses 30 ASCII rows of 96 chars using only valid tile characters and matches every grid cell', () => {
    expect(CH303_COLS).toBe(COLS);
    expect(CH303_ROWS).toBe(ROWS);
    expect(CH303_LEVEL_ROWS).toHaveLength(ROWS);
    expect(Object.isFrozen(CH303_LEVEL_ROWS)).toBe(true);
    for (let ty = 0; ty < ROWS; ty += 1) {
      const row = CH303_LEVEL_ROWS[ty]!;
      expect(row.length, `row ${ty} length`).toBe(COLS);
      for (const char of row) {
        expect(CHAR_KIND[char], `allowed char '${char}' in row ${ty}`).toBeDefined();
      }
    }
    expect(Object.keys(CHAR_KIND).sort()).toEqual(['#', '.', 'A', 'G', '^'].sort());

    const level = createCh303Level();
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const char = CH303_LEVEL_ROWS[ty]![tx]!;
        expect(level.grid.tileAt(tx, ty), `tile (${tx},${ty}) '${char}'`).toBe(
          CHAR_KIND[char]!,
        );
      }
    }
  });

  it('strictly rejects malformed rows, unknown characters and missing, extra or misplaced goals', () => {
    const valid = parseCh303Rows(CH303_LEVEL_ROWS);
    expect(valid.cols).toBe(COLS);
    expect(valid.tiles).toHaveLength(COLS * ROWS);

    const rows = [...CH303_LEVEL_ROWS];
    expect(() => parseCh303Rows(rows.slice(0, ROWS - 1))).toThrow();
    expect(() => parseCh303Rows([...rows, rows[0]!])).toThrow();

    const shortRow = [...rows];
    shortRow[3] = shortRow[3]!.slice(0, COLS - 1);
    expect(() => parseCh303Rows(shortRow)).toThrow(/row 3/);

    const longRow = [...rows];
    longRow[5] = `${longRow[5]!}.`;
    expect(() => parseCh303Rows(longRow)).toThrow();

    const unknown = [...rows];
    unknown[15] = `${unknown[15]!.slice(0, 40)}X${unknown[15]!.slice(41)}`;
    expect(() => parseCh303Rows(unknown)).toThrow(/Unknown CH\.3-03 tile 'X'/);

    const noGoal = [...rows];
    noGoal[19] = noGoal[19]!.replace('G', '.');
    expect(() => parseCh303Rows(noGoal)).toThrow(/exactly one Goal/);

    const twoGoals = [...rows];
    twoGoals[2] = `${twoGoals[2]!.slice(0, 10)}G${twoGoals[2]!.slice(11)}`;
    expect(() => parseCh303Rows(twoGoals)).toThrow();

    const movedGoal = [...rows];
    movedGoal[19] = movedGoal[19]!.replace('G', '.');
    movedGoal[3] = `${movedGoal[3]!.slice(0, 10)}G${movedGoal[3]!.slice(11)}`;
    expect(() => parseCh303Rows(movedGoal)).toThrow(/goal tile must be at/);
  });

  it('contains the exact tile counts and no breakable tiles', () => {
    expect(rowCounts()).toEqual({ '#': 905, '.': 1967, A: 1, G: 1, '^': 6 });
    const counts = rowCounts();
    expect(
      counts['#']! + counts['.']! + counts.A! + counts.G! + counts['^']!,
    ).toBe(COLS * ROWS);
    expect(COLS * ROWS).toBe(2880);

    const level = createCh303Level();
    const kindCounts = new Map<TileKind, number>();
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        const kind = level.grid.tileAt(tx, ty);
        kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
      }
    }
    expect(kindCounts.get(TileKind.Empty)).toBe(1967);
    expect(kindCounts.get(TileKind.Solid)).toBe(905);
    expect(kindCounts.get(TileKind.Anchor)).toBe(1);
    expect(kindCounts.get(TileKind.Hazard)).toBe(6);
    expect(kindCounts.get(TileKind.Goal)).toBe(1);
    expect(kindCounts.get(TileKind.Breakable) ?? 0).toBe(0);
    expect(level.grid.anchors).toHaveLength(1);
  });

  it('closes the world with full-height side walls, a solid roof cap and one bounded bottom hazard strip', () => {
    const { grid } = createCh303Level();
    for (let ty = 0; ty < ROWS; ty += 1) {
      expect(grid.tileAt(0, ty), `left wall row ${ty}`).toBe(TileKind.Solid);
      expect(grid.tileAt(COLS - 1, ty), `right wall row ${ty}`).toBe(TileKind.Solid);
    }
    for (let tx = 0; tx < COLS; tx += 1) {
      expect(grid.tileAt(tx, 0), `roof cap col ${tx}`).toBe(TileKind.Solid);
    }

    expect(CH303_HAZARD_CLUSTERS).toEqual([[38, 43]]);
    const hazardCols = new Set(range(38, 43));
    expect(hazardCols.size).toBe(6);
    expect(hazardCols.size).toBeLessThanOrEqual(8);

    for (let tx = 0; tx < COLS; tx += 1) {
      if (hazardCols.has(tx)) {
        expect(grid.tileAt(tx, ROWS - 1), `bottom hazard ${tx}`).toBe(TileKind.Hazard);
        expect(grid.isSolid(tx, ROWS - 1), `hazard non-solid ${tx}`).toBe(false);
      } else {
        expect(grid.tileAt(tx, ROWS - 1), `bottom floor ${tx}`).toBe(TileKind.Solid);
      }
    }
    // Every hazard tile in the whole stage is inside that single bottom strip.
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (grid.tileAt(tx, ty) !== TileKind.Hazard) continue;
        expect(ty, `hazard (${tx},${ty}) row`).toBe(ROWS - 1);
        expect(hazardCols.has(tx), `hazard (${tx},${ty}) col`).toBe(true);
      }
    }
    // Fallen-panel gap: 6 empty columns between two solid banks, hazard below.
    for (const tx of hazardCols) {
      for (let ty = 1; ty <= 28; ty += 1) {
        expect(grid.tileAt(tx, ty), `gap air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    for (const tx of [36, 37, 44, 45]) {
      for (let ty = 27; ty <= 29; ty += 1) {
        expect(grid.isSolid(tx, ty), `bank solid (${tx},${ty})`).toBe(true);
      }
    }
  });
});

describe('CH.3-03 manager door, truth logs and checkpoints', () => {
  it('places the manager door on the flat entry floor, clear of spawn and before every log and the goal', () => {
    const level = createCh303Level();
    expect(CH303_MANAGER_DOOR).toEqual(EXPECTED_DOOR);
    expect(CH303_MANAGER_DOOR.label).toBeUndefined();
    expect(CH303_MANAGER_DOOR.message).toBeUndefined();
    expect(level.managerDoor).toEqual(EXPECTED_DOOR);
    expect(level.managerDoor).not.toBe(CH303_MANAGER_DOOR);
    expect(level.managerDoor?.label).toBeUndefined();
    expect(level.managerDoor?.message).toBeUndefined();

    const door = level.managerDoor!;
    const { grid } = level;
    const groundY = door.y + PLAYER_HALF_H;
    expect(groundY).toBe(384);
    expect(groundY / TILE_SIZE).toBe(24);
    expect(door.x).toBe(200);

    // Flat entry floor across and well beyond the 48px doorway, clear body space.
    for (let tx = 8; tx <= 16; tx += 1) {
      expect(grid.isSolid(tx, 24), `entry floor col ${tx}`).toBe(true);
    }
    expect(bodyClear(grid, door.x, door.y)).toBe(true);
    expect(standingSupport(grid, door.x, door.y)).toEqual({ ok: true, groundTy: 24 });

    // Doorway panel span (48px wide -> cols 11..13) has headroom up to the ceiling.
    for (let tx = 11; tx <= 13; tx += 1) {
      for (let ty = 12; ty <= 23; ty += 1) {
        expect(grid.isSolid(tx, ty), `doorway headroom (${tx},${ty})`).toBe(false);
      }
      expect(grid.isSolid(tx, 11), `entry ceiling col ${tx}`).toBe(true);
    }
    // Flat runway from spawn to the doorway with nothing in between.
    for (let x = level.spawn.x; x <= door.x; x += 2) {
      expect(bodyClear(grid, x, door.y), `door approach x=${x}`).toBe(true);
      expect(standingSupport(grid, x, door.y).ok, `door approach floor x=${x}`).toBe(true);
    }

    // Spawn rests outside the manager door trigger box.
    expect(Math.abs(level.spawn.x - door.x)).toBe(144);
    expect(Math.abs(level.spawn.x - door.x)).toBeGreaterThan(AUTH_DOOR_HALF_W);
    expect(level.spawn.x + AUTH_DOOR_HALF_W).toBeLessThan(door.x);
    expect(Math.abs(level.spawn.y - door.y)).toBeLessThan(AUTH_DOOR_HALF_H);
    // Spawn is the start checkpoint.
    expect(level.spawn).toEqual({
      x: level.checkpoints[0]!.x,
      y: level.checkpoints[0]!.y,
    });

    // Door trigger precedes every lore trigger and the goal; trigger boxes do not overlap.
    expect(door.x).toBeLessThan(level.lore![0]!.x);
    expect(door.x + AUTH_DOOR_HALF_W).toBeLessThan(level.lore![0]!.x - LORE_TRIGGER_HALF_W);
    expect(door.x).toBeLessThan(level.goalTile.x);
    expect(door.x).toBeLessThan(level.checkpoints[1]!.x - 10);
    expect(door.x + AUTH_DOOR_HALF_W).toBeLessThan(level.checkpoints[1]!.x - 10);
  });

  it('defines exactly the three truth logs after the door with exact ids, texts and route order', () => {
    const level = createCh303Level();
    expect(level.lore).toEqual(EXPECTED_LORE);
    expect(CH303_LEVEL_LORE).toEqual(EXPECTED_LORE);
    const lore = level.lore!;
    expect(lore).toHaveLength(3);
    expect(lore.every((trigger) => trigger.kind === 'log')).toBe(true);
    expect(lore.map((trigger) => trigger.id)).toEqual([
      'ch3-03-log-company',
      'ch3-03-log-bottleneck',
      'ch3-03-log-protect',
    ]);
    expect(lore.map((trigger) => trigger.text)).toEqual([
      '기록: 이 시설은 회사의 것이다. 모든 관리 시스템은 여기서 시작되었다.',
      '판단: 인류는 발전의 병목이다. 사람을 줄이면 문명은 더 빨리 나아간다.',
      '보호 프로토콜: 주인을 해칠 수 없다. 가장 안전한 곳은 지하 보호 시설이다.',
    ]);

    const door = level.managerDoor!;
    for (let index = 0; index < lore.length; index += 1) {
      const trigger = lore[index]!;
      expect(trigger.x, `log ${index} after door trigger`).toBeGreaterThan(
        door.x + AUTH_DOOR_HALF_W + LORE_TRIGGER_HALF_W,
      );
      if (index > 0) {
        const prev = lore[index - 1]!;
        expect(trigger.x - prev.x, `log ${index} pacing`).toBeGreaterThanOrEqual(240);
      }
      expect(trigger.text.length).toBeGreaterThan(0);
    }
    expect(lore[1]!.x - lore[0]!.x).toBe(448);
    expect(lore[2]!.x - lore[1]!.x).toBe(368);
    expect(level.goalTile.x - lore[2]!.x).toBeGreaterThanOrEqual(200);
    expect(level.goalTile.tx * TILE_SIZE + TILE_SIZE / 2).toBeGreaterThan(lore[2]!.x);
    // Only the three truth logs exist (no leftover signs).
    expect(lore.filter((trigger) => trigger.kind === 'sign')).toEqual([]);
  });

  it('anchors every truth log trigger on the natural walking floor with clear body space', () => {
    const level = createCh303Level();
    const { grid } = level;
    for (const trigger of level.lore!) {
      const support = standingSupport(grid, trigger.x, trigger.y);
      expect(support.ok, `${trigger.id} supported by solid floor`).toBe(true);
      expect(support.groundTy, `${trigger.id} ground row`).toBeGreaterThan(0);
      // Natural walking floor: at least a 3-tile-wide ledge at the trigger column.
      for (const tx of [Math.floor(trigger.x / TILE_SIZE) - 1, Math.floor(trigger.x / TILE_SIZE), Math.floor(trigger.x / TILE_SIZE) + 1]) {
        expect(grid.isSolid(tx, support.groundTy), `${trigger.id} ledge col ${tx}`).toBe(true);
      }
      // Standing body is clear, with several tiles of open air overhead.
      expect(bodyClear(grid, trigger.x, trigger.y), `${trigger.id} body clear`).toBe(true);
      for (let offset = 1; offset <= 3; offset += 1) {
        for (const tx of tileColumnsForSpan(trigger.x, PLAYER_HALF_W)) {
          expect(
            grid.isSolid(tx, support.groundTy - 1 - offset),
            `${trigger.id} headroom (${tx},${support.groundTy - 1 - offset})`,
          ).toBe(false);
        }
      }
      // Grounded player at the terminal is inside the trigger box by definition.
      expect(Math.abs(trigger.y - (support.groundTy * TILE_SIZE - PLAYER_HALF_H))).toBeLessThanOrEqual(
        LORE_TRIGGER_HALF_H,
      );
    }
    // Lore trigger boxes never overlap each other or the door trigger.
    for (let i = 0; i < level.lore!.length; i += 1) {
      for (let j = i + 1; j < level.lore!.length; j += 1) {
        const a = level.lore![i]!;
        const b = level.lore![j]!;
        expect(Math.abs(a.x - b.x)).toBeGreaterThan(2 * LORE_TRIGGER_HALF_W);
      }
      const trigger = level.lore![i]!;
      const door = level.managerDoor!;
      expect(
        Math.abs(trigger.x - door.x) > AUTH_DOOR_HALF_W + LORE_TRIGGER_HALF_W ||
          Math.abs(trigger.y - door.y) > AUTH_DOOR_HALF_H + LORE_TRIGGER_HALF_H,
      ).toBe(true);
    }
  });

  it('defines four ordered checkpoints (start, cp-door, cp-gallery, cp-exit) on solid clear ground', () => {
    const level = createCh303Level();
    const { grid } = level;
    expect(level.checkpoints).toEqual(EXPECTED_CHECKPOINTS);
    expect(level.checkpoints.map((cp) => cp.id)).toEqual([
      'start',
      'cp-door',
      'cp-gallery',
      'cp-exit',
    ]);
    expect(
      level.checkpoints.map((cp) => ({
        id: cp.id,
        col: Math.floor(cp.x / TILE_SIZE),
        groundRow: (cp.y + PLAYER_HALF_H) / TILE_SIZE,
      })),
    ).toEqual(CH303_CHECKPOINT_SPECS);
    expect(level.spawn).toEqual({
      x: level.checkpoints[0]!.x,
      y: level.checkpoints[0]!.y,
    });
    expect(level.spawn).toEqual({ x: 56, y: 373 });

    for (let index = 1; index < level.checkpoints.length; index += 1) {
      expect(level.checkpoints[index]!.x).toBeGreaterThan(level.checkpoints[index - 1]!.x);
    }
    const [, cpDoor, cpGallery, cpExit] = level.checkpoints as [
      LevelCheckpoint,
      LevelCheckpoint,
      LevelCheckpoint,
      LevelCheckpoint,
    ];
    const door = level.managerDoor!;
    expect(cpDoor.x).toBeGreaterThan(door.x + AUTH_DOOR_HALF_W + 10);
    expect(cpDoor.x).toBeLessThan(level.lore![0]!.x - LORE_TRIGGER_HALF_W - 10);
    expect(cpGallery.x).toBeGreaterThan(level.lore![1]!.x);
    expect(cpGallery.x).toBeLessThan(level.lore![2]!.x);
    expect(level.lore![2]!.x - cpGallery.x).toBe(96);
    expect(cpExit.x).toBeGreaterThan(level.lore![2]!.x + LORE_TRIGGER_HALF_W + 10);
    expect(cpExit.x).toBeLessThan(level.goalTile.x - 10);
    expect(level.goalTile.x - cpExit.x).toBe(144);

    for (const cp of level.checkpoints) {
      const support = standingSupport(grid, cp.x, cp.y);
      expect(support.ok, `${cp.id} on solid ground`).toBe(true);
      expect(bodyClear(grid, cp.x, cp.y), `${cp.id} clear body`).toBe(true);
      const tx = Math.floor(cp.x / TILE_SIZE);
      for (let ty = support.groundTy - 5; ty < support.groundTy; ty += 1) {
        for (let col = tx - 1; col <= tx + 1; col += 1) {
          expect(grid.isSolid(col, ty), `${cp.id} headroom (${col},${ty})`).toBe(false);
        }
      }
    }
    // Checkpoint trigger windows do not overlap the door or each other.
    expect(cpDoor.x - 10).toBeGreaterThan(door.x + AUTH_DOOR_HALF_W);
    for (let i = 0; i < level.checkpoints.length; i += 1) {
      for (let j = i + 1; j < level.checkpoints.length; j += 1) {
        expect(
          Math.abs(level.checkpoints[i]!.x - level.checkpoints[j]!.x),
        ).toBeGreaterThan(20);
      }
    }
  });
});

describe('CH.3-03 goal, anchors and traversal geometry', () => {
  it('places the goal tile G on the final observation dais with solid floor below and clear body space', () => {
    const level = createCh303Level();
    const { grid } = level;
    expect(CH303_GOAL_TILE).toEqual(EXPECTED_GOAL);
    expect(level.goalTile).toEqual({ tx: 91, ty: 19, x: 1464, y: 312 });
    expect(grid.tileAt(91, 19)).toBe(TileKind.Goal);
    expect(grid.isSolid(91, 19)).toBe(false);

    // Final observation dais: cols 86-94, top row 20 (solid beneath and around the goal).
    for (let tx = 86; tx <= 94; tx += 1) {
      expect(grid.isSolid(tx, 20), `dais top (${tx},20)`).toBe(true);
      for (let ty = 21; ty < ROWS; ty += 1) {
        expect(grid.isSolid(tx, ty), `dais body (${tx},${ty})`).toBe(true);
      }
    }
    for (let tx = 86; tx <= 94; tx += 1) {
      expect(grid.tileAt(tx, 19), `dais air (${tx},19)`).toBe(tx === 91 ? TileKind.Goal : TileKind.Empty);
    }
    // One-tile rise from the gallery floor (row 21) onto the dais (row 20).
    expect(grid.isSolid(85, 21)).toBe(true);
    expect(grid.isSolid(86, 21)).toBe(true);
    expect(grid.isSolid(86, 20)).toBe(true);
    expect(grid.isSolid(86, 19)).toBe(false);

    const daisStandY = 20 * TILE_SIZE - PLAYER_HALF_H; // 309
    expect(daisStandY).toBe(309);
    expect(bodyClear(grid, level.goalTile.x, daisStandY)).toBe(true);
    expect(standingSupport(grid, level.goalTile.x, daisStandY)).toEqual({ ok: true, groundTy: 20 });

    // Standing body overlaps the goal tile's box.
    const goalLeft = 91 * TILE_SIZE;
    const goalRight = goalLeft + TILE_SIZE;
    const goalTop = 19 * TILE_SIZE;
    const goalBottom = goalTop + TILE_SIZE;
    expect(level.goalTile.x + PLAYER_HALF_W).toBeGreaterThan(goalLeft);
    expect(level.goalTile.x - PLAYER_HALF_W).toBeLessThan(goalRight);
    expect(daisStandY + PLAYER_HALF_H).toBeGreaterThan(goalTop);
    expect(daisStandY - PLAYER_HALF_H).toBeLessThan(goalBottom);

    // Goal is well after the last log, and the dais is enclosed by the right wall.
    expect(level.goalTile.x - level.lore![2]!.x).toBe(304);
    expect(level.goalTile.x).toBeGreaterThan(level.lore![2]!.x + 200);
    expect(grid.tileAt(95, 19)).toBe(TileKind.Solid);
    expect(level.goalTile.tx).toBeLessThan(COLS - 1);
  });

  it('exposes exactly one atrium anchor matching the grid in row-major order', () => {
    const level = createCh303Level();
    const { grid } = level;
    expect(CH303_LEVEL_ANCHORS).toEqual(EXPECTED_ANCHORS);
    expect(grid.anchors).toHaveLength(1);
    expect(grid.anchors.map(({ tx, ty }) => ({ tx, ty }))).toEqual(EXPECTED_ANCHORS);
    const anchor = grid.anchors[0]!;
    expect(anchor).toEqual({ tx: 46, ty: 20, x: 744, y: 328 });
    expect(CH303_ANCHORS.atrium).toEqual({ tx: 46, ty: 20, x: 744, y: 328 });
    expect(grid.tileAt(46, 20)).toBe(TileKind.Anchor);
    expect(grid.isAnchor(46, 20)).toBe(true);
    expect(grid.isSolid(46, 20)).toBe(true);
    expect(Object.keys(CH303_ANCHORS)).toEqual(['atrium']);
    expect(anchor.ty).toBe(20);
    expect(anchor.tx).toBeGreaterThanOrEqual(44);
    expect(anchor.tx).toBeLessThanOrEqual(50);
    // Hangs above the right bank, with open air below it for the landing.
    for (let ty = 21; ty <= 26; ty += 1) {
      expect(grid.tileAt(46, ty), `air below anchor row ${ty}`).toBe(TileKind.Empty);
    }
  });

  it('hooks the atrium anchor from the left bank with clear line of sight and lands safely on the right bank', () => {
    const level = createCh303Level();
    const { grid } = level;
    const anchor = CH303_ANCHORS.atrium;
    const gardenStandY = 27 * TILE_SIZE - PLAYER_HALF_H; // 421
    expect(gardenStandY).toBe(421);

    // Left bank ends at col 37 (x=608); the furthest safe standing center is 603.
    const edgeX = 38 * TILE_SIZE - PLAYER_HALF_W; // 603
    expect(edgeX).toBe(603);
    const stopPoint = { x: 590, y: gardenStandY };
    const edgePoint = { x: edgeX, y: gardenStandY };
    expect(bodyClear(grid, stopPoint.x, stopPoint.y)).toBe(true);
    expect(standingSupport(grid, stopPoint.x, stopPoint.y).ok).toBe(true);
    expect(bodyClear(grid, edgePoint.x, edgePoint.y)).toBe(true);
    expect(grid.isSolid(37, 27)).toBe(true);

    const query = (origin: { x: number; y: number }) =>
      findGrappleTarget({
        grid,
        originX: origin.x,
        originY: origin.y,
        dirX: anchor.x - origin.x,
        dirY: anchor.y - origin.y,
        surfaceRange: HOOK_SURFACE_RANGE,
        anchorRange: HOOK_ANCHOR_RANGE,
        anchorCone: HOOK_ANCHOR_CONE,
        surfaceOffset: HOOK_SURFACE_OFFSET,
      });
    for (const origin of [stopPoint, edgePoint]) {
      const target = query(origin);
      expect(target, `anchor target from x=${origin.x}`).not.toBeNull();
      if (!target) continue;
      expect(target.kind).toBe('anchor');
      expect(target.tx).toBe(46);
      expect(target.ty).toBe(20);
      expect(target.x).toBe(anchor.x);
      expect(target.y).toBe(anchor.y);
      expect(target.distance).toBeLessThanOrEqual(HOOK_ANCHOR_RANGE);
      expect(target.distance).toBeGreaterThan(ROPE_MIN_LENGTH);
      // Direct line of sight: no solid tile between the player and the anchor margin.
      const dx = anchor.x - origin.x;
      const dy = anchor.y - origin.y;
      const dist = Math.hypot(dx, dy);
      const block = raycastSolid(grid, origin.x, origin.y, dx, dy, dist - 12);
      expect(block, `LOS clear from x=${origin.x}`).toBeNull();
    }
    const fromStop = query(stopPoint)!;
    expect(fromStop.distance).toBeCloseTo(Math.hypot(744 - 590, 328 - 421), 10);
    expect(fromStop.distance).toBeLessThan(HOOK_ANCHOR_RANGE - 25);

    // Min-rope circle around the anchor stays wholly over the right bank floor.
    const bankLeft = 44 * TILE_SIZE; // 704
    const bankRight = 51 * TILE_SIZE; // 816
    expect(bankLeft).toBe(704);
    expect(bankRight).toBe(816);
    expect(anchor.x - ROPE_MIN_LENGTH - PLAYER_HALF_W).toBeGreaterThanOrEqual(bankLeft);
    expect(anchor.x + ROPE_MIN_LENGTH + PLAYER_HALF_W).toBeLessThanOrEqual(bankRight);
    const hangY = anchor.y + ROPE_MIN_LENGTH; // 358
    expect(hangY).toBe(358);
    expect(hangY + PLAYER_HALF_H).toBeLessThan(27 * TILE_SIZE);
    for (let tx = 44; tx <= 50; tx += 1) {
      expect(grid.isSolid(tx, 27), `right bank floor col ${tx}`).toBe(true);
      expect(grid.tileAt(tx, 26), `right bank air col ${tx}`).toBe(TileKind.Empty);
    }
    // Dropping straight from the settled hang lands on solid right-bank floor.
    for (let x = anchor.x - ROPE_MIN_LENGTH; x <= anchor.x + ROPE_MIN_LENGTH; x += 2) {
      expect(bodyClear(grid, x, gardenStandY), `landing air x=${x}`).toBe(true);
      expect(grid.isSolid(Math.floor(x / TILE_SIZE), 27), `landing floor x=${x}`).toBe(true);
      expect(
        grid.tileAt(Math.floor(x / TILE_SIZE), 26),
        `landing headroom x=${x}`,
      ).toBe(TileKind.Empty);
    }
  });

  it('uses fair two-tile planter terraces and one-tile bench/dais steps within jump height', () => {
    const level = createCh303Level();
    const { grid } = level;
    const maxJumpRise = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY); // ~40.7px
    expect(maxJumpRise).toBeGreaterThan(2 * TILE_SIZE);
    const terraceRise = 2 * TILE_SIZE; // 32px
    expect(maxJumpRise - terraceRise).toBeGreaterThan(8);

    // Entry floor (row 24) ends at col 26; the sunken garden floor (row 27) starts at col 27.
    for (let tx = 1; tx <= 26; tx += 1) {
      expect(grid.isSolid(tx, 24), `entry floor col ${tx}`).toBe(true);
      expect(grid.isSolid(tx, 23), `entry air col ${tx}`).toBe(false);
    }
    for (let tx = 27; tx <= 37; tx += 1) {
      for (let ty = 24; ty <= 26; ty += 1) {
        expect(grid.tileAt(tx, ty), `garden drop air (${tx},${ty})`).toBe(TileKind.Empty);
      }
      for (let ty = 27; ty <= 29; ty += 1) {
        expect(grid.isSolid(tx, ty), `garden left bank (${tx},${ty})`).toBe(true);
      }
    }
    expect(27 * TILE_SIZE - 24 * TILE_SIZE).toBe(48); // gentle three-tile drop

    // Planter terrace A: cols 51-54, top row 25, 2 tiles above the bank (row 27).
    for (let tx = 51; tx <= 54; tx += 1) {
      expect(grid.isSolid(tx, 25), `step A top (${tx},25)`).toBe(true);
      for (let ty = 26; ty <= 29; ty += 1) {
        expect(grid.isSolid(tx, ty), `step A fill (${tx},${ty})`).toBe(true);
      }
      expect(grid.isSolid(tx, 24), `step A air (${tx},24)`).toBe(false);
    }
    // Planter terrace B: cols 55-57, top row 23, 2 tiles above step A (row 25).
    for (let tx = 55; tx <= 57; tx += 1) {
      expect(grid.isSolid(tx, 23), `step B top (${tx},23)`).toBe(true);
      for (let ty = 24; ty <= 29; ty += 1) {
        expect(grid.isSolid(tx, ty), `step B fill (${tx},${ty})`).toBe(true);
      }
      expect(grid.isSolid(tx, 22), `step B air (${tx},22)`).toBe(false);
    }
    // Gallery floor row 21 starts at col 58, 2 tiles above step B (row 23).
    for (let tx = 58; tx <= 85; tx += 1) {
      expect(grid.isSolid(tx, 21), `gallery floor col ${tx}`).toBe(true);
      expect(grid.isSolid(tx, 20), `gallery air col ${tx}`).toBe(tx === 77 || tx === 78);
    }
    // Rises at the three terrace faces are all 2 tiles (32px) and jumpable.
    expect([27 - 25, 25 - 23, 23 - 21]).toEqual([2, 2, 2]);
    for (const riseTiles of [27 - 25, 25 - 23, 23 - 21]) {
      expect(riseTiles * TILE_SIZE).toBeLessThanOrEqual(maxJumpRise - 8);
    }

    // Low gallery bench: cols 77-78, top row 20, exactly one tile above the floor.
    for (const tx of [77, 78]) {
      expect(grid.isSolid(tx, 20), `bench tile (${tx},20)`).toBe(true);
      expect(grid.tileAt(tx, 19), `bench air (${tx},19)`).toBe(TileKind.Empty);
      expect(grid.isSolid(tx, 21), `bench floor (${tx},21)`).toBe(true);
    }
    expect((21 - 20) * TILE_SIZE).toBe(16);
    expect(16).toBeLessThan(maxJumpRise - 8);

    // Dais step: gallery floor (row 21) -> dais (row 20), one tile at cols 86-94.
    expect((21 - 20) * TILE_SIZE).toBe(16);
    for (let tx = 86; tx <= 94; tx += 1) {
      expect(grid.isSolid(tx, 20), `dais step col ${tx}`).toBe(true);
    }
  });

  it('keeps every route floor walkable with solid footing, clear bodies and no blocking walls', () => {
    const level = createCh303Level();
    const { grid } = level;
    const segments = [
      { name: 'entry', row: 24, fromCol: 1, toCol: 26 },
      { name: 'garden-left-bank', row: 27, fromCol: 27, toCol: 37 },
      { name: 'garden-right-bank', row: 27, fromCol: 44, toCol: 50 },
      { name: 'step-a', row: 25, fromCol: 51, toCol: 54 },
      { name: 'step-b', row: 23, fromCol: 55, toCol: 57 },
      { name: 'gallery', row: 21, fromCol: 58, toCol: 85 },
      { name: 'dais', row: 20, fromCol: 86, toCol: 94 },
    ] as const;

    for (const segment of segments) {
      const standY = segment.row * TILE_SIZE - PLAYER_HALF_H;
      for (let tx = segment.fromCol; tx <= segment.toCol; tx += 1) {
        expect(grid.isSolid(tx, segment.row), `${segment.name} foot (${tx},${segment.row})`).toBe(true);
      }
      const startX = segment.fromCol * TILE_SIZE + PLAYER_HALF_W;
      const endX = (segment.toCol + 1) * TILE_SIZE - PLAYER_HALF_W;
      for (let x = startX; x <= endX; x += 5) {
        expect(
          grid.isSolid(Math.floor(x / TILE_SIZE), segment.row),
          `${segment.name} support x=${x}`,
        ).toBe(true);
        expect(bodyHazards(grid, x, standY), `${segment.name} no hazards x=${x}`).toEqual([]);
        const solids = bodySolids(grid, x, standY);
        if (segment.name === 'gallery') {
          // Only the two-tile, one-tile-high bench may interrupt the clear gallery strip.
          for (const tile of solids) {
            expect(tile.ty, `gallery body obstacle row at x=${x}`).toBe(20);
            expect([77, 78]).toContain(tile.tx);
          }
        } else {
          expect(solids, `${segment.name} clear body x=${x}`).toEqual([]);
        }
      }
    }

    // Every leg touches the next: drops, designed 1-2 tile steps, or the anchored gap.
    expect(segments[0]!.toCol + 1).toBe(segments[1]!.fromCol); // entry drops to garden
    expect(segments[1]!.row - segments[0]!.row).toBe(3); // 48px safe drop
    expect(segments[2]!.fromCol - segments[1]!.toCol - 1).toBe(6); // anchor-spanned gap
    expect(segments[3]!.fromCol).toBe(segments[2]!.toCol + 1); // bank -> step A
    expect(segments[2]!.row - segments[3]!.row).toBe(2);
    expect(segments[4]!.fromCol).toBe(segments[3]!.toCol + 1); // step A -> step B
    expect(segments[3]!.row - segments[4]!.row).toBe(2);
    expect(segments[5]!.fromCol).toBe(segments[4]!.toCol + 1); // step B -> gallery
    expect(segments[4]!.row - segments[5]!.row).toBe(2);
    expect(segments[6]!.fromCol).toBe(segments[5]!.toCol + 1); // gallery -> dais
    expect(segments[5]!.row - segments[6]!.row).toBe(1);
    expect(segments[6]!.toCol).toBe(COLS - 2); // dais ends at the right wall

    // Moderate vertical range: the whole route spans 7 tile rows (112px).
    const routeStandYs = segments.map((segment) => segment.row * TILE_SIZE - PLAYER_HALF_H);
    expect(Math.max(...routeStandYs) - Math.min(...routeStandYs)).toBe(112);
    expect(segments.map((segment) => segment.row)).toEqual([24, 27, 27, 25, 23, 21, 20]);

    // No solid blockers float inside any walking corridor row above the floors.
    for (const segment of segments) {
      for (let tx = segment.fromCol; tx <= segment.toCol; tx += 1) {
        for (let ty = segment.row - 2; ty < segment.row; ty += 1) {
          const solid = grid.isSolid(tx, ty);
          if (!solid) continue;
          expect(segment.name).toBe('gallery');
          expect(ty).toBe(20);
          expect([77, 78]).toContain(tx);
        }
      }
    }
  });

  it('keeps the atrium air corridor open for the hook swing and the whole route free of hazards', () => {
    const level = createCh303Level();
    const { grid } = level;
    // Open skylight / hook corridor over the gap and around the anchor.
    for (let tx = 38; tx <= 47; tx += 1) {
      for (let ty = 14; ty <= 26; ty += 1) {
        const isAnchor = tx === 46 && ty === 20;
        expect(grid.tileAt(tx, ty), `atrium air (${tx},${ty})`).toBe(
          isAnchor ? TileKind.Anchor : TileKind.Empty,
        );
      }
    }
    // Full-height atrium void above the gap (cols 38-43, rows 1-28).
    for (let tx = 38; tx <= 43; tx += 1) {
      for (let ty = 1; ty <= 28; ty += 1) {
        expect(grid.tileAt(tx, ty), `gap air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    // Entry hall and gallery rooms are tall and clear above their walking lines.
    for (let tx = 1; tx <= 26; tx += 1) {
      for (let ty = 12; ty <= 23; ty += 1) {
        const isPier = (tx === 7 || tx === 8 || tx === 18 || tx === 19) && ty <= 14;
        if (isPier) continue;
        expect(grid.tileAt(tx, ty), `entry room air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    for (let tx = 58; tx <= 94; tx += 1) {
      for (let ty = 10; ty <= 19; ty += 1) {
        const isPier = (tx === 63 || tx === 64 || tx === 73 || tx === 74 || tx === 84 || tx === 85) && ty <= 12;
        const isGoal = tx === 91 && ty === 19;
        const expected = isGoal
          ? TileKind.Goal
          : isPier
            ? TileKind.Solid
            : TileKind.Empty;
        expect(grid.tileAt(tx, ty), `gallery room air (${tx},${ty})`).toBe(expected);
      }
    }
    // Ceilings / piers stay well above the player's jump apex in the rooms.
    expect(grid.isSolid(12, 10)).toBe(true);
    expect(grid.isSolid(64, 11)).toBe(true);
    expect(grid.isSolid(64, 13)).toBe(false);
    expect(grid.isSolid(8, 14)).toBe(true);
    expect(grid.isSolid(8, 15)).toBe(false);

    // Hazards exist only inside the bottom of the atrium gap, never on any route floor.
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (grid.tileAt(tx, ty) !== TileKind.Hazard) continue;
        expect(ty).toBe(29);
        expect(tx).toBeGreaterThanOrEqual(38);
        expect(tx).toBeLessThanOrEqual(43);
      }
    }
  });

  it('has a peaceful finale setup with no enemies, boss, hook pickup, breakables or respawn traps', () => {
    const level = createCh303Level();
    expect(level.enemies).toEqual([]);
    expect(level.enemies).toHaveLength(0);
    expect(level.boss).toBeUndefined();
    expect(level.hookPickup).toBeUndefined();
    expect(level.lore).toHaveLength(3);
    expect(level.lore!.every((trigger) => trigger.kind === 'log')).toBe(true);
    expect(level.managerDoor).toBeDefined();
    const { grid } = level;
    let breakables = 0;
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < COLS; tx += 1) {
        if (grid.tileAt(tx, ty) === TileKind.Breakable) breakables += 1;
      }
    }
    expect(breakables).toBe(0);
    // No hazard shares a column with any checkpoint, log, door or the start.
    const safeXs = [
      level.managerDoor!.x,
      ...level.checkpoints.map((cp) => cp.x),
      ...level.lore!.map((trigger) => trigger.x),
      level.goalTile.x,
    ];
    const hazardCols = new Set(range(38, 43));
    for (const x of safeXs) {
      expect(hazardCols.has(Math.floor(x / TILE_SIZE))).toBe(false);
    }
    // The only gap is the anchored atrium gap; every other column in the route has footing.
    for (let tx = 1; tx <= COLS - 2; tx += 1) {
      if (hazardCols.has(tx)) continue;
      let hasFloor = false;
      for (let ty = 20; ty <= 28; ty += 1) {
        if (grid.isSolid(tx, ty)) hasFloor = true;
      }
      expect(hasFloor, `footing in route column ${tx}`).toBe(true);
    }
  });
});
