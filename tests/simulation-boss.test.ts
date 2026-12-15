import { describe, expect, it } from 'vitest';
import type { BossEntity } from '../src/gameplay/combat/boss';
import type { SimEvent } from '../src/gameplay/combat/state';
import { FIXED_DT } from '../src/gameplay/constants';
import { createBossLevel } from '../src/gameplay/level/bossLevel';
import { makeFrameInput, Simulation, type FrameInput } from '../src/gameplay/Simulation';

type MutablePlayer = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  grounded: boolean;
  facing: 1 | -1;
  invuln: number;
  hp: number;
};

function playerOf(sim: Simulation): MutablePlayer {
  return sim.getState() as unknown as MutablePlayer;
}

function placePlayer(sim: Simulation, x: number, y: number, facing: 1 | -1 = 1): void {
  const s = playerOf(sim);
  s.x = x;
  s.y = y;
  s.vx = 0;
  s.vy = 0;
  s.grounded = true;
  s.facing = facing;
  s.invuln = 0;
}

function bossOf(sim: Simulation): BossEntity {
  const boss = sim.getBoss();
  if (!boss) throw new Error('expected a boss');
  return boss;
}

/** Put the boss into a quiet, controllable state for focused integration checks. */
function calmBoss(sim: Simulation, overrides: Partial<BossEntity> = {}): BossEntity {
  const boss = bossOf(sim);
  Object.assign(boss, {
    x: 650,
    y: 294,
    vx: 0,
    vy: 0,
    state: 'idle',
    stateTimer: 0,
    invulnTimer: 0,
    guardBrokenTimer: 0,
    actionCooldown: 999,
    patternIndex: 0,
    chargeRemaining: 0,
  } satisfies Partial<BossEntity>);
  Object.assign(boss, overrides);
  return boss;
}

function advance(sim: Simulation, input: Partial<FrameInput> = {}, frames = 1): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < frames; i += 1) {
    sim.advance(FIXED_DT, makeFrameInput(input));
    events.push(...sim.drainEvents());
  }
  return events;
}

type HitEvent = Extract<SimEvent, { type: 'hit' }>;
type HurtEvent = Extract<SimEvent, { type: 'playerHurt' }>;

