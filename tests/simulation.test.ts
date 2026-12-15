import { describe, expect, it } from 'vitest';
import { TileGrid, TileKind } from '../src/gameplay/collision/TileGrid';
import {
  COYOTE_TIME,
  DASH_END_SPEED,
  DASH_SPEED,
  FIXED_DT,
  JUMP_SPEED,
  MAX_FRAME_DELTA,
  MAX_STEPS_PER_FRAME,
  ROPE_MIN_LENGTH,
  RUN_SPEED,
  TILE_SIZE,
} from '../src/gameplay/constants';
import type { LevelCheckpoint, LevelData } from '../src/gameplay/level/testLevel';
import { makeFrameInput, Simulation, type FrameInput, type SimEvent } from '../src/gameplay/Simulation';

const CHAR_TO_TILE: Record<string, TileKind> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
};

interface BuildMeta {
  spawn: { x: number; y: number };
  checkpoints?: LevelCheckpoint[];
  goal?: { tx: number; ty: number };
}

function buildLevel(rows: readonly string[], meta: BuildMeta): LevelData {
  const cols = rows[0]?.length ?? 0;
  const tiles: TileKind[] = [];
  for (const row of rows) {
    expect(row.length).toBe(cols);
    for (const ch of row) {
      const kind = CHAR_TO_TILE[ch];
      if (kind === undefined) throw new Error(`Unknown test tile: ${ch}`);
      tiles.push(kind);
    }
  }
  const grid = new TileGrid(cols, rows.length, tiles, TILE_SIZE);
  const checkpoints: LevelCheckpoint[] = meta.checkpoints ?? [
    { id: 'start', x: meta.spawn.x, y: meta.spawn.y },
  ];
  const goalTile = meta.goal
    ? { tx: meta.goal.tx, ty: meta.goal.ty, x: meta.goal.tx * TILE_SIZE + 8, y: meta.goal.ty * TILE_SIZE + 8 }
    : { tx: -1, ty: -1, x: -8, y: -8 };
  return {
    id: 'test',
    name: 'test',
    grid,
    spawn: meta.spawn,
    checkpoints,
    goalTile,
    widthPx: grid.widthPx,
    heightPx: grid.heightPx,
  };
}

function flatRows(cols = 24, rows = 12, groundRow = 10): string[] {
  const out: string[] = [];
  for (let y = 0; y < rows; y += 1) out.push(y >= groundRow ? '#'.repeat(cols) : '.'.repeat(cols));
  return out;
}

/** Flat 24x12 ground at rows 10-11; ground top y=160, standing center y=149. */
function flatLevel(spawnX = 40): LevelData {
  return buildLevel(flatRows(), { spawn: { x: spawnX, y: 149 } });
}

function run(sim: Simulation, input: Partial<FrameInput> = {}, frames = 1): void {
  for (let i = 0; i < frames; i += 1) sim.advance(FIXED_DT, makeFrameInput(input));
}

function drain(sim: Simulation): SimEvent[] {
  return sim.drainEvents();
}

