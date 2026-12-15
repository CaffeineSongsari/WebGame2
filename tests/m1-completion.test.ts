import { describe, expect, it } from 'vitest';
import {
  FIXED_DT,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  TILE_SIZE,
} from '../src/gameplay/constants';
import { createTestLevel } from '../src/gameplay/level/testLevel';
import {
  makeFrameInput,
  Simulation,
  type FrameInput,
  type SimEvent,
} from '../src/gameplay/Simulation';
import {
  createM1Bot,
  M1_ROUTE_ANCHORS,
} from './helpers/m1-route';

/** Upper bound for simulated time: the bot route finishes in under 10 seconds. */
const MAX_FRAMES = 60 * 30;
const FINISH_TIME_BUDGET_S = 30;
/** Ground contact leaves a 1e-6px collision skin, so standing y checks use a small tolerance. */
const STAND_EPS = 1e-3;

interface TimedEvent {
  frame: number;
  time: number;
  event: SimEvent;
}

interface PathSample {
  frame: number;
  x: number;
  y: number;
  grounded: boolean;
  ropeAttached: boolean;
  anchorX: number;
  anchorY: number;
  checkpointIndex: number;
}

interface RunRecord {
  sim: Simulation;
  events: TimedEvent[];
  path: PathSample[];
  inputs: FrameInput[];
}

function runCourse(): RunRecord {
  const sim = new Simulation(createTestLevel());
  const bot = createM1Bot();
  const events: TimedEvent[] = [];
  const path: PathSample[] = [];
  const inputs: FrameInput[] = [];

  for (let frame = 0; frame < MAX_FRAMES && !sim.getState().finished; frame += 1) {
    const input = makeFrameInput(bot.next(sim.getState()));
    inputs.push(input);
    sim.advance(FIXED_DT, input);

    const snapshot = sim.getState();
    for (const event of sim.drainEvents()) {
      events.push({ frame, time: snapshot.elapsed, event });
    }
    path.push({
      frame,
      x: snapshot.x,
      y: snapshot.y,
      grounded: snapshot.grounded,
      ropeAttached: snapshot.rope.attached,
      anchorX: snapshot.rope.anchorX,
      anchorY: snapshot.rope.anchorY,
      checkpointIndex: snapshot.checkpointIndex,
    });
  }

  return { sim, events, path, inputs };
}

function checkpointIndex(event: SimEvent): number | null {
  return event.type === 'checkpoint' ? event.index : null;
}

