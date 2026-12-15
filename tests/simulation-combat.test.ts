import { describe, expect, it } from 'vitest';
import { ATTACKS } from '../src/gameplay/combat/attacks';
import { ENEMY_CONFIGS, type EnemyEntity } from '../src/gameplay/combat/enemies';
import type { SimEvent } from '../src/gameplay/combat/state';
import { TileGrid, TileKind } from '../src/gameplay/collision/TileGrid';
import { FIXED_DT, TILE_SIZE } from '../src/gameplay/constants';
import { createCombatLevel } from '../src/gameplay/level/combatLevel';
import type { EnemySpawn, LevelCheckpoint, LevelData } from '../src/gameplay/level/types';
import { makeFrameInput, Simulation, type FrameInput } from '../src/gameplay/Simulation';

const CHAR_TO_TILE: Record<string, TileKind> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
};

interface BuildMeta {
  spawn: { x: number; y: number };
  checkpoints?: LevelCheckpoint[];
  goal?: { tx: number; ty: number };
  enemies?: EnemySpawn[];
}

function buildLevel(rows: readonly string[], meta: BuildMeta): LevelData {
  const cols = rows[0]?.length ?? 0;
  const tiles: TileKind[] = [];
  for (const row of rows) {
    expect(row.length).toBe(cols);
    for (const ch of row) {
      const kind = CHAR_TO_TILE[ch];
      if (kind === undefined) throw new Error(`Unknown test tile: ${ch}`);
      tiles.push(kind);
    }
  }
  const grid = new TileGrid(cols, rows.length, tiles, TILE_SIZE);
  const checkpoints: LevelCheckpoint[] = meta.checkpoints ?? [
    { id: 'start', x: meta.spawn.x, y: meta.spawn.y },
  ];
  const goalTile = meta.goal
    ? { tx: meta.goal.tx, ty: meta.goal.ty, x: meta.goal.tx * TILE_SIZE + 8, y: meta.goal.ty * TILE_SIZE + 8 }
    : { tx: -1, ty: -1, x: -8, y: -8 };
  return {
    id: 'test',
    name: 'test',
    grid,
    spawn: meta.spawn,
    checkpoints,
    goalTile,
    widthPx: grid.widthPx,
    heightPx: grid.heightPx,
    ...(meta.enemies ? { enemies: meta.enemies } : {}),
  };
}

function flatRows(cols = 24, rows = 12, groundRow = 10): string[] {
  const out: string[] = [];
  for (let y = 0; y < rows; y += 1) out.push(y >= groundRow ? '#'.repeat(cols) : '.'.repeat(cols));
  return out;
}

/** Flat 24x12 ground at rows 10-11; ground top y=160, standing player center y=149. */
function flatLevel(spawnX = 40): LevelData {
  return buildLevel(flatRows(), { spawn: { x: spawnX, y: 149 } });
}

type HitEvent = Extract<SimEvent, { type: 'hit' }>;
type HurtEvent = Extract<SimEvent, { type: 'playerHurt' }>;

function run(sim: Simulation, input: Partial<FrameInput> = {}, frames = 1): void {
  for (let i = 0; i < frames; i += 1) sim.advance(FIXED_DT, makeFrameInput(input));
}

function drain(sim: Simulation): SimEvent[] {
  return sim.drainEvents();
}

