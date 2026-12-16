import { describe, expect, it } from 'vitest';
import { ATTACKS } from '../src/gameplay/combat/attacks';
import { ENEMY_CONFIGS } from '../src/gameplay/combat/enemies';
import type { AimTargetKind, SimEvent } from '../src/gameplay/combat/state';
import { TileKind } from '../src/gameplay/collision/TileGrid';
import {
  FIXED_DT,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  TILE_SIZE,
} from '../src/gameplay/constants';
import {
  CH301_ANCHORS,
  CH301_CLIMB1_ANCHORS,
  CH301_CLIMB2_ANCHORS,
  CH301_GOAL_TILE,
  CH301_HAZARD_CLUSTERS,
  CH301_LEVEL_LORE,
  createCh301Level,
  type Ch301AnchorName,
} from '../src/gameplay/level/ch301Level';
import type { LevelData } from '../src/gameplay/level/types';
import {
  makeFrameInput,
  Simulation,
  type FrameInput,
  type PlayerState,
} from '../src/gameplay/Simulation';
import { createCh301Bot, type Ch301BotPhase } from './helpers/ch301-route';

/** Generous cap; the route finishes in about 46 simulated seconds. */
const MAX_FRAMES = 60 * 70;
const FINISH_TIME_BUDGET_S = 60;
/** Ground contact leaves a 1e-6px collision skin, so standing y checks use a small tolerance. */
const STAND_EPS = 1e-3;
/** Player max HP passed explicitly to exercise SimulationOptions. */
const MAX_HP = 5;
/** F3 upper transfer-deck floor row 12 (top y=192) -> standing player center y. */
const F3_STAND_Y = 12 * TILE_SIZE - PLAYER_HALF_H;
const F2_STAND_Y = 24 * TILE_SIZE - PLAYER_HALF_H;
const F1_STAND_Y = 36 * TILE_SIZE - PLAYER_HALF_H;
const LOBBY_STAND_Y = 37 * TILE_SIZE - PLAYER_HALF_H;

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
  phase: Ch301BotPhase;
  ropeAttached: boolean;
  ropeTargetKind: AimTargetKind | null;
  anchorX: number;
  anchorY: number;
  anchorTileX: number;
  anchorTileY: number;
  enemyId: number | null;
}

interface RunRecord {
  level: LevelData;
  sim: Simulation;
  events: TimedEvent[];
  path: PathSample[];
  inputs: FrameInput[];
}