describe('M1 test course completion', () => {
  it('reaches the goal from spawn with checkpoints 1 and 2 and no respawns', () => {
    const run = runCourse();
    const { sim, events, path } = run;
    const level = createTestLevel();
    const state = sim.getState();

    // --- goal event and finish time ---------------------------------------
    expect(state.finished).toBe(true);
    const finishTime = state.finishTime;
    expect(finishTime).not.toBeNull();
    if (finishTime === null) throw new Error('expected the run to have a finish time');
    expect(finishTime).toBeGreaterThan(0);
    expect(finishTime).toBeLessThan(FINISH_TIME_BUDGET_S);
    // The loop stops on the goal step, so steps * dt must match the run timer.
    expect(finishTime).toBeCloseTo(path.length * FIXED_DT, 9);

    const goalEvents = events.filter((e) => e.event.type === 'goal');
    expect(goalEvents).toHaveLength(1);
    const goal = goalEvents[0]!;
    expect(goal.event.type).toBe('goal');
    if (goal.event.type === 'goal') {
      expect(goal.event.time).toBe(finishTime);
    }
    expect(goal.time).toBeCloseTo(finishTime, 10);
    expect(goal.frame).toBe(path.length - 1);

    // --- finish state: standing on the tower top overlapping the goal tile --
    const goalTile = level.goalTile;
    const towerTopStandY = 13 * TILE_SIZE - PLAYER_HALF_H;
    expect(goalTile.tx).toBe(60);
    expect(goalTile.ty).toBe(12);
    const onTowerTop = (p: PathSample): boolean =>
      p.grounded && Math.abs(p.y - towerTopStandY) < STAND_EPS;
    expect(state.grounded).toBe(true);
    expect(state.state).toBe('grounded');
    expect(Math.abs(state.y - towerTopStandY)).toBeLessThan(STAND_EPS);
    // 10x22 player AABB overlaps the goal tile horizontally and vertically.
    expect(state.x + PLAYER_HALF_W).toBeGreaterThan(goalTile.tx * TILE_SIZE);
    expect(state.x - PLAYER_HALF_W).toBeLessThan((goalTile.tx + 1) * TILE_SIZE);
    expect(state.y - PLAYER_HALF_H).toBeLessThan((goalTile.ty + 1) * TILE_SIZE);
    expect(state.y + PLAYER_HALF_H).toBeGreaterThan(goalTile.ty * TILE_SIZE);

    // The bot actually lands on the tower top (cols 56..63) before walking into the goal.
    const towerTopSamples = path.filter(onTowerTop);
    expect(towerTopSamples.some((p) => p.frame < goal.frame && p.x > 56 * TILE_SIZE)).toBe(true);
    expect(towerTopSamples.some((p) => p.x < goalTile.x)).toBe(true);
    const towerLandings = events.filter(
      (e) => e.event.type === 'land' && e.frame < goal.frame && onTowerTop(path[e.frame]!),
    );
    expect(towerLandings.length).toBeGreaterThan(0);
    expect(towerLandings[towerLandings.length - 1]!.frame).toBeLessThan(goal.frame);

    // --- checkpoints 1 and 2, in order, before the goal ----------------------
    const checkpointEvents = events.filter((e) => e.event.type === 'checkpoint');
    expect(checkpointEvents.map((e) => checkpointIndex(e.event))).toEqual([1, 2]);
    expect(state.checkpointIndex).toBe(2);
    for (const cpEvent of checkpointEvents) {
      const index = checkpointIndex(cpEvent.event)!;
      const cp = level.checkpoints[index]!;
      const sample = path[cpEvent.frame]!;
      expect(cpEvent.frame).toBeLessThan(goal.frame);
      expect(sample.grounded).toBe(true);
      expect(Math.abs(sample.x - cp.x)).toBeLessThanOrEqual(10);
      expect(Math.abs(sample.y - cp.y)).toBeLessThanOrEqual(3);
      expect(sample.checkpointIndex).toBe(index);
    }

    // --- no respawns of any kind (no hazard, fall or manual resets) ---------
    expect(events.filter((e) => e.event.type === 'respawn')).toEqual([]);

    // --- grapple usage: five anchor hooks, no surface hooks ------------------
    const attachEvents = events.filter((e) => e.event.type === 'attach');
    expect(attachEvents).toHaveLength(5);
    expect(
      attachEvents.every((e) => e.event.type === 'attach' && e.event.targetKind === 'anchor'),
    ).toBe(true);
    expect(events.filter((e) => e.event.type === 'release')).toHaveLength(5);
    expect(events.some((e) => e.event.type === 'dash')).toBe(true);

    const anchorsUsed = new Map<string, { x: number; y: number }>();
    for (const sample of path) {
      if (!sample.ropeAttached) continue;
      anchorsUsed.set(`${sample.anchorX},${sample.anchorY}`, {
        x: sample.anchorX,
        y: sample.anchorY,
      });
    }
    const expectedAnchors = Object.values(M1_ROUTE_ANCHORS);
    expect(anchorsUsed.size).toBe(expectedAnchors.length);
    for (const anchor of expectedAnchors) {
      expect(anchorsUsed.get(`${anchor.x},${anchor.y}`)).toEqual(anchor);
      // Every hook point is the center of an actual anchor tile in the level.
      expect(level.grid.anchors.some((a) => a.x === anchor.x && a.y === anchor.y)).toBe(true);
    }

    // --- path visits every intended major area ------------------------------
    // Gap 1 (cols 11..19 = px 176..320): crossed in the air, past the far edge.
    const overGap1 = path.filter((p) => !p.grounded && p.x > 176 && p.x < 320);
    expect(overGap1.length).toBeGreaterThan(10);
    expect(Math.min(...overGap1.map((p) => p.x))).toBeLessThan(240);
    expect(Math.max(...overGap1.map((p) => p.x))).toBeGreaterThan(310);

    // Mid platform (cols 20..27, top row 22 -> stand y = 341), runs to the takeoff.
    const midPlatform = path.filter(
      (p) => p.grounded && Math.abs(p.y - (22 * TILE_SIZE - PLAYER_HALF_H)) < STAND_EPS,
    );
    expect(midPlatform.length).toBeGreaterThan(5);
    expect(Math.max(...midPlatform.map((p) => p.x))).toBeGreaterThan(430);

    // Gap 2 (cols 28..44 = px 448..720): crossed in the air, past the far edge.
    const overGap2 = path.filter((p) => !p.grounded && p.x > 448 && p.x < 720);
    expect(overGap2.length).toBeGreaterThan(30);
    expect(Math.min(...overGap2.map((p) => p.x))).toBeLessThan(540);
    expect(Math.max(...overGap2.map((p) => p.x))).toBeGreaterThan(710);

    // Third platform (cols 45..51, top row 21 -> stand y = 325), runs to the takeoff.
    const thirdPlatform = path.filter(
      (p) => p.grounded && Math.abs(p.y - (21 * TILE_SIZE - PLAYER_HALF_H)) < STAND_EPS,
    );
    expect(thirdPlatform.length).toBeGreaterThan(5);
    expect(Math.max(...thirdPlatform.map((p) => p.x))).toBeGreaterThan(815);

    // Final ascent passes over the pit between the third platform and tower (px 832..896).
    const overFinalPit = path.filter((p) => !p.grounded && p.x > 832 && p.x < 896);
    expect(overFinalPit.length).toBeGreaterThan(5);
  });

  it('is deterministic and reproducible from its recorded input replay', () => {
    const first = runCourse();
    const second = runCourse();
    expect(second.events).toEqual(first.events);
    expect(second.inputs).toEqual(first.inputs);
    expect(second.path.length).toBe(first.path.length);
    expect(second.sim.getState().finishTime).toBe(first.sim.getState().finishTime);

    // Replaying the recorded per-frame inputs on a fresh simulation yields the
    // exact same event timeline without the closed-loop bot.
    const replay = new Simulation(createTestLevel());
    const replayedEvents: TimedEvent[] = [];
    for (let frame = 0; frame < first.inputs.length; frame += 1) {
      replay.advance(FIXED_DT, makeFrameInput(first.inputs[frame]!));
      const snapshot = replay.getState();
      for (const event of replay.drainEvents()) {
        replayedEvents.push({ frame, time: snapshot.elapsed, event });
      }
    }
    expect(replay.getState().finished).toBe(true);
    expect(replay.getState().finishTime).toBe(first.sim.getState().finishTime);
    expect(replayedEvents).toEqual(first.events);
  });
});