describe('M2 combat level simulation smoke', () => {
  it('spawns the 8 enemies of the combat level and runs several seconds without invalid state', () => {
    const sim = new Simulation(createCombatLevel());
    expect(sim.getEnemies()).toHaveLength(8);
    expect(sim.getEnemies().map((e) => e.type)).toEqual([
      'crawler',
      'crawler',
      'turret',
      'moth',
      'crawler',
      'turret',
      'moth',
      'crawler',
    ]);
    expect(sim.getState().maxHp).toBe(5);

    run(sim, {}, 300); // 5 simulated seconds standing at the start
    const s = sim.getState();
    expect(Number.isFinite(s.x) && Number.isFinite(s.y)).toBe(true);
    expect(Number.isFinite(s.vx) && Number.isFinite(s.vy)).toBe(true);
    expect(s.elapsed).toBeGreaterThan(4);
    expect(s.elapsed).toBeLessThanOrEqual(5.0001);
    for (const enemy of sim.getEnemies()) {
      expect(Number.isFinite(enemy.x) && Number.isFinite(enemy.y)).toBe(true);
      expect(Number.isFinite(enemy.vx) && Number.isFinite(enemy.vy)).toBe(true);
      expect(enemy.hp).toBeLessThanOrEqual(enemy.maxHp);
    }
    for (const projectile of sim.getProjectiles()) {
      expect(Number.isFinite(projectile.x) && Number.isFinite(projectile.y)).toBe(true);
    }
  });

  it('uses maxHp from the save data when provided', () => {
    const sim = new Simulation(flatLevel(), FIXED_DT, { maxHp: 7 });
    expect(sim.getState().hp).toBe(7);
    expect(sim.getState().maxHp).toBe(7);
  });

  it('can start from a saved checkpoint index and treats it as the stage start', () => {
    const level = createCombatLevel();
    const sim = new Simulation(level, FIXED_DT, { startCheckpointIndex: 2 });
    const cp = level.checkpoints[2]!;
    let s = sim.getState();
    expect(s.checkpointIndex).toBe(2);
    expect(s.x).toBeCloseTo(cp.x, 3);
    expect(s.y).toBeCloseTo(cp.y, 2);
    expect(s.hp).toBe(5);

    sim.advance(FIXED_DT, makeFrameInput({ respawnPressed: true }));
    s = sim.getState();
    expect(drain(sim).some((e) => e.type === 'respawn' && e.reason === 'manual')).toBe(true);
    expect(s.checkpointIndex).toBe(2);
    expect(s.x).toBeCloseTo(cp.x, 3);
    expect(s.y).toBeCloseTo(cp.y, 2);
  });
});

