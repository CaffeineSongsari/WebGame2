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
  CH202_GOAL_TILE,
  CH202_LORE_TRIGGERS,
  CH202_ROUTE_ANCHORS,
  createCh202Level,
} from '../src/gameplay/level/ch202Level';
import {
  makeFrameInput,
  Simulation,
  type FrameInput,
  type PlayerState,
} from '../src/gameplay/Simulation';
import { createCh202Bot, type Ch202BotPhase } from './helpers/ch202-route';

/** Generous frame cap; the route finishes in about 25 simulated seconds. */
const MAX_FRAMES = 60 * 90;
const FINISH_TIME_BUDGET_S = 60;
/** Ground contact leaves a 1e-6px collision skin, so standing y checks use a small tolerance. */
const STAND_EPS = 1e-3;
/** Player max HP passed explicitly to exercise SimulationOptions. */
const MAX_HP = 5;
/** F4 top-deck floor row 7 (top y=112) -> standing player center y. */
const F4_STAND_Y = 7 * TILE_SIZE - PLAYER_HALF_H;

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
  phase: Ch202BotPhase;
  ropeAttached: boolean;
  ropeTargetKind: AimTargetKind | null;
  anchorX: number;
  anchorY: number;
  anchorTileX: number;
  anchorTileY: number;
  enemyId: number | null;
}

interface RunRecord {
  level: ReturnType<typeof createCh202Level>;
  sim: Simulation;
  events: TimedEvent[];
  path: PathSample[];
  inputs: FrameInput[];
}

