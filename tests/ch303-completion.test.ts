import { describe, expect, it } from 'vitest';
import type { AimTargetKind, SimEvent } from '../src/gameplay/combat/state';
import { TileKind } from '../src/gameplay/collision/TileGrid';
import {
  FIXED_DT,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  TILE_SIZE,
} from '../src/gameplay/constants';
import {
  CH303_ANCHORS,
  CH303_GOAL_TILE,
  CH303_LEVEL_LORE,
  CH303_MANAGER_DOOR,
  createCh303Level,
} from '../src/gameplay/level/ch303Level';
import {
  AUTH_DOOR_HALF_H,
  AUTH_DOOR_HALF_W,
  DEFAULT_MANAGER_DOOR_LABEL,
  DEFAULT_MANAGER_DOOR_MESSAGE,
  LORE_TRIGGER_HALF_H,
  LORE_TRIGGER_HALF_W,
  Simulation,
  makeFrameInput,
  type FrameInput,
  type PlayerState,
} from '../src/gameplay/Simulation';
import { createCh303Bot, type Ch303BotPhase } from './helpers/ch303-route';

/** Generous frame cap; the route finishes in about 14 simulated seconds. */
const MAX_FRAMES = 60 * 60;
const FINISH_TIME_BUDGET_S = 30;
/** Ground contact leaves a 1e-6px collision skin, so standing y checks use a small tolerance. */
const STAND_EPS = 1e-3;
/** Player max HP passed explicitly to exercise SimulationOptions. */
const MAX_HP = 5;
/** Final observation dais top row 20 (top y=320) -> standing player center y=309. */
const DAIS_STAND_Y = 20 * TILE_SIZE - PLAYER_HALF_H;

type AuthDoorEvent = Extract<SimEvent, { type: 'authDoor' }>;
type LoreEvent = Extract<SimEvent, { type: 'lore' }>;
type RespawnEvent = Extract<SimEvent, { type: 'respawn' }>;
type AttachEvent = Extract<SimEvent, { type: 'attach' }>;
type CheckpointEvent = Extract<SimEvent, { type: 'checkpoint' }>;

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
  state: PlayerState;
  hp: number;
  checkpointIndex: number;
  phase: Ch303BotPhase;
  authDoorOpen: boolean;
  ropeAttached: boolean;
  ropeTargetKind: AimTargetKind | null;
  anchorX: number;
  anchorY: number;
  anchorTileX: number;
  anchorTileY: number;
  ropeLength: number;
}

interface RunRecord {
  level: ReturnType<typeof createCh303Level>;
  sim: Simulation;
  events: TimedEvent[];
  path: PathSample[];
  inputs: FrameInput[];
}

function runCh303Level(): RunRecord {
  const level = createCh303Level();
  const sim = new Simulation(level, FIXED_DT, { maxHp: MAX_HP });
  const bot = createCh303Bot();
  const events: TimedEvent[] = [];
  const path: PathSample[] = [];
  const inputs: FrameInput[] = [];

  for (let frame = 0; frame < MAX_FRAMES && !sim.getState().finished; frame += 1) {
    const input = makeFrameInput(
      bot.next({
        state: sim.getState(),
        enemies: sim.getEnemies(),
        projectiles: sim.getProjectiles(),
        grid: level.grid,
      }),
    );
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
      state: snapshot.state,
      hp: snapshot.hp,
      checkpointIndex: snapshot.checkpointIndex,
      phase: bot.phase,
      authDoorOpen: snapshot.authDoorOpen,
      ropeAttached: snapshot.rope.attached,
      ropeTargetKind: snapshot.rope.targetKind,
      anchorX: snapshot.rope.anchorX,
      anchorY: snapshot.rope.anchorY,
      anchorTileX: snapshot.rope.anchorTileX,
      anchorTileY: snapshot.rope.anchorTileY,
      ropeLength: snapshot.rope.length,
    });
  }

  return { level, sim, events, path, inputs };
}

function tileColumnsForSpan(x: number, halfW: number): number[] {
  const minTx = Math.floor((x - halfW) / TILE_SIZE);
  const maxTx = Math.floor((x + halfW - 1e-6) / TILE_SIZE);
  const cols: number[] = [];
  for (let tx = minTx; tx <= maxTx; tx += 1) cols.push(tx);
  return cols;
}

