import { describe, expect, it } from 'vitest';
import { ENEMY_CONFIGS } from '../src/gameplay/combat/enemies';
import type { AimTargetKind, SimEvent } from '../src/gameplay/combat/state';
import {
  FIXED_DT,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  TILE_SIZE,
} from '../src/gameplay/constants';
import {
  CH101_BREAKABLES,
  CH101_HOOK_ANCHORS,
  createCh101Level,
} from '../src/gameplay/level/ch101Level';
import type { LevelData } from '../src/gameplay/level/types';
import {
  makeFrameInput,
  Simulation,
  type FrameInput,
  type PlayerState,
} from '../src/gameplay/Simulation';
import {
  createCh101Bot,
  type Ch101BotPhase,
} from './helpers/ch101-route';

/** Upper bound for simulated time; this route finishes in about 28 simulated seconds. */
const MAX_FRAMES = 60 * 120;
const FINISH_TIME_BUDGET_S = 90;
/** Ground contact leaves a 1e-6px collision skin, so standing y checks use a small tolerance. */
const STAND_EPS = 1e-3;
/** Player max HP passed explicitly to exercise SimulationOptions. */
const MAX_HP = 5;
/** Final-arena ground row 22 (top y=352) -> standing player center y. */
const FINAL_GROUND_STAND_Y = 22 * TILE_SIZE - PLAYER_HALF_H;
/** Shifted combat room boundary x (col 96). */
const COMBAT_X_OFFSET = 96 * TILE_SIZE;
/** Intro ground row 24 -> standing player center y. */
const INTRO_GROUND_Y = 24 * TILE_SIZE - PLAYER_HALF_H;

type HitEvent = Extract<SimEvent, { type: 'hit' }>;
type EnemyDiedEvent = Extract<SimEvent, { type: 'enemyDied' }>;
type RespawnEvent = Extract<SimEvent, { type: 'respawn' }>;
type HookPickupEvent = Extract<SimEvent, { type: 'hookPickup' }>;
type BreakableBrokenEvent = Extract<SimEvent, { type: 'breakableBroken' }>;
type AttachEvent = Extract<SimEvent, { type: 'attach' }>;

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
  hasHook: boolean;
  objective: string | null;
  phase: Ch101BotPhase;
  ropeAttached: boolean;
  ropeTargetKind: AimTargetKind | null;
  anchorX: number;
  anchorY: number;
  anchorTileX: number;
  anchorTileY: number;
}

interface RunRecord {
  level: LevelData;
  sim: Simulation;
  events: TimedEvent[];
  path: PathSample[];
  inputs: FrameInput[];
}

function runCh101Level(): RunRecord {
  const level = createCh101Level();
  const sim = new Simulation(level, FIXED_DT, { maxHp: MAX_HP });
  const bot = createCh101Bot();
  const events: TimedEvent[] = [];
  const path: PathSample[] = [];
  const inputs: FrameInput[] = [];

  for (let frame = 0; frame < MAX_FRAMES && !sim.getState().finished; frame += 1) {
    const view = {
      state: sim.getState(),
      enemies: sim.getEnemies(),
      projectiles: sim.getProjectiles(),
      grid: level.grid,
    };
    const input = makeFrameInput(bot.next(view));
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
      hasHook: snapshot.hasHook,
      objective: snapshot.objective,
      phase: bot.phase,
      ropeAttached: snapshot.rope.attached,
      ropeTargetKind: snapshot.rope.targetKind,
      anchorX: snapshot.rope.anchorX,
      anchorY: snapshot.rope.anchorY,
      anchorTileX: snapshot.rope.anchorTileX,
      anchorTileY: snapshot.rope.anchorTileY,
    });
  }

  return { level, sim, events, path, inputs };
}

function tileKey(tile: { tx: number; ty: number }): string {
  return `${tile.tx},${tile.ty}`;
}