describe('M2 player attack state machine', () => {
  it('starts an attack with a lunge and cancels an active dash', () => {
    const sim = new Simulation(flatLevel());
    sim.advance(FIXED_DT, makeFrameInput({ dashPressed: true }));
    expect(sim.getState().state).toBe('dashing');

    sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
    const s = sim.getState();
    expect(s.state).toBe('attacking');
    expect(s.attack.active).toBe(true);
    expect(s.attack.step).toBe(1);
    expect(s.attack.phase).toBe('startup');
    expect(s.attack.timer).toBeCloseTo(ATTACKS[1].startup, 6);
    expect(s.vx).toBeGreaterThan(80); // lunge set, ground friction applied once
    const events = drain(sim);
    expect(events.some((e) => e.type === 'attack' && e.step === 1 && e.momentum === false)).toBe(true);
  });

  it('chains a buffered three-hit combo at recovery start and resets afterward', () => {
    const sim = new Simulation(flatLevel());
    // Step 1 starts.
    sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
    expect(sim.getState().attack.step).toBe(1);
    drain(sim);

    // Buffer the next hit during startup.
    sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));

    let sawStep2 = false;
    let sawStep2Active = false;
    for (let i = 0; i < 14; i += 1) {
      sim.advance(FIXED_DT, makeFrameInput());
      const a = sim.getState().attack;
      if (a.step === 2) {
        sawStep2 = true;
        if (a.phase === 'active') sawStep2Active = true;
      }
      if (sawStep2Active) break;
    }
    expect(sawStep2).toBe(true);
    expect(sawStep2Active).toBe(true);
    expect(drain(sim).some((e) => e.type === 'attack' && e.step === 2)).toBe(true);

    // Buffer hit 3 during step 2's active window.
    sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
    let sawStep3 = false;
    for (let i = 0; i < 14 && !sawStep3; i += 1) {
      sim.advance(FIXED_DT, makeFrameInput());
      if (sim.getState().attack.step === 3) sawStep3 = true;
    }
    expect(sawStep3).toBe(true);
    expect(drain(sim).some((e) => e.type === 'attack' && e.step === 3)).toBe(true);

    // Pressing during the finisher is ignored; let it finish.
    sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
    let finished = false;
    for (let i = 0; i < 40; i += 1) {
      sim.advance(FIXED_DT, makeFrameInput());
      if (!sim.getState().attack.active) {
        finished = true;
        break;
      }
    }
    expect(finished).toBe(true);
    expect(sim.getState().state).not.toBe('attacking');
    expect(sim.getState().attack.active).toBe(false);
    expect(sim.getState().attack.step).toBe(0);
    expect(sim.getState().attack.phase).toBe('none');

    // After the finisher the combo next step is 1 again.
    drain(sim);
    sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
    expect(sim.getState().attack.step).toBe(1);
    expect(drain(sim).some((e) => e.type === 'attack' && e.step === 1)).toBe(true);
  });

  it('continues the combo inside the combo window and restarts it after the window expires', () => {
    const sim = new Simulation(flatLevel());
    sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
    // Let step 1 play out completely without buffering.
    let finished = false;
    for (let i = 0; i < 30; i += 1) {
      sim.advance(FIXED_DT, makeFrameInput());
      if (!sim.getState().attack.active) {
        finished = true;
        break;
      }
    }
    expect(finished).toBe(true);

    // Immediate press inside the combo window continues at step 2.
    sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
    expect(sim.getState().attack.step).toBe(2);

    // Let step 2 finish, then wait longer than COMBO_WINDOW (0.4s = 24 steps).
    finished = false;
    for (let i = 0; i < 30; i += 1) {
      sim.advance(FIXED_DT, makeFrameInput());
      if (!sim.getState().attack.active) {
        finished = true;
        break;
      }
    }
    expect(finished).toBe(true);
    run(sim, {}, 30);
    sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
    expect(sim.getState().attack.step).toBe(1);
  });

  it('stalls downward speed when a mid-air attack starts', () => {
    const sim = new Simulation(flatLevel());
    sim.advance(FIXED_DT, makeFrameInput({ jumpPressed: true, jumpHeld: true }));
    run(sim, { jumpHeld: true }, 25);
    const before = sim.getState();
    const beforeVy = before.vy;
    expect(before.grounded).toBe(false);
    expect(beforeVy).toBeGreaterThan(40);

    sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
    const after = sim.getState();
    expect(after.attack.active).toBe(true);
    expect(after.attack.step).toBe(1);
    expect(after.vy).toBeLessThan(beforeVy - 20);
  });
});

