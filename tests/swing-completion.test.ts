import { describe, expect, it } from 'vitest';
import type { AimTargetKind, SimEvent } from '../src/gameplay/combat/state';
import {
  FIXED_DT,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  TILE_SIZE,
} from '../src/gameplay/constants';
import { createSwingLevel } from '../src/gameplay/level/swingLevel';
import {
  makeFrameInput,
  Simulation,
  type FrameInput,
  type PlayerState,
} from '../src/gameplay/Simulation';
import {
  SWING_ROUTE_ANCHORS,
  createSwingBot,
  type SwingBotPhase,
} from './helpers/swing-route';

/** Upper bound for simulated time; this route finishes in about 15 simulated seconds. */
const MAX_FRAMES = 60 * 45;
const FINISH_TIME_BUDGET_S = 40;
/** Ground contact leaves a 1e-6px collision skin, so standing y checks use a small tolerance. */
const STAND_EPS = 1e-3;
/** Player max HP passed explicitly to exercise SimulationOptions. */
const MAX_HP = 5;
/** Goal platform top row 6 (top y=96) -> standing player center y. */
const GOAL_PLATFORM_STAND_Y = 6 * TILE_SIZE - PLAYER_HALF_H;

type RespawnEvent = Extract<SimEvent, { type: 'respawn' }>;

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
  phase: SwingBotPhase;
  ropeAttached: boolean;
  ropeTargetKind: AimTargetKind | null;
  anchorX: number;
  anchorY: number;
  anchorTileX: number;
  anchorTileY: number;
}

interface RunRecord {
  sim: Simulation;
  events: TimedEvent[];
  path: PathSample[];
  inputs: FrameInput[];
}

function runSwingLevel(): RunRecord {
  const sim = new Simulation(createSwingLevel(), FIXED_DT, { maxHp: MAX_HP });
  const bot = createSwingBot();
  const events: TimedEvent[] = [];
  const path: PathSample[] = [];
  const inputs: FrameInput[] = [];

  for (let frame = 0; frame < MAX_FRAMES && !sim.getState().finished; frame += 1) {
    // The bot reads the live simulation view (player, enemies, projectiles) every step.
    const view = {
      state: sim.getState(),
      enemies: sim.getEnemies(),
      projectiles: sim.getProjectiles(),
    };
    const input = bot.next(view);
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
    });
  }

  return { sim, events, path, inputs };
}

