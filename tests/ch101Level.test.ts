import { describe, expect, it } from 'vitest';
import { TileKind } from '../src/gameplay/collision/TileGrid';
import {
  COYOTE_TIME,
  GRAVITY,
  HOOK_ANCHOR_CONE,
  HOOK_ANCHOR_RANGE,
  HOOK_SURFACE_OFFSET,
  HOOK_SURFACE_RANGE,
  JUMP_SPEED,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  RUN_SPEED,
  TILE_SIZE,
} from '../src/gameplay/constants';
import { findGrappleTarget } from '../src/gameplay/grapple/targeting';
import { COMBAT_LEVEL_ENEMIES, createCombatLevel } from '../src/gameplay/level/combatLevel';
import {
  CH101_BREAKABLES,
  CH101_COMBAT_X_OFFSET,
  CH101_HOOK_ANCHORS,
  CH101_HOOK_PICKUP,
  CH101_INTRO_COLS,
  CH101_LEVEL_ANCHORS,
  CH101_LEVEL_ENEMIES,
  CH101_ROWS,
  createCh101Level,
} from '../src/gameplay/level/ch101Level';
import type { EnemySpawn, LevelCheckpoint } from '../src/gameplay/level/types';

const COLS = 168;
const ROWS = 30;
const WIDTH_PX = COLS * TILE_SIZE;
const HEIGHT_PX = ROWS * TILE_SIZE;
const GROUND_ROW = 24;
const STAND_GROUND_Y = GROUND_ROW * TILE_SIZE - PLAYER_HALF_H;

const EXPECTED_ENEMIES: readonly EnemySpawn[] = COMBAT_LEVEL_ENEMIES.map((spawn) => ({
  ...spawn,
  x: spawn.x + CH101_COMBAT_X_OFFSET,
  ...(spawn.patrolMinX !== undefined
    ? { patrolMinX: spawn.patrolMinX + CH101_COMBAT_X_OFFSET }
    : {}),
  ...(spawn.patrolMaxX !== undefined
    ? { patrolMaxX: spawn.patrolMaxX + CH101_COMBAT_X_OFFSET }
    : {}),
  ...(spawn.homeX !== undefined ? { homeX: spawn.homeX + CH101_COMBAT_X_OFFSET } : {}),
}));

const EXPECTED_CHECKPOINTS: readonly LevelCheckpoint[] = [
  { id: 'start', x: 72, y: 373, hookCollected: false },
  { id: 'cp-hook', x: 904, y: 373, hookCollected: true },
  { id: 'cp-climb', x: 1128, y: 341, hookCollected: true },
  { id: 'cp-hill', x: 1480, y: 133, hookCollected: true },
  { id: 'cp-combat-1', x: 2088, y: 373, hookCollected: true },
  { id: 'cp-combat-2', x: 2296, y: 341, hookCollected: true },
];

const EXPECTED_ANCHORS: readonly { tx: number; ty: number }[] = [
  { tx: 89, ty: 5 },
  { tx: 82, ty: 8 },
  { tx: 161, ty: 8 },
  { tx: 124, ty: 9 },
  { tx: 149, ty: 9 },
  { tx: 109, ty: 10 },
  { tx: 137, ty: 11 },
  { tx: 79, ty: 15 },
  { tx: 63, ty: 18 },
];

function tileColumnsForSpan(x: number, halfW: number): number[] {
  const minTx = Math.floor((x - halfW) / TILE_SIZE);
  const maxTx = Math.floor((x + halfW - 1e-6) / TILE_SIZE);
  const cols: number[] = [];
  for (let tx = minTx; tx <= maxTx; tx += 1) cols.push(tx);
  return cols;
}