describe('M2 melee hits, enemies and hitstop', () => {
  function crawlerLevel(crawlerX = 66): { sim: Simulation; crawler: EnemyEntity } {
    const level = buildLevel(flatRows(), {
      spawn: { x: 40, y: 149 },
      enemies: [{ type: 'crawler', x: crawlerX, y: 153, patrolMinX: 56, patrolMaxX: 92 }],
    });
    const sim = new Simulation(level);
    const crawler = sim.getEnemies()[0]!;
    crawler.attackCooldown = 999; // prevent lunges so the combo can be observed in isolation
    return { sim, crawler };
  }

  it('hits a crawler, applies knockback/hitstop and freezes time during hitstop', () => {
    const { sim, crawler } = crawlerLevel();
    const events: SimEvent[] = [];
    let hit: HitEvent | null = null;

    for (let i = 0; i < 40 && !hit; i += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ attackPressed: i === 0 }));
      for (const ev of drain(sim)) {
        events.push(ev);
        if (ev.type === 'hit' && !hit) hit = ev;
      }
    }

    expect(hit).not.toBeNull();
    const h = hit as unknown as HitEvent;
    expect(h.enemyId).toBe(1);
    expect(h.enemyType).toBe('crawler');
    expect(h.damage).toBe(1);
    expect(h.bonus).toBe(0);
    expect(h.momentum).toBe(false);
    expect(h.blocked).toBe(false);
    expect(h.killed).toBe(false);
    expect(h.guardBroken).toBe(false);
    expect(h.dirX).toBe(1);
    expect(events.some((e) => e.type === 'attack' && e.step === 1)).toBe(true);

    expect(crawler.hp).toBe(ENEMY_CONFIGS.crawler.maxHp - 1);
    expect(crawler.alive).toBe(true);
    expect(crawler.state).toBe('hurt');
    expect(crawler.vx).toBeGreaterThan(20); // knocked away from the facing direction

    // Hitstop: the next fixed step(s) are frozen, so elapsed time does not advance.
    const stop = sim.getState().hitstop;
    expect(stop).toBeGreaterThan(0);
    const elapsed = sim.getState().elapsed;
    sim.advance(FIXED_DT, makeFrameInput());
    expect(sim.getState().elapsed).toBeCloseTo(elapsed, 10);
    expect(sim.getState().hitstop).toBeLessThan(stop);
  });

  it('kills a crawler with the full combo, emits enemyDied and ignores further hits', () => {
    const { sim, crawler } = crawlerLevel();
    const events: SimEvent[] = [];
    for (let frame = 0; frame < 300 && crawler.alive; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
      events.push(...drain(sim));
    }
    const hits = events.filter((e): e is HitEvent => e.type === 'hit');
    expect(crawler.alive).toBe(false);
    expect(crawler.hp).toBe(0);
    expect(crawler.state).toBe('dead');
    expect(hits.length).toBeGreaterThanOrEqual(3);
    expect(hits[0]!.damage).toBe(1);
    expect(hits.some((h) => h.killed)).toBe(true);
    expect(hits.filter((h) => h.killed)).toHaveLength(1);
    expect(hits.reduce((sum, h) => sum + h.damage, 0)).toBeGreaterThanOrEqual(ENEMY_CONFIGS.crawler.maxHp);
    expect(events.some((e) => e.type === 'enemyDied' && e.enemyId === 1 && e.enemyType === 'crawler')).toBe(true);
    expect(sim.getState().hp).toBe(5); // crawler never damaged the player
  });

  it('converts a fast hook release into a Momentum Slash with bonus damage', () => {
    // Flat arena with an overhead anchor for pumping speed; a crawler hovers near the player.
    const rows = flatRows();
    rows[4] = '.......A' + '.'.repeat(16); // anchor tile at col 7 -> center (120, 72)
    const level = buildLevel(rows, {
      spawn: { x: 40, y: 149 },
      enemies: [{ type: 'crawler', x: 66, y: 153, patrolMinX: 40, patrolMaxX: 90 }],
    });
    const sim = new Simulation(level);
    const crawler = sim.getEnemies()[0]!;
    crawler.attackCooldown = 999;
    const anchor = { x: 120, y: 72 };

    // Attach to the anchor.
    for (let i = 0; i < 6 && !sim.getState().rope.attached; i += 1) {
      const s = sim.getState();
      sim.advance(
        FIXED_DT,
        makeFrameInput({
          grapplePressed: true,
          grappleHeld: true,
          aimX: anchor.x - s.x,
          aimY: anchor.y - s.y,
        }),
      );
    }
    expect(sim.getState().rope.attached).toBe(true);
    expect(sim.getState().rope.targetKind).toBe('anchor');
    drain(sim);

    // Pump right on the ground until speed is high enough for a strong Momentum Slash.
    let pumped = false;
    for (let i = 0; i < 140; i += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ grappleHeld: true, moveX: 1 }));
      const s = sim.getState();
      if (Math.hypot(s.vx, s.vy) >= 190) {
        pumped = true;
        break;
      }
    }
    expect(pumped).toBe(true);
    expect(sim.getState().rope.attached).toBe(true);

    // Release the hook: momentum becomes ready with the recorded speed and bonus.
    sim.advance(FIXED_DT, makeFrameInput({}));
    let s = sim.getState();
    expect(s.rope.attached).toBe(false);
    expect(s.momentum.ready).toBe(true);
    const releaseSpeed = s.momentum.speed;
    const expectedBonus = s.momentum.bonus;
    expect(releaseSpeed).toBeGreaterThanOrEqual(150);
    expect(expectedBonus).toBeGreaterThanOrEqual(1);
    drain(sim);

    // Attack immediately: Momentum Slash consumes the buff and deals bonus damage.
    crawler.x = Math.round(s.x) + 18;
    crawler.y = 153;
    crawler.state = 'idle';
    crawler.attackCooldown = 999;
    sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
    s = sim.getState();
    expect(s.attack.active).toBe(true);
    expect(s.attack.momentum).toBe(true);
    expect(s.attack.step).toBe(1);
    expect(s.momentum.ready).toBe(false);

    const events: SimEvent[] = drain(sim);
    for (let i = 0; i < 40 && !events.some((e) => e.type === 'hit'); i += 1) {
      sim.advance(FIXED_DT, makeFrameInput());
      events.push(...drain(sim));
    }
    const attackEvent = events.find((e) => e.type === 'attack');
    expect(attackEvent && attackEvent.type === 'attack' && attackEvent.momentum).toBe(true);
    const hit = events.find((e): e is HitEvent => e.type === 'hit');
    expect(hit).toBeDefined();
    if (!hit) throw new Error('expected momentum slash hit');
    expect(hit.momentum).toBe(true);
    expect(hit.bonus).toBeGreaterThanOrEqual(1);
    expect(hit.damage).toBe(ATTACKS[1].damage + hit.bonus);
    expect(hit.blocked).toBe(false);
  });
});

