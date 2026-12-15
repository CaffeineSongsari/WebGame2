import { describe, expect, it } from 'vitest';
import { ATTACKS } from '../src/gameplay/combat/attacks';
import { ENEMY_CONFIGS } from '../src/gameplay/combat/enemies';
import type { SimEvent } from '../src/gameplay/combat/state';
import {
  FIXED_DT,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  TILE_SIZE,
} from '../src/gameplay/constants';
import { createCombatLevel } from '../src/gameplay/level/combatLevel';
import {
  makeFrameInput,
  Simulation,
  type FrameInput,
  type PlayerState,
} from '../src/gameplay/Simulation';
import { createM2Bot } from './helpers/m2-route';

/** Upper bound for simulated time; this route finishes in about 13 simulated seconds. */
const MAX_FRAMES = 60 * 90;
const FINISH_TIME_BUDGET_S = 90;
/** Ground contact leaves a 1e-6px collision skin, so standing y checks use a small tolerance. */
const STAND_EPS = 1e-3;
/** Player max HP passed explicitly to exercise SimulationOptions. */
const MAX_HP = 5;
/** Ground row 22 (top y=352) on the final arena -> standing player center y. */
const FINAL_GROUND_STAND_Y = 22 * TILE_SIZE - PLAYER_HALF_H;

type HitEvent = Extract<SimEvent, { type: 'hit' }>;
type EnemyDiedEvent = Extract<SimEvent, { type: 'enemyDied' }>;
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
}

interface RunRecord {
  sim: Simulation;
  events: TimedEvent[];
  path: PathSample[];
  inputs: FrameInput[];
}