describe('M3 boss integration', () => {
  it('gates the goal behind the boss and blocks hits during the intro', () => {
    const sim = new Simulation(createBossLevel());
    const boss = bossOf(sim);
    expect(boss.hp).toBe(24);
    expect(boss.maxHp).toBe(24);
    expect(boss.state).toBe('intro');
    expect(boss.invulnTimer).toBeGreaterThan(0.5);

    // Standing on the goal tile while the boss is alive must not finish the stage.
    placePlayer(sim, 904, 309);
    const events = advance(sim, {}, 30);
    expect(events.some((e) => e.type === 'goal')).toBe(false);
    expect(sim.getState().finished).toBe(false);

    // Hits during the intro are blocked and deal no damage.
    placePlayer(sim, 612, 309);
    boss.x = 650;
    boss.y = 294;
    boss.invulnTimer = Math.max(boss.invulnTimer, 1.0);
    const hitEvents = advance(sim, { attackPressed: true }, 7).filter(
      (e): e is HitEvent => e.type === 'hit',
    );
    expect(hitEvents.length).toBeGreaterThanOrEqual(1);
    const hit = hitEvents[0]!;
    expect(hit.enemyType).toBe('boss');
    expect(hit.enemyId).toBe(0);
    expect(hit.blocked).toBe(true);
    expect(hit.damage).toBe(0);
    expect(boss.hp).toBe(24);
  });

  it('blocks light attacks on boss armor and breaks guard with the finisher', () => {
    const sim = new Simulation(createBossLevel());
    const boss = calmBoss(sim);
    placePlayer(sim, 608, 309);

    const events: SimEvent[] = [];
    for (let frame = 0; frame < 110 && boss.guardBrokenTimer <= 0; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
      events.push(...sim.drainEvents());
    }
    const hits = events.filter((e): e is HitEvent => e.type === 'hit' && e.enemyType === 'boss');
    expect(hits.length).toBeGreaterThanOrEqual(3);
    expect(hits[0]!.blocked).toBe(true);
    expect(hits[0]!.damage).toBe(0);
    expect(hits[1]!.blocked).toBe(true);
    expect(hits[1]!.damage).toBe(0);

    const breakHit = hits.find((h) => h.guardBroken);
    expect(breakHit).toBeDefined();
    expect(breakHit!.blocked).toBe(false);
    expect(breakHit!.damage).toBe(2);
    expect(boss.guardBrokenTimer).toBeGreaterThan(0.5);
    expect(boss.hp).toBe(22);
    expect(boss.state).toBe('staggered');
  });

  it('takes full damage while guard-broken, emits bossDefeated and then unlocks the goal', () => {
    const sim = new Simulation(createBossLevel());
    // phase 2 is set directly so the half-HP phaseShift does not intercept these hits.
    const boss = calmBoss(sim, { hp: 2, phase: 2, guardBrokenTimer: 3 });
    placePlayer(sim, 608, 309);

    const events: SimEvent[] = [];
    for (let frame = 0; frame < 140 && boss.alive; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
      events.push(...sim.drainEvents());
    }
    expect(boss.alive).toBe(false);
    expect(boss.hp).toBe(0);
    expect(boss.state).toBe('dead');

    const hits = events.filter((e): e is HitEvent => e.type === 'hit' && e.enemyType === 'boss');
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits.every((h) => !h.blocked)).toBe(true);
    expect(hits.reduce((sum, h) => sum + h.damage, 0)).toBe(2);
    expect(hits.some((h) => h.killed)).toBe(true);
    const defeated = events.filter((e) => e.type === 'bossDefeated');
    expect(defeated).toHaveLength(1);

    // With the boss defeated, touching the goal tile finishes the stage.
    placePlayer(sim, 904, 309);
    const goalEvents = advance(sim, {}, 6);
    expect(goalEvents.some((e) => e.type === 'goal')).toBe(true);
    expect(sim.getState().finished).toBe(true);
  });

  it('fires a spore fan that damages an idle player, then can be reset by R', () => {
    const sim = new Simulation(createBossLevel());
    const boss = calmBoss(sim, { actionCooldown: 0, patternIndex: 0 });
    placePlayer(sim, 360, 309);

    let sporeCount = 0;
    for (let frame = 0; frame < 240 && sporeCount === 0; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput());
      sim.drainEvents();
      const projectiles = sim.getProjectiles();
      if (projectiles.length > 0) {
        sporeCount = projectiles.length;
        expect(projectiles.every((p) => p.kind === 'spore')).toBe(true);
      }
    }
    expect(sporeCount).toBe(3);

    // Freeze further boss actions so only the spores can hurt the player.
    boss.guardBrokenTimer = 50;
    boss.state = 'staggered';
    boss.vx = 0;
    const hurts: HurtEvent[] = [];
    for (let frame = 0; frame < 480 && hurts.length === 0; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput());
      for (const ev of sim.drainEvents()) {
        if (ev.type === 'playerHurt') hurts.push(ev);
      }
    }
    expect(hurts).toHaveLength(1);
    expect(hurts[0]!.source).toBe('projectile');
    expect(hurts[0]!.damage).toBe(1);
    expect(sim.getState().hp).toBe(4);

    // R fully resets the encounter and the run.
    const resetEvents = advance(sim, { respawnPressed: true });
    expect(resetEvents.some((e) => e.type === 'respawn' && e.reason === 'manual')).toBe(true);
    const resetBoss = bossOf(sim);
    expect(resetBoss.hp).toBe(24);
    expect(resetBoss.alive).toBe(true);
    expect(resetBoss.state).toBe('intro');
    expect(resetBoss.x).toBe(648);
    expect(sim.getProjectiles()).toHaveLength(0);
    expect(sim.getState().hp).toBe(5);
    expect(sim.getState().x).toBe(56);
    expect(sim.getState().checkpointIndex).toBe(0);
  });

  it('slam creates two shockwaves with a slamLand impact event and damages an idle player', () => {
    const sim = new Simulation(createBossLevel());
    const boss = calmBoss(sim, { actionCooldown: 0, patternIndex: 2 });
    placePlayer(sim, 360, 309);

    let impactEvents: Array<Extract<SimEvent, { type: 'bossImpact' }>> = [];
    let waveCount = 0;
    for (let frame = 0; frame < 300 && waveCount === 0; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput());
      for (const ev of sim.drainEvents()) {
        if (ev.type === 'bossImpact') impactEvents.push(ev);
      }
      const waves = sim.getProjectiles().filter((p) => p.kind === 'shockwave');
      if (waves.length > 0) {
        waveCount = waves.length;
        expect(waves).toHaveLength(2);
        expect(waves.some((w) => w.vx < 0)).toBe(true);
        expect(waves.some((w) => w.vx > 0)).toBe(true);
      }
    }
    expect(waveCount).toBe(2);
    expect(impactEvents.map((e) => e.kind)).toEqual(['slamLand']);

    boss.guardBrokenTimer = 50;
    boss.state = 'staggered';
    boss.vx = 0;
    const hurts: HurtEvent[] = [];
    for (let frame = 0; frame < 480 && hurts.length === 0; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput());
      for (const ev of sim.drainEvents()) {
        if (ev.type === 'playerHurt') hurts.push(ev);
      }
    }
    expect(hurts).toHaveLength(1);
    expect(hurts[0]!.source).toBe('projectile');
    expect(sim.getState().hp).toBe(4);
  });

  it('enters phase 2 at half HP with an invulnerable phaseShift, then resets on respawn', () => {
    const sim = new Simulation(createBossLevel());
    const boss = calmBoss(sim, { hp: 12 });
    placePlayer(sim, 608, 309);

    sim.advance(FIXED_DT, makeFrameInput());
    sim.drainEvents();
    expect(boss.phase).toBe(2);
    expect(boss.state).toBe('phaseShift');
    expect(boss.invulnTimer).toBeGreaterThan(0.5);

    // Attacks during phaseShift are blocked.
    placePlayer(sim, 608, 309);
    boss.x = 650;
    boss.y = 294;
    const hits = advance(sim, { attackPressed: true }, 7).filter(
      (e): e is HitEvent => e.type === 'hit' && e.enemyType === 'boss',
    );
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]!.blocked).toBe(true);
    expect(boss.hp).toBe(12);

    // Clearing the stage run resets boss phase/state as well.
    advance(sim, { respawnPressed: true });
    const reset = bossOf(sim);
    expect(reset.phase).toBe(1);
    expect(reset.hp).toBe(24);
    expect(reset.state).toBe('intro');
    expect(reset.x).toBe(648);
    expect(reset.y).toBe(294);
    expect(sim.getProjectiles()).toHaveLength(0);
  });
});