describe('M2 armored turret, projectiles, damage and respawn', () => {
  function turretLevel(spawnX: number, turretX: number): { sim: Simulation; turret: EnemyEntity } {
    const level = buildLevel(flatRows(), {
      spawn: { x: spawnX, y: 149 },
      enemies: [{ type: 'turret', x: turretX, y: 150 }],
    });
    const sim = new Simulation(level);
    return { sim, turret: sim.getEnemies()[0]! };
  }

  it('blocks light attacks on armor, breaks guard with the finisher and kills through the window', () => {
    const { sim, turret } = turretLevel(60, 92);
    turret.fireTimer = 999; // isolate melee: no spores during this test
    const events: SimEvent[] = [];
    for (let frame = 0; frame < 300 && turret.alive; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ attackPressed: true }));
      events.push(...drain(sim));
    }
    const hits = events.filter((e): e is HitEvent => e.type === 'hit');

    expect(hits.length).toBeGreaterThanOrEqual(5);
    // A1 + A2 are blocked by armor: zero damage, no knockback.
    expect(hits[0]!.blocked).toBe(true);
    expect(hits[0]!.damage).toBe(0);
    expect(hits[0]!.bonus).toBe(0);
    expect(hits[1]!.blocked).toBe(true);
    expect(hits[1]!.damage).toBe(0);
    // A3 finisher breaks the guard and deals its full 2 damage.
    expect(hits[2]!.blocked).toBe(false);
    expect(hits[2]!.guardBroken).toBe(true);
    expect(hits[2]!.damage).toBe(ATTACKS[3].damage);
    expect(hits[2]!.killed).toBe(false);
    // While armor is broken, plain hits deal full damage.
    expect(hits[3]!.blocked).toBe(false);
    expect(hits[3]!.damage).toBe(1);
    expect(hits[3]!.guardBroken).toBe(false);
    // Fourth damaging hit totals 2 + 1 + 1 = 4 = turret max HP.
    expect(hits[4]!.damage).toBe(1);
    expect(hits[4]!.killed).toBe(true);

    expect(turret.alive).toBe(false);
    expect(turret.hp).toBe(0);
    expect(turret.state).toBe('dead');
    expect(events.some((e) => e.type === 'enemyDied' && e.enemyType === 'turret')).toBe(true);
    expect(sim.getState().hp).toBe(5);
  });

  it('lets a dash phase through a spore without taking damage', () => {
    const { sim, turret } = turretLevel(48, 118);
    turret.fireTimer = 0.2; // fire quickly for the test
    const events: SimEvent[] = [];
    let dashed = false;
    const pressDash = (): Partial<FrameInput> => ({ dashPressed: true, moveX: 1 });

    for (let frame = 0; frame < 240 && !dashed; frame += 1) {
      const s = sim.getState();
      const spore = sim.getProjectiles().find((p) => p.vx < 0);
      const near = spore !== undefined && spore.x - s.x <= 24 && spore.x > s.x;
      sim.advance(FIXED_DT, makeFrameInput(near ? pressDash() : {}));
      events.push(...drain(sim));
      if (near && sim.getState().state === 'dashing') dashed = true;
    }
    expect(dashed).toBe(true);
    expect(turret.fireTimer).toBeGreaterThan(0);

    run(sim, {}, 20);
    events.push(...drain(sim));

    expect(events.filter((e) => e.type === 'playerHurt')).toHaveLength(0);
    expect(sim.getState().hp).toBe(5);
    const bursts = events.filter(
      (e): e is Extract<SimEvent, { type: 'projectileBurst' }> => e.type === 'projectileBurst',
    );
    expect(bursts.length).toBeGreaterThanOrEqual(1);
    expect(bursts.every((b) => b.hitPlayer === false)).toBe(true);
  });

  it('kills the player after repeated spores, then respawns at the checkpoint with full HP and reset enemies', () => {
    const rows = flatRows();
    // Solid wall on the left keeps the player inside turret range.
    for (let y = 0; y < 10; y += 1) rows[y] = '##' + rows[y]!.slice(2);
    const level = buildLevel(rows, {
      spawn: { x: 48, y: 149 },
      enemies: [{ type: 'turret', x: 120, y: 150 }],
    });
    const sim = new Simulation(level);
    const events: SimEvent[] = [];
    let respawned = false;
    for (let frame = 0; frame < 2600 && !respawned; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput());
      for (const ev of drain(sim)) {
        events.push(ev);
        if (ev.type === 'respawn' && ev.reason === 'death') respawned = true;
      }
    }

    expect(respawned).toBe(true);
    const hurts = events.filter((e): e is HurtEvent => e.type === 'playerHurt');
    expect(hurts.map((h) => h.hp)).toEqual([4, 3, 2, 1, 0]);
    expect(hurts.every((h) => h.source === 'projectile' && h.damage === 1)).toBe(true);
    expect(events.filter((e) => e.type === 'playerDied')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'respawn')).toEqual([{ type: 'respawn', reason: 'death' }]);

    const s = sim.getState();
    expect(s.hp).toBe(5);
    expect(s.deadTimer).toBe(0);
    expect(s.hurtTimer).toBe(0);
    expect(s.grounded).toBe(true);
    expect(s.x).toBeCloseTo(48, 3);
    expect(s.y).toBeCloseTo(149, 2);
    expect(s.invuln).toBeGreaterThan(0.5);
    expect(s.elapsed).toBeGreaterThan(5);

    const turret = sim.getEnemies()[0]!;
    expect(turret.alive).toBe(true);
    expect(turret.hp).toBe(turret.maxHp);
    expect(turret.state).toBe('idle');
    expect(turret.fireTimer).toBeGreaterThan(0.5);
    expect(sim.getProjectiles()).toHaveLength(0);
  });
});

