import { describe, expect, it } from 'vitest';
import { TileGrid, TileKind, raycastSolid } from '../src/gameplay/collision/TileGrid';
import type { LevelCheckpoint, LevelData, HookPickup } from '../src/gameplay/level/types';
import { createCh101Level } from '../src/gameplay/level/ch101Level';
import { FIXED_DT, PLAYER_HALF_H, TILE_SIZE } from '../src/gameplay/constants';
import { makeFrameInput, Simulation, type FrameInput, type SimEvent } from '../src/gameplay/Simulation';

const CHAR_TO_KIND: Readonly<Record<string, TileKind>> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
  B: TileKind.Breakable,
};

interface TinyLevelOptions {
  spawn: { x: number; y: number };
  checkpoints?: readonly LevelCheckpoint[];
  hookPickup?: HookPickup;
}

/** Small synthetic level for deterministic opening-mechanic tests. */
function makeTinyLevel(rows: readonly string[], options: TinyLevelOptions): LevelData {
  const cols = rows[0]!.length;
  const tiles: TileKind[] = [];
  for (let ty = 0; ty < rows.length; ty += 1) {
    const row = rows[ty]!;
    expect(row.length, `tiny row ${ty}`).toBe(cols);
    for (const ch of row) {
      const kind = CHAR_TO_KIND[ch];
      if (kind === undefined) throw new Error(`unknown tiny tile '${ch}'`);
      tiles.push(kind);
    }
  }
  const grid = new TileGrid(cols, rows.length, tiles, TILE_SIZE);
  return {
    id: 'tiny-opening',
    name: 'tiny opening',
    grid,
    spawn: { ...options.spawn },
    checkpoints: options.checkpoints ?? [
      { id: 'start', x: options.spawn.x, y: options.spawn.y, hookCollected: false },
    ],
    goalTile: { tx: 0, ty: 0, x: TILE_SIZE / 2, y: TILE_SIZE / 2 },
    widthPx: grid.widthPx,
    heightPx: grid.heightPx,
    ...(options.hookPickup ? { hookPickup: { ...options.hookPickup } } : {}),
  };
}

function advance(
  sim: Simulation,
  frames: number,
  input: FrameInput | ((state: Readonly<ReturnType<Simulation['getState']>>, frame: number) => FrameInput),
): SimEvent[] {
  const events: SimEvent[] = [];
  for (let frame = 0; frame < frames; frame += 1) {
    const snapshot = sim.getState();
    const frameInput = typeof input === 'function' ? input(snapshot, frame) : input;
    sim.advance(FIXED_DT, frameInput);
    events.push(...sim.drainEvents());
  }
  return events;
}

function aimAt(
  state: Readonly<ReturnType<Simulation['getState']>>,
  x: number,
  y: number,
): { aimX: number; aimY: number } {
  return { aimX: x - state.x, aimY: y - state.y };
}

const HOOK_ROWS = Object.freeze([
  '....................',
  '....................',
  '....................',
  '....................',
  '....................',
  '..........A.........',
  '....................',
  '....................',
  '....................',
  '####################',
]);

const HOOK_SPAWN = { x: 40, y: 9 * TILE_SIZE - PLAYER_HALF_H };
const HOOK_ANCHOR = { tx: 10, ty: 5, x: 10 * TILE_SIZE + 8, y: 5 * TILE_SIZE + 8 };