describe('CH.1-01 expanded level data', () => {
  it('is a 168x30 (2688x480 px) hookPickup level with fresh per-call instances', () => {
    const level = createCh101Level();
    expect(level.id).toBe('ch1-01');
    expect(level.name).toBe('CH.1-01 이끼 깃든 회랑');
    expect(level.grid.cols).toBe(COLS);
    expect(level.grid.rows).toBe(ROWS);
    expect(level.widthPx).toBe(WIDTH_PX);
    expect(level.heightPx).toBe(HEIGHT_PX);
    expect(level.hookPickup).toEqual({
      x: 840,
      y: 373,
      objective: '높은 곳의 출구로',
    });
    expect(level.boss).toBeUndefined();

    const again = createCh101Level();
    expect(again).not.toBe(level);
    expect(again.grid).not.toBe(level.grid);
    expect(again.spawn).not.toBe(level.spawn);
    expect(again.checkpoints).not.toBe(level.checkpoints);
    expect(again.enemies).not.toBe(level.enemies);
    expect(again.hookPickup).not.toBe(level.hookPickup);
    expect(again.enemies).toEqual(level.enemies);
  });

  it('exports the documented constants in world-pixel coordinates', () => {
    expect(CH101_INTRO_COLS).toBe(96);
    expect(CH101_ROWS).toBe(30);
    expect(CH101_COMBAT_X_OFFSET).toBe(96 * TILE_SIZE);
    expect(CH101_BREAKABLES).toEqual([
      { tx: 24, ty: 22 },
      { tx: 25, ty: 22 },
      { tx: 24, ty: 23 },
      { tx: 25, ty: 23 },
    ]);
    expect(CH101_HOOK_PICKUP).toEqual({ x: 840, y: 373, objective: '높은 곳의 출구로' });
    expect(CH101_HOOK_ANCHORS.a1).toEqual({ tx: 63, ty: 18, x: 1016, y: 296 });
    expect(CH101_HOOK_ANCHORS.a2).toEqual({ tx: 79, ty: 15, x: 1272, y: 248 });
    expect(CH101_HOOK_ANCHORS.a3).toEqual({ tx: 82, ty: 8, x: 1320, y: 136 });
    expect(CH101_HOOK_ANCHORS.a4).toEqual({ tx: 89, ty: 5, x: 1432, y: 88 });
    expect(CH101_LEVEL_ENEMIES).toEqual(EXPECTED_ENEMIES);
  });
});