describe('Simulation movement and jumping', () => {
  it('rests on the floor without sinking and accumulates fixed-step time', () => {
    const sim = new Simulation(flatLevel());
    run(sim, {}, 30);
    const s = sim.getState();
    expect(s.grounded).toBe(true);
    expect(s.state).toBe('grounded');
    expect(s.x).toBeCloseTo(40, 3);
    expect(s.y).toBeCloseTo(149, 2);
    expect(s.vx).toBe(0);
    expect(s.vy).toBe(0);
    expect(s.elapsed).toBeCloseTo(0.5, 5);
  });

  it('accelerates to run speed, faces the input direction and decelerates to a stop', () => {
    const sim = new Simulation(flatLevel());
    run(sim, { moveX: 1 }, 30);
    let s = sim.getState();
    expect(s.facing).toBe(1);
    expect(s.vx).toBeCloseTo(RUN_SPEED, 1);
    expect(s.x).toBeGreaterThan(70);

    run(sim, { moveX: 0 }, 12);
    s = sim.getState();
    expect(Math.abs(s.vx)).toBeLessThan(1);

    run(sim, { moveX: -1 }, 30);
    s = sim.getState();
    expect(s.facing).toBe(-1);
    expect(s.vx).toBeCloseTo(-RUN_SPEED, 1);
  });

  it('jumps to the expected apex, cuts height on early release and lands with events', () => {
    const level = flatLevel();
    const sim = new Simulation(level);
    let minY = sim.getState().y;
    sim.advance(FIXED_DT, makeFrameInput({ jumpPressed: true, jumpHeld: true }));
    for (let i = 0; i < 90; i += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ jumpHeld: true }));
      minY = Math.min(minY, sim.getState().y);
      if (sim.getState().grounded) break;
    }
    const apex = 149 - minY;
    const expectedApex = (JUMP_SPEED * JUMP_SPEED) / (2 * 780);
    expect(apex).toBeGreaterThan(expectedApex - 6);
    expect(apex).toBeLessThan(expectedApex + 4);
    const events = drain(sim);
    expect(events.some((e) => e.type === 'jump')).toBe(true);
    expect(events.some((e) => e.type === 'land')).toBe(true);
    expect(sim.getState().grounded).toBe(true);

    // Short hop: releasing jump on the second frame cuts upward velocity once.
    const shortSim = new Simulation(level);
    let shortMinY = shortSim.getState().y;
    shortSim.advance(FIXED_DT, makeFrameInput({ jumpPressed: true, jumpHeld: true }));
    shortSim.advance(FIXED_DT, makeFrameInput({ jumpHeld: false }));
    for (let i = 0; i < 60; i += 1) {
      shortSim.advance(FIXED_DT, makeFrameInput());
      shortMinY = Math.min(shortMinY, shortSim.getState().y);
      if (shortSim.getState().grounded) break;
    }
    const shortApex = 149 - shortMinY;
    expect(shortApex).toBeGreaterThan(4);
    expect(shortApex).toBeLessThan(apex * 0.6);
  });

  it('allows a coyote-time jump just after leaving a ledge but not later', () => {
    const rows = flatRows();
    for (let y = 10; y < 12; y += 1) rows[y] = '######' + '.'.repeat(18);
    const level = buildLevel(rows, { spawn: { x: 56, y: 149 } });

    const sim = new Simulation(level);
    sim.drainEvents();
    let guard = 0;
    while (sim.getState().grounded && guard < 90) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      guard += 1;
    }
    expect(sim.getState().grounded).toBe(false);
    sim.drainEvents();
    sim.advance(FIXED_DT, makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true }));
    expect(sim.getState().vy).toBeLessThan(-200);
    expect(drain(sim).some((e) => e.type === 'jump')).toBe(true);

    const late = new Simulation(level);
    guard = 0;
    while (late.getState().grounded && guard < 90) {
      late.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      guard += 1;
    }
    // Coyote window is 0.09s (~5.4 steps); 9 more airborne frames exceed it.
    run(late, { moveX: 1 }, Math.ceil(COYOTE_TIME / FIXED_DT) + 3);
    late.drainEvents();
    late.advance(FIXED_DT, makeFrameInput({ moveX: 1, jumpPressed: true, jumpHeld: true }));
    expect(drain(late).some((e) => e.type === 'jump')).toBe(false);
    expect(late.getState().vy).toBeGreaterThan(0);
  });

  it('buffers a jump pressed a few frames before landing', () => {
    const level = flatLevel();

    const baseline = new Simulation(level);
    baseline.advance(FIXED_DT, makeFrameInput({ jumpPressed: true, jumpHeld: true }));
    let frame = 1;
    while (!baseline.getState().grounded && frame < 120) {
      baseline.advance(FIXED_DT, makeFrameInput({ jumpHeld: true }));
      frame += 1;
    }
    const landingFrame = frame;
    expect(landingFrame).toBeGreaterThan(20);

    const sim = new Simulation(level);
    sim.advance(FIXED_DT, makeFrameInput({ jumpPressed: true, jumpHeld: true }));
    for (let f = 1; f < landingFrame - 3; f += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ jumpHeld: true }));
    }
    sim.drainEvents();
    // Press jump 3 frames before the normal landing frame: within the 0.1s buffer.
    sim.advance(FIXED_DT, makeFrameInput({ jumpHeld: true, jumpPressed: true }));
    for (let f = landingFrame - 2; f <= landingFrame + 1; f += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ jumpHeld: true }));
    }
    const events = sim.drainEvents();
    expect(events.filter((e) => e.type === 'jump')).toHaveLength(1);
    expect(sim.getState().grounded).toBe(false);
    expect(sim.getState().vy).toBeLessThan(0);
  });
});