describe('M2 enemy grapple and contact damage', () => {
  it('prefers light enemies as hook targets, zips toward them, staggers them and grants release momentum', () => {
    const level = buildLevel(flatRows(), {
      spawn: { x: 40, y: 149 },
      enemies: [{ type: 'crawler', x: 120, y: 153, patrolMinX: 100, patrolMaxX: 160 }],
    });
    const sim = new Simulation(level);
    const crawler = sim.getEnemies()[0]!;
    crawler.attackCooldown = 999;

    // Aim preview snaps to the enemy instead of the ground behind it. The
    // target is computed at the start of the step, before the enemy moves.
    const aim = () => ({ aimX: crawler.x - sim.getState().x, aimY: crawler.y - sim.getState().y });
    const enemyBefore = { x: crawler.x, y: crawler.y };
    sim.advance(FIXED_DT, makeFrameInput(aim()));
    let s = sim.getState();
    expect(s.target?.kind).toBe('enemy');
    expect(s.target?.enemyId).toBe(1);
    expect(s.target?.x).toBeCloseTo(enemyBefore.x, 5);
    expect(s.target?.y).toBeCloseTo(enemyBefore.y - crawler.halfH * 0.5, 5);

    let attached = false;
    for (let i = 0; i < 10 && !attached; i += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ grapplePressed: true, grappleHeld: true, ...aim() }));
      attached = sim.getState().rope.attached;
    }
    expect(attached).toBe(true);
    s = sim.getState();
    expect(s.rope.targetKind).toBe('enemy');
    expect(s.rope.enemyId).toBe(1);
    expect(crawler.state).toBe('staggered');
    // The enemy AI ticks the stagger timer down by dt later in the same step.
    expect(crawler.stateTimer).toBeGreaterThan(0.25);
    const lengthAtAttach = s.rope.length;
    const distanceAtAttach = Math.hypot(crawler.x - s.x, crawler.y - s.y);
    const xAtAttach = s.x;
    drain(sim);

    // Holding the hook auto-reels and drags the player toward the staggered enemy.
    for (let i = 0; i < 8; i += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ grappleHeld: true, ...aim() }));
    }
    s = sim.getState();
    expect(s.rope.length).toBeLessThan(lengthAtAttach - 20);
    expect(s.rope.length).toBeGreaterThanOrEqual(30);
    expect(Math.hypot(crawler.x - s.x, crawler.y - s.y)).toBeLessThan(distanceAtAttach - 20);
    expect(s.x).toBeGreaterThan(xAtAttach + 10);
    expect(crawler.state).toBe('staggered');
    expect(s.hp).toBe(5);

    // Releasing grants Momentum from the zip speed.
    sim.advance(FIXED_DT, makeFrameInput({ aimX: 1, aimY: 0 }));
    s = sim.getState();
    expect(s.rope.attached).toBe(false);
    expect(drain(sim).some((e) => e.type === 'release')).toBe(true);
    expect(s.momentum.ready).toBe(true);
    expect(s.momentum.speed).toBeGreaterThanOrEqual(150);
  });

  it('deals moth contact damage once per invulnerability window', () => {
    const level = buildLevel(flatRows(), {
      spawn: { x: 60, y: 149 },
      enemies: [{ type: 'moth', x: 68, y: 145, homeX: 68, homeY: 145 }],
    });
    const sim = new Simulation(level);
    const hurts: HurtEvent[] = [];
    for (let i = 0; i < 12; i += 1) {
      sim.advance(FIXED_DT, makeFrameInput());
      for (const ev of drain(sim)) {
        if (ev.type === 'playerHurt') hurts.push(ev);
      }
    }
    expect(hurts).toHaveLength(1);
    expect(hurts[0]!.source).toBe('contact');
    expect(hurts[0]!.damage).toBe(1);
    expect(sim.getState().hp).toBe(4);
    expect(sim.getState().invuln).toBeGreaterThan(0);
  });
});