describe('TileGrid Breakable support', () => {
  it('treats Breakable as solid in raycasts, breaks it, and restores it on reset', () => {
    const cols = 5;
    const rows = 5;
    const tiles = new Array<number>(cols * rows).fill(TileKind.Empty);
    tiles[2 * cols + 2] = TileKind.Breakable;
    tiles[1 * cols + 3] = TileKind.Solid;
    const grid = new TileGrid(cols, rows, tiles, TILE_SIZE);

    expect(grid.isBreakable(2, 2)).toBe(true);
    expect(grid.isSolid(2, 2)).toBe(true);
    expect(grid.isAnchor(2, 2)).toBe(false);
    const hit = raycastSolid(grid, 16 + 2, 2 * 16 + 8, 1, 0, 64);
    expect(hit).toMatchObject({ tx: 2, ty: 2, kind: TileKind.Breakable });

    expect(grid.breakTile(2, 2)).toBe(true);
    expect(grid.tileAt(2, 2)).toBe(TileKind.Empty);
    expect(grid.isSolid(2, 2)).toBe(false);
    expect(grid.isBreakable(2, 2)).toBe(false);
    expect(grid.breakTile(2, 2)).toBe(false); // already empty
    expect(grid.breakTile(3, 1)).toBe(false); // normal solid is indestructible
    expect(grid.tileAt(3, 1)).toBe(TileKind.Solid);
    expect(raycastSolid(grid, 16 + 2, 2 * 16 + 8, 1, 0, 64)).toBeNull();

    grid.restoreBreakables();
    expect(grid.tileAt(2, 2)).toBe(TileKind.Breakable);
    expect(grid.isSolid(2, 2)).toBe(true);
    expect(raycastSolid(grid, 16 + 2, 2 * 16 + 8, 1, 0, 64)).toMatchObject({
      tx: 2,
      ty: 2,
      kind: TileKind.Breakable,
    });
    expect(grid.tileAt(3, 1)).toBe(TileKind.Solid);
  });
});

