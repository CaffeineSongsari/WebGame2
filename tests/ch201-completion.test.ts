import { describe, expect, it } from 'vitest';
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
  CH201_ANCHORS,
  CH201_HAZARD_CLUSTERS,
  CH201_LEVEL_LORE,
  createCh201Level,
} from '../src/gameplay/level/ch201Level';
import type { LevelData } from '../src/gameplay/level/types';
import {
  makeFrameInput,
  Simulation,
  type FrameInput,
  type PlayerState,
} from '../src/gameplay/Simulation';
import { createCh201Bot, type Ch201BotPhase } from './helpers/ch201-route';

/** Upper bound for simulated time; this route finishes in about 24 simulated seconds. */
const MAX_FRAMES = 60 * 45;
const FINISH_TIME_BUDGET_S = 35;
/** Ground contact leaves a 1e-6px collision skin, so standing y checks use a small tolerance. */
const STAND_EPS = 1e-3;
/** Player max HP passed explicitly to exercise SimulationOptions. */
const MAX_HP = 5;
/** Goal lift platform top row 8 (top y=128) -> standing player center y. */
const GOAL_PLATFORM_STAND_Y = 8 * TILE_SIZE - PLAYER_HALF_H;

type HitEvent = Extract<SimEvent, { type: 'hit' }>;
type EnemyDiedEvent = Extract<SimEvent, { type: 'enemyDied' }>;
type RespawnEvent = Extract<SimEvent, { type: 'respawn' }>;
type AttachEvent = Extract<SimEvent, { type: 'attach' }>;
type LoreEvent = Extract<SimEvent, { type: 'lore' }>;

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
  phase: Ch201BotPhase;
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

