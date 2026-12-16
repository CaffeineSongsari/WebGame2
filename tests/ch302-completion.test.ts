import { describe, expect, it } from 'vitest';
import { ATTACKS } from '../src/gameplay/combat/attacks';
import { ENEMY_CONFIGS } from '../src/gameplay/combat/enemies';
import type { AimTargetKind, SimEvent } from '../src/gameplay/combat/state';
import {
  FIXED_DT,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  TILE_SIZE,
} from '../src/gameplay/constants';
import {
  CH302_GOAL_TILE,
  CH302_LORE_TRIGGERS,
  CH302_ROUTE_ANCHORS,
  createCh302Level,
} from '../src/gameplay/level/ch302Level';
import {
  makeFrameInput,
  Simulation,
  type FrameInput,
  type PlayerState,
} from '../src/gameplay/Simulation';
import { createCh302Bot, type Ch302BotPhase } from './helpers/ch302-route';

/** Generous frame cap; the route finishes in about 24 simulated seconds. */
const MAX_FRAMES = 60 * 90;
const FINISH_TIME_BUDGET_S = 60;
const RUNTIME_BUDGET_MS = 3000;
/** Ground contact leaves a 1e-6px collision skin, so standing y checks use a small tolerance. */
const STAND_EPS = 1e-3;
/** Player max HP passed explicitly to exercise SimulationOptions. */
const MAX_HP = 5;
/** F4 top-deck floor row 7 (top y=112) -> standing player center y. */
const F4_STAND_Y = 7 * TILE_SIZE - PLAYER_HALF_H;
/** Start service-bay floor row 43 (top y=688) -> standing player center y. */
const D0_STAND_Y = 43 * TILE_SIZE - PLAYER_HALF_H;

type HitEvent = Extract<SimEvent, { type: 'hit' }>;
type EnemyDiedEvent = Extract<SimEvent, { type: 'enemyDied' }>;
type RespawnEvent = Extract<SimEvent, { type: 'respawn' }>;
type LoreEvent = Extract<SimEvent, { type: 'lore' }>;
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
  phase: Ch302BotPhase;
  ropeAttached: boolean;
  ropeTargetKind: AimTargetKind | null;
  anchorX: number;
  anchorY: number;
  anchorTileX: number;
  anchorTileY: number;
  enemyId: number | null;
}

interface RunRecord {
  level: ReturnType<typeof createCh302Level>;
  sim: Simulation;
  events: TimedEvent[];
  path: PathSample[];
  inputs: FrameInput[];
}

function runCh302Level(): RunRecord {
  const level = createCh302Level();
  const sim = new Simulation(level, FIXED_DT, { maxHp: MAX_HP });
  const bot = createCh302Bot();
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
      ropeAttached: snapshot.rope.attached,
      ropeTargetKind: snapshot.rope.targetKind,
      anchorX: snapshot.rope.anchorX,
      anchorY: snapshot.rope.anchorY,
      anchorTileX: snapshot.rope.anchorTileX,
      anchorTileY: snapshot.rope.anchorTileY,
      enemyId: snapshot.rope.enemyId,
    });
  }

  return { level, sim, events, path, inputs };
}