describe('hook-less opening simulation', () => {
  it('starts without the hook: anchors cannot be targeted or attached until the pickup is touched', () => {
    const level = makeTinyLevel(HOOK_ROWS, {
      spawn: HOOK_SPAWN,
      hookPickup: { x: 84, y: HOOK_SPAWN.y, objective: '꼭대기로' },
    });
    const sim = new Simulation(level, FIXED_DT, { maxHp: 5 });
    const start = sim.getState();
    expect(start.hasHook).toBe(false);
    expect(start.objective).toBeNull();
    expect(start.target).toBeNull();

    // Standing short of the pickup: aiming straight at the nearby anchor and
    // pressing/holding grapple does nothing (no target, no attach).
    const beforeEvents = advance(sim, 20, (state) =>
      makeFrameInput({
        ...aimAt(state, HOOK_ANCHOR.x, HOOK_ANCHOR.y),
        grapplePressed: true,
        grappleHeld: true,
      }),
    );
    expect(beforeEvents).toEqual([]);
    expect(sim.getState().hasHook).toBe(false);
    expect(sim.getState().target).toBeNull();
    expect(sim.getState().rope.attached).toBe(false);
    expect(sim.getState().x).toBe(HOOK_SPAWN.x);

    // Walk right over the fallen part: hookPickup fires exactly once.
    const pickupEvents: SimEvent[] = [];
    for (let frame = 0; frame < 120 && !sim.getState().hasHook; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      pickupEvents.push(...sim.drainEvents());
    }
    const state = sim.getState();
    expect(state.hasHook).toBe(true);
    expect(state.objective).toBe('꼭대기로');
    const pickups = pickupEvents.filter((e) => e.type === 'hookPickup');
    expect(pickups).toEqual([
      { type: 'hookPickup', x: 84, y: HOOK_SPAWN.y, objective: '꼭대기로' },
    ]);
    expect(pickupEvents.some((e) => e.type === 'attach' || e.type === 'release')).toBe(false);
    expect(state.x).toBeGreaterThanOrEqual(72);
    expect(state.x).toBeLessThanOrEqual(96);

    // Stop, aim at the anchor: it is now a valid target.
    const idleEvents = advance(sim, 1, (s) => makeFrameInput(aimAt(s, HOOK_ANCHOR.x, HOOK_ANCHOR.y)));
    expect(idleEvents).toEqual([]);
    expect(sim.getState().target).toMatchObject({
      kind: 'anchor',
      tx: HOOK_ANCHOR.tx,
      ty: HOOK_ANCHOR.ty,
      x: HOOK_ANCHOR.x,
      y: HOOK_ANCHOR.y,
    });

    // Press grapple: attaches to the anchor and emits attach.
    const attachEvents = advance(sim, 1, (s) =>
      makeFrameInput({
        ...aimAt(s, HOOK_ANCHOR.x, HOOK_ANCHOR.y),
        grapplePressed: true,
        grappleHeld: true,
      }),
    );
    expect(attachEvents).toContainEqual({ type: 'attach', targetKind: 'anchor' });
    expect(sim.getState().rope.attached).toBe(true);
    expect(sim.getState().rope.targetKind).toBe('anchor');
    expect(sim.getState().rope.anchorTileX).toBe(HOOK_ANCHOR.tx);
    expect(sim.getState().rope.anchorTileY).toBe(HOOK_ANCHOR.ty);

    // Full manual reset wipes the pickup again (spawn checkpoint is hook-less).
    sim.resetRun();
    const reset = sim.getState();
    expect(reset.hasHook).toBe(false);
    expect(reset.objective).toBeNull();
    expect(reset.rope.attached).toBe(false);
    expect(reset.target).toBeNull();
    expect(reset.x).toBe(HOOK_SPAWN.x);
    expect(reset.y).toBe(HOOK_SPAWN.y);
  });

  it('keeps the hook through a hazard respawn and restores it from post-pickup checkpoints', () => {
    const cols = 22;
    const groundRow = 9;
    const rows: string[] = [];
    for (let ty = 0; ty < groundRow; ty += 1) rows.push('.'.repeat(cols));
    // Ground with a hazard pit at col 14 (x 224..240).
    rows.push(`${'#'.repeat(14)}^${'#'.repeat(cols - 15)}`);
    const spawn = { x: 40, y: groundRow * TILE_SIZE - PLAYER_HALF_H };
    const cp1 = { id: 'cp1', x: 10 * TILE_SIZE + 8, y: spawn.y, hookCollected: true };
    const level = makeTinyLevel(rows, {
      spawn,
      checkpoints: [{ id: 'start', x: spawn.x, y: spawn.y, hookCollected: false }, cp1],
      hookPickup: { x: 84, y: spawn.y, objective: '꼭대기로' },
    });

    const sim = new Simulation(level, FIXED_DT, { maxHp: 5 });
    const events: SimEvent[] = [];
    let sawRespawn = false;
    for (let frame = 0; frame < 300 && !sawRespawn; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      for (const event of sim.drainEvents()) {
        events.push(event);
        if (event.type === 'respawn') sawRespawn = true;
      }
    }
    const types = events.map((e) => e.type);
    const pickupIndex = types.indexOf('hookPickup');
    const checkpointIndex = types.indexOf('checkpoint');
    const respawnIndex = types.indexOf('respawn');
    expect(pickupIndex).toBeGreaterThanOrEqual(0);
    expect(checkpointIndex).toBeGreaterThan(pickupIndex);
    expect(respawnIndex).toBeGreaterThan(checkpointIndex);
    expect(events[checkpointIndex]).toEqual({ type: 'checkpoint', index: 1 });
    expect(events[respawnIndex]).toEqual({ type: 'respawn', reason: 'hazard' });
    // Respawned at cp1, still holding the hook and its objective.
    const after = sim.getState();
    expect(after.x).toBe(cp1.x);
    expect(after.y).toBe(cp1.y);
    expect(after.checkpointIndex).toBe(1);
    expect(after.hasHook).toBe(true);
    expect(after.objective).toBe('꼭대기로');
    expect(after.hp).toBe(5);

    // Entering/resuming directly from the post-pickup checkpoint starts with the hook.
    const resumed = new Simulation(level, FIXED_DT, { startCheckpointIndex: 1 });
    expect(resumed.getState().x).toBe(cp1.x);
    expect(resumed.getState().hasHook).toBe(true);
    expect(resumed.getState().objective).toBe('꼭대기로');
    expect(resumed.getState().checkpointIndex).toBe(1);
    resumed.resetRun();
    expect(resumed.getState().hasHook).toBe(true);
    expect(resumed.getState().x).toBe(cp1.x);

    // A full reset on the hook-less start checkpoint (index 0) wipes pickup/hook state.
    sim.resetRun();
    expect(sim.getState().hasHook).toBe(false);
    expect(sim.getState().objective).toBeNull();
    expect(sim.getState().x).toBe(spawn.x);
    expect(sim.getState().checkpointIndex).toBe(0);
  });

  it('starts combat levels without a hookPickup with the hook already available', () => {
    const rows = HOOK_ROWS;
    const level = makeTinyLevel(rows, { spawn: HOOK_SPAWN });
    const sim = new Simulation(level, FIXED_DT);
    expect(sim.getState().hasHook).toBe(true);
    expect(sim.getState().objective).toBeNull();
    expect(level.hookPickup).toBeUndefined();
  });
});