function runCh202Level(): RunRecord {
  const level = createCh202Level();
  const sim = new Simulation(level, FIXED_DT, { maxHp: MAX_HP });
  const bot = createCh202Bot();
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

describe('CH.2-02 campaign stage completion', () => {
  it('finishes with all eight enemies cleared, all checkpoints/lore, full HP and zero damage or respawns', () => {
    const run = runCh202Level();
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
    expect(goalTile).toMatchObject({ tx: 99, ty: 6 });
    expect(goalTile).toEqual({
      tx: CH202_GOAL_TILE.tx,
      ty: CH202_GOAL_TILE.ty,
      x: CH202_GOAL_TILE.tx * TILE_SIZE + TILE_SIZE / 2,
      y: CH202_GOAL_TILE.ty * TILE_SIZE + TILE_SIZE / 2,
    });
    expect(F4_STAND_Y).toBe(101);
    expect(state.grounded).toBe(true);
    expect(state.state).toBe('grounded');
    expect(state.rope.attached).toBe(false);
    expect(Math.abs(state.y - F4_STAND_Y)).toBeLessThan(STAND_EPS);
    expect(state.x + PLAYER_HALF_W).toBeGreaterThan(goalTile.tx * TILE_SIZE);
    expect(state.x - PLAYER_HALF_W).toBeLessThan((goalTile.tx + 1) * TILE_SIZE);
    expect(state.y - PLAYER_HALF_H).toBeLessThan((goalTile.ty + 1) * TILE_SIZE);
    expect(state.y + PLAYER_HALF_H).toBeGreaterThan(goalTile.ty * TILE_SIZE);
    expect(path[finalFrame]!.grounded).toBe(true);
    expect(Math.floor(state.x / TILE_SIZE)).toBeGreaterThanOrEqual(86);
    expect(Math.floor(state.x / TILE_SIZE)).toBeLessThanOrEqual(102);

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
    // Checkpoint standing heights climb the four floors (645 -> 613 -> 437 -> 293 -> 101).
    expect(checkpointEvents.map((e) => path[e.frame]!.y.toFixed(0))).toEqual([
      '613',
      '437',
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
    expect(loreEvents.map((e) => e.event.id)).toEqual(['ch2-02-log', 'ch2-02-sign']);
    expect(loreEvents.map((e) => e.event.kind)).toEqual(['log', 'sign']);
    expect(loreEvents.map((e) => e.event.text)).toEqual([
      '작업 로그 — 관리 범위 외 생명 반응 감지. 공사 중단.',
      '상층부 — 관리자 외 접근 금지',
    ]);
    expect(loreEvents.map((e) => [e.event.x, e.event.y])).toEqual([
      [520, 613],
      [1480, 101],
    ]);
    for (const timed of loreEvents) {
      const trigger = CH202_LORE_TRIGGERS.find((candidate) => candidate.id === timed.event.id)!;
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

    // --- anchor / surface / attach stats -------------------------------------
    const attachEvents = events.filter(
      (e): e is TimedEvent & { event: AttachEvent } => e.event.type === 'attach',
    );
    expect(attachEvents).toHaveLength(16);
    const surfaceAttaches = attachEvents.filter((e) => e.event.targetKind === 'surface');
    const anchorAttaches = attachEvents.filter((e) => e.event.targetKind === 'anchor');
    const enemyAttaches = attachEvents.filter((e) => e.event.targetKind === 'enemy');
    expect(surfaceAttaches).toHaveLength(1);
    expect(anchorAttaches).toHaveLength(9);
    expect(enemyAttaches.map((e) => e.event.enemyId)).toEqual([1, 3, 4, 6, 7, 8]);
    expect(events.filter((e) => e.event.type === 'release')).toHaveLength(16);

    // The single surface hook is the broken steel slab underside over gap G0.
    expect(surfaceAttaches[0]!.frame).toBeLessThan(cpByIndex(1).frame);
    const surfaceSamples = path.filter(
      (sample) => sample.ropeAttached && sample.ropeTargetKind === 'surface',
    );
    expect(surfaceSamples.length).toBeGreaterThan(10);
    for (const sample of surfaceSamples) {
      expect(sample.anchorTileY).toBe(31);
      expect(sample.anchorTileX).toBeGreaterThanOrEqual(18);
      expect(sample.anchorTileX).toBeLessThanOrEqual(24);
      expect(sample.anchorY).toBe(31 * TILE_SIZE + TILE_SIZE + 2);
      expect(level.grid.isAnchor(sample.anchorTileX, sample.anchorTileY)).toBe(false);
      expect(level.grid.isSolid(sample.anchorTileX, sample.anchorTileY)).toBe(true);
    }
    const surfaceMinX = Math.min(...surfaceSamples.map((sample) => sample.x));
    const surfaceMaxX = Math.max(...surfaceSamples.map((sample) => sample.x));
    expect(surfaceMinX).toBeLessThan(260);
    expect(surfaceMaxX).toBeGreaterThan(400);

    // Real anchors used in route order (b1 is offered by the level but the
    // route zips the gap moth and latches onto b2 in mid-air).
    const expectedAnchorOrder = [
      CH202_ROUTE_ANCHORS.a1,
      CH202_ROUTE_ANCHORS.a2,
      CH202_ROUTE_ANCHORS.a3,
      CH202_ROUTE_ANCHORS.b2,
      CH202_ROUTE_ANCHORS.b3,
      CH202_ROUTE_ANCHORS.c1,
      CH202_ROUTE_ANCHORS.c2,
      CH202_ROUTE_ANCHORS.c3,
      CH202_ROUTE_ANCHORS.c4,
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
    expect(usedKeys.size).toBe(9);
    expect(usedKeys.has(`${CH202_ROUTE_ANCHORS.b1.tx},${CH202_ROUTE_ANCHORS.b1.ty}`)).toBe(false);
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

    // Six Momentum Slash kills: 2 crawlers, 3 drones and the gap moth.
    const momentumHits = hits.filter((hit) => hit.momentum);
    expect(momentumHits).toHaveLength(6);
    for (const hit of momentumHits) {
      expect(hit.blocked).toBe(false);
      expect(hit.killed).toBe(true);
      expect(hit.guardBroken).toBe(false);
      expect(hit.bonus).toBeGreaterThanOrEqual(1);
      expect(hit.bonus).toBeLessThanOrEqual(4);
      expect(hit.damage).toBe(ATTACKS[1].damage + hit.bonus);
      if (hit.enemyType === 'boss') throw new Error('CH.2-02 has no boss encounter');
      expect(hit.damage).toBeGreaterThanOrEqual(ENEMY_CONFIGS[hit.enemyType].maxHp);
    }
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
    }
    expect(sim.getEnemies().filter((enemy) => enemy.alive)).toEqual([]);

    // --- traversal/combat mechanics exercised --------------------------------
    const attacks = events.filter((e) => e.event.type === 'attack');
    expect(attacks.filter((e) => e.event.type === 'attack' && e.event.momentum)).toHaveLength(6);
    expect(attacks.length).toBeGreaterThanOrEqual(16);
    expect(events.filter((e) => e.event.type === 'jump')).toHaveLength(3);
    expect(events.filter((e) => e.event.type === 'dash')).toHaveLength(2);
    const bursts = events.filter(
      (e): e is TimedEvent & { event: Extract<SimEvent, { type: 'projectileBurst' }> } =>
        e.event.type === 'projectileBurst',
    );
    expect(bursts.length).toBeGreaterThanOrEqual(2);
    expect(bursts.every((burst) => burst.event.hitPlayer === false)).toBe(true);
  });

  it('is deterministic and reproducible from its recorded input replay', () => {
    const first = runCh202Level();
    const second = runCh202Level();
    expect(first.sim.getState().finished).toBe(true);
    expect(second.sim.getState().finished).toBe(true);
    expect(second.events).toEqual(first.events);
    expect(second.inputs).toEqual(first.inputs);
    expect(second.path.length).toBe(first.path.length);
    expect(second.sim.getState().finishTime).toBe(first.sim.getState().finishTime);
    expect(second.sim.getState().checkpointIndex).toBe(first.sim.getState().checkpointIndex);
    expect(second.sim.getState().hp).toBe(first.sim.getState().hp);

    const replay = new Simulation(createCh202Level(), FIXED_DT, { maxHp: MAX_HP });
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

  it('proves the vertical ascent crosses all four decks via surface hook and anchor chains before the goal', () => {
    const run = runCh202Level();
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
    const a1Frame = firstAttachFrame('anchor', CH202_ROUTE_ANCHORS.a1.tx, CH202_ROUTE_ANCHORS.a1.ty);
    const a3End = lastReleaseFrame(CH202_ROUTE_ANCHORS.a3.tx, CH202_ROUTE_ANCHORS.a3.ty);
    const b2Frame = firstAttachFrame('anchor', CH202_ROUTE_ANCHORS.b2.tx, CH202_ROUTE_ANCHORS.b2.ty);
    const b3End = lastReleaseFrame(CH202_ROUTE_ANCHORS.b3.tx, CH202_ROUTE_ANCHORS.b3.ty);
    const c1Frame = firstAttachFrame('anchor', CH202_ROUTE_ANCHORS.c1.tx, CH202_ROUTE_ANCHORS.c1.ty);
    const c4End = lastReleaseFrame(CH202_ROUTE_ANCHORS.c4.tx, CH202_ROUTE_ANCHORS.c4.ty);

    // Ordered milestones: slab -> cp1 -> climb1 -> cp2 (F2) -> climb2 -> cp3 (F3) -> final chain -> cp4 (F4) -> goal.
    expect(surfaceFrame).toBeLessThan(cpFrame(1));
    expect(cpFrame(1)).toBeLessThan(a1Frame);
    expect(a3End).toBeLessThan(cpFrame(2));
    expect(cpFrame(2)).toBeLessThan(b2Frame);
    expect(b3End).toBeLessThan(cpFrame(3));
    expect(cpFrame(3)).toBeLessThan(c1Frame);
    expect(c4End).toBeLessThan(cpFrame(4));
    expect(cpFrame(4)).toBeLessThan(goalFrame);
    expect(a1Frame).toBeLessThan(b2Frame);
    expect(b2Frame).toBeLessThan(c1Frame);

    // The player is actually grounded on each deck before leaving it upward.
    const checkpoints = createCh202Level().checkpoints;
    for (const cp of checkpoints) {
      const groundedOnFloor = path.some(
        (sample) =>
          sample.grounded &&
          Math.abs(sample.y - cp.y) < STAND_EPS &&
          Math.abs(sample.x - cp.x) <= 10,
      );
      expect(groundedOnFloor, `grounded at ${cp.id}`).toBe(true);
    }
    // Highest deck is 544px (34 tiles) above the start deck; no trigger/respawn shortcuts.
    const highestY = Math.min(...path.filter((p) => p.grounded).map((p) => p.y));
    expect(Math.abs(highestY - F4_STAND_Y)).toBeLessThan(STAND_EPS);
    expect(events.filter((e) => e.event.type === 'respawn')).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerHurt')).toEqual([]);
  });
});