describe('CH.3-02 campaign stage completion', () => {
  it('finishes with all eight enemies cleared, all checkpoints/lore, full HP and zero damage or respawns', () => {
    const startedAt = performance.now();
    const run = runCh302Level();
    const runtimeMs = performance.now() - startedAt;
    expect(runtimeMs).toBeLessThan(RUNTIME_BUDGET_MS);

    const { level, sim, events, path, inputs } = run;
    const state = sim.getState();
    const finalFrame = path.length - 1;

    // --- goal event, finish time and final position on the F4 top deck ------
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
    expect(goalTile).toMatchObject({ tx: 96, ty: 6 });
    expect(goalTile).toEqual({
      tx: CH302_GOAL_TILE.tx,
      ty: CH302_GOAL_TILE.ty,
      x: CH302_GOAL_TILE.tx * TILE_SIZE + TILE_SIZE / 2,
      y: CH302_GOAL_TILE.ty * TILE_SIZE + TILE_SIZE / 2,
    });
    expect(goalTile).toEqual({ tx: 96, ty: 6, x: 1544, y: 104 });
    expect(F4_STAND_Y).toBe(101);
    expect(D0_STAND_Y).toBe(677);
    expect(state.grounded).toBe(true);
    expect(state.state).toBe('grounded');
    expect(state.rope.attached).toBe(false);
    expect(Math.abs(state.y - F4_STAND_Y)).toBeLessThan(STAND_EPS);
    expect(state.x + PLAYER_HALF_W).toBeGreaterThan(goalTile.tx * TILE_SIZE);
    expect(state.x - PLAYER_HALF_W).toBeLessThan((goalTile.tx + 1) * TILE_SIZE);
    expect(state.y - PLAYER_HALF_H).toBeLessThan((goalTile.ty + 1) * TILE_SIZE);
    expect(state.y + PLAYER_HALF_H).toBeGreaterThan(goalTile.ty * TILE_SIZE);
    expect(path[finalFrame]!.grounded).toBe(true);
    expect(path[finalFrame]!.phase).toBe('to-goal');
    expect(Math.floor(state.x / TILE_SIZE)).toBeGreaterThanOrEqual(86);
    expect(Math.floor(state.x / TILE_SIZE)).toBeLessThanOrEqual(98);
    // Also prove the goal tile was reached by walking left from a landing to its right.
    const landingOnF4 = path.find(
      (sample) =>
        sample.phase === 'f4-drone-slash' &&
        sample.grounded &&
        Math.abs(sample.y - F4_STAND_Y) < STAND_EPS,
    );
    expect(landingOnF4).toBeDefined();
    expect(landingOnF4!.frame).toBeLessThan(goal.frame);
    expect(landingOnF4!.x).toBeGreaterThan(goalTile.x);

    // --- five checkpoints in order, all reached grounded before the goal ----
    expect(level.checkpoints.map((cp) => cp.id)).toEqual([
      'start',
      'cp1',
      'cp2',
      'cp3',
      'cp4',
    ]);
    const checkpointEvents = events.filter((e) => e.event.type === 'checkpoint');
    expect(
      checkpointEvents.map((e) => (e.event.type === 'checkpoint' ? e.event.index : null)),
    ).toEqual([1, 2, 3, 4]);
    expect(state.checkpointIndex).toBe(4);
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
    // Checkpoint standing heights climb the tower floors (629 -> 453 -> 293 -> 101).
    expect(checkpointEvents.map((e) => path[e.frame]!.y.toFixed(0))).toEqual([
      '629',
      '453',
      '293',
      '101',
    ]);

    // --- zero respawns, deaths, damage; HP full at every step ----------------
    const respawns = events.filter(
      (e): e is TimedEvent & { event: RespawnEvent } => e.event.type === 'respawn',
    );
    expect(respawns).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerDied')).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerHurt')).toEqual([]);
    expect(path.every((sample) => sample.hp === MAX_HP)).toBe(true);
    expect(state.hp).toBe(MAX_HP);
    expect(inputs.every((input) => !input.respawnPressed)).toBe(true);

    // --- both lore triggers fire exactly once with the exact required text ---
    const loreEvents = events.filter(
      (e): e is TimedEvent & { event: LoreEvent } => e.event.type === 'lore',
    );
    expect(loreEvents).toHaveLength(2);
    expect(loreEvents.map((e) => e.event.id)).toEqual(['ch3-02-log', 'ch3-02-sign']);
    expect(loreEvents.map((e) => e.event.kind)).toEqual(['log', 'sign']);
    expect(loreEvents.map((e) => e.event.text)).toEqual([
      '관리 시스템: 침입자를 관리자 보호 구역으로 유도 중.',
      '최상층 — 관리자 전용',
    ]);
    expect(loreEvents.map((e) => [e.event.x, e.event.y])).toEqual([
      [488, 629],
      [1496, 101],
    ]);
    for (const timed of loreEvents) {
      const trigger = CH302_LORE_TRIGGERS.find((candidate) => candidate.id === timed.event.id)!;
      const levelTrigger = level.lore!.find((candidate) => candidate.id === timed.event.id)!;
      expect(trigger).toBeDefined();
      expect(levelTrigger).toEqual(trigger);
      expect(timed.event.kind).toBe(trigger.kind);
      expect(timed.event.text).toBe(trigger.text);
      expect(timed.event.x).toBe(trigger.x);
      expect(timed.event.y).toBe(trigger.y);
      const sample = path[timed.frame]!;
      expect(sample.grounded).toBe(true);
      expect(Math.abs(sample.x - trigger.x)).toBeLessThanOrEqual(24);
      expect(Math.abs(sample.y - trigger.y)).toBeLessThanOrEqual(24);
      expect(timed.frame).toBeLessThan(goal.frame);
    }
    const cpByIndex = (index: number) =>
      checkpointEvents.find(
        (e) => e.event.type === 'checkpoint' && e.event.index === index,
      )!;
    expect(loreEvents[0]!.frame).toBeGreaterThan(cpByIndex(1).frame);
    expect(loreEvents[0]!.frame).toBeLessThan(cpByIndex(2).frame);
    expect(loreEvents[1]!.frame).toBeGreaterThan(cpByIndex(4).frame);
    expect(loreEvents[1]!.frame).toBeLessThan(goal.frame);

    // --- anchor / surface / enemy zip attach stats ---------------------------
    const attachEvents = events.filter(
      (e): e is TimedEvent & { event: AttachEvent } => e.event.type === 'attach',
    );
    expect(attachEvents).toHaveLength(17);
    const surfaceAttaches = attachEvents.filter((e) => e.event.targetKind === 'surface');
    const anchorAttaches = attachEvents.filter((e) => e.event.targetKind === 'anchor');
    const enemyAttaches = attachEvents.filter((e) => e.event.targetKind === 'enemy');
    expect(surfaceAttaches).toHaveLength(1);
    expect(anchorAttaches).toHaveLength(10);
    expect(enemyAttaches.map((e) => e.event.enemyId)).toEqual([1, 3, 4, 6, 7, 8]);
    expect(events.filter((e) => e.event.type === 'release')).toHaveLength(17);

    // The single surface hook is the cracked canopy underside over gap G0.
    expect(surfaceAttaches[0]!.frame).toBeLessThan(cpByIndex(1).frame);
    const surfaceSamples = path.filter(
      (sample) => sample.ropeAttached && sample.ropeTargetKind === 'surface',
    );
    expect(surfaceSamples.length).toBeGreaterThan(10);
    for (const sample of surfaceSamples) {
      expect(sample.anchorTileY).toBe(33);
      expect(sample.anchorTileX).toBeGreaterThanOrEqual(16);
      expect(sample.anchorTileX).toBeLessThanOrEqual(22);
      expect(sample.anchorY).toBe(33 * TILE_SIZE + TILE_SIZE + 2);
      expect(sample.anchorY).toBe(546);
      expect(level.grid.isAnchor(sample.anchorTileX, sample.anchorTileY)).toBe(false);
      expect(level.grid.isSolid(sample.anchorTileX, sample.anchorTileY)).toBe(true);
    }
    const surfaceMinX = Math.min(...surfaceSamples.map((sample) => sample.x));
    const surfaceMaxX = Math.max(...surfaceSamples.map((sample) => sample.x));
    expect(surfaceMinX).toBeLessThan(240);
    expect(surfaceMaxX).toBeGreaterThan(365);

    // Real anchors used in route order (b1 is offered by the level and proven
    // reachable in ch302Level.test.ts, but the route zips the gap moth and
    // latches onto b2 in mid-air, like CH.2-02's b1).
    const expectedAnchorOrder = [
      CH302_ROUTE_ANCHORS.a1,
      CH302_ROUTE_ANCHORS.a2,
      CH302_ROUTE_ANCHORS.a3,
      CH302_ROUTE_ANCHORS.a4,
      CH302_ROUTE_ANCHORS.b2,
      CH302_ROUTE_ANCHORS.b3,
      CH302_ROUTE_ANCHORS.c1,
      CH302_ROUTE_ANCHORS.c2,
      CH302_ROUTE_ANCHORS.c3,
      CH302_ROUTE_ANCHORS.c4,
    ];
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
    expect(anchorOrder).toEqual(
      expectedAnchorOrder.map((anchor) => `${anchor.tx},${anchor.ty}`),
    );
    const usedKeys = new Set(expectedAnchorOrder.map((a) => `${a.tx},${a.ty}`));
    expect(usedKeys.size).toBe(10);
    expect(usedKeys.has(`${CH302_ROUTE_ANCHORS.b1.tx},${CH302_ROUTE_ANCHORS.b1.ty}`)).toBe(false);
    expect(anchorSamplesByTile.has(`${CH302_ROUTE_ANCHORS.b1.tx},${CH302_ROUTE_ANCHORS.b1.ty}`)).toBe(
      false,
    );
    for (const anchor of expectedAnchorOrder) {
      const key = `${anchor.tx},${anchor.ty}`;
      expect(level.grid.isAnchor(anchor.tx, anchor.ty), key).toBe(true);
      const anchorPoint = level.grid.anchors.find(
        (candidate) => candidate.tx === anchor.tx && candidate.ty === anchor.ty,
      )!;
      expect(anchorPoint.x).toBe(anchor.x);
      expect(anchorPoint.y).toBe(anchor.y);
      const samples = anchorSamplesByTile.get(key) ?? [];
      expect(samples.length, `${key} hold frames`).toBeGreaterThanOrEqual(5);
      for (const sample of samples) {
        expect(sample.anchorX).toBe(anchor.x);
        expect(sample.anchorY).toBe(anchor.y);
      }
    }

    // --- combat proof: all 8 enemies killed, hits/momentum/guard breaks -------
    expect(sim.getEnemies()).toHaveLength(8);
    const hits = events
      .filter((e): e is TimedEvent & { event: HitEvent } => e.event.type === 'hit')
      .map((e) => ({ ...e, ...e.event }));
    expect(hits).toHaveLength(16);

    const blockedHits = hits.filter((hit) => hit.blocked);
    expect(blockedHits).toHaveLength(4);
    for (const hit of blockedHits) {
      expect(hit.enemyType).toBe('turret');
      expect([2, 5]).toContain(hit.enemyId);
      expect(hit.damage).toBe(0);
      expect(hit.bonus).toBe(0);
      expect(hit.killed).toBe(false);
      expect(hit.guardBroken).toBe(false);
      expect(hit.momentum).toBe(false);
    }

    // Six Momentum Slash kills: 2 crawlers, 1 gap moth and 3 drones.
    const momentumHits = hits.filter((hit) => hit.momentum);
    expect(momentumHits).toHaveLength(6);
    for (const hit of momentumHits) {
      expect(hit.blocked).toBe(false);
      expect(hit.killed).toBe(true);
      expect(hit.guardBroken).toBe(false);
      expect(hit.bonus).toBeGreaterThanOrEqual(1);
      expect(hit.bonus).toBeLessThanOrEqual(4);
      expect(hit.damage).toBe(ATTACKS[1].damage + hit.bonus);
      if (hit.enemyType === 'boss') throw new Error('CH.3-02 has no boss encounter');
      expect(hit.damage).toBeGreaterThanOrEqual(ENEMY_CONFIGS[hit.enemyType].maxHp);
    }
    expect(momentumHits.map((hit) => hit.bonus)).toEqual([2, 4, 2, 3, 4, 4]);
    expect(
      momentumHits.filter((h) => h.enemyType === 'crawler').map((h) => h.enemyId).sort(),
    ).toEqual([1, 4]);
    expect(
      momentumHits.filter((h) => h.enemyType === 'drone').map((h) => h.enemyId).sort(),
    ).toEqual([3, 7, 8]);
    expect(momentumHits.filter((h) => h.enemyType === 'moth').map((h) => h.enemyId)).toEqual([6]);

    // Each turret: blocked, blocked, finisher guard break (2), 1, 1 (kill).
    for (const turretId of [2, 5]) {
      const turretHits = hits.filter((hit) => hit.enemyId === turretId);
      expect(turretHits, `turret ${turretId} hits`).toHaveLength(5);
      expect(turretHits.every((hit) => hit.enemyType === 'turret')).toBe(true);
      expect(turretHits.map((hit) => hit.blocked)).toEqual([true, true, false, false, false]);
      const guardBreak = turretHits[2]!;
      expect(guardBreak.guardBroken).toBe(true);
      expect(guardBreak.momentum).toBe(false);
      expect(guardBreak.damage).toBe(ATTACKS[3].damage);
      expect(guardBreak.killed).toBe(false);
      expect(turretHits[3]!.damage).toBe(1);
      expect(turretHits[4]!.damage).toBe(1);
      expect(turretHits[4]!.killed).toBe(true);
      expect(turretHits.slice(0, 2).every((hit) => hit.frame < guardBreak.frame)).toBe(true);
      expect(turretHits.slice(3).every((hit) => hit.frame > guardBreak.frame)).toBe(true);
      expect(turretHits.slice(2).reduce((sum, hit) => sum + hit.damage, 0)).toBe(
        ENEMY_CONFIGS.turret.maxHp,
      );
    }

    const deathRecords = events.filter(
      (e): e is TimedEvent & { event: EnemyDiedEvent } => e.event.type === 'enemyDied',
    );
    const deaths = deathRecords.map((record) => record.event);
    expect(deaths).toHaveLength(8);
    expect(deaths.map((d) => d.enemyId).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const deathTypes: Record<string, number> = {};
    for (const death of deaths) deathTypes[death.enemyType] = (deathTypes[death.enemyType] ?? 0) + 1;
    expect(deathTypes).toEqual({ crawler: 2, turret: 2, moth: 1, drone: 3 });
    for (const record of deathRecords) {
      const death = record.event;
      const killingHits = hits.filter((hit) => hit.enemyId === death.enemyId && hit.killed);
      expect(killingHits, `enemy ${death.enemyId} killing hit`).toHaveLength(1);
      expect(killingHits[0]!.frame).toBe(record.frame);
      expect(record.frame).toBeLessThan(goal.frame);
    }
    expect(sim.getEnemies().filter((enemy) => enemy.alive)).toEqual([]);

    // --- traversal/combat mechanics exercised --------------------------------
    const attacks = events.filter((e) => e.event.type === 'attack');
    expect(attacks.filter((e) => e.event.type === 'attack' && e.event.momentum)).toHaveLength(6);
    expect(attacks.length).toBeGreaterThanOrEqual(16);
    expect(attacks).toHaveLength(18);
    // Three jumps: one onto each server-rack ledge and one onto the top deck's drone.
    expect(events.filter((e) => e.event.type === 'jump')).toHaveLength(3);
    // The two 32px ledges are climbed by wall-hug jumps; no air dash is needed.
    expect(events.filter((e) => e.event.type === 'dash')).toEqual([]);
    // Four turret spores are fired; every one bursts harmlessly.
    const bursts = events.filter(
      (e): e is TimedEvent & { event: Extract<SimEvent, { type: 'projectileBurst' }> } =>
        e.event.type === 'projectileBurst',
    );
    expect(bursts).toHaveLength(4);
    expect(bursts.every((burst) => burst.event.hitPlayer === false)).toBe(true);
  });

  it('is deterministic and reproducible from its recorded input replay', () => {
    const first = runCh302Level();
    const second = runCh302Level();
    expect(first.sim.getState().finished).toBe(true);
    expect(second.sim.getState().finished).toBe(true);
    expect(second.events).toEqual(first.events);
    expect(second.inputs).toEqual(first.inputs);
    expect(second.path.length).toBe(first.path.length);
    expect(second.sim.getState().finishTime).toBe(first.sim.getState().finishTime);
    expect(second.sim.getState().checkpointIndex).toBe(first.sim.getState().checkpointIndex);
    expect(second.sim.getState().hp).toBe(first.sim.getState().hp);

    const replay = new Simulation(createCh302Level(), FIXED_DT, { maxHp: MAX_HP });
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
    expect(replay.getState().checkpointIndex).toBe(4);
    expect(replay.getState().hp).toBe(MAX_HP);
    expect(replay.getState().x).toBe(first.sim.getState().x);
    expect(replay.getState().y).toBe(first.sim.getState().y);
    expect(replayedEvents).toEqual(first.events);
  });

  it('proves the vertical ascent climbs all five floors via the canopy hook and three anchor chains before the goal', () => {
    const run = runCh302Level();
    const { events, path, sim } = run;
    expect(sim.getState().finished).toBe(true);
    const goalFrame = events.find((e) => e.event.type === 'goal')!.frame;

    const cpFrame = (index: number): number =>
      events.find(
        (e) => e.event.type === 'checkpoint' && e.event.index === index,
      )!.frame;
    const firstAttachFrame = (targetKind: 'surface' | 'anchor', tx?: number, ty?: number): number => {
      const sample = path.find(
        (p) =>
          p.ropeAttached &&
          p.ropeTargetKind === targetKind &&
          (tx === undefined || (p.anchorTileX === tx && p.anchorTileY === ty)),
      );
      expect(sample, `attach ${targetKind} ${tx ?? ''},${ty ?? ''}`).toBeDefined();
      return sample!.frame;
    };
    const lastReleaseFrame = (tx: number, ty: number): number => {
      let frame = -1;
      for (const sample of path) {
        if (
          sample.ropeAttached &&
          sample.ropeTargetKind === 'anchor' &&
          sample.anchorTileX === tx &&
          sample.anchorTileY === ty
        ) {
          frame = sample.frame;
        }
      }
      expect(frame, `anchor ${tx},${ty} used`).toBeGreaterThanOrEqual(0);
      return frame;
    };

    const surfaceFrame = firstAttachFrame('surface');
    const a1Frame = firstAttachFrame('anchor', CH302_ROUTE_ANCHORS.a1.tx, CH302_ROUTE_ANCHORS.a1.ty);
    const a4End = lastReleaseFrame(CH302_ROUTE_ANCHORS.a4.tx, CH302_ROUTE_ANCHORS.a4.ty);
    const b2Frame = firstAttachFrame('anchor', CH302_ROUTE_ANCHORS.b2.tx, CH302_ROUTE_ANCHORS.b2.ty);
    const b3End = lastReleaseFrame(CH302_ROUTE_ANCHORS.b3.tx, CH302_ROUTE_ANCHORS.b3.ty);
    const c1Frame = firstAttachFrame('anchor', CH302_ROUTE_ANCHORS.c1.tx, CH302_ROUTE_ANCHORS.c1.ty);
    const c4End = lastReleaseFrame(CH302_ROUTE_ANCHORS.c4.tx, CH302_ROUTE_ANCHORS.c4.ty);

    // Ordered milestones: canopy -> cp1 (F1) -> atrium chain -> cp2 (F2) ->
    // climb2 -> cp3 (F3) -> final chain -> cp4 (F4) -> sign -> goal.
    expect(surfaceFrame).toBeLessThan(cpFrame(1));
    expect(cpFrame(1)).toBeLessThan(a1Frame);
    expect(a4End).toBeLessThan(cpFrame(2));
    expect(cpFrame(2)).toBeLessThan(b2Frame);
    expect(b3End).toBeLessThan(cpFrame(3));
    expect(cpFrame(3)).toBeLessThan(c1Frame);
    expect(c4End).toBeLessThan(cpFrame(4));
    expect(cpFrame(4)).toBeLessThan(goalFrame);
    expect(a1Frame).toBeLessThan(b2Frame);
    expect(b2Frame).toBeLessThan(c1Frame);
    const signEvent = events.find((e) => e.event.type === 'lore' && e.event.id === 'ch3-02-sign')!;
    expect(signEvent.frame).toBeGreaterThan(cpFrame(4));
    expect(signEvent.frame).toBeLessThan(goalFrame);

    // The skipped anchor b1 is never hooked by the bot (reachability is proven in level tests).
    expect(
      path.some(
        (p) =>
          p.ropeAttached &&
          p.ropeTargetKind === 'anchor' &&
          p.anchorTileX === CH302_ROUTE_ANCHORS.b1.tx &&
          p.anchorTileY === CH302_ROUTE_ANCHORS.b1.ty,
      ),
    ).toBe(false);

    // The player is actually grounded on each checkpoint's floor before leaving it.
    const checkpoints = createCh302Level().checkpoints;
    for (const cp of checkpoints) {
      const groundedOnFloor = path.some(
        (sample) =>
          sample.grounded &&
          Math.abs(sample.y - cp.y) < STAND_EPS &&
          Math.abs(sample.x - cp.x) <= 10,
      );
      expect(groundedOnFloor, `grounded at ${cp.id}`).toBe(true);
    }
    // Highest grounded floor is F4 (576px / 36 tiles above the start service bay).
    const highestY = Math.min(...path.filter((p) => p.grounded).map((p) => p.y));
    expect(Math.abs(highestY - F4_STAND_Y)).toBeLessThan(STAND_EPS);
    expect(D0_STAND_Y - highestY).toBeCloseTo(576, 3);
    expect((D0_STAND_Y - highestY) / TILE_SIZE).toBeCloseTo(36, 3);
    expect(events.filter((e) => e.event.type === 'respawn')).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerHurt')).toEqual([]);
  });
});