describe('breakable obstacle simulation', () => {
  const COLS = 16;
  const GROUND_ROW = 9;
  const WALL_COL = 6;
  const spawn = { x: 4 * TILE_SIZE + 8, y: GROUND_ROW * TILE_SIZE - PLAYER_HALF_H };

  function makeBreakableLevel(): LevelData {
    const rows: string[] = [];
    for (let ty = 0; ty < GROUND_ROW; ty += 1) {
      let row = '.'.repeat(COLS);
      if (ty === 2) {
        // A high breakable tile well above the player's attack hitbox.
        row = `${'.'.repeat(WALL_COL)}B${'.'.repeat(COLS - WALL_COL - 1)}`;
      }
      if (ty === 7 || ty === 8) {
        // Two-tile-high root wall at col 6.
        row = `${'.'.repeat(WALL_COL)}B${'.'.repeat(COLS - WALL_COL - 1)}`;
      }
      rows.push(row);
    }
    // Ground row 9 with a hazard at col 10 (x 160..176).
    rows.push(`${'#'.repeat(10)}^${'#'.repeat(COLS - 11)}`);
    return makeTinyLevel(rows, { spawn });
  }

  it('blocks movement until an attack shatters overlapping tiles, ignores far tiles, and emits once', () => {
    const level = makeBreakableLevel();
    const sim = new Simulation(level, FIXED_DT, { maxHp: 5 });
    expect(sim.getState().hasHook).toBe(true);
    expect(level.grid.tileAt(WALL_COL, 7)).toBe(TileKind.Breakable);
    expect(level.grid.tileAt(WALL_COL, 8)).toBe(TileKind.Breakable);
    expect(level.grid.tileAt(WALL_COL, 2)).toBe(TileKind.Breakable);

    // Running right is stopped by the intact root wall (col 6 left edge x=96).
    advance(sim, 90, makeFrameInput({ moveX: 1 }));
    const blocked = sim.getState();
    expect(blocked.x).toBeLessThanOrEqual(96 - 5 + 0.01);
    expect(blocked.x).toBeGreaterThan(88);
    expect(blocked.grounded).toBe(true);
    expect(level.grid.tileAt(WALL_COL, 7)).toBe(TileKind.Breakable);
    expect(level.grid.tileAt(WALL_COL, 8)).toBe(TileKind.Breakable);

    // First attack press, then let the 3-step combo timeline resolve.
    const breakEvents: SimEvent[] = [];
    sim.advance(FIXED_DT, makeFrameInput({ moveX: 1, attackPressed: true }));
    breakEvents.push(...sim.drainEvents());
    breakEvents.push(...advance(sim, 30, makeFrameInput()));
    const hits = breakEvents.filter(
      (e): e is Extract<SimEvent, { type: 'breakableBroken' }> => e.type === 'breakableBroken',
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]!.tiles).toEqual([
      { tx: WALL_COL, ty: 7 },
      { tx: WALL_COL, ty: 8 },
    ]);
    expect(hits[0]!.x).toBe(WALL_COL * TILE_SIZE + 8);
    expect(hits[0]!.y).toBe(128); // average of row 7 (120) and row 8 (136) tile centers
    expect(level.grid.tileAt(WALL_COL, 7)).toBe(TileKind.Empty);
    expect(level.grid.tileAt(WALL_COL, 8)).toBe(TileKind.Empty);
    expect(level.grid.isSolid(WALL_COL, 7)).toBe(false);
    expect(level.grid.isSolid(WALL_COL, 8)).toBe(false);
    // The high breakable tile is outside the hitbox and stays intact.
    expect(level.grid.tileAt(WALL_COL, 2)).toBe(TileKind.Breakable);

    // Repeated attacks on now-empty space emit no more breakableBroken events.
    const repeatEvents: SimEvent[] = [];
    sim.advance(FIXED_DT, makeFrameInput({ moveX: 1, attackPressed: true }));
    repeatEvents.push(...sim.drainEvents());
    repeatEvents.push(...advance(sim, 30, makeFrameInput()));
    expect(repeatEvents.some((e) => e.type === 'breakableBroken')).toBe(false);

    // The opening is now walkable: run right through col 6 and fall into the hazard at col 10.
    const events: SimEvent[] = [];
    let passedWall = false;
    let respawn: Extract<SimEvent, { type: 'respawn' }> | null = null;
    for (let frame = 0; frame < 120 && respawn === null; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      if (sim.getState().x > 125) passedWall = true;
      for (const event of sim.drainEvents()) {
        events.push(event);
        if (event.type === 'respawn') respawn = event;
      }
    }
    expect(passedWall).toBe(true);
    expect(respawn).toEqual({ type: 'respawn', reason: 'hazard' });
    expect(sim.getState().x).toBe(spawn.x);
    expect(sim.getState().y).toBe(spawn.y);
    expect(sim.getState().checkpointIndex).toBe(0);
    // Respawn does NOT rebuild already-broken obstacles.
    expect(level.grid.tileAt(WALL_COL, 7)).toBe(TileKind.Empty);
    expect(level.grid.tileAt(WALL_COL, 8)).toBe(TileKind.Empty);
    expect(level.grid.tileAt(WALL_COL, 2)).toBe(TileKind.Breakable);
  });

  it('restores all broken obstacles on a full resetRun()', () => {
    const level = makeBreakableLevel();
    const sim = new Simulation(level, FIXED_DT, { maxHp: 5 });
    advance(sim, 90, makeFrameInput({ moveX: 1 }));
    sim.advance(FIXED_DT, makeFrameInput({ moveX: 1, attackPressed: true }));
    sim.drainEvents();
    advance(sim, 30, makeFrameInput());
    expect(level.grid.tileAt(WALL_COL, 7)).toBe(TileKind.Empty);
    expect(level.grid.tileAt(WALL_COL, 8)).toBe(TileKind.Empty);

    sim.resetRun();
    expect(level.grid.tileAt(WALL_COL, 7)).toBe(TileKind.Breakable);
    expect(level.grid.tileAt(WALL_COL, 8)).toBe(TileKind.Breakable);
    expect(level.grid.isSolid(WALL_COL, 7)).toBe(true);
    expect(level.grid.tileAt(WALL_COL, 2)).toBe(TileKind.Breakable);
    expect(sim.getState().x).toBe(spawn.x);
    expect(sim.getState().hasHook).toBe(true);
  });
});