function runCombatLevel(): RunRecord {
  const sim = new Simulation(createCombatLevel(), FIXED_DT, { maxHp: MAX_HP });
  const bot = createM2Bot();
  const events: TimedEvent[] = [];
  const path: PathSample[] = [];
  const inputs: FrameInput[] = [];

  for (let frame = 0; frame < MAX_FRAMES && !sim.getState().finished; frame += 1) {
    const input = makeFrameInput(
      bot.next({
        state: sim.getState(),
        enemies: sim.getEnemies(),
        projectiles: sim.getProjectiles(),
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
    });
  }

  return { sim, events, path, inputs };
}

describe('M2 combat level completion', () => {
  it('reaches the goal through checkpoints 1 and 2 with real combat, no deaths and no respawns', () => {
    const run = runCombatLevel();
    const { sim, events, path } = run;
    const level = createCombatLevel();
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

    const goalEvents = events.filter((e) => e.event.type === 'goal');
    expect(goalEvents).toHaveLength(1);
    const goal = goalEvents[0]!;
    expect(goal.event.type).toBe('goal');
    if (goal.event.type === 'goal') {
      expect(goal.event.time).toBe(finishTime);
    }
    expect(goal.time).toBeCloseTo(finishTime, 10);
    expect(goal.frame).toBe(finalFrame);

    // Standing on the final-arena ground (row 22, top y=352) inside the goal tile (68,21).
    const goalTile = level.goalTile;
    expect(goalTile.tx).toBe(68);
    expect(goalTile.ty).toBe(21);
    expect(state.grounded).toBe(true);
    expect(state.state).toBe('grounded');
    expect(Math.abs(state.y - FINAL_GROUND_STAND_Y)).toBeLessThan(STAND_EPS);
    expect(state.x + PLAYER_HALF_W).toBeGreaterThan(goalTile.tx * TILE_SIZE);
    expect(state.x - PLAYER_HALF_W).toBeLessThan((goalTile.tx + 1) * TILE_SIZE);
    expect(state.y - PLAYER_HALF_H).toBeLessThan((goalTile.ty + 1) * TILE_SIZE);
    expect(state.y + PLAYER_HALF_H).toBeGreaterThan(goalTile.ty * TILE_SIZE);
    expect(path[finalFrame]!.grounded).toBe(true);

    // --- checkpoints 1 and 2, in order, before the goal ----------------------
    const checkpointEvents = events.filter((e) => e.event.type === 'checkpoint');
    expect(checkpointEvents.map((e) => (e.event.type === 'checkpoint' ? e.event.index : null))).toEqual([
      1, 2,
    ]);
    expect(state.checkpointIndex).toBe(2);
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

    // --- zero respawns of any kind (no death, hazard, fall or manual resets) --
    const respawns = events.filter(
      (e): e is TimedEvent & { event: RespawnEvent } => e.event.type === 'respawn',
    );
    expect(respawns).toEqual([]);
    expect(events.filter((e) => e.event.type === 'playerDied')).toEqual([]);
    // The route takes no damage at all, so HP stays at max for the whole run.
    const hurtEvents = events.filter((e) => e.event.type === 'playerHurt');
    expect(hurtEvents).toEqual([]);
    expect(path.every((sample) => sample.hp === MAX_HP)).toBe(true);
    expect(state.hp).toBeGreaterThan(0);
    expect(state.hp).toBe(MAX_HP);

    // --- combat proof: hits, Momentum Slashes, kills, turret guard break ----
    const hits = events
      .filter((e): e is TimedEvent & { event: HitEvent } => e.event.type === 'hit')
      .map((e) => ({ ...e, ...e.event }));
    expect(hits).toHaveLength(10);

    // Blocked hits: only the armored turret 1 blocks, and it blocks A1 + A2.
    const blockedHits = hits.filter((h) => h.blocked);
    expect(blockedHits).toHaveLength(2);
    for (const hit of blockedHits) {
      expect(hit.enemyId).toBe(3);
      expect(hit.enemyType).toBe('turret');
      expect(hit.damage).toBe(0);
      expect(hit.bonus).toBe(0);
      expect(hit.killed).toBe(false);
      expect(hit.guardBroken).toBe(false);
    }

    // Momentum Slash proof: 5 landing hits (4 crawlers + gap moth), each with bonus damage.
    const momentumHits = hits.filter((h) => h.momentum);
    expect(momentumHits).toHaveLength(5);
    for (const hit of momentumHits) {
      expect(hit.blocked).toBe(false);
      expect(hit.bonus).toBeGreaterThanOrEqual(1);
      expect(hit.bonus).toBeLessThanOrEqual(4);
      expect(hit.damage).toBe(ATTACKS[1].damage + hit.bonus);
      expect(hit.killed).toBe(true);
    }
    const momentumCrawlerKills = momentumHits.filter(
      (h) => h.enemyType === 'crawler' && h.killed,
    );
    expect(momentumCrawlerKills).toHaveLength(4);
    for (const hit of momentumCrawlerKills) {
      // One-shot: Momentum Slash damage reaches the crawler's 3 HP.
      expect(hit.damage).toBeGreaterThanOrEqual(ENEMY_CONFIGS.crawler.maxHp);
    }
    // Every crawler died to a single Momentum Slash hit (no normal hits on crawlers).
    const crawlerHits = hits.filter((h) => h.enemyType === 'crawler');
    expect(crawlerHits).toHaveLength(4);
    expect(crawlerHits.every((h) => h.momentum && h.killed && h.damage >= 3)).toBe(true);

    // Gap moth killed mid-air with a Momentum Slash (bonus 4 -> 5 damage vs 2 HP).
    const mothHits = hits.filter((h) => h.enemyType === 'moth');
    expect(mothHits).toHaveLength(1);
    const mothKill = mothHits[0]!;
    expect(mothKill.enemyId).toBe(4);
    expect(mothKill.momentum).toBe(true);
    expect(mothKill.blocked).toBe(false);
    expect(mothKill.killed).toBe(true);
    expect(mothKill.bonus).toBe(4);
    expect(mothKill.damage).toBe(5);
    expect(mothKill.damage).toBeGreaterThanOrEqual(ENEMY_CONFIGS.moth.maxHp);

    // Turret 1 guard-break kill: blocked, blocked, finisher guard break (2 dmg), 1, 1 (kill).
    const turretHits = hits.filter((h) => h.enemyId === 3);
    expect(turretHits).toHaveLength(5);
    expect(turretHits.map((h) => h.blocked)).toEqual([true, true, false, false, false]);
    const guardBreakHit = turretHits[2]!;
    expect(guardBreakHit.guardBroken).toBe(true);
    expect(guardBreakHit.momentum).toBe(false);
    expect(guardBreakHit.damage).toBe(ATTACKS[3].damage);
    expect(guardBreakHit.killed).toBe(false);
    // The blocked hits strictly precede the guard break, which strictly precedes the kill.
    expect(blockedHits.every((b) => b.frame < guardBreakHit.frame)).toBe(true);
    const turretKill = turretHits[4]!;
    expect(turretKill.killed).toBe(true);
    expect(turretKill.guardBroken).toBe(false);
    expect(turretKill.blocked).toBe(false);
    expect(turretKill.damage).toBe(1);
    expect(turretHits.slice(3).every((h) => h.frame > guardBreakHit.frame)).toBe(true);
    // Guard-break window follow-ups: 2 + 1 + 1 = turret max HP.
    expect(turretHits.slice(2).reduce((sum, h) => sum + h.damage, 0)).toBe(
      ENEMY_CONFIGS.turret.maxHp,
    );

    // Kill summary: all 4 crawlers, the gap moth and turret 1.
    const deaths = events
      .filter((e): e is TimedEvent & { event: EnemyDiedEvent } => e.event.type === 'enemyDied')
      .map((e) => e.event);
    expect(deaths).toHaveLength(6);
    expect(deaths.map((d) => d.enemyId).sort((a, b) => a - b)).toEqual([1, 2,3, 4, 5, 8]);
    const killedTypes = deaths.map((d) => d.enemyType);
    expect(killedTypes.filter((t) => t === 'crawler')).toHaveLength(4);
    expect(killedTypes.filter((t) => t === 'moth')).toHaveLength(1);
    expect(killedTypes.filter((t) => t === 'turret')).toHaveLength(1);

    // Each killed enemy has exactly one killing hit and one death event.
    for (const death of deaths) {
      const killingHits = hits.filter((h) => h.enemyId === death.enemyId && h.killed);
      expect(killingHits).toHaveLength(1);
    }

    // The two remaining enemies are skipped by design: platform turret 2 and moth 2.
    const aliveAtFinish = sim
      .getEnemies()
      .filter((enemy) => enemy.alive)
      .map((enemy) => enemy.id);
    expect(aliveAtFinish).toEqual([6, 7]);
    expect(sim.getEnemies().find((enemy) => enemy.id === 6)!.type).toBe('turret');
    expect(sim.getEnemies().find((enemy) => enemy.id === 7)!.type).toBe('moth');

    // --- grapple / combat mechanics exercised --------------------------------
    const enemyAttaches = events.filter(
      (e): e is TimedEvent & { event: Extract<SimEvent, { type: 'attach' }> } =>
        e.event.type === 'attach' && e.event.targetKind === 'enemy',
    );
    expect(enemyAttaches.map((e) => e.event.enemyId)).toEqual([1, 2, 4, 5, 8]);
    expect(events.filter((e) => e.event.type === 'release').length).toBeGreaterThanOrEqual(5);
    const momentumAttacks = events.filter(
      (e) => e.event.type === 'attack' && e.event.momentum,
    );
    expect(momentumAttacks).toHaveLength(5);
    // Air-dash over the baited spore on the way to the ledge.
    expect(events.filter((e) => e.event.type === 'dash')).toHaveLength(1);
    expect(events.filter((e) => e.event.type === 'jump').length).toBeGreaterThanOrEqual(2);
    // Turret spores were fired and burst without hitting the player.
    const bursts = events.filter(
      (e): e is TimedEvent & { event: Extract<SimEvent, { type: 'projectileBurst' }> } =>
        e.event.type === 'projectileBurst',
    );
    expect(bursts.length).toBeGreaterThanOrEqual(1);
    expect(bursts.every((b) => b.event.hitPlayer === false)).toBe(true);
  });

  it('is deterministic and reproducible from its recorded input replay', () => {
    const first = runCombatLevel();
    const second = runCombatLevel();
    expect(first.sim.getState().finished).toBe(true);
    expect(second.events).toEqual(first.events);
    expect(second.inputs).toEqual(first.inputs);
    expect(second.path.length).toBe(first.path.length);
    expect(second.sim.getState().finishTime).toBe(first.sim.getState().finishTime);
    expect(second.sim.getState().checkpointIndex).toBe(first.sim.getState().checkpointIndex);
    expect(second.sim.getState().hp).toBe(first.sim.getState().hp);

    // Replaying the recorded per-frame inputs on a fresh simulation yields the
    // exact same event timeline without the closed-loop bot.
    const replay = new Simulation(createCombatLevel(), FIXED_DT, { maxHp: MAX_HP });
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
    expect(replay.getState().checkpointIndex).toBe(2);
    expect(replay.getState().hp).toBe(MAX_HP);
    expect(replayedEvents).toEqual(first.events);
  });
});