describe('Simulation dash', () => {
  it('dashes at dash speed, ends at dash end speed and covers the expected distance', () => {
    const sim = new Simulation(flatLevel());
    sim.advance(FIXED_DT, makeFrameInput({ dashPressed: true }));
    let s = sim.getState();
    expect(s.state).toBe('dashing');
    expect(s.vx).toBeCloseTo(DASH_SPEED, 3);

    // Dash lasts 0.14s: 8 more frames still dashing, the 10th total frame ends it.
    run(sim, {}, 8);
    s = sim.getState();
    expect(s.state).toBe('dashing');
    expect(s.vx).toBeCloseTo(DASH_SPEED, 3);

    sim.advance(FIXED_DT, makeFrameInput());
    s = sim.getState();
    expect(s.state).not.toBe('dashing');
    expect(s.vx).toBeCloseTo(DASH_END_SPEED, 1);
    expect(s.x - 40).toBeGreaterThan(32);
    expect(s.x - 40).toBeLessThan(48);
    expect(drain(sim).some((e) => e.type === 'dash')).toBe(true);
  });

  it('keeps fast retained momentum in the air when holding forward, but still air-brakes on reverse input', () => {
    const rows = Array.from({ length: 40 }, () => '.'.repeat(24));
    rows[4] = '######' + '.'.repeat(18);
    const level = buildLevel(rows, { spawn: { x: 56, y: 53 } });

    const afterAirDash = (): Simulation => {
      const sim = new Simulation(level);
      let guard = 0;
      while (sim.getState().grounded && guard < 120) {
        sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
        guard += 1;
      }
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1, dashPressed: true }));
      // 8 more dash frames, then the 10th step ends the dash at DASH_END_SPEED.
      for (let i = 0; i < 9; i += 1) sim.advance(FIXED_DT, makeFrameInput());
      return sim;
    };

    const forward = afterAirDash();
    const start = forward.getState();
    expect(start.grounded).toBe(false);
    expect(start.state).not.toBe('dashing');
    expect(start.vx).toBeCloseTo(DASH_END_SPEED, 1);
    run(forward, { moveX: 1 }, 10);
    expect(forward.getState().grounded).toBe(false);
    expect(forward.getState().vx).toBeGreaterThan(start.vx - 0.5);

    const reverse = afterAirDash();
    run(reverse, { moveX: -1 }, 10);
    expect(reverse.getState().vx).toBeLessThan(start.vx - 40);
  });

  it('allows only one air dash until landing', () => {
    // Tall open pit with a small starting ledge at row 4.
    const rows = Array.from({ length: 40 }, () => '.'.repeat(24));
    rows[4] = '######' + '.'.repeat(18);
    const level = buildLevel(rows, { spawn: { x: 56, y: 53 } });
    const sim = new Simulation(level);

    let guard = 0;
    while (sim.getState().grounded && guard < 120) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      guard += 1;
    }
    expect(sim.getState().grounded).toBe(false);
    sim.drainEvents();

    sim.advance(FIXED_DT, makeFrameInput({ moveX: 1, dashPressed: true }));
    expect(sim.getState().state).toBe('dashing');
    expect(sim.getState().airDashAvailable).toBe(false);
    sim.drainEvents();

    // Wait out the dash and full cooldown while still falling through the pit.
    run(sim, {}, 24);
    expect(sim.getState().grounded).toBe(false);
    expect(sim.getState().airDashAvailable).toBe(false);
    expect(sim.getState().dashCooldown).toBe(0);

    sim.advance(FIXED_DT, makeFrameInput({ dashPressed: true }));
    expect(sim.getState().state).not.toBe('dashing');
    expect(drain(sim).some((e) => e.type === 'dash')).toBe(false);
  });
});