describe('CH.1-01 checkpoints and hook progression', () => {
  it('places six checkpoints from the wake-up floor to the combat arena', () => {
    const level = createCh101Level();
    expect(level.checkpoints).toEqual(EXPECTED_CHECKPOINTS);
    expect(level.checkpoints.map((cp) => cp.id)).toEqual([
      'start',
      'cp-hook',
      'cp-climb',
      'cp-hill',
      'cp-combat-1',
      'cp-combat-2',
    ]);
    expect(level.checkpoints.map((cp) => cp.hookCollected)).toEqual([
      false,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(level.spawn).toEqual({ x: 72, y: 373 });
    expect(level.spawn).toEqual({ x: level.checkpoints[0]!.x, y: level.checkpoints[0]!.y });
  });

  it('puts the hook pickup before cp-hook and keeps the start checkpoint hook-less', () => {
    const level = createCh101Level();
    const [start, cpHook] = level.checkpoints;
    expect(start!.x).toBe(72);
    expect(level.hookPickup!.x).toBe(840);
    expect(cpHook!.x).toBe(904);
    expect(level.hookPickup!.x - start!.x).toBeGreaterThan(700);
    expect(cpHook!.x - level.hookPickup!.x).toBeGreaterThan(24);
    expect(cpHook!.hookCollected).toBe(true);
    expect(level.hookPickup!.y).toBe(STAND_GROUND_Y);
  });

  it('places every checkpoint on solid ground with clear body tiles and adjacent floor', () => {
    const level = createCh101Level();
    for (const cp of level.checkpoints) {
      const label = cp.id;
      const groundRow = (cp.y + PLAYER_HALF_H) / TILE_SIZE;
      expect(Number.isInteger(groundRow), `${label} ground row`).toBe(true);
      expect(groundRow * TILE_SIZE - PLAYER_HALF_H, `${label} y`).toBe(cp.y);
      const col = Math.floor(cp.x / TILE_SIZE);
      expect(tileColumnsForSpan(cp.x, PLAYER_HALF_W), `${label} body columns`).toEqual([col]);
      expect(level.grid.isSolid(col, groundRow), `${label} ground`).toBe(true);
      expect(level.grid.tileAt(col, groundRow), `${label} ground tile`).toBe(TileKind.Solid);
      for (const tx of [col - 1, col + 1]) {
        expect(level.grid.isSolid(tx, groundRow), `${label} adjacent floor (${tx})`).toBe(true);
      }
      for (const ty of [groundRow - 2, groundRow - 1]) {
        expect(level.grid.tileAt(col, ty), `${label} body (${col},${ty})`).toBe(TileKind.Empty);
        expect(level.grid.isSolid(col, ty), `${label} body solid (${col},${ty})`).toBe(false);
      }
    }
  });

  it('keeps every checkpoint well clear of the hook pickup trigger', () => {
    const level = createCh101Level();
    const pickup = level.hookPickup!;
    for (const cp of level.checkpoints) {
      const clear = Math.abs(cp.x - pickup.x) > 12 || Math.abs(cp.y - pickup.y) > 16;
      expect(clear, cp.id).toBe(true);
    }
  });
});

describe('CH.1-01 hook-less opening geometry', () => {
  const level = createCh101Level();
  const { grid } = level;

  it('starts on the ground floor with a 2-tile step at cols 15-19', () => {
    for (let tx = 2; tx <= 14; tx += 1) {
      expect(grid.tileAt(tx, GROUND_ROW), `floor col ${tx}`).toBe(TileKind.Solid);
      for (let ty = 20; ty < GROUND_ROW; ty += 1) {
        expect(grid.tileAt(tx, ty), `open air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    for (let tx = 15; tx <= 19; tx += 1) {
      expect(grid.tileAt(tx, 22), `step top (${tx},22)`).toBe(TileKind.Solid);
      expect(grid.tileAt(tx, 23), `step body (${tx},23)`).toBe(TileKind.Solid);
      expect(grid.tileAt(tx, 21), `step air (${tx},21)`).toBe(TileKind.Empty);
    }
    // The step is 2 tiles (32px) tall, below the ~41px full jump height.
    expect((JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY)).toBeGreaterThan(2 * TILE_SIZE);
    expect(grid.tileAt(20, GROUND_ROW)).toBe(TileKind.Solid);
    expect(grid.tileAt(20, 23)).toBe(TileKind.Empty);
  });

  it('blocks the passage with four breakable root tiles under a solid gateway wall', () => {
    // Thick gateway wall cols 21-28, rows 0-21; passage only at rows 22-23.
    for (let tx = 21; tx <= 28; tx += 1) {
      for (let ty = 0; ty <= 21; ty += 1) {
        expect(grid.tileAt(tx, ty), `gateway wall (${tx},${ty})`).toBe(TileKind.Solid);
      }
      for (const ty of [22, 23]) {
        const isRoot = (tx === 24 || tx === 25) && (ty === 22 || ty === 23);
        expect(grid.tileAt(tx, ty), `passage (${tx},${ty})`).toBe(
          isRoot ? TileKind.Breakable : TileKind.Empty,
        );
      }
      expect(grid.isSolid(tx, GROUND_ROW), `gateway floor (${tx})`).toBe(true);
      expect(grid.tileAt(tx, GROUND_ROW)).toBe(TileKind.Solid);
    }
    // Breakable tiles are solid obstacles; there are exactly four in the level.
    const allBreakables: { tx: number; ty: number }[] = [];
    for (let ty = 0; ty < grid.rows; ty += 1) {
      for (let tx = 0; tx < grid.cols; tx += 1) {
        if (grid.tileAt(tx, ty) === TileKind.Breakable) allBreakables.push({ tx, ty });
      }
    }
    expect(allBreakables).toEqual(CH101_BREAKABLES);
    for (const { tx, ty } of CH101_BREAKABLES) {
      expect(grid.isBreakable(tx, ty)).toBe(true);
      expect(grid.isSolid(tx, ty)).toBe(true);
      expect(grid.isAnchor(tx, ty)).toBe(false);
      expect(grid.isHazard(tx, ty)).toBe(false);
    }
  });

  it('builds a 4-tile-high collapsed tunnel over a 5-tile floor gap that jump alone cannot clear', () => {
    // Tunnel shell: cols 31-46, ceiling rows 0-19, interior rows 20-23.
    for (let tx = 31; tx <= 46; tx += 1) {
      for (let ty = 0; ty <= 19; ty += 1) {
        expect(grid.tileAt(tx, ty), `tunnel ceiling (${tx},${ty})`).toBe(TileKind.Solid);
      }
      for (let ty = 20; ty <= 23; ty += 1) {
        expect(grid.tileAt(tx, ty), `tunnel interior (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    // Interior is 4 tiles (64px) high: headroom above the 22px player is 42px.
    const interiorPx = 4 * TILE_SIZE;
    expect(interiorPx).toBe(64);
    expect(interiorPx - PLAYER_HALF_H * 2).toBeGreaterThanOrEqual((JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY));

    // Gap cols 36-40 (5 tiles = 80px), pit rows 24-28 empty, hazard on row 29.
    for (let tx = 36; tx <= 40; tx += 1) {
      for (let ty = 24; ty <= 28; ty += 1) {
        expect(grid.tileAt(tx, ty), `gap pit (${tx},${ty})`).toBe(TileKind.Empty);
        expect(grid.isSolid(tx, ty), `gap pit solid (${tx},${ty})`).toBe(false);
      }
      expect(grid.tileAt(tx, 29), `gap hazard (${tx},29)`).toBe(TileKind.Hazard);
      expect(grid.isHazard(tx, 29), `gap hazard flag (${tx})`).toBe(true);
    }
    // Floor resumes on both sides: col 35 before, cols 41-46 landing inside the tunnel.
    for (let ty = 24; ty <= 29; ty += 1) {
      expect(grid.isSolid(35, ty), `left gap edge (35,${ty})`).toBe(true);
    }
    for (let tx = 41; tx <= 46; tx += 1) {
      for (let ty = 24; ty <= 29; ty += 1) {
        expect(grid.isSolid(tx, ty), `landing floor (${tx},${ty})`).toBe(true);
      }
    }

    // Max jump distance (including coyote time) is shorter than the required
    // center-to-center traversal of gap (80px) + player width (10px).
    const maxJumpDistance = (COYOTE_TIME + (2 * JUMP_SPEED) / GRAVITY) * RUN_SPEED;
    const requiredTraversal = 5 * TILE_SIZE + PLAYER_HALF_W * 2;
    expect(requiredTraversal).toBe(90);
    expect(maxJumpDistance).toBeLessThan(requiredTraversal);
  });

  it('separates the hook chamber, the two chasms, T1 and the hilltop T2 with safe floors', () => {
    // Hook chamber + cp-hook ground cols 41-58 rows 24-29.
    for (let tx = 41; tx <= 58; tx += 1) {
      expect(grid.isSolid(tx, GROUND_ROW), `P0 floor col ${tx}`).toBe(true);
      for (let ty = 20; ty < GROUND_ROW; ty += 1) {
        if (tx >= 47) expect(grid.tileAt(tx, ty), `P0 air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    expect(grid.tileAt(59, GROUND_ROW)).toBe(TileKind.Empty);

    // Chasm A cols 59-67: rows 24-28 empty, hazard row 29.
    for (let tx = 59; tx <= 67; tx += 1) {
      for (let ty = 24; ty <= 28; ty += 1) expect(grid.isSolid(tx, ty), `chasm A (${tx},${ty})`).toBe(false);
      expect(grid.isHazard(tx, 29), `chasm A hazard (${tx})`).toBe(true);
    }
    // Terrace T1 cols 68-76 rows 22-29 solid; top row 22, open above.
    for (let tx = 68; tx <= 76; tx += 1) {
      for (let ty = 22; ty <= 29; ty += 1) {
        expect(grid.isSolid(tx, ty), `T1 solid (${tx},${ty})`).toBe(true);
      }
      for (let ty = 0; ty <= 21; ty += 1) {
        expect(grid.tileAt(tx, ty), `T1 air (${tx},${ty})`).toBe(TileKind.Empty);
      }
    }
    // Chasm B cols 77-85.
    for (let tx = 77; tx <= 85; tx += 1) {
      for (let ty = 24; ty <= 28; ty += 1) expect(grid.isSolid(tx, ty), `chasm B (${tx},${ty})`).toBe(false);
      expect(grid.isHazard(tx, 29), `chasm B hazard (${tx})`).toBe(true);
      expect(grid.tileAt(tx, 23), `chasm B air (${tx},23)`).toBe(TileKind.Empty);
    }
    // Hilltop T2 cols 86-95 rows 9-29 solid (except anchors are above T2 at row 5).
    for (let tx = 86; tx <= 95; tx += 1) {
      for (let ty = 9; ty <= 29; ty += 1) {
        expect(grid.isSolid(tx, ty), `T2 solid (${tx},${ty})`).toBe(true);
      }
      for (let ty = 0; ty <= 8; ty += 1) {
        if (ty === CH101_HOOK_ANCHORS.a4.ty && tx === CH101_HOOK_ANCHORS.a4.tx) {
          expect(grid.tileAt(tx, ty)).toBe(TileKind.Anchor);
        } else {
          expect(grid.tileAt(tx, ty), `T2 air (${tx},${ty})`).toBe(TileKind.Empty);
        }
      }
    }
  });

  it('turns the hilltop edge drop into the legacy combat room without a blocking wall', () => {
    const level = createCh101Level();
    const { grid } = level;
    expect(grid.tileAt(86, 9)).toBe(TileKind.Solid);
    expect(grid.tileAt(95, 9)).toBe(TileKind.Solid);
    expect(grid.tileAt(95, 8)).toBe(TileKind.Empty);
    // Just right of T2 (old combat col 0): open air rows 0-23, ground floor row 24.
    for (let ty = 0; ty <= 23; ty += 1) {
      expect(grid.tileAt(96, ty), `drop shaft (96,${ty})`).toBe(TileKind.Empty);
      expect(grid.isSolid(96, ty), `drop shaft solid (96,${ty})`).toBe(false);
    }
    for (let ty = 24; ty <= 29; ty += 1) {
      expect(grid.tileAt(96, ty), `combat floor (96,${ty})`).toBe(TileKind.Solid);
      expect(grid.tileAt(97, ty), `combat floor (97,${ty})`).toBe(TileKind.Solid);
    }
    // No hazard in the drop shaft or landing zone.
    for (let tx = 96; tx <= 100; tx += 1) {
      for (let ty = 0; ty < 30; ty += 1) {
        expect(grid.isHazard(tx, ty), `no hazard in drop landing (${tx},${ty})`).toBe(false);
      }
    }
  });
});

describe('CH.1-01 hook tutorial anchors and route feasibility', () => {
  const level = createCh101Level();
  const { grid } = level;

  it('lists exactly nine anchors in row-major order (four tutorial + five shifted combat anchors)', () => {
    expect(grid.anchors).toHaveLength(9);
    expect(CH101_LEVEL_ANCHORS).toEqual(EXPECTED_ANCHORS);
    expect(grid.anchors.map(({ tx, ty }) => ({ tx, ty }))).toEqual(EXPECTED_ANCHORS);
    for (const anchor of grid.anchors) {
      expect(anchor.x).toBe(anchor.tx * TILE_SIZE + TILE_SIZE / 2);
      expect(anchor.y).toBe(anchor.ty * TILE_SIZE + TILE_SIZE / 2);
      expect(grid.tileAt(anchor.tx, anchor.ty)).toBe(TileKind.Anchor);
      expect(grid.isAnchor(anchor.tx, anchor.ty)).toBe(true);
      expect(grid.isSolid(anchor.tx, anchor.ty)).toBe(true);
    }
    for (const { tx, ty } of Object.values(CH101_HOOK_ANCHORS)) {
      expect(grid.isAnchor(tx, ty), `tutorial anchor (${tx},${ty})`).toBe(true);
    }
    const listed = grid.anchors.map(({ tx, ty }) => `${tx},${ty}`);
    for (const { tx, ty } of Object.values(CH101_HOOK_ANCHORS)) {
      expect(listed).toContain(`${tx},${ty}`);
    }
  });

  it('lets A1 hook from the P0 edge, A2 from the T1 edge, and A3/A4 from the previous min-rope hang', () => {
    const target = (originX: number, originY: number, tx: number, ty: number) => {
      const ax = tx * TILE_SIZE + TILE_SIZE / 2;
      const ay = ty * TILE_SIZE + TILE_SIZE / 2;
      return findGrappleTarget({
        grid,
        originX,
        originY,
        dirX: ax - originX,
        dirY: ay - originY,
        surfaceRange: HOOK_SURFACE_RANGE,
        anchorRange: HOOK_ANCHOR_RANGE,
        anchorCone: HOOK_ANCHOR_CONE,
        surfaceOffset: HOOK_SURFACE_OFFSET,
      });
    };

    // P0 right edge: col 58 ends at x=944, so the standing center can reach 939.
    const fromP0 = target(939, STAND_GROUND_Y, CH101_HOOK_ANCHORS.a1.tx, CH101_HOOK_ANCHORS.a1.ty);
    expect(fromP0).toMatchObject({ kind: 'anchor', tx: 63, ty: 18 });
    expect(Math.hypot(1016 - 939, 296 - STAND_GROUND_Y)).toBeLessThan(HOOK_ANCHOR_RANGE);

    // T1 right edge: col 76 ends at x=1232, so the standing center can reach 1227.
    const t1StandY = 22 * TILE_SIZE - PLAYER_HALF_H;
    expect(t1StandY).toBe(341);
    const fromT1 = target(1227, t1StandY, CH101_HOOK_ANCHORS.a2.tx, CH101_HOOK_ANCHORS.a2.ty);
    expect(fromT1).toMatchObject({ kind: 'anchor', tx: 79, ty: 15 });
    expect(Math.hypot(1272 - 1227, 248 - t1StandY)).toBeLessThan(HOOK_ANCHOR_RANGE);

    // At min rope on A2 the player hangs slightly right of the anchor (the probe
    // reaches ~(1292,270)), so the A2 tile no longer blocks the line to A3.
    const fromA2Hang = target(1292, 270, CH101_HOOK_ANCHORS.a3.tx, CH101_HOOK_ANCHORS.a3.ty);
    expect(fromA2Hang).toMatchObject({ kind: 'anchor', tx: 82, ty: 8 });
    expect(Math.hypot(1320 - 1292, 136 - 270)).toBeLessThan(HOOK_ANCHOR_RANGE);

    // From the A3 min-rope hang (probe reaches ~(1332,163)) the T2 corner is
    // below the A3->A4 line, so A4 snaps cleanly.
    const fromA3Hang = target(1332, 163, CH101_HOOK_ANCHORS.a4.tx, CH101_HOOK_ANCHORS.a4.ty);
    expect(fromA3Hang).toMatchObject({ kind: 'anchor', tx: 89, ty: 5 });
    expect(Math.hypot(1432 - 1332, 88 - 163)).toBeLessThan(HOOK_ANCHOR_RANGE);
    expect(grid.tileAt(86, 9)).toBe(TileKind.Solid); // the corner is below the A3->A4 line
  });

  it('hangs A4 above the T2 top row so a min-rope drop lands on solid hill ground', () => {
    const a4 = CH101_HOOK_ANCHORS.a4;
    const minHangY = a4.y + 30; // ROPE_MIN_LENGTH below the anchor
    const t2TopY = 9 * TILE_SIZE;
    const t2StandY = t2TopY - PLAYER_HALF_H;
    expect(a4.tx).toBeGreaterThanOrEqual(86);
    expect(a4.tx).toBeLessThanOrEqual(95);
    expect(minHangY + PLAYER_HALF_H).toBeLessThanOrEqual(t2TopY + 12); // short, harmless drop
    expect(t2StandY).toBe(133);
    for (let tx = 86; tx <= 95; tx += 1) {
      expect(grid.isSolid(tx, 9), `T2 top (${tx},9)`).toBe(true);
    }
  });
});

describe('CH.1-01 legacy combat room integration', () => {
  it('copies the legacy combat room tiles unchanged starting at col 96', () => {
    const level = createCh101Level();
    const legacy = createCombatLevel();
    for (let ty = 0; ty < ROWS; ty += 1) {
      for (let tx = 0; tx < legacy.grid.cols; tx += 1) {
        expect(
          level.grid.tileAt(CH101_INTRO_COLS + tx, ty),
          `shifted legacy tile (${tx},${ty})`,
        ).toBe(legacy.grid.tileAt(tx, ty));
      }
    }
    expect(level.goalTile).toEqual({ tx: 164, ty: 21, x: 2632, y: 344 });
    expect(level.grid.tileAt(level.goalTile.tx, level.goalTile.ty)).toBe(TileKind.Goal);
    expect(level.grid.isSolid(level.goalTile.tx, level.goalTile.ty)).toBe(false);
    expect(level.grid.tileAt(level.goalTile.tx, level.goalTile.ty + 1)).toBe(TileKind.Solid);
  });

  it('shifts all eight combat enemies and keeps the intro free of enemies', () => {
    const level = createCh101Level();
    const enemies = level.enemies ?? [];
    expect(enemies).toHaveLength(8);
    expect(enemies).toEqual(EXPECTED_ENEMIES);
    expect(enemies.filter((enemy) => enemy.x < CH101_COMBAT_X_OFFSET)).toEqual([]);
    for (const enemy of enemies) {
      expect(enemy.x).toBeGreaterThan(96 * TILE_SIZE);
      expect(enemy.patrolMinX === undefined || enemy.patrolMinX > 96 * TILE_SIZE).toBe(true);
      expect(enemy.homeX === undefined || enemy.homeX > 96 * TILE_SIZE).toBe(true);
    }
    // Only the legacy anchors sit beyond the intro; intro anchors are 4.
    const introAnchors = level.grid.anchors.filter((anchor) => anchor.tx < 96);
    expect(introAnchors.map(({ tx, ty }) => ({ tx, ty }))).toEqual([
      { tx: 89, ty: 5 },
      { tx: 82, ty: 8 },
      { tx: 79, ty: 15 },
      { tx: 63, ty: 18 },
    ]);
  });
});