describe('CH.1-01 real-level checkpoint hook state', () => {
  it('starts hook-less at checkpoint 0 and with the hook from cp-hook (index 1) onward', () => {
    const fresh = new Simulation(createCh101Level(), FIXED_DT, { maxHp: 5 });
    expect(fresh.getState().hasHook).toBe(false);
    expect(fresh.getState().objective).toBeNull();
    expect(fresh.getState().x).toBe(72);
    expect(fresh.getState().y).toBe(373);
    expect(fresh.getState().checkpointIndex).toBe(0);

    const fromCpHook = new Simulation(createCh101Level(), FIXED_DT, {
      maxHp: 5,
      startCheckpointIndex: 1,
    });
    expect(fromCpHook.getState().hasHook).toBe(true);
    expect(fromCpHook.getState().objective).toBe('높은 곳의 출구로');
    expect(fromCpHook.getState().x).toBe(904);
    expect(fromCpHook.getState().y).toBe(373);
    expect(fromCpHook.getState().checkpointIndex).toBe(1);

    const fromHill = new Simulation(createCh101Level(), FIXED_DT, {
      maxHp: 5,
      startCheckpointIndex: 3,
    });
    expect(fromHill.getState().hasHook).toBe(true);
    expect(fromHill.getState().objective).toBe('높은 곳의 출구로');
    expect(fromHill.getState().x).toBe(1480);
    expect(fromHill.getState().y).toBe(133);
    expect(fromHill.getState().checkpointIndex).toBe(3);

    // Fresh reset at index 0 returns to the hook-less start.
    fresh.resetRun();
    expect(fresh.getState().hasHook).toBe(false);
    expect(fresh.getState().objective).toBeNull();
    expect(fresh.getState().x).toBe(72);
  });
});