describe('Simulation grapple and rope', () => {
  it('attaches to an anchor, reels in, pumps a swing and releases with momentum', () => {
    // Open level: player hangs in mid-air from an anchor 70px above.
    const rows = Array.from({ length: 20 }, () => '.'.repeat(24));
    rows[2] = '.'.repeat(7) + 'A' + '.'.repeat(16);
    const level = buildLevel(rows, { spawn: { x: 120, y: 110 } });
    const sim = new Simulation(level);
    sim.drainEvents();

    sim.advance(FIXED_DT, makeFrameInput({ grapplePressed: true, grappleHeld: true, aimX: 0, aimY: -1 }));
    let s = sim.getState();
    expect(s.rope.attached).toBe(true);
    expect(s.rope.targetKind).toBe('anchor');
    expect(s.rope.anchorX).toBeCloseTo(120, 3);
    expect(s.rope.anchorY).toBeCloseTo(40, 3);
    expect(s.rope.length).toBeCloseTo(70, 2);
    expect(s.state).toBe('swinging');
    expect(s.y).toBeCloseTo(110, 1);
    expect(drain(sim).some((e) => e.type === 'attach' && e.targetKind === 'anchor')).toBe(true);

    // Pump the swing to the right; the rope constraint must hold every frame.
    let maxDistanceError = 0;
    for (let i = 0; i < 30; i += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ grappleHeld: true, moveX: 1 }));
      const cur = sim.getState();
      const dist = Math.hypot(cur.x - cur.rope.anchorX, cur.y - cur.rope.anchorY);
      maxDistanceError = Math.max(maxDistanceError, dist - cur.rope.length);
    }
    s = sim.getState();
    expect(maxDistanceError).toBeLessThan(0.05);
    expect(s.vx).toBeGreaterThan(30);
    expect(s.x).toBeGreaterThan(120);
    expect(s.rope.taut).toBe(true);

    // Release: rope detaches and the tangential velocity carries over. No
    // horizontal force acts on the release step, so vx must stay unchanged.
    const vxBefore = s.vx;
    const speedBefore = Math.hypot(s.vx, s.vy);
    sim.drainEvents();
    sim.advance(FIXED_DT, makeFrameInput({}));
    s = sim.getState();
    expect(s.rope.attached).toBe(false);
    expect(s.state).not.toBe('swinging');
    expect(drain(sim).some((e) => e.type === 'release')).toBe(true);
    expect(s.vx).toBeCloseTo(vxBefore, 5);
    expect(Math.hypot(s.vx, s.vy)).toBeGreaterThan(speedBefore * 0.85);

    // Separately: reeling in to the minimum rope length lifts the player.
    const reelSim = new Simulation(level);
    reelSim.advance(FIXED_DT, makeFrameInput({ grapplePressed: true, grappleHeld: true, aimX: 0, aimY: -1 }));
    run(reelSim, { grappleHeld: true, reel: -1 }, 24);
    const reeled = reelSim.getState();
    expect(reeled.rope.length).toBeCloseTo(ROPE_MIN_LENGTH, 5);
    expect(reeled.y).toBeLessThan(100);
    expect(reeled.state).toBe('swinging');
    expect(
      Math.hypot(reeled.x - reeled.rope.anchorX, reeled.y - reeled.rope.anchorY),
    ).toBeLessThanOrEqual(ROPE_MIN_LENGTH + 0.05);
  });

  it('attaches to plain surfaces hit by the aim ray, offset outside the surface', () => {
    // Solid ceiling row 0 and floor row 13; player floats at y=100.
    const rows = Array.from({ length: 14 }, () => '.'.repeat(16));
    rows[0] = '#'.repeat(16);
    rows[13] = '#'.repeat(16);
    const level = buildLevel(rows, { spawn: { x: 120, y: 100 } });
    const sim = new Simulation(level);
    sim.drainEvents();

    sim.advance(FIXED_DT, makeFrameInput({ grapplePressed: true, grappleHeld: true, aimX: 0, aimY: -1 }));
    const s = sim.getState();
    expect(s.rope.attached).toBe(true);
    expect(s.rope.targetKind).toBe('surface');
    expect(s.rope.anchorX).toBeCloseTo(120, 3);
    expect(s.rope.anchorY).toBeCloseTo(18, 3); // ceiling underside y=16 + 2px offset
    expect(s.rope.length).toBeCloseTo(82, 2);
    expect(s.state).toBe('swinging');
    expect(s.y).toBeCloseTo(100, 1);
    expect(Math.hypot(s.x - s.rope.anchorX, s.y - s.rope.anchorY)).toBeLessThanOrEqual(s.rope.length + 0.05);
  });

  it('does not attach when the aim ray has no target', () => {
    const sim = new Simulation(flatLevel());
    sim.advance(FIXED_DT, makeFrameInput({ grapplePressed: true, grappleHeld: true, aimX: 0, aimY: -1 }));
    expect(sim.getState().rope.attached).toBe(false);
    expect(sim.getState().target).toBeNull();
    expect(drain(sim).some((e) => e.type === 'attach')).toBe(false);
  });
});