function runCh201Level(): RunRecord {
  const level = createCh201Level();
  const sim = new Simulation(level, FIXED_DT, { maxHp: MAX_HP });
  const bot = createCh201Bot();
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

describe('CH.2-01 halted construction yard completion', () => {
  it('reaches the goal through cp1, cp2 and cp3 with all seven enemies cleared, no damage and no respawns', () => {
    const run = runCh201Level();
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

    // Standing on the steel lift platform (row 8, top y=128) inside goal tile (116,7).
    const goalTile = level.goalTile;
    expect(goalTile).toMatchObject({ tx: 116, ty: 7 });
    expect(GOAL_PLATFORM_STAND_Y).toBe(117);
    expect(state.grounded).toBe(true);
    expect(state.state).toBe('grounded');
    expect(state.rope.attached).toBe(false);
    expect(Math.abs(state.y - GOAL_PLATFORM_STAND_Y)).toBeLessThan(STAND_EPS);
    expect(state.x + PLAYER_HALF_W).toBeGreaterThan(goalTile.tx * TILE_SIZE);
    expect(state.x - PLAYER_HALF_W).toBeLessThan((goalTile.tx + 1) * TILE_SIZE);
    expect(state.y - PLAYER_HALF_H).toBeLessThan((goalTile.ty + 1) * TILE_SIZE);
    expect(state.y + PLAYER_HALF_H).toBeGreaterThan(goalTile.ty * TILE_SIZE);
    expect(path[finalFrame]!.grounded).toBe(true);

    // --- checkpoints 1, 2 and 3, in order, before the goal --------------------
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

    // --- zero respawns of any kind, no death, no damage, no manual reset ------
    const respawns = events.filter(
      (e): e is TimedEvent & { event: RespawnEvent } => e.event.type === 'respawn',
    );
    expect(respawns).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerDied')).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerHurt')).toEqual([]);
    expect(path.every((sample) => sample.hp === MAX_HP)).toBe(true);
    expect(state.hp).toBe(MAX_HP);
    expect(inputs.every((input) => !input.respawnPressed)).toBe(true);

    // --- lore triggers: exactly once each, exact data, friend frames ---------
    expect(level.lore).toEqual(CH201_LEVEL_LORE);
    const loreEvents = events.filter(
      (e): e is TimedEvent & { event: LoreEvent } => e.event.type === 'lore',
    );
    expect(loreEvents).toHaveLength(2);
    expect(loreEvents.map((e) => e.event.id)).toEqual(['ch2-01-sign', 'ch2-01-log']);
    expect(loreEvents.map((e) => e.event.kind)).toEqual(['sign', 'log']);
    expect(loreEvents.map((e) => e.event.text)).toEqual([
      '관리 시설 확장 현장 — 관리 범위 확대',
      '작업 로그: 지하 보호 구역 공사 완료. 지상 출입 제한.',
    ]);
    for (let index = 0; index < loreEvents.length; index += 1) {
      const loreEvent = loreEvents[index]!;
      const trigger = CH201_LEVEL_LORE[index]!;
      expect(loreEvent.event.id).toBe(trigger.id);
      expect(loreEvent.event.kind).toBe(trigger.kind);
      expect(loreEvent.event.text).toBe(trigger.text);
      expect(loreEvent.event.x).toBe(trigger.x);
      expect(loreEvent.event.y).toBe(trigger.y);
      const sample = path[loreEvent.frame]!;
      expect(Math.abs(sample.x - trigger.x)).toBeLessThanOrEqual(24);
      expect(Math.abs(sample.y - trigger.y)).toBeLessThanOrEqual(24);
    }
    expect(loreEvents[0]!.frame).toBeLessThan(loreEvents[1]!.frame);
    expect(loreEvents[0]!.frame).toBeLessThan(checkpointEvents[0]!.frame);
    expect(loreEvents[1]!.frame).toBeGreaterThan(checkpointEvents[1]!.frame);
    expect(loreEvents[1]!.frame).toBeLessThan(checkpointEvents[2]!.frame);

    // --- combat proof: all seven placed enemies are hit and killed ------------
    expect(sim.getEnemies()).toHaveLength(7);
    const hits = events
      .filter((e): e is TimedEvent & { event: HitEvent } => e.event.type === 'hit')
      .map((e) => ({ ...e, ...e.event }));
    expect(hits).toHaveLength(11);
    expect([...new Set(hits.map((h) => h.enemyId))].sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    const momentumHits = hits.filter((h) => h.momentum);
    expect(momentumHits).toHaveLength(6);
    for (const hit of momentumHits) {
      expect(hit.blocked).toBe(false);
      expect(hit.killed).toBe(true);
      expect(hit.bonus).toBeGreaterThanOrEqual(1);
      if (hit.enemyType === 'boss') throw new Error('unexpected boss hit');
      expect(hit.damage).toBeGreaterThanOrEqual(ENEMY_CONFIGS[hit.enemyType].maxHp);
    }
    expect(momentumHits.filter((h) => h.enemyType === 'drone' && h.killed)).toHaveLength(3);
    expect(momentumHits.filter((h) => h.enemyType === 'crawler' && h.killed)).toHaveLength(2);
    expect(momentumHits.filter((h) => h.enemyType === 'moth' && h.killed)).toHaveLength(1);
    const turretHits = hits.filter((h) => h.enemyId === 5);
    expect(turretHits).toHaveLength(5);
    expect(turretHits.every((h) => h.enemyType === 'turret')).toBe(true);
    expect(turretHits.map((h) => h.blocked)).toEqual([true, true, false, false, false]);
    expect(turretHits.map((h) => h.guardBroken)).toEqual([false, false, true, false, false]);
    expect(turretHits.map((h) => h.damage)).toEqual([0, 0, 2, 1, 1]);
    expect(turretHits.map((h) => h.killed)).toEqual([false, false, false, false, true]);

    const deaths = events
      .filter((e): e is TimedEvent & { event: EnemyDiedEvent } => e.event.type === 'enemyDied')
      .map((e) => e.event);
    expect(deaths).toHaveLength(7);
    expect(deaths.map((d) => d.enemyId).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(sim.getEnemies().filter((enemy) => enemy.alive)).toEqual([]);

    // Turret fired one spore (which burst harmlessly); no projectile ever hit the player.
    const bursts = events.filter(
      (e): e is TimedEvent & { event: Extract<SimEvent, { type: 'projectileBurst' }> } =>
        e.event.type === 'projectileBurst',
    );
    expect(bursts.length).toBeGreaterThanOrEqual(1);
    expect(bursts.every((e) => e.event.hitPlayer === false)).toBe(true);

    // --- traversal proof: surface hook over gap A, all ten anchors, Zips ------
    const attachEvents = events.filter(
      (e): e is TimedEvent & { event: AttachEvent } => e.event.type === 'attach',
    );
    const surfaceAttaches = attachEvents.filter((e) => e.event.targetKind === 'surface');
    const anchorAttaches = attachEvents.filter((e) => e.event.targetKind === 'anchor');
    const enemyAttaches = attachEvents.filter((e) => e.event.targetKind === 'enemy');
    expect(surfaceAttaches).toHaveLength(1);
    expect(anchorAttaches).toHaveLength(10);
    expect(enemyAttaches.map((e) => (e.event.targetKind === 'enemy' ? e.event.enemyId : null))).toEqual(
      [1, 2, 3, 4, 6, 7],
    );
    expect(events.filter((e) => e.event.type === 'release')).toHaveLength(
      attachEvents.length,
    );

    // Surface hook hits the broken deck underside (tile row 21, attach y=354) over gap A.
    const surfaceFrame = surfaceAttaches[0]!.frame;
    const surfaceSamples = path.filter(
      (p) => p.ropeAttached && p.ropeTargetKind === 'surface',
    );
    expect(surfaceSamples.length).toBeGreaterThan(10);
    expect(surfaceFrame).toBeLessThan(checkpointEvents[0]!.frame);
    for (const sample of surfaceSamples) {
      expect(sample.anchorTileY).toBe(21);
      expect(sample.anchorTileX).toBeGreaterThanOrEqual(28);
      expect(sample.anchorTileX).toBeLessThanOrEqual(34);
      expect(sample.anchorY).toBe(21 * TILE_SIZE + TILE_SIZE + 2);
      expect(level.grid.isAnchor(sample.anchorTileX, sample.anchorTileY)).toBe(false);
      expect(level.grid.isSolid(sample.anchorTileX, sample.anchorTileY)).toBe(true);
    }
    expect(surfaceSamples[0]!.x).toBeGreaterThan(25 * TILE_SIZE);
    expect(surfaceSamples[0]!.x).toBeLessThan(28 * TILE_SIZE);

    // Anchor order along the route: A0 (gap A) -> A1..A4 (gap B) -> D1..D3 (tower) -> F1..F2 (lift).
    const expectedAnchors = [
      CH201_ANCHORS.a0,
      CH201_ANCHORS.a1,
      CH201_ANCHORS.a2,
      CH201_ANCHORS.a3,
      CH201_ANCHORS.a4,
      CH201_ANCHORS.d1,
      CH201_ANCHORS.d2,
      CH201_ANCHORS.d3,
      CH201_ANCHORS.f1,
      CH201_ANCHORS.f2,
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
    expect(anchorOrder).toEqual(expectedAnchors.map((a) => `${a.tx},${a.ty}`));
    for (const anchor of expectedAnchors) {
      const key = `${anchor.tx},${anchor.ty}`;
      expect(level.grid.isAnchor(anchor.tx, anchor.ty), `anchor ${key} is an anchor tile`).toBe(
        true,
      );
      const samples = anchorSamplesByTile.get(key) ?? [];
      expect(samples.length, `anchor ${key} rope samples`).toBeGreaterThan(3);
      for (const sample of samples) {
        expect(sample.anchorX).toBe(anchor.x);
        expect(sample.anchorY).toBe(anchor.y);
      }
    }
    // Route ordering between the chains and the checkpoints:
    //   surface + A0 before cp1; A1..A4 before cp2; D1..D3 before cp3; F1..F2 after cp3.
    const sampleFrameForAnchor = (tx: number, ty: number): number =>
      anchorSamplesByTile.get(`${tx},${ty}`)![0]!.frame;
    expect(surfaceFrame).toBeLessThan(sampleFrameForAnchor(37, 22));
    expect(sampleFrameForAnchor(37, 22)).toBeLessThan(checkpointEvents[0]!.frame);
    expect(checkpointEvents[0]!.frame).toBeLessThan(sampleFrameForAnchor(54, 19));
    for (const anchor of [CH201_ANCHORS.a1, CH201_ANCHORS.a2, CH201_ANCHORS.a3, CH201_ANCHORS.a4]) {
      expect(sampleFrameForAnchor(anchor.tx, anchor.ty)).toBeLessThan(checkpointEvents[1]!.frame);
    }
    for (const anchor of [CH201_ANCHORS.d1, CH201_ANCHORS.d2, CH201_ANCHORS.d3]) {
      expect(sampleFrameForAnchor(anchor.tx, anchor.ty)).toBeGreaterThan(checkpointEvents[1]!.frame);
      expect(sampleFrameForAnchor(anchor.tx, anchor.ty)).toBeLessThan(checkpointEvents[2]!.frame);
    }
    for (const anchor of [CH201_ANCHORS.f1, CH201_ANCHORS.f2]) {
      expect(sampleFrameForAnchor(anchor.tx, anchor.ty)).toBeGreaterThan(checkpointEvents[2]!.frame);
      expect(sampleFrameForAnchor(anchor.tx, anchor.ty)).toBeLessThan(goal.frame);
    }

    // Exactly one air dash is used (to clear the turret's spore while jumping to its ledge).
    expect(events.filter((e) => e.event.type === 'jump').length).toBe(6);
    expect(events.filter((e) => e.event.type === 'dash')).toHaveLength(1);
    expect(events.filter((e) => e.event.type === 'land').length).toBeGreaterThanOrEqual(5);
  });

  it('is deterministic and reproducible from its recorded input replay', () => {
    const first = runCh201Level();
    const second = runCh201Level();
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

    // Replaying the recorded per-frame inputs on a fresh simulation yields the
    // exact same event timeline without the closed-loop bot.
    const replay = new Simulation(createCh201Level(), FIXED_DT, { maxHp: MAX_HP });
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
    expect(replay.getEnemies().every((enemy) => !enemy.alive)).toBe(true);
    expect(replayedEvents).toEqual(first.events);
  });

  it('crosses every hazard pit using normal traversal without ever touching a hazard tile', () => {
    const run = runCh201Level();
    const { level, events, path } = run;
    expect(run.sim.getState().finished).toBe(true);
    expect(events.filter((e) => e.event.type === 'respawn')).toEqual([]);

    // No player body sample ever overlaps a hazard tile across the whole run.
    for (const sample of path) {
      expect(
        bodyOverlapsHazard(level, sample.x, sample.y),
        `frame ${sample.frame} at (${sample.x.toFixed(1)},${sample.y.toFixed(1)}) touched a hazard`,
      ).toBe(false);
    }

    // Every hazard pit cluster is genuinely traversed from left to right, either
    // airborne (entrance jump) or on a surface/anchor swing, without grounding in the pit.
    const pitSpans = CH201_HAZARD_CLUSTERS.map(([from, to]) => ({
      from,
      to,
      minX: from * TILE_SIZE,
      maxX: (to + 1) * TILE_SIZE,
    }));
    for (let index = 0; index < pitSpans.length; index += 1) {
      const span = pitSpans[index]!;
      const inPit = path.filter((sample) => sample.x >= span.minX && sample.x <= span.maxX);
      expect(inPit.length, `pit cols ${span.from}-${span.to} crossed`).toBeGreaterThan(0);
      expect(
        inPit.some((sample) => sample.ropeAttached || !sample.grounded),
        `pit cols ${span.from}-${span.to} crossed in the air or on a rope`,
      ).toBe(true);
      // No grounded sample sits inside the open pit columns; the final cluster is the
      // exception only because the steel lift platform (cols 114-118) sits high above it.
      const groundedInPit = path.filter(
        (sample) =>
          sample.grounded &&
          sample.x > span.minX &&
          sample.x < span.maxX,
      );
      if (index < pitSpans.length - 1) {
        expect(
          groundedInPit,
          `no grounding inside pit cols ${span.from}-${span.to}`,
        ).toEqual([]);
      } else {
        expect(groundedInPit.length).toBeGreaterThan(0);
        for (const sample of groundedInPit) {
          expect(Math.abs(sample.y - GOAL_PLATFORM_STAND_Y)).toBeLessThan(STAND_EPS);
        }
      }
    }

    // Rope swing specifically carries the player over gap B, pit C and the final gap.
    const anchorSamples = path.filter(
      (s) => s.ropeAttached && s.ropeTargetKind === 'anchor',
    );
    expect(
      anchorSamples.some((s) => s.x > 52 * TILE_SIZE && s.x < 70 * TILE_SIZE),
      'gap B crossed on anchors',
    ).toBe(true);
    expect(
      anchorSamples.some((s) => s.x > 98 * TILE_SIZE && s.x < 103 * TILE_SIZE),
      'pit C crossed on anchors',
    ).toBe(true);
    expect(
      anchorSamples.some((s) => s.x > 112 * TILE_SIZE && s.x < 114 * TILE_SIZE),
      'final gap crossed on the tower-crane anchors',
    ).toBe(true);

    // Grounded landings occur on every intended floor height (entrance, T1, T2, tower deck, lift).
    for (const standY of [469, 437, 405, 213, 117]) {
      expect(
        path.some((sample) => sample.grounded && Math.abs(sample.y - standY) < STAND_EPS),
        `grounded on floor y=${standY}`,
      ).toBe(true);
    }

    // At least one sample of each hazard-adjacent floor is grounded (no skipped checkpoints).
    for (const checkpoint of level.checkpoints) {
      expect(
        path.some(
          (sample) =>
            sample.grounded &&
            Math.abs(sample.x - checkpoint.x) <= 10 &&
            Math.abs(sample.y - checkpoint.y) <= 3,
        ),
        `grounded at ${checkpoint.id}`,
      ).toBe(true);
    }
    expect(level.grid.tileAt(0, 0)).toBe(TileKind.Solid);
  });
});