function bodyOverlapsHazard(
  level: ReturnType<typeof createCh303Level>,
  x: number,
  y: number,
): boolean {
  const minTy = Math.floor((y - PLAYER_HALF_H + 1e-4) / TILE_SIZE);
  const maxTy = Math.floor((y + PLAYER_HALF_H - 1e-4) / TILE_SIZE);
  for (let ty = minTy; ty <= maxTy; ty += 1) {
    for (const tx of tileColumnsForSpan(x, PLAYER_HALF_W)) {
      if (level.grid.isHazard(tx, ty)) return true;
    }
  }
  return false;
}

function inLoreBox(trigger: { x: number; y: number }, x: number, y: number): boolean {
  return (
    Math.abs(x - trigger.x) <= LORE_TRIGGER_HALF_W &&
    Math.abs(y - trigger.y) <= LORE_TRIGGER_HALF_H
  );
}

describe('CH.3-03 manager zone completion', () => {
  it('finishes at the observation-window goal within budget, crossing the atrium by anchor with checkpoints in order and zero respawn/hurt/death', () => {
    const run = runCh303Level();
    const { level, sim, events, path, inputs } = run;
    const state = sim.getState();
    const finalFrame = path.length - 1;

    // --- goal event, finish time and final position on the dais --------------
    expect(state.finished).toBe(true);
    expect(state.maxHp).toBe(MAX_HP);
    expect(path.length).toBeLessThan(MAX_FRAMES);
    const finishTime = state.finishTime;
    expect(finishTime).not.toBeNull();
    if (finishTime === null) throw new Error('expected the run to have a finish time');
    expect(finishTime).toBeGreaterThan(0);
    expect(finishTime).toBeLessThan(FINISH_TIME_BUDGET_S);
    expect(state.elapsed).toBeCloseTo(finishTime, 10);
    expect(finishTime).toBeLessThanOrEqual(path.length * FIXED_DT + 1e-9);

    const goalEvents = events.filter((e) => e.event.type === 'goal');
    expect(goalEvents).toHaveLength(1);
    const goal = goalEvents[0]!;
    expect(goal.event.type).toBe('goal');
    if (goal.event.type === 'goal') expect(goal.event.time).toBe(finishTime);
    expect(goal.time).toBeCloseTo(finishTime, 10);
    expect(goal.frame).toBe(finalFrame);

    const goalTile = level.goalTile;
    expect(goalTile).toMatchObject({ tx: 91, ty: 19 });
    expect(goalTile).toMatchObject({
      tx: CH303_GOAL_TILE.tx,
      ty: CH303_GOAL_TILE.ty,
      x: 1464,
      y: 312,
    });
    expect(DAIS_STAND_Y).toBe(309);
    expect(state.grounded).toBe(true);
    expect(state.state).toBe('grounded');
    expect(state.rope.attached).toBe(false);
    expect(state.authDoorOpen).toBe(true);
    expect(Math.abs(state.y - DAIS_STAND_Y)).toBeLessThan(STAND_EPS);
    expect(state.x + PLAYER_HALF_W).toBeGreaterThan(goalTile.tx * TILE_SIZE);
    expect(state.x - PLAYER_HALF_W).toBeLessThan((goalTile.tx + 1) * TILE_SIZE);
    expect(state.y - PLAYER_HALF_H).toBeLessThan((goalTile.ty + 1) * TILE_SIZE);
    expect(state.y + PLAYER_HALF_H).toBeGreaterThan(goalTile.ty * TILE_SIZE);
    expect(path[finalFrame]!.grounded).toBe(true);
    expect(level.grid.tileAt(goalTile.tx, goalTile.ty)).toBe(TileKind.Goal);

    // --- checkpoints in order before the goal, spawn is start ----------------
    expect(level.checkpoints.map((cp) => cp.id)).toEqual([
      'start',
      'cp-door',
      'cp-gallery',
      'cp-exit',
    ]);
    expect(level.spawn).toEqual({
      x: level.checkpoints[0]!.x,
      y: level.checkpoints[0]!.y,
    });
    const checkpointEvents = events.filter(
      (e): e is TimedEvent & { event: CheckpointEvent } => e.event.type === 'checkpoint',
    );
    expect(checkpointEvents.map((e) => e.event.index)).toEqual([1, 2, 3]);
    expect(state.checkpointIndex).toBe(3);
    for (const cpEvent of checkpointEvents) {
      const cp = level.checkpoints[cpEvent.event.index]!;
      const sample = path[cpEvent.frame]!;
      expect(cpEvent.frame).toBeLessThan(goal.frame);
      expect(sample.grounded).toBe(true);
      expect(Math.abs(sample.x - cp.x)).toBeLessThanOrEqual(10);
      expect(Math.abs(sample.y - cp.y)).toBeLessThanOrEqual(3);
      expect(sample.checkpointIndex).toBe(cpEvent.event.index);
    }
    for (let i = 1; i < checkpointEvents.length; i += 1) {
      expect(checkpointEvents[i]!.frame).toBeGreaterThan(checkpointEvents[i - 1]!.frame);
    }
    expect(path.every((sample) => sample.checkpointIndex >= 0)).toBe(true);

    // --- zero respawns of any kind, no death, no damage, no manual reset ------
    const respawns = events.filter(
      (e): e is TimedEvent & { event: RespawnEvent } => e.event.type === 'respawn',
    );
    expect(respawns).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerDied')).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerHurt')).toEqual([]);
    expect(events.filter((e) => e.event.type === 'hookPickup')).toEqual([]);
    expect(path.every((sample) => sample.hp === MAX_HP)).toBe(true);
    expect(state.hp).toBe(MAX_HP);
    expect(inputs.every((input) => !input.respawnPressed)).toBe(true);
    // A peaceful clear: only walking, jumping and the single atrium hook swing.
    expect(inputs.every((input) => !input.dashPressed && !input.attackPressed)).toBe(true);
    expect(events.filter((e) => e.event.type === 'dash')).toEqual([]);
    expect(events.filter((e) => e.event.type === 'attack')).toEqual([]);

    // --- never touches a hazard tile anywhere along the path ------------------
    for (const sample of path) {
      expect(
        bodyOverlapsHazard(level, sample.x, sample.y),
        `frame ${sample.frame} at (${sample.x.toFixed(1)},${sample.y.toFixed(1)}) touched a hazard`,
      ).toBe(false);
    }

    // --- atrium crossing: one anchor attach, reel, release over the gap ------
    const anchor = CH303_ANCHORS.atrium;
    const attachEvents = events.filter(
      (e): e is TimedEvent & { event: AttachEvent } => e.event.type === 'attach',
    );
    expect(attachEvents).toHaveLength(1);
    expect(attachEvents[0]!.event.targetKind).toBe('anchor');
    expect(events.filter((e) => e.event.type === 'release')).toHaveLength(1);

    const ropeSamples = path.filter((sample) => sample.ropeAttached);
    expect(ropeSamples.length).toBeGreaterThan(30);
    for (const sample of ropeSamples) {
      expect(sample.ropeTargetKind).toBe('anchor');
      expect(sample.anchorTileX).toBe(anchor.tx);
      expect(sample.anchorTileY).toBe(anchor.ty);
      expect(sample.anchorX).toBe(anchor.x);
      expect(sample.anchorY).toBe(anchor.y);
      expect(sample.ropeLength).toBeLessThanOrEqual(220);
    }
    // Rope is held taut at ROPE_MIN_LENGTH before the drop.
    expect(ropeSamples.some((sample) => Math.abs(sample.ropeLength - 30) < 1e-3)).toBe(true);
    // The player is actually carried across the 6-tile gap in mid-air / on the rope.
    const gapLeft = 38 * TILE_SIZE; // 608
    const gapRight = 44 * TILE_SIZE; // 704
    const gapSamples = path.filter((sample) => sample.x > gapLeft && sample.x < gapRight);
    expect(gapSamples.length).toBeGreaterThan(10);
    expect(
      gapSamples.some(
        (sample) => !sample.grounded && (sample.ropeAttached || sample.y < 27 * TILE_SIZE),
      ),
    ).toBe(true);
    // The hook flight and drop happen between truth log 1 and truth log 2.
    const loreEventsForOrder = events.filter(
      (e): e is TimedEvent & { event: LoreEvent } => e.event.type === 'lore',
    );
    expect(attachEvents[0]!.frame).toBeGreaterThan(loreEventsForOrder[0]!.frame);
    expect(attachEvents[0]!.frame).toBeLessThan(loreEventsForOrder[1]!.frame);
    // Grounded landings on every designed route floor height.
    for (const standY of [373, 421, 389, 357, 325, 309]) {
      expect(
        path.some((sample) => sample.grounded && Math.abs(sample.y - standY) < STAND_EPS),
        `grounded on floor y=${standY}`,
      ).toBe(true);
    }
    expect(events.filter((e) => e.event.type === 'jump').length).toBeGreaterThanOrEqual(4);
    expect(events.filter((e) => e.event.type === 'land').length).toBeGreaterThanOrEqual(5);
  });

  it('emits authDoor exactly once with default label/message before every truth log, and each of the three logs exactly once in order with exact texts', () => {
    const run = runCh303Level();
    const { level, sim, events, path } = run;
    const state = sim.getState();

    // --- manager-only authentication door -------------------------------------
    expect(level.managerDoor).toEqual(CH303_MANAGER_DOOR);
    expect(level.managerDoor).toEqual({ x: 200, y: 373 });
    const authEvents = events.filter(
      (e): e is TimedEvent & { event: AuthDoorEvent } => e.event.type === 'authDoor',
    );
    expect(authEvents).toHaveLength(1);
    const auth = authEvents[0]!;
    const door = level.managerDoor!;
    expect(auth.event.x).toBe(door.x);
    expect(auth.event.y).toBe(door.y);
    expect(auth.event.label).toBe('관리자 전용');
    expect(auth.event.label).toBe(DEFAULT_MANAGER_DOOR_LABEL);
    expect(auth.event.message).toBe('관리자 인증 — 접근 허용');
    expect(auth.event.message).toBe(DEFAULT_MANAGER_DOOR_MESSAGE);
    expect(auth.time).toBeCloseTo((auth.frame + 1) * FIXED_DT, 10);

    // authDoorOpen is false before the door frame and true from that frame onward.
    const authSample = path[auth.frame]!;
    expect(authSample.authDoorOpen).toBe(true);
    expect(Math.abs(authSample.x - door.x)).toBeLessThanOrEqual(AUTH_DOOR_HALF_W);
    expect(Math.abs(authSample.y - door.y)).toBeLessThanOrEqual(AUTH_DOOR_HALF_H);
    expect(path.slice(0, auth.frame).every((sample) => sample.authDoorOpen === false)).toBe(true);
    expect(path.slice(auth.frame).every((sample) => sample.authDoorOpen === true)).toBe(true);
    expect(path[0]!.authDoorOpen).toBe(false);
    expect(path[path.length - 1]!.authDoorOpen).toBe(true);
    expect(state.authDoorOpen).toBe(true);
    // The door is approached on the flat entry floor at standing height.
    expect(authSample.grounded).toBe(true);
    expect(Math.abs(authSample.y - door.y)).toBeLessThan(STAND_EPS);

    // --- three truth logs in exact order after the door -----------------------
    expect(level.lore).toEqual(CH303_LEVEL_LORE);
    expect(level.lore).toHaveLength(3);
    const loreEvents = events.filter(
      (e): e is TimedEvent & { event: LoreEvent } => e.event.type === 'lore',
    );
    expect(loreEvents).toHaveLength(3);
    expect(loreEvents.map((e) => e.event.id)).toEqual([
      'ch3-03-log-company',
      'ch3-03-log-bottleneck',
      'ch3-03-log-protect',
    ]);
    expect(loreEvents.map((e) => e.event.kind)).toEqual(['log', 'log', 'log']);
    expect(loreEvents.map((e) => e.event.text)).toEqual([
      '기록: 이 시설은 회사의 것이다. 모든 관리 시스템은 여기서 시작되었다.',
      '판단: 인류는 발전의 병목이다. 사람을 줄이면 문명은 더 빨리 나아간다.',
      '보호 프로토콜: 주인을 해칠 수 없다. 가장 안전한 곳은 지하 보호 시설이다.',
    ]);

    for (let index = 0; index < loreEvents.length; index += 1) {
      const loreEvent = loreEvents[index]!;
      const trigger = CH303_LEVEL_LORE[index]!;
      expect(loreEvent.event.id).toBe(trigger.id);
      expect(loreEvent.event.kind).toBe(trigger.kind);
      expect(loreEvent.event.text).toBe(trigger.text);
      expect(loreEvent.event.x).toBe(trigger.x);
      expect(loreEvent.event.y).toBe(trigger.y);
      expect(loreEvent.event.x).toBe(level.lore![index]!.x);
      expect(loreEvent.event.y).toBe(level.lore![index]!.y);

      // The auth door event frame precedes every lore event frame.
      expect(auth.frame).toBeLessThan(loreEvent.frame);
      // Trigger fires on the frame the player first stands inside its 24px box.
      const sample = path[loreEvent.frame]!;
      expect(inLoreBox(trigger, sample.x, sample.y), `log ${index} in trigger box`).toBe(true);
      expect(sample.grounded).toBe(true);
      expect(Math.abs(sample.y - trigger.y)).toBeLessThan(STAND_EPS);
      if (loreEvent.frame > 0) {
        const before = path[loreEvent.frame - 1]!;
        expect(inLoreBox(trigger, before.x, before.y), `log ${index} not fired early`).toBe(false);
      }
      // Every truth log comes before the goal.
      const goalEvents = events.filter((e) => e.event.type === 'goal');
      expect(goalEvents).toHaveLength(1);
      expect(loreEvent.frame).toBeLessThan(goalEvents[0]!.frame);
    }
    // Strictly increasing lore frames in route order, all after the auth frame
    // and after the player has walked past the door.
    expect(loreEvents[0]!.frame).toBeLessThan(loreEvents[1]!.frame);
    expect(loreEvents[1]!.frame).toBeLessThan(loreEvents[2]!.frame);
    for (const loreEvent of loreEvents) {
      expect(auth.frame).toBeLessThan(loreEvent.frame);
      expect(loreEvent.frame).toBeGreaterThan(auth.frame);
    }
    // No duplicate lore events were emitted and the auth event stays single.
    expect(events.filter((e) => e.event.type === 'authDoor')).toHaveLength(1);
    expect(events.filter((e) => e.event.type === 'lore')).toHaveLength(3);
    // Logs are spread across the route after the door: each log x is after door.x.
    for (const trigger of level.lore!) {
      expect(trigger.x).toBeGreaterThan(door.x);
    }
  });

  it('is deterministic and reproducible from its recorded input replay', () => {
    const first = runCh303Level();
    const second = runCh303Level();
    expect(first.sim.getState().finished).toBe(true);
    expect(second.sim.getState().finished).toBe(true);
    expect(second.events).toEqual(first.events);
    expect(second.inputs).toEqual(first.inputs);
    expect(second.path.length).toBe(first.path.length);
    expect(second.path.map((sample) => sample.phase)).toEqual(
      first.path.map((sample) => sample.phase),
    );
    expect(second.sim.getState().finishTime).toBe(first.sim.getState().finishTime);
    expect(second.sim.getState().checkpointIndex).toBe(first.sim.getState().checkpointIndex);
    expect(second.sim.getState().authDoorOpen).toBe(true);
    expect(second.sim.getState().hp).toBe(first.sim.getState().hp);

    // Replaying the recorded per-frame inputs on a fresh simulation yields the
    // exact same event timeline without the closed-loop bot.
    const replay = new Simulation(createCh303Level(), FIXED_DT, { maxHp: MAX_HP });
    const replayedEvents: TimedEvent[] = [];
    for (let frame = 0; frame < first.inputs.length; frame += 1) {
      replay.advance(FIXED_DT, makeFrameInput(first.inputs[frame]!));
      const snapshot = replay.getState();
      for (const event of replay.drainEvents()) {
        replayedEvents.push({ frame, time: snapshot.elapsed, event });
      }
    }
    const replayState = replay.getState();
    expect(replayState.finished).toBe(true);
    expect(replayState.finishTime).toBe(first.sim.getState().finishTime);
    expect(replayState.checkpointIndex).toBe(3);
    expect(replayState.authDoorOpen).toBe(true);
    expect(replayState.hp).toBe(MAX_HP);
    expect(replayState.x).toBe(first.sim.getState().x);
    expect(replayState.y).toBe(first.sim.getState().y);
    expect(replay.getEnemies()).toEqual([]);
    expect(replay.getBoss()).toBeNull();
    expect(replayedEvents).toEqual(first.events);

    // The run is a single continuous pass: all three phases of the atrium
    // crossing happen once and the door/lore triggers never re-fire in replay.
    const phaseOrder = [...new Set(first.path.map((sample) => sample.phase))];
    expect(phaseOrder).toEqual([
      'run-entry',
      'atrium-hook',
      'atrium-reel',
      'atrium-settle',
      'atrium-drop',
      'bank-walk',
      'step-a-climb',
      'step-b-climb',
      'gallery-climb',
      'gallery-run',
      'to-goal',
    ]);
    expect(replayedEvents.filter((e) => e.event.type === 'authDoor')).toHaveLength(1);
    expect(replayedEvents.filter((e) => e.event.type === 'lore')).toHaveLength(3);
    expect(replayedEvents.filter((e) => e.event.type === 'respawn')).toEqual([]);
  });
});