describe('Simulation checkpoints, hazards and goals', () => {
  it('activates a checkpoint, respawns there on a hazard and keeps the run timer', () => {
    const rows = flatRows();
    rows[9] = '.........^..............'; // hazard at col 9, overlapping the standing body
    const level = buildLevel(rows, {
      spawn: { x: 40, y: 149 },
      checkpoints: [
        { id: 'start', x: 40, y: 149 },
        { id: 'cp1', x: 120, y: 149 },
      ],
    });
    const sim = new Simulation(level);
    sim.drainEvents();

    let sawCheckpoint = false;
    let respawnReason: string | null = null;
    let frames = 0;
    while (frames < 240 && respawnReason === null) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      frames += 1;
      for (const event of sim.drainEvents()) {
        if (event.type === 'checkpoint' && event.index === 1) sawCheckpoint = true;
        if (event.type === 'respawn') respawnReason = event.reason;
      }
    }

    expect(sawCheckpoint).toBe(true);
    expect(respawnReason).toBe('hazard');
    const s = sim.getState();
    expect(s.checkpointIndex).toBe(1);
    expect(s.x).toBeCloseTo(120, 3);
    expect(s.y).toBeCloseTo(149, 2);
    expect(s.grounded).toBe(true);
    expect(s.rope.attached).toBe(false);
    expect(s.elapsed).toBeGreaterThan(0.2);
  });

  it('finishes the course at the goal tile, freezes the state and can be reset', () => {
    const rows = flatRows(28, 12, 10);
    rows[9] = '............G...............'; // goal at col 12
    const level = buildLevel(rows, { spawn: { x: 40, y: 149 }, goal: { tx: 12, ty: 9 } });
    const sim = new Simulation(level);
    sim.drainEvents();

    let goalEventTime: number | null = null;
    for (let i = 0; i < 240 && goalEventTime === null; i += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      for (const event of sim.drainEvents()) {
        if (event.type === 'goal') goalEventTime = event.time;
      }
    }

    expect(goalEventTime).not.toBeNull();
    const finished = sim.getState();
    expect(finished.finished).toBe(true);
    expect(finished.finishTime).toBeCloseTo(goalEventTime ?? -1, 5);
    expect(finished.finishTime).toBeGreaterThan(0.3);
    const frozenX = finished.x;
    const frozenElapsed = finished.elapsed;

    // Inputs are ignored while frozen.
    run(sim, { moveX: -1, jumpPressed: true, jumpHeld: true }, 20);
    expect(sim.getState().x).toBe(frozenX);
    expect(sim.getState().elapsed).toBe(frozenElapsed);
    expect(sim.getState().finished).toBe(true);

    // R resets the whole run and emits a manual respawn.
    sim.advance(FIXED_DT, makeFrameInput({ respawnPressed: true }));
    const events = drain(sim);
    expect(events.some((e) => e.type === 'respawn' && e.reason === 'manual')).toBe(true);
    const reset = sim.getState();
    expect(reset.finished).toBe(false);
    expect(reset.finishTime).toBeNull();
    expect(reset.elapsed).toBe(0);
    expect(reset.x).toBeCloseTo(40, 3);
    expect(reset.y).toBeCloseTo(149, 2);
    expect(reset.checkpointIndex).toBe(0);
  });
});

describe('Simulation fixed timestep', () => {
  it('accumulates steps, clamps huge frames and latches presses across zero-step frames', () => {
    const sim = new Simulation(flatLevel());
    sim.advance(0.04, makeFrameInput());
    expect(sim.getLastStepCount()).toBe(2);
    expect(sim.getState().elapsed).toBeCloseTo(2 * FIXED_DT, 5);
    expect(sim.getAlpha()).toBeGreaterThan(0.3);
    expect(sim.getAlpha()).toBeLessThan(0.5);

    const elapsedBefore = sim.getState().elapsed;
    sim.advance(0.002, makeFrameInput());
    expect(sim.getLastStepCount()).toBe(0);
    expect(sim.getState().elapsed).toBe(elapsedBefore);

    // A press that arrives on a frame with no fixed step must survive to the next step.
    sim.advance(0.004, makeFrameInput({ jumpPressed: true, jumpHeld: true }));
    expect(sim.getLastStepCount()).toBe(0);
    sim.advance(0.006, makeFrameInput({ jumpHeld: true }));
    expect(sim.getLastStepCount()).toBe(1);
    expect(drain(sim).some((e) => e.type === 'jump')).toBe(true);

    const big = new Simulation(flatLevel());
    big.advance(10, makeFrameInput());
    expect(big.getLastStepCount()).toBe(MAX_STEPS_PER_FRAME);
    expect(big.getState().elapsed).toBeCloseTo(MAX_FRAME_DELTA, 5);
  });

  it('interpolates render positions between fixed steps while moving', () => {
    const sim = new Simulation(flatLevel());
    run(sim, { moveX: 1 }, 20);
    sim.advance(0.004, makeFrameInput({ moveX: 1 })); // less than one step
    expect(sim.getLastStepCount()).toBe(0);
    const current = sim.getState();
    const alpha = sim.getAlpha();
    expect(alpha).toBeGreaterThan(0.2);
    expect(alpha).toBeLessThan(0.3);
    const rendered = sim.getRenderPosition();
    expect(rendered.x).toBeLessThan(current.x);
    expect(current.x - rendered.x).toBeLessThan(2.5);
  });
});