describe('ch1-02 swing level completion', () => {
  it('reaches the goal through checkpoints 1, 2 and 3 on the real level with enemies, without dying or respawning', () => {
    const run = runSwingLevel();
    const { sim, events, path } = run;
    const level = createSwingLevel();
    const state = sim.getState();
    const finalFrame = path.length - 1;

    // --- goal event, finish time and final position --------------------------
    expect(state.finished).toBe(true);
    expect(state.maxHp).toBe(MAX_HP);
    const finishTime = state.finishTime;
    expect(finishTime).not.toBeNull();
    if (finishTime === null) throw new Error('expected the run to have a finish time');
    expect(finishTime).toBeGreaterThan(0);
    expect(finishTime).toBeLessThan(FINISH_TIME_BUDGET_S);
    // The loop stops on the goal step. Two hurt hitstops (0.07s each, rounded up to
    // fixed steps) freeze the run timer without stopping frames, so the finish time
    // is slightly below steps * dt.
    expect(finishTime).toBeLessThan(path.length * FIXED_DT);
    expect(path.length * FIXED_DT - finishTime).toBeGreaterThan(0.1);
    expect(path.length * FIXED_DT - finishTime).toBeLessThan(0.25);

    const goalEvents = events.filter((e) => e.event.type === 'goal');
    expect(goalEvents).toHaveLength(1);
    const goal = goalEvents[0]!;
    expect(goal.event.type).toBe('goal');
    if (goal.event.type === 'goal') {
      expect(goal.event.time).toBe(finishTime);
    }
    expect(goal.time).toBeCloseTo(finishTime, 10);
    expect(goal.frame).toBe(finalFrame);

    // Standing on the high goal platform (row 6, top y=96) inside goal tile (84,5).
    const goalTile = level.goalTile;
    expect(goalTile).toMatchObject({ tx: 84, ty: 5 });
    expect(GOAL_PLATFORM_STAND_Y).toBe(85);
    expect(state.grounded).toBe(true);
    expect(state.state).toBe('grounded');
    expect(state.rope.attached).toBe(false);
    expect(Math.abs(state.y - GOAL_PLATFORM_STAND_Y)).toBeLessThan(STAND_EPS);
    expect(state.x + PLAYER_HALF_W).toBeGreaterThan(goalTile.tx * TILE_SIZE);
    expect(state.x - PLAYER_HALF_W).toBeLessThan((goalTile.tx + 1) * TILE_SIZE);
    expect(state.y - PLAYER_HALF_H).toBeLessThan((goalTile.ty + 1) * TILE_SIZE);
    expect(state.y + PLAYER_HALF_H).toBeGreaterThan(goalTile.ty * TILE_SIZE);
    expect(path[finalFrame]!.grounded).toBe(true);

    // The bot lands on the goal platform left of the goal tile overlap column
    // (col 83, x < 1339) and then walks right into the goal while grounded.
    const goalOverlapX = goalTile.tx * TILE_SIZE - PLAYER_HALF_W;
    expect(goalOverlapX).toBe(1339);
    const platformSamples = path.filter(
      (p) => p.grounded && Math.abs(p.y - GOAL_PLATFORM_STAND_Y) < STAND_EPS,
    );
    expect(platformSamples.length).toBeGreaterThanOrEqual(3);
    expect(platformSamples[0]!.frame).toBeLessThan(goal.frame);
    expect(platformSamples[0]!.x).toBeLessThan(goalOverlapX);
    expect(platformSamples[0]!.x).toBeGreaterThan(82 * TILE_SIZE - PLAYER_HALF_W);
    expect(state.x).toBeGreaterThan(goalOverlapX);
    expect(state.x).toBeLessThan(1360);
    // Every sample standing on the goal platform is strictly on/above the solid strip cols 82..86.
    for (const sample of platformSamples) {
      expect(Math.floor(sample.x / TILE_SIZE)).toBeGreaterThanOrEqual(82);
      expect(Math.floor(sample.x / TILE_SIZE)).toBeLessThanOrEqual(86);
    }

    // --- checkpoints 1, 2 and 3, in order, before the goal --------------------
    const checkpointEvents = events.filter((e) => e.event.type === 'checkpoint');
    expect(
      checkpointEvents.map((e) => (e.event.type === 'checkpoint' ? e.event.index : null)),
    ).toEqual([1, 2, 3]);
    expect(state.checkpointIndex).toBe(3);
    expect(level.checkpoints.map((cp) => cp.id)).toEqual(['start', 'cp1', 'cp2', 'cp3']);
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
    // Checkpoints activate left-to-right in time as well.
    expect(checkpointEvents[0]!.frame).toBeLessThan(checkpointEvents[1]!.frame);
    expect(checkpointEvents[1]!.frame).toBeLessThan(checkpointEvents[2]!.frame);

    // --- zero respawns of any kind, no death, positive hp at finish -----------
    const respawns = events.filter(
      (e): e is TimedEvent & { event: RespawnEvent } => e.event.type === 'respawn',
    );
    expect(respawns).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerDied')).toEqual([]);
    expect(events.filter((e) => e.event.type === 'respawn' && e.event.reason === 'death')).toEqual(
      [],
    );
    expect(state.hp).toBeGreaterThan(0);
    expect(state.hp).toBe(MAX_HP);

    // The route survives exactly two hits on terrace B: a crawler melee lunge and a
    // turret spore while it runs toward the ledge. HP bottoms out at 3 and is healed
    // back to 5 when checkpoint 2 activates; nothing hurts the player afterwards.
    const hurtEvents = events.filter(
      (e): e is TimedEvent & { event: Extract<SimEvent, { type: 'playerHurt' }> } =>
        e.event.type === 'playerHurt',
    );
    expect(hurtEvents.map((e) => e.event.source)).toEqual(['melee', 'projectile']);
    expect(hurtEvents.map((e) => e.event.damage)).toEqual([1, 1]);
    expect(hurtEvents.map((e) => e.event.hp)).toEqual([4, 3]);
    for (const hurt of hurtEvents) {
      expect(hurt.event.hp).toBeGreaterThan(0);
      expect(hurt.frame).toBeGreaterThan(checkpointEvents[0]!.frame);
      expect(hurt.frame).toBeLessThan(checkpointEvents[1]!.frame);
    }
    expect(Math.min(...path.map((sample) => sample.hp))).toBe(3);
    const cp2Frame = checkpointEvents[1]!.frame;
    expect(path[cp2Frame]!.hp).toBe(MAX_HP);
    expect(path.slice(cp2Frame).every((sample) => sample.hp === MAX_HP)).toBe(true);

    // The real level's five enemies are present in the simulation; the spore that hit
    // the player bursts, and no attack/enemy-kill events occur on this pure traversal route.
    expect(sim.getEnemies()).toHaveLength(5);
    expect(events.filter((e) => e.event.type === 'attack')).toEqual([]);
    expect(events.filter((e) => e.event.type === 'enemyDied')).toEqual([]);
    const bursts = events.filter((e) => e.event.type === 'projectileBurst');
    expect(bursts.length).toBeGreaterThanOrEqual(1);
    expect(bursts.some((e) => e.event.type === 'projectileBurst' && e.event.hitPlayer)).toBe(true);

    // --- real platforming and hook usage --------------------------------------
    const attachEvents = events.filter(
      (e): e is TimedEvent & { event: Extract<SimEvent, { type: 'attach' }> } =>
        e.event.type === 'attach',
    );
    const surfaceAttaches = attachEvents.filter((e) => e.event.targetKind === 'surface');
    const anchorAttaches = attachEvents.filter((e) => e.event.targetKind === 'anchor');
    expect(attachEvents).toHaveLength(10);
    expect(surfaceAttaches).toHaveLength(1);
    expect(anchorAttaches).toHaveLength(9);
    expect(attachEvents.filter((e) => e.event.targetKind === 'enemy')).toEqual([]);
    expect(events.filter((e) => e.event.type === 'release')).toHaveLength(10);

    // The single surface hook crosses gap A: it is the broken slab underside (tile row 17,
    // attach line y=290), well before the first anchor attach at gap B.
    const surfaceFrame = surfaceAttaches[0]!.frame;
    expect(surfaceFrame).toBeLessThan(anchorAttaches[0]!.frame);
    expect(surfaceFrame).toBeLessThan(checkpointEvents[0]!.frame);
    const surfaceSamples = path.filter(
      (p) => p.ropeAttached && p.ropeTargetKind === 'surface',
    );
    expect(surfaceSamples.length).toBeGreaterThan(10);
    for (const sample of surfaceSamples) {
      expect(sample.anchorTileY).toBe(17);
      expect(sample.anchorTileX).toBeGreaterThanOrEqual(14);
      expect(sample.anchorTileX).toBeLessThanOrEqual(20);
      expect(sample.anchorY).toBe(17 * TILE_SIZE + TILE_SIZE + 2);
      expect(level.grid.isAnchor(sample.anchorTileX, sample.anchorTileY)).toBe(false);
      expect(level.grid.isSolid(sample.anchorTileX, sample.anchorTileY)).toBe(true);
    }
    // The surface hook starts over gap A (cols 11..20) and its swing carries the player
    // across the whole gap (past x = 20 * TILE_SIZE = 320, the slab's right column).
    const firstSurface = surfaceSamples[0]!;
    expect(firstSurface.x).toBeGreaterThan(11 * TILE_SIZE);
    expect(firstSurface.x).toBeLessThan(13 * TILE_SIZE);
    expect(Math.max(...surfaceSamples.map((p) => p.x))).toBeGreaterThan(20 * TILE_SIZE);
    // The first anchor hook comes only after cp1 has activated on terrace B.
    expect(anchorAttaches[0]!.frame).toBeGreaterThan(checkpointEvents[0]!.frame);

    // All nine anchors are hooked via real anchor snaps, in route order:
    // gap B A1 -> A2 -> A3 -> A4, tower D1 -> D2 -> D3, final F1 -> F2.
    const expectedAnchorTiles = [
      SWING_ROUTE_ANCHORS.gapB1,
      SWING_ROUTE_ANCHORS.gapB2,
      SWING_ROUTE_ANCHORS.gapB3,
      SWING_ROUTE_ANCHORS.gapB4,
      SWING_ROUTE_ANCHORS.tower1,
      SWING_ROUTE_ANCHORS.tower2,
      SWING_ROUTE_ANCHORS.tower3,
      SWING_ROUTE_ANCHORS.final1,
      SWING_ROUTE_ANCHORS.final2,
    ];
    expect(new Set(expectedAnchorTiles.map((a) => `${a.tx},${a.ty}`)).size).toBe(9);
    for (const anchor of expectedAnchorTiles) {
      const anchorPoint = level.grid.anchors.find(
        (candidate) => candidate.tx === anchor.tx && candidate.ty === anchor.ty,
      );
      expect(anchorPoint, `anchor (${anchor.tx},${anchor.ty}) exists in level`).toBeDefined();
      if (anchorPoint) {
        expect(anchorPoint.x).toBe(anchor.x);
        expect(anchorPoint.y).toBe(anchor.y);
      }
    }
    const anchorOrder: string[] = [];
    for (let index = 0; index < path.length; index += 1) {
      const sample = path[index]!;
      if (!sample.ropeAttached || sample.ropeTargetKind !== 'anchor') continue;
      const key = `${sample.anchorTileX},${sample.anchorTileY}`;
      if (anchorOrder[anchorOrder.length - 1] !== key) anchorOrder.push(key);
    }
    expect(anchorOrder).toEqual(expectedAnchorTiles.map((a) => `${a.tx},${a.ty}`));
    // The first anchor hook happens from terrace B's ledge (top row 22 -> y=341);
    // the last anchor hook ends above the goal platform (col 83, row 2).
    const firstAnchorSample = path.find(
      (p) => p.ropeAttached && p.ropeTargetKind === 'anchor',
    )!;
    expect(firstAnchorSample.anchorTileX).toBe(39);
    expect(firstAnchorSample.anchorTileY).toBe(15);
    const lastAnchorSample = [...path]
      .reverse()
      .find((p) => p.ropeAttached && p.ropeTargetKind === 'anchor')!;
    expect(lastAnchorSample.anchorTileX).toBe(83);
    expect(lastAnchorSample.anchorTileY).toBe(2);

    // Both jumps (start terrace -> slab hook, terrace B ground -> turret ledge) and the
    // 12-tile tower climb via reeling are exercised; no dash is needed.
    expect(events.filter((e) => e.event.type === 'jump')).toHaveLength(2);
    expect(events.filter((e) => e.event.type === 'land').length).toBeGreaterThanOrEqual(4);
    expect(events.filter((e) => e.event.type === 'dash')).toEqual([]);
    const highestHookedY = Math.min(
      ...path.filter((p) => p.ropeAttached && p.ropeTargetKind === 'anchor').map((p) => p.y),
    );
    expect(highestHookedY).toBeLessThan(192); // reeled well above tower D's top (y=192)
    const towerTopSamples = path.filter(
      (p) => p.checkpointIndex >= 3 && Math.abs(p.y - (12 * TILE_SIZE - PLAYER_HALF_H)) < STAND_EPS,
    );
    expect(towerTopSamples.length).toBeGreaterThan(5);
  });

  it('is deterministic and reproducible from its recorded input replay', () => {
    const first = runSwingLevel();
    const second = runSwingLevel();
    expect(first.sim.getState().finished).toBe(true);
    expect(second.events).toEqual(first.events);
    expect(second.inputs).toEqual(first.inputs);
    expect(second.path.length).toBe(first.path.length);
    expect(second.sim.getState().finishTime).toBe(first.sim.getState().finishTime);
    expect(second.sim.getState().checkpointIndex).toBe(first.sim.getState().checkpointIndex);
    expect(second.sim.getState().hp).toBe(first.sim.getState().hp);

    // Replaying the recorded per-frame inputs on a fresh simulation yields the
    // exact same event timeline without the closed-loop bot.
    const replay = new Simulation(createSwingLevel(), FIXED_DT, { maxHp: MAX_HP });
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
    expect(replayedEvents).toEqual(first.events);
  });
});