function runCh301Level(): RunRecord {
  const level = createCh301Level();
  const sim = new Simulation(level, FIXED_DT, { maxHp: MAX_HP });
  const bot = createCh301Bot();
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

function tileColumnsForSpan(x: number, halfW: number): number[] {
  const minTx = Math.floor((x - halfW) / TILE_SIZE);
  const maxTx = Math.floor((x + halfW - 1e-6) / TILE_SIZE);
  const cols: number[] = [];
  for (let tx = minTx; tx <= maxTx; tx += 1) cols.push(tx);
  return cols;
}

function bodyOverlapsHazard(level: LevelData, x: number, y: number): boolean {
  const minTy = Math.floor((y - PLAYER_HALF_H + 1e-4) / TILE_SIZE);
  const maxTy = Math.floor((y + PLAYER_HALF_H - 1e-4) / TILE_SIZE);
  for (let ty = minTy; ty <= maxTy; ty += 1) {
    for (const tx of tileColumnsForSpan(x, PLAYER_HALF_W)) {
      if (level.grid.isHazard(tx, ty)) return true;
    }
  }
  return false;
}

const ROUTE_ANCHOR_ORDER: readonly Ch301AnchorName[] = [
  ...CH301_CLIMB1_ANCHORS,
  ...CH301_CLIMB2_ANCHORS,
];

function anchorSpec(name: Ch301AnchorName) {
  return CH301_ANCHORS[name];
}

describe('CH.3-01 headquarters tower completion', () => {
  it('clears the tower through cp1, cp2 and cp3 with all eight enemies defeated, full HP and zero damage or respawns', () => {
    const run = runCh301Level();
    const { level, sim, events, path, inputs } = run;
    const state = sim.getState();
    const finalFrame = path.length - 1;

    // --- goal event, finish time and final position on the F3 transfer deck ---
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
    expect(goalTile).toMatchObject({ tx: 105, ty: 11 });
    expect(goalTile).toEqual({
      tx: CH301_GOAL_TILE.tx,
      ty: CH301_GOAL_TILE.ty,
      x: CH301_GOAL_TILE.tx * TILE_SIZE + TILE_SIZE / 2,
      y: CH301_GOAL_TILE.ty * TILE_SIZE + TILE_SIZE / 2,
    });
    expect(F3_STAND_Y).toBe(181);
    expect(state.grounded).toBe(true);
    expect(state.state).toBe('grounded');
    expect(state.rope.attached).toBe(false);
    expect(Math.abs(state.y - F3_STAND_Y)).toBeLessThan(STAND_EPS);
    expect(state.x + PLAYER_HALF_W).toBeGreaterThan(goalTile.tx * TILE_SIZE);
    expect(state.x - PLAYER_HALF_W).toBeLessThan((goalTile.tx + 1) * TILE_SIZE);
    expect(state.y - PLAYER_HALF_H).toBeLessThan((goalTile.ty + 1) * TILE_SIZE);
    expect(state.y + PLAYER_HALF_H).toBeGreaterThan(goalTile.ty * TILE_SIZE);
    expect(path[finalFrame]!.grounded).toBe(true);

    // --- three checkpoints reached in route order, all grounded before the goal ---
    expect(level.checkpoints.map((cp) => cp.id)).toEqual(['start', 'cp1', 'cp2', 'cp3']);
    const checkpointEvents = events.filter((e) => e.event.type === 'checkpoint');
    expect(
      checkpointEvents.map((e) => (e.event.type === 'checkpoint' ? e.event.index : null)),
    ).toEqual([1, 2, 3]);
    expect(state.checkpointIndex).toBe(3);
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
    expect(checkpointEvents[0]!.frame).toBeLessThan(checkpointEvents[1]!.frame);
    expect(checkpointEvents[1]!.frame).toBeLessThan(checkpointEvents[2]!.frame);
    expect(checkpointEvents.map((e) => path[e.frame]!.y.toFixed(0))).toEqual([
      '565',
      '373',
      '181',
    ]);

    // --- zero respawns of any kind, no death, no damage, no manual reset ---
    const respawns = events.filter(
      (e): e is TimedEvent & { event: RespawnEvent } => e.event.type === 'respawn',
    );
    expect(respawns).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerDied')).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerHurt')).toEqual([]);
    expect(path.every((sample) => sample.hp === MAX_HP)).toBe(true);
    expect(state.hp).toBe(MAX_HP);
    expect(inputs.every((input) => !input.respawnPressed)).toBe(true);

    // --- both lore triggers fire once with exact required text and route placement ---
    expect(level.lore).toEqual(CH301_LEVEL_LORE);
    const loreEvents = events.filter(
      (e): e is TimedEvent & { event: LoreEvent } => e.event.type === 'lore',
    );
    expect(loreEvents).toHaveLength(2);
    expect(loreEvents.map((e) => e.event.id)).toEqual(['ch3-01-sign', 'ch3-01-log']);
    expect(loreEvents.map((e) => e.event.kind)).toEqual(['sign', 'log']);
    expect(loreEvents.map((e) => e.event.text)).toEqual([
      '회사 본사 — 관계자 외 출입 제한',
      '유지보수 로그: 전 층 관리 시스템 정상. 침입자 감지.',
    ]);
    expect(loreEvents.map((e) => [e.event.x, e.event.y])).toEqual([
      [88, 581],
      [1208, 373],
    ]);
    for (const timed of loreEvents) {
      const trigger = CH301_LEVEL_LORE.find((candidate) => candidate.id === timed.event.id)!;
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
    const cpFrame = (index: number): number =>
      checkpointEvents.find(
        (e) => e.event.type === 'checkpoint' && e.event.index === index,
      )!.frame;
    expect(loreEvents[0]!.frame).toBeLessThan(cpFrame(1));
    expect(loreEvents[1]!.frame).toBeGreaterThan(cpFrame(2));
    expect(loreEvents[1]!.frame).toBeLessThan(cpFrame(3));

    // --- anchor / surface / attach stats -------------------------------------
    const attachEvents = events.filter(
      (e): e is TimedEvent & { event: AttachEvent } => e.event.type === 'attach',
    );
    expect(attachEvents).toHaveLength(17);
    const surfaceAttaches = attachEvents.filter((e) => e.event.targetKind === 'surface');
    const anchorAttaches = attachEvents.filter((e) => e.event.targetKind === 'anchor');
    const enemyAttaches = attachEvents.filter((e) => e.event.targetKind === 'enemy');
    expect(surfaceAttaches).toHaveLength(1);
    expect(anchorAttaches).toHaveLength(10);
    expect(enemyAttaches.map((e) => e.event.enemyId)).toEqual([1, 2, 4, 5, 7, 8]);
    expect(events.filter((e) => e.event.type === 'release')).toHaveLength(17);

    // The single surface hook is the broken glass canopy underside over gap A.
    expect(surfaceAttaches[0]!.frame).toBeLessThan(cpFrame(1));
    const surfaceSamples = path.filter(
      (sample) => sample.ropeAttached && sample.ropeTargetKind === 'surface',
    );
    expect(surfaceSamples.length).toBeGreaterThan(10);
    for (const sample of surfaceSamples) {
      expect(sample.anchorTileY).toBe(28);
      expect(sample.anchorTileX).toBeGreaterThanOrEqual(26);
      expect(sample.anchorTileX).toBeLessThanOrEqual(33);
      expect(sample.anchorY).toBe(28 * TILE_SIZE + TILE_SIZE + 2);
      expect(level.grid.isAnchor(sample.anchorTileX, sample.anchorTileY)).toBe(false);
      expect(level.grid.isSolid(sample.anchorTileX, sample.anchorTileY)).toBe(true);
    }
    expect(surfaceSamples.some((sample) => sample.x > 21 * TILE_SIZE && sample.x < 33 * TILE_SIZE)).toBe(
      true,
    );

    // All ten anchors used in route order: climb 1 a1..a5 then climb 2 b1..b5.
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
      ROUTE_ANCHOR_ORDER.map((name) => {
        const anchor = anchorSpec(name);
        return `${anchor.tx},${anchor.ty}`;
      }),
    );
    for (const name of ROUTE_ANCHOR_ORDER) {
      const anchor = anchorSpec(name);
      const key = `${anchor.tx},${anchor.ty}`;
      expect(level.grid.isAnchor(anchor.tx, anchor.ty), `${name} anchor tile`).toBe(true);
      const anchorPoint = level.grid.anchors.find(
        (candidate) => candidate.tx === anchor.tx && candidate.ty === anchor.ty,
      )!;
      expect(anchorPoint.x).toBe(anchor.x);
      expect(anchorPoint.y).toBe(anchor.y);
      const samples = anchorSamplesByTile.get(key) ?? [];
      expect(samples.length, `${name} hold frames`).toBeGreaterThanOrEqual(5);
      for (const sample of samples) {
        expect(sample.anchorX).toBe(anchor.x);
        expect(sample.anchorY).toBe(anchor.y);
      }
    }
    const anchorFrame = (name: Ch301AnchorName): number =>
      anchorSamplesByTile.get(`${anchorSpec(name).tx},${anchorSpec(name).ty}`)![0]!.frame;
    // Climb 1 happens between cp1 and cp2; climb 2 between the gap moth and cp3.
    expect(cpFrame(1)).toBeLessThan(anchorFrame('a1'));
    for (const name of CH301_CLIMB1_ANCHORS) {
      expect(anchorFrame(name)).toBeGreaterThan(cpFrame(1));
      expect(anchorFrame(name)).toBeLessThan(cpFrame(2));
    }
    for (const name of CH301_CLIMB2_ANCHORS) {
      expect(anchorFrame(name)).toBeGreaterThan(cpFrame(2));
      expect(anchorFrame(name)).toBeLessThan(cpFrame(3));
    }
    expect(anchorFrame('a5')).toBeLessThan(cpFrame(2));
    expect(cpFrame(2)).toBeLessThan(anchorFrame('b1'));

    // --- combat proof: all 8 enemies killed, momentum zips and turret guard breaks ---
    expect(sim.getEnemies()).toHaveLength(8);
    const hits = events
      .filter((e): e is TimedEvent & { event: HitEvent } => e.event.type === 'hit')
      .map((e) => ({ ...e, ...e.event }));
    expect(hits).toHaveLength(16);

    const blockedHits = hits.filter((hit) => hit.blocked);
    expect(blockedHits).toHaveLength(4);
    for (const hit of blockedHits) {
      expect(hit.enemyType).toBe('turret');
      expect([3, 6]).toContain(hit.enemyId);
      expect(hit.damage).toBe(0);
      expect(hit.bonus).toBe(0);
      expect(hit.killed).toBe(false);
      expect(hit.momentum).toBe(false);
    }

    // Six Momentum Slash kills: 3 drones, 2 crawlers and the gap moth.
    const momentumHits = hits.filter((hit) => hit.momentum);
    expect(momentumHits).toHaveLength(6);
    for (const hit of momentumHits) {
      expect(hit.blocked).toBe(false);
      expect(hit.killed).toBe(true);
      expect(hit.guardBroken).toBe(false);
      expect(hit.bonus).toBeGreaterThanOrEqual(1);
      expect(hit.bonus).toBeLessThanOrEqual(4);
      expect(hit.damage).toBe(ATTACKS[1].damage + hit.bonus);
      if (hit.enemyType === 'boss') throw new Error('CH.3-01 has no boss encounter');
      expect(hit.damage).toBeGreaterThanOrEqual(ENEMY_CONFIGS[hit.enemyType].maxHp);
    }
    expect(
      momentumHits.filter((h) => h.enemyType === 'crawler').map((h) => h.enemyId).sort(),
    ).toEqual([2, 5]);
    expect(
      momentumHits.filter((h) => h.enemyType === 'drone').map((h) => h.enemyId).sort(),
    ).toEqual([1, 4, 8]);
    expect(momentumHits.filter((h) => h.enemyType === 'moth').map((h) => h.enemyId)).toEqual([7]);

    // Each turret: blocked, blocked, finisher guard break (2), 1, 1 (kill).
    for (const turretId of [3, 6]) {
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
    expect(events.filter((e) => e.event.type === 'jump')).toHaveLength(3);
    expect(events.filter((e) => e.event.type === 'dash')).toHaveLength(3);
    const bursts = events.filter(
      (e): e is TimedEvent & { event: Extract<SimEvent, { type: 'projectileBurst' }> } =>
        e.event.type === 'projectileBurst',
    );
    expect(bursts.length).toBeGreaterThanOrEqual(3);
    expect(bursts.every((burst) => burst.event.hitPlayer === false)).toBe(true);
  });

  it('is deterministic and reproducible from its recorded input replay', () => {
    const first = runCh301Level();
    const second = runCh301Level();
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
    expect(second.sim.getState().hp).toBe(first.sim.getState().hp);

    const replay = new Simulation(createCh301Level(), FIXED_DT, { maxHp: MAX_HP });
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
    expect(replay.getState().checkpointIndex).toBe(3);
    expect(replay.getState().hp).toBe(MAX_HP);
    expect(replay.getState().x).toBe(first.sim.getState().x);
    expect(replay.getState().y).toBe(first.sim.getState().y);
    expect(replay.getEnemies().every((enemy) => !enemy.alive)).toBe(true);
    expect(replayedEvents).toEqual(first.events);
  });

  it('proves the zig-zag ascent crosses both hazard pits, the canopy swing and both anchor climbs without touching a hazard', () => {
    const run = runCh301Level();
    const { level, events, path, sim } = run;
    expect(sim.getState().finished).toBe(true);
    expect(events.filter((e) => e.event.type === 'respawn')).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerHurt')).toEqual([]);
    const goalFrame = events.find((e) => e.event.type === 'goal')!.frame;

    // No player body sample ever overlaps a hazard tile across the whole run.
    for (const sample of path) {
      expect(
        bodyOverlapsHazard(level, sample.x, sample.y),
        `frame ${sample.frame} at (${sample.x.toFixed(1)},${sample.y.toFixed(1)}) touched a hazard`,
      ).toBe(false);
    }

    // Both bottom-row pit clusters are crossed in the air or on a rope.
    const pitSpans = CH301_HAZARD_CLUSTERS.map(([from, to]) => ({
      from,
      to,
      minX: from * TILE_SIZE,
      maxX: (to + 1) * TILE_SIZE,
    }));
    expect(pitSpans).toHaveLength(2);
    for (let index = 0; index < pitSpans.length; index += 1) {
      const span = pitSpans[index]!;
      const inPit = path.filter((sample) => sample.x >= span.minX && sample.x <= span.maxX);
      expect(inPit.length, `pit cols ${span.from}-${span.to} crossed`).toBeGreaterThan(0);
      expect(
        inPit.some((sample) => sample.ropeAttached || !sample.grounded),
        `pit cols ${span.from}-${span.to} crossed in the air or on a rope`,
      ).toBe(true);
      const groundedInPit = path.filter(
        (sample) =>
          sample.grounded &&
          sample.x > span.minX &&
          sample.x < span.maxX,
      );
      if (index === 0) {
        // Gap A: no grounding inside the atrium opening at all until F1.
        expect(groundedInPit, 'no grounding inside gap A cols 21-32').toEqual([]);
      } else {
        // The right atrium void sits under the F3 transfer deck; grounding over its
        // columns is only on F3 (y=181), never lower down in the shaft.
        expect(groundedInPit.length).toBeGreaterThan(0);
        for (const sample of groundedInPit) {
          expect(Math.abs(sample.y - F3_STAND_Y)).toBeLessThan(STAND_EPS);
        }
      }
    }

    // Rope swing specifically carries the player over gap A, climb 1 (right void)
    // and climb 2 (left atrium shaft).
    const anchorSamples = path.filter(
      (s) => s.ropeAttached && s.ropeTargetKind === 'anchor',
    );
    expect(
      anchorSamples.some((s) => s.x > 87 * TILE_SIZE && s.x < 111 * TILE_SIZE),
      'climb 1 crossed on anchors over the right-hand void',
    ).toBe(true);
    expect(
      anchorSamples.some((s) => s.x > 20 * TILE_SIZE && s.x < 44 * TILE_SIZE),
      'climb 2 crossed on anchors over the left atrium shaft',
    ).toBe(true);
    const surfaceSamples = path.filter(
      (s) => s.ropeAttached && s.ropeTargetKind === 'surface',
    );
    expect(
      surfaceSamples.some((s) => s.x > 21 * TILE_SIZE && s.x < 33 * TILE_SIZE),
      'gap A canopy swing samples',
    ).toBe(true);
    expect(surfaceSamples.some((s) => s.grounded)).toBe(false);

    // Landings occur on every intended deck height (lobby, F1, F1 ledge, F2, F2 ledge, F3).
    for (const standY of [LOBBY_STAND_Y, F1_STAND_Y, 533, F2_STAND_Y, 341, F3_STAND_Y]) {
      expect(
        path.some((sample) => sample.grounded && Math.abs(sample.y - standY) < STAND_EPS),
        `grounded on floor y=${standY}`,
      ).toBe(true);
    }

    // Grounded at every checkpoint.
    for (const checkpoint of level.checkpoints) {
      expect(
        path.some(
          (sample) =>
            sample.grounded &&
            Math.abs(sample.x - checkpoint.x) <= 12 &&
            Math.abs(sample.y - checkpoint.y) <= 3,
        ),
        `grounded near ${checkpoint.id}`,
      ).toBe(true);
    }

    // Release ordering milestones: canopy -> cp1 -> climb1 -> F2 landing -> cp2 ->
    // moth/climb2 -> F3 landing -> cp3 -> drone 8 -> goal.
    const cpFrame = (index: number): number =>
      events.find((e) => e.event.type === 'checkpoint' && e.event.index === index)!.frame;
    const deathFrame = (id: number): number =>
      events.find((e) => e.event.type === 'enemyDied' && e.event.enemyId === id)!.frame;
    const firstAttachFrame = (kind: 'surface' | 'anchor', tx?: number, ty?: number): number => {
      const sample = path.find(
        (p) =>
          p.ropeAttached &&
          p.ropeTargetKind === kind &&
          (tx === undefined || (p.anchorTileX === tx && p.anchorTileY === ty)),
      );
      expect(sample, `attach ${kind} ${tx ?? ''},${ty ?? ''}`).toBeDefined();
      return sample!.frame;
    };
    const surfaceFrame = firstAttachFrame('surface');
    const a1Frame = firstAttachFrame('anchor', CH301_ANCHORS.a1.tx, CH301_ANCHORS.a1.ty);
    const a5Release = (() => {
      let frame = -1;
      for (const sample of path) {
        if (
          sample.ropeAttached &&
          sample.ropeTargetKind === 'anchor' &&
          sample.anchorTileX === CH301_ANCHORS.a5.tx &&
          sample.anchorTileY === CH301_ANCHORS.a5.ty
        ) {
          frame = sample.frame;
        }
      }
      expect(frame).toBeGreaterThanOrEqual(0);
      return frame;
    })();
    const b1Frame = firstAttachFrame('anchor', CH301_ANCHORS.b1.tx, CH301_ANCHORS.b1.ty);
    const b5Release = (() => {
      let frame = -1;
      for (const sample of path) {
        if (
          sample.ropeAttached &&
          sample.ropeTargetKind === 'anchor' &&
          sample.anchorTileX === CH301_ANCHORS.b5.tx &&
          sample.anchorTileY === CH301_ANCHORS.b5.ty
        ) {
          frame = sample.frame;
        }
      }
      expect(frame).toBeGreaterThanOrEqual(0);
      return frame;
    })();
    expect(deathFrame(1)).toBeLessThan(surfaceFrame);
    expect(surfaceFrame).toBeLessThan(cpFrame(1));
    expect(cpFrame(1)).toBeLessThan(deathFrame(2));
    expect(deathFrame(2)).toBeLessThan(a1Frame);
    expect(a5Release).toBeLessThan(cpFrame(2));
    expect(cpFrame(2)).toBeLessThan(deathFrame(4));
    expect(deathFrame(4)).toBeLessThan(deathFrame(5));
    expect(deathFrame(5)).toBeLessThan(deathFrame(6));
    expect(deathFrame(6)).toBeLessThan(deathFrame(7));
    expect(deathFrame(7)).toBeLessThan(b1Frame);
    expect(b1Frame).toBeLessThan(cpFrame(3));
    expect(b5Release).toBeLessThan(cpFrame(3));
    expect(cpFrame(3)).toBeLessThan(deathFrame(8));
    expect(deathFrame(8)).toBeLessThan(goalFrame);

    // Dropping straight from a5 lands grounded on F2 right end (col 81) before cp2.
    const f2Landing = path.find(
      (sample, index) =>
        index > 0 &&
        sample.frame > a5Release &&
        sample.frame < cpFrame(2) &&
        sample.grounded &&
        Math.abs(sample.y - F2_STAND_Y) < STAND_EPS &&
        sample.x > 79 * TILE_SIZE &&
        sample.x < 83 * TILE_SIZE,
    );
    expect(f2Landing, 'grounded on F2 right end after a5').toBeDefined();
    // Dropping straight from b5 lands grounded on F3 left end (col 33) before cp3.
    const f3Landing = path.find(
      (sample) =>
        sample.frame > b5Release &&
        sample.frame < cpFrame(3) &&
        sample.grounded &&
        Math.abs(sample.y - F3_STAND_Y) < STAND_EPS &&
        sample.x > 32 * TILE_SIZE &&
        sample.x < 36 * TILE_SIZE,
    );
    expect(f3Landing, 'grounded on F3 left end after b5').toBeDefined();

    // Structural anchors of the level remain intact at the end of the run.
    expect(level.grid.tileAt(0, 0)).toBe(TileKind.Solid);
    expect(level.grid.tileAt(111, 0)).toBe(TileKind.Solid);
    expect(level.grid.tileAt(CH301_GOAL_TILE.tx, CH301_GOAL_TILE.ty)).toBe(TileKind.Goal);
    expect(sim.getState().hp).toBe(MAX_HP);
  });
});