describe('CH.1-01 campaign stage completion', () => {
  it('reaches the goal through all six checkpoints with no deaths, damage or respawns', () => {
    const run = runCh101Level();
    const { level, sim, events, path, inputs } = run;
    const state = sim.getState();
    const finalFrame = path.length - 1;

    // --- goal event, finish time and final position --------------------------
    expect(state.finished).toBe(true);
    expect(state.maxHp).toBe(MAX_HP);
    expect(path.length).toBeLessThan(MAX_FRAMES);
    const finishTime = state.finishTime;
    expect(finishTime).not.toBeNull();
    if (finishTime === null) throw new Error('expected the run to have a finish time');
    expect(finishTime).toBeGreaterThan(0);
    expect(finishTime).toBeLessThan(FINISH_TIME_BUDGET_S);
    expect(state.elapsed).toBeCloseTo(finishTime, 10);

    const goalEvents = events.filter((e) => e.event.type === 'goal');
    expect(goalEvents).toHaveLength(1);
    const goal = goalEvents[0]!;
    expect(goal.event.type).toBe('goal');
    if (goal.event.type === 'goal') {
      expect(goal.event.time).toBe(finishTime);
    }
    expect(goal.time).toBeCloseTo(finishTime, 10);
    expect(goal.frame).toBe(finalFrame);

    // Standing on the final-arena ground (row 22, top y=352) inside goal tile (164,21).
    const goalTile = level.goalTile;
    expect(goalTile).toMatchObject({ tx: 164, ty: 21 });
    expect(FINAL_GROUND_STAND_Y).toBe(341);
    expect(state.grounded).toBe(true);
    expect(state.state).toBe('grounded');
    expect(state.rope.attached).toBe(false);
    expect(Math.abs(state.y - FINAL_GROUND_STAND_Y)).toBeLessThan(STAND_EPS);
    expect(state.x + PLAYER_HALF_W).toBeGreaterThan(goalTile.tx * TILE_SIZE);
    expect(state.x - PLAYER_HALF_W).toBeLessThan((goalTile.tx + 1) * TILE_SIZE);
    expect(state.y - PLAYER_HALF_H).toBeLessThan((goalTile.ty + 1) * TILE_SIZE);
    expect(state.y + PLAYER_HALF_H).toBeGreaterThan(goalTile.ty * TILE_SIZE);
    expect(state.x).toBeGreaterThan(COMBAT_X_OFFSET);
    expect(path[finalFrame]!.grounded).toBe(true);

    // --- all six checkpoints activated in order (index 0 is the spawn) --------
    expect(level.checkpoints.map((cp) => cp.id)).toEqual([
      'start',
      'cp-hook',
      'cp-climb',
      'cp-hill',
      'cp-combat-1',
      'cp-combat-2',
    ]);
    const checkpointEvents = events.filter((e) => e.event.type === 'checkpoint');
    expect(
      checkpointEvents.map((e) => (e.event.type === 'checkpoint' ? e.event.index : null)),
    ).toEqual([1, 2, 3, 4, 5]);
    expect(state.checkpointIndex).toBe(5);
    for (const cpEvent of checkpointEvents) {
      if (cpEvent.event.type !== 'checkpoint') throw new Error('unreachable');
      const index = cpEvent.event.index;
      const cp = level.checkpoints[index]!;
      const sample = path[cpEvent.frame]!;
      expect(cpEvent.frame).toBeLessThan(goal.frame);
      expect(sample.grounded).toBe(true);
      expect(Math.abs(sample.x - cp.x)).toBeLessThanOrEqual(10);
      expect(Math.abs(sample.y - cp.y)).toBeLessThanOrEqual(3);
      expect(sample.checkpointIndex).toBe(index);
    }
    for (let i = 1; i < checkpointEvents.length; i += 1) {
      expect(checkpointEvents[i]!.frame).toBeGreaterThan(checkpointEvents[i - 1]!.frame);
    }

    // --- zero respawns of any kind, no death, no damage ----------------------
    const respawns = events.filter(
      (e): e is TimedEvent & { event: RespawnEvent } => e.event.type === 'respawn',
    );
    expect(respawns).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerDied')).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerHurt')).toEqual([]);
    expect(path.every((sample) => sample.hp === MAX_HP)).toBe(true);
    expect(state.hp).toBe(MAX_HP);
    // Normal inputs only: no manual reset was ever requested.
    expect(inputs.every((input) => !input.respawnPressed)).toBe(true);

    // --- combat proof in the shifted legacy room (enemies 1..8 present) ------
    expect(sim.getEnemies()).toHaveLength(8);
    const hits = events
      .filter((e): e is TimedEvent & { event: HitEvent } => e.event.type === 'hit')
      .map((e) => ({ ...e, ...e.event }));
    expect(hits).toHaveLength(10);
    const blockedHits = hits.filter((h) => h.blocked);
    expect(blockedHits).toHaveLength(2);
    for (const hit of blockedHits) {
      expect(hit.enemyId).toBe(3);
      expect(hit.enemyType).toBe('turret');
      expect(hit.damage).toBe(0);
      expect(hit.killed).toBe(false);
    }
    const momentumHits = hits.filter((h) => h.momentum);
    expect(momentumHits).toHaveLength(5);
    for (const hit of momentumHits) {
      expect(hit.blocked).toBe(false);
      expect(hit.bonus).toBeGreaterThanOrEqual(1);
      expect(hit.bonus).toBeLessThanOrEqual(4);
      expect(hit.damage).toBeGreaterThanOrEqual(3);
      expect(hit.killed).toBe(true);
    }
    expect(
      momentumHits.filter((h) => h.enemyType === 'crawler' && h.killed),
    ).toHaveLength(4);
    expect(
      momentumHits.every(
        (h) =>
          h.enemyType !== 'crawler' ||
          h.damage >= ENEMY_CONFIGS.crawler.maxHp,
      ),
    ).toBe(true);
    const mothHit = momentumHits.find((h) => h.enemyType === 'moth')!;
    expect(mothHit.enemyId).toBe(4);
    expect(mothHit.bonus).toBe(4);
    expect(mothHit.damage).toBe(5);
    expect(mothHit.damage).toBeGreaterThanOrEqual(ENEMY_CONFIGS.moth.maxHp);
    const turretHits = hits.filter((h) => h.enemyId === 3);
    expect(turretHits).toHaveLength(5);
    expect(turretHits.map((h) => h.blocked)).toEqual([true, true, false, false, false]);
    expect(turretHits[2]!.guardBroken).toBe(true);
    expect(turretHits[2]!.damage).toBe(2);
    expect(turretHits[4]!.killed).toBe(true);

    const deaths = events
      .filter((e): e is TimedEvent & { event: EnemyDiedEvent } => e.event.type === 'enemyDied')
      .map((e) => e.event);
    expect(deaths).toHaveLength(6);
    expect(deaths.map((d) => d.enemyId).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 8]);
    const aliveAtFinish = sim
      .getEnemies()
      .filter((enemy) => enemy.alive)
      .map((enemy) => enemy.id);
    expect(aliveAtFinish).toEqual([6, 7]);
  });

  it('collects the hook once, breaks the gateway roots, and chains intro anchors A1-A4 before combat', () => {
    const run = runCh101Level();
    const { level, events, path } = run;
    const state = run.sim.getState();

    // --- hook pickup: exactly once, objective set, no hook before it ---------
    const pickup = level.hookPickup!;
    expect(pickup).toBeDefined();
    expect(pickup.x).toBe(840);
    expect(pickup.y).toBe(INTRO_GROUND_Y);
    expect(pickup.objective).toBe('높은 곳의 출구로');

    const pickupEvents = events.filter(
      (e): e is TimedEvent & { event: HookPickupEvent } => e.event.type === 'hookPickup',
    );
    expect(pickupEvents).toHaveLength(1);
    const pickupEvent = pickupEvents[0]!;
    expect(pickupEvent.event.x).toBe(pickup.x);
    expect(pickupEvent.event.y).toBe(pickup.y);
    expect(pickupEvent.event.objective).toBe(pickup.objective);
    const pickupFrame = pickupEvent.frame;

    // The bot starts without a hook; hasHook flips exactly at the pickup step.
    expect(path[0]!.hasHook).toBe(false);
    expect(path[0]!.objective).toBeNull();
    const beforePickup = path.slice(0, pickupFrame);
    const afterPickup = path.slice(pickupFrame);
    expect(beforePickup.length).toBeGreaterThan(0);
    expect(beforePickup.every((sample) => !sample.hasHook && sample.objective === null)).toBe(
      true,
    );
    expect(
      afterPickup.every(
        (sample) => sample.hasHook && sample.objective === pickup.objective,
      ),
    ).toBe(true);
    expect(state.objective).toBe(pickup.objective);

    // No grapple attachment of any kind before the hook pickup.
    const attachEvents = events.filter(
      (e): e is TimedEvent & { event: AttachEvent } => e.event.type === 'attach',
    );
    expect(attachEvents.length).toBeGreaterThan(0);
    expect(attachEvents.every((e) => e.frame > pickupFrame)).toBe(true);
    expect(path.slice(0, pickupFrame).every((sample) => !sample.ropeAttached)).toBe(true);

    // --- breakable roots: two hits, four tiles, cols 24-25 rows 22-23 --------
    const breakableEvents = events.filter(
      (e): e is TimedEvent & { event: BreakableBrokenEvent } =>
        e.event.type === 'breakableBroken',
    );
    expect(breakableEvents).toHaveLength(2);
    const brokenTiles = breakableEvents
      .flatMap((e) => e.event.tiles)
      .map(tileKey)
      .sort();
    const expectedTiles = CH101_BREAKABLES.map(tileKey).sort();
    expect(expectedTiles).toEqual(['24,22', '24,23', '25,22', '25,23']);
    expect(new Set(expectedTiles).size).toBe(4);
    expect(brokenTiles).toEqual(expectedTiles);
    for (const ev of breakableEvents) {
      expect(ev.frame).toBeLessThan(pickupFrame);
      expect(ev.event.tiles.length).toBeGreaterThan(0);
      for (const tile of ev.event.tiles) {
        expect([24, 25]).toContain(tile.tx);
        expect([22, 23]).toContain(tile.ty);
      }
    }

    // --- jump + air dash over the collapsed tunnel gap, then A1..A4 -----------
    const jumpsBeforePickup = events.filter(
      (e) => e.event.type === 'jump' && e.frame < pickupFrame,
    );
    expect(jumpsBeforePickup).toHaveLength(2);
    const dashesBeforePickup = events.filter(
      (e) => e.event.type === 'dash' && e.frame < pickupFrame,
    );
    expect(dashesBeforePickup).toHaveLength(1);
    // The gap jump lands past the gap on the far ground (col 41+, x >= 656).
    const gapLandSample = path.find(
      (sample) =>
        sample.frame > dashesBeforePickup[0]!.frame &&
        sample.frame < pickupFrame &&
        sample.grounded &&
        Math.abs(sample.y - INTRO_GROUND_Y) < STAND_EPS,
    );
    expect(gapLandSample).toBeDefined();
    if (gapLandSample) {
      expect(gapLandSample.x).toBeGreaterThan(41 * TILE_SIZE);
    }

    // All intro attaches are anchors; the combat room adds the expected enemy zips.
    const surfaceAttaches = attachEvents.filter((e) => e.event.targetKind === 'surface');
    expect(surfaceAttaches).toEqual([]);
    const anchorAttaches = attachEvents.filter((e) => e.event.targetKind === 'anchor');
    const enemyAttaches = attachEvents.filter((e) => e.event.targetKind === 'enemy');
    expect(anchorAttaches).toHaveLength(4);
    expect(enemyAttaches.map((e) => (e.event.targetKind === 'enemy' ? e.event.enemyId : null))).toEqual(
      [1, 2, 4, 5, 8],
    );
    expect(events.filter((e) => e.event.type === 'release').length).toBeGreaterThanOrEqual(
      attachEvents.length,
    );
    // Every anchor attach (and every anchor-hook sample) happens in the intro.
    expect(anchorAttaches.every((e) => e.frame < path.find((p) => p.x > COMBAT_X_OFFSET && p.grounded && p.y > 300)!.frame)).toBe(true);

    // All four tutorial anchors are used, in route order, with real anchor centers.
    const expectedAnchorOrder = [
      CH101_HOOK_ANCHORS.a1,
      CH101_HOOK_ANCHORS.a2,
      CH101_HOOK_ANCHORS.a3,
      CH101_HOOK_ANCHORS.a4,
    ];
    expect(new Set(expectedAnchorOrder.map((a) => `${a.tx},${a.ty}`)).size).toBe(4);

    const anchorOrder: string[] = [];
    const anchorSamplesByTile = new Map<string, PathSample[]>();
    for (const sample of path) {
      if (!sample.ropeAttached || sample.ropeTargetKind !== 'anchor') continue;
      const key = `${sample.anchorTileX},${sample.anchorTileY}`;
      if (anchorOrder[anchorOrder.length - 1] !== key) anchorOrder.push(key);
      const list = anchorSamplesByTile.get(key) ?? [];
      list.push(sample);
      anchorSamplesByTile.set(key, list);
    }
    expect(anchorOrder).toEqual(expectedAnchorOrder.map((a) => `${a.tx},${a.ty}`));
    expect(new Set(anchorOrder).size).toBeGreaterThanOrEqual(4);
    for (const anchor of expectedAnchorOrder) {
      const key = `${anchor.tx},${anchor.ty}`;
      expect(level.grid.isAnchor(anchor.tx, anchor.ty)).toBe(true);
      const anchorPoint = level.grid.anchors.find(
        (candidate) => candidate.tx === anchor.tx && candidate.ty === anchor.ty,
      );
      expect(anchorPoint, `anchor (${anchor.tx},${anchor.ty}) exists in level`).toBeDefined();
      if (anchorPoint) {
        expect(anchorPoint.x).toBe(anchor.x);
        expect(anchorPoint.y).toBe(anchor.y);
      }
      const samples = anchorSamplesByTile.get(key) ?? [];
      expect(samples.length).toBeGreaterThan(5);
      for (const sample of samples) {
        expect(sample.anchorX).toBe(anchor.x);
        expect(sample.anchorY).toBe(anchor.y);
      }
    }
    // A1-A4 all belong to the intro half of the stage (cols < 96).
    for (const anchor of expectedAnchorOrder) {
      expect(anchor.tx).toBeLessThan(96);
    }
  });

  it('is deterministic and reproducible from its recorded input replay', () => {
    const first = runCh101Level();
    const second = runCh101Level();
    expect(first.sim.getState().finished).toBe(true);
    expect(second.sim.getState().finished).toBe(true);
    expect(second.events).toEqual(first.events);
    expect(second.inputs).toEqual(first.inputs);
    expect(second.path.length).toBe(first.path.length);
    expect(second.sim.getState().finishTime).toBe(first.sim.getState().finishTime);
    expect(second.sim.getState().checkpointIndex).toBe(first.sim.getState().checkpointIndex);
    expect(second.sim.getState().hp).toBe(first.sim.getState().hp);

    // Replaying the recorded per-frame inputs on a fresh simulation yields the
    // exact same event timeline without the closed-loop bot.
    const replay = new Simulation(createCh101Level(), FIXED_DT, { maxHp: MAX_HP });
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
    expect(replay.getState().checkpointIndex).toBe(5);
    expect(replay.getState().hp).toBe(MAX_HP);
    expect(replay.getState().hasHook).toBe(true);
    expect(replay.getState().objective).toBe('높은 곳의 출구로');
    expect(replayedEvents).toEqual(first.events);
  });
});
