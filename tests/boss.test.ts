import { describe, expect, it } from 'vitest';
import {
  BOSS_INTRO_TIME,
  BOSS_PHASE_SHIFT_TIME,
  createBoss,
  resetBoss,
  updateBossAi,
  type BossAiOutput,
  type BossEntity,
  type BossState,
} from '../src/gameplay/combat/boss';
import type { EnemyPlayerView } from '../src/gameplay/combat/enemies';
import type { BossSpawn } from '../src/gameplay/level/types';

const DT = 1 / 60;

/** Arena-matching spawn used across the boss tests (center y = floorY - halfH = 294). */
const SPAWN: BossSpawn = {
  x: 648,
  y: 294,
  halfW: 32,
  halfH: 26,
  maxHp: 24,
  floorY: 320,
  minX: 272,
  maxX: 944,
};

/** Wide arena with the boss near the left so a full 420px charge cannot reach a wall. */
const WIDE_SPAWN: BossSpawn = {
  ...SPAWN,
  x: 200,
  minX: 0,
  maxX: 2000,
};

const FLOOR_REST_Y = 294;

function playerAt(x = 360, y = 309, alive = true): EnemyPlayerView {
  return { x, y, alive };
}

function expectEmpty(output: BossAiOutput): void {
  expect(output.meleeHitbox).toBeNull();
  expect(output.projectiles).toEqual([]);
  expect(output.impact).toBe('none');
}

/** Prime a state for a focused test without TS narrowing the property for the rest of the test. */
function primeState(boss: BossEntity, state: BossState, stateTimer = 0): void {
  boss.state = state;
  boss.stateTimer = stateTimer;
}

/** Advance through the intro until the boss enters idle; returns the number of steps taken. */
function finishIntro(boss: BossEntity, player: EnemyPlayerView = playerAt()): number {
  let frames = 0;
  while (boss.state === 'intro' && frames < 600) {
    expectEmpty(updateBossAi(boss, player, DT));
    frames += 1;
  }
  expect(boss.state).toBe('idle');
  return frames;
}

interface StateRun {
  state: BossState;
  frames: number;
  start: number;
}

function recordRuns(
  boss: BossEntity,
  player: EnemyPlayerView,
  frames: number,
): { runs: StateRun[]; outputs: BossAiOutput[] } {
  const runs: StateRun[] = [];
  const outputs: BossAiOutput[] = [];
  for (let i = 0; i < frames; i += 1) {
    outputs.push(updateBossAi(boss, player, DT));
    const last = runs[runs.length - 1];
    if (last && last.state === boss.state) last.frames += 1;
    else runs.push({ state: boss.state, frames: 1, start: i });
  }
  return { runs, outputs };
}

describe('boss creation and reset', () => {
  it('exports the intro and phase-shift contract constants', () => {
    expect(BOSS_INTRO_TIME).toBe(1.2);
    expect(BOSS_PHASE_SHIFT_TIME).toBe(0.7);
  });

  it('createBoss initializes the documented spawn state', () => {
    expect(createBoss(SPAWN)).toEqual({
      x: 648,
      y: 294,
      vx: 0,
      vy: 0,
      halfW: 32,
      halfH: 26,
      facing: -1,
      hp: 24,
      maxHp: 24,
      kind: 'mossGuardian',
      alive: true,
      phase: 1,
      state: 'intro',
      stateTimer: 1.2,
      actionCooldown: 0,
      patternIndex: 0,
      invulnTimer: 1.2,
      hurtFlash: 0,
      guardBrokenTimer: 0,
      grounded: true,
      age: 0,
      homeX: 648,
      homeY: 294,
      floorY: 320,
      minX: 272,
      maxX: 944,
      chargeRemaining: 0,
    });
  });

  it('resetBoss restores every field from the spawn after heavy mutation', () => {
    const boss = createBoss(SPAWN);
    const original = { ...boss };
    Object.assign(boss, {
      x: 900,
      y: 260,
      vx: 240,
      vy: -120,
      halfW: 10,
      halfH: 10,
      facing: 1,
      hp: 3,
      maxHp: 99,
      alive: false,
      phase: 2,
      state: 'dead',
      stateTimer: 0.4,
      actionCooldown: 2,
      patternIndex: 7,
      invulnTimer: 0.3,
      hurtFlash: 0.2,
      guardBrokenTimer: 1.5,
      grounded: false,
      age: 42,
      homeX: 1,
      homeY: 2,
      floorY: 1,
      minX: 1,
      maxX: 2,
      chargeRemaining: 123,
    } satisfies Partial<BossEntity>);

    resetBoss(boss, SPAWN);
    expect(boss).toEqual(original);

    // Reset also adopts a different spawn's geometry, bounds and home.
    const moved: BossSpawn = {
      x: 500,
      y: 300,
      halfW: 40,
      halfH: 30,
      maxHp: 30,
      floorY: 330,
      minX: 100,
      maxX: 900,
    };
    boss.hp = 1;
    boss.phase = 2;
    primeState(boss, 'chargeStun');
    boss.alive = false;
    resetBoss(boss, moved);
    expect(boss).toEqual(createBoss(moved));
    expect(boss.homeX).toBe(500);
    expect(boss.homeY).toBe(300);
    expect(boss.floorY).toBe(330);
    expect(boss.minX).toBe(100);
    expect(boss.maxX).toBe(900);
  });
});

describe('input safety', () => {
  it('ignores non-finite and non-positive dt without mutating or emitting outputs', () => {
    const boss = createBoss(SPAWN);
    // Active charge state so any accidental tick would be visible.
    primeState(boss, 'charge', 1.5);
    boss.chargeRemaining = 300;
    boss.vx = -240;
    boss.facing = 1;
    const snapshot = { ...boss };

    for (const badDt of [0, -0, -0.1, -Infinity, Infinity, Number.NaN]) {
      const output = updateBossAi(boss, playerAt(), badDt);
      expect(output).toEqual({ meleeHitbox: null, projectiles: [], impact: 'none' });
      expect(boss).toEqual(snapshot);
    }
  });

  it('returns fresh output objects and projectile arrays on every call', () => {
    const boss = createBoss(SPAWN);
    const player = playerAt();
    const a = updateBossAi(boss, player, DT);
    const b = updateBossAi(boss, player, DT);
    expect(a).not.toBe(b);
    expect(a.projectiles).not.toBe(b.projectiles);

    const bad1 = updateBossAi(boss, player, 0);
    const bad2 = updateBossAi(boss, player, 0);
    expect(bad1).not.toBe(bad2);
    expect(bad1.projectiles).not.toBe(bad2.projectiles);

    const firing = createBoss(SPAWN);
    primeState(firing, 'windupVolley', 0.01);
    const fireOut = updateBossAi(firing, player, DT);
    expect(fireOut.projectiles).toHaveLength(3);
    // Mutating a returned array must not leak into later calls.
    fireOut.projectiles.length = 0;
    expect(updateBossAi(firing, player, DT).projectiles).toEqual([]);
  });

  it('ticks hurtFlash, invulnTimer, guardBrokenTimer, actionCooldown and age each valid step', () => {
    const boss = createBoss(SPAWN);
    boss.hurtFlash = 0.1;
    boss.invulnTimer = 0.5;
    boss.guardBrokenTimer = 0.1;
    boss.actionCooldown = 0.2;
    boss.age = 3;

    // Intro takes priority over guard break while the generic timers still tick.
    const out = updateBossAi(boss, playerAt(), DT);
    expectEmpty(out);
    expect(boss.state).toBe('intro');
    expect(boss.hurtFlash).toBeCloseTo(0.1 - DT, 9);
    expect(boss.invulnTimer).toBeCloseTo(0.5 - DT, 9);
    expect(boss.guardBrokenTimer).toBeCloseTo(0.1 - DT, 9);
    expect(boss.actionCooldown).toBeCloseTo(0.2 - DT, 9);
    expect(boss.age).toBeCloseTo(3 + DT, 9);

    for (let i = 0; i < 12; i += 1) updateBossAi(boss, playerAt(), DT);
    expect(boss.hurtFlash).toBe(0);
    expect(boss.guardBrokenTimer).toBe(0);
    expect(boss.actionCooldown).toBe(0);
    expect(boss.invulnTimer).toBeCloseTo(0.5 - 13 * DT, 9);
    expect(boss.state).toBe('intro');
  });
});

describe('dead state', () => {
  it('dead bosses emit nothing and only count down stateTimer, age and generic timers', () => {
    const boss = createBoss(SPAWN);
    finishIntro(boss);
    boss.alive = false;
    boss.state = 'dead';
    boss.stateTimer = 1.1;
    boss.vx = 120;
    boss.vy = -50;
    boss.grounded = true;
    boss.actionCooldown = 0.3;
    boss.hurtFlash = 0.4;
    boss.invulnTimer = 0.2;
    boss.guardBrokenTimer = 0.5;
    const xBefore = boss.x;
    const ageBefore = boss.age;

    for (let i = 0; i < 65; i += 1) {
      expectEmpty(updateBossAi(boss, playerAt(), DT));
      expect(boss.state).toBe('dead');
      expect(boss.alive).toBe(false);
      expect(boss.vx).toBe(0);
      expect(boss.x).toBe(xBefore);
      expect(boss.y).toBe(FLOOR_REST_Y);
      expect(boss.stateTimer).toBeGreaterThan(0);
    }
    expect(boss.stateTimer).toBeCloseTo(1.1 - 65 * DT, 9);
    expect(boss.actionCooldown).toBe(0);
    expect(boss.hurtFlash).toBe(0);
    expect(boss.invulnTimer).toBe(0);
    expect(boss.guardBrokenTimer).toBe(0);
    expect(boss.age).toBeCloseTo(ageBefore + 65 * DT, 9);

    expectEmpty(updateBossAi(boss, playerAt(), DT));
    expect(boss.stateTimer).toBe(0);
    expect(boss.state).toBe('dead');
  });

  it('!alive suppresses AI even when state is not dead and blocks the phase 2 transition', () => {
    const boss = createBoss(SPAWN);
    primeState(boss, 'idle', 0.5);
    boss.actionCooldown = 0;
    boss.patternIndex = 0;
    boss.hp = 5; // would trigger phase 2 if the boss were alive
    boss.alive = false;
    boss.vx = 80;

    for (let i = 0; i < 10; i += 1) {
      expectEmpty(updateBossAi(boss, playerAt(), DT));
      expect(boss.state).toBe('idle');
      expect(boss.alive).toBe(false);
      expect(boss.phase).toBe(1);
      expect(boss.vx).toBe(0);
      expect(boss.x).toBe(648);
      expect(boss.facing).toBe(-1);
      expect(boss.patternIndex).toBe(0);
    }
    expect(boss.stateTimer).toBeCloseTo(0.5 - 10 * DT, 9);
  });
});

describe('intro', () => {
  it('holds still and silent for BOSS_INTRO_TIME, then enters idle with 0.8s cooldown', () => {
    const boss = createBoss(SPAWN);
    const player = playerAt();

    for (let i = 0; i < 71; i += 1) {
      // Zeroing the cooldown during the intro must not start an attack.
      if (i === 20) boss.actionCooldown = 0;
      const out = updateBossAi(boss, player, DT);
      expectEmpty(out);
      expect(boss.state).toBe('intro');
      expect(boss.x).toBe(648);
      expect(boss.y).toBe(FLOOR_REST_Y);
      expect(boss.vx).toBe(0);
      expect(boss.vy).toBe(0);
      expect(boss.grounded).toBe(true);
      expect(boss.patternIndex).toBe(0);
      expect(boss.invulnTimer).toBeGreaterThan(0);
      expect(boss.stateTimer).toBeCloseTo(BOSS_INTRO_TIME - (i + 1) * DT, 9);
    }
    expect(boss.stateTimer).toBeGreaterThan(0);

    // 72nd step: 1.2s elapsed -> idle with a fresh cooldown.
    expectEmpty(updateBossAi(boss, player, DT));
    expect(boss.state).toBe('idle');
    expect(boss.stateTimer).toBe(0);
    expect(boss.actionCooldown).toBe(0.8);
    expect(boss.invulnTimer).toBe(0);
    expect(boss.x).toBe(648);
    expect(boss.y).toBe(FLOOR_REST_Y);
    expect(boss.patternIndex).toBe(0);

    // Next step: idle walks toward the player (who is on the left) and does not attack yet.
    expectEmpty(updateBossAi(boss, player, DT));
    expect(boss.state).toBe('idle');
    expect(boss.facing).toBe(-1);
    expect(boss.vx).toBe(-34);
  });
});

describe('idle movement', () => {
  it('faces and walks toward the player at 34 px/s in phase 1', () => {
    const boss = createBoss(SPAWN);
    const player = playerAt(); // x=360, left of the boss
    finishIntro(boss, player);
    boss.actionCooldown = 10;

    for (let i = 0; i < 60; i += 1) {
      expectEmpty(updateBossAi(boss, player, DT));
      expect(boss.state).toBe('idle');
      expect(boss.facing).toBe(-1);
      expect(boss.vx).toBe(-34);
      expect(boss.vy).toBe(0);
      expect(boss.y).toBe(FLOOR_REST_Y);
      expect(boss.grounded).toBe(true);
    }
    expect(boss.x).toBeCloseTo(648 - 34, 6);

    // Player moves to the right side: the boss turns and walks right at 34 px/s.
    player.x = 900;
    updateBossAi(boss, player, DT);
    expect(boss.facing).toBe(1);
    expect(boss.vx).toBe(34);
    const turnedAt = boss.x;
    for (let i = 0; i < 30; i += 1) {
      expectEmpty(updateBossAi(boss, player, DT));
      expect(boss.vx).toBe(34);
    }
    expect(boss.x - turnedAt).toBeCloseTo(17, 6);
  });

  it('walks at 46 px/s in phase 2', () => {
    const boss = createBoss(SPAWN);
    boss.phase = 2;
    boss.hp = 10;
    const player = playerAt();
    finishIntro(boss, player);
    boss.actionCooldown = 10;

    for (let i = 0; i < 60; i += 1) {
      expectEmpty(updateBossAi(boss, player, DT));
      expect(boss.facing).toBe(-1);
      expect(boss.vx).toBe(-46);
      expect(boss.y).toBe(FLOOR_REST_Y);
    }
    expect(boss.x).toBeCloseTo(648 - 46, 6);
  });

  it('clamps walking to [minX, maxX]', () => {
    const leftBoss = createBoss(SPAWN);
    const farLeft = playerAt(50, 309);
    finishIntro(leftBoss, farLeft);
    leftBoss.actionCooldown = 10;
    leftBoss.x = 280;
    for (let i = 0; i < 120; i += 1) {
      expectEmpty(updateBossAi(leftBoss, farLeft, DT));
      expect(leftBoss.x).toBeGreaterThanOrEqual(272);
      expect(leftBoss.y).toBe(FLOOR_REST_Y);
    }
    expect(leftBoss.x).toBe(272);
    expect(leftBoss.facing).toBe(-1);
    expect(leftBoss.vx).toBe(-34);

    const rightBoss = createBoss(SPAWN);
    const farRight = playerAt(1300, 309);
    finishIntro(rightBoss, farRight);
    rightBoss.actionCooldown = 10;
    rightBoss.x = 930;
    for (let i = 0; i < 120; i += 1) {
      expectEmpty(updateBossAi(rightBoss, farRight, DT));
      expect(rightBoss.x).toBeLessThanOrEqual(944);
      expect(rightBoss.y).toBe(FLOOR_REST_Y);
    }
    expect(rightBoss.x).toBe(944);
    expect(rightBoss.facing).toBe(1);
    expect(rightBoss.vx).toBe(34);
  });

  it('stands still and never attacks while the player is dead or has non-finite coordinates', () => {
    const views: EnemyPlayerView[] = [
      playerAt(360, 309, false),
      playerAt(Number.NaN, 309),
      playerAt(360, Number.POSITIVE_INFINITY),
      playerAt(360, Number.NaN, false),
    ];
    for (const view of views) {
      const boss = createBoss(SPAWN);
      finishIntro(boss, view);
      boss.actionCooldown = 0;
      for (let i = 0; i < 90; i += 1) {
        expectEmpty(updateBossAi(boss, view, DT));
        expect(boss.state).toBe('idle');
        expect(boss.vx).toBe(0);
        expect(boss.x).toBe(648);
        expect(boss.y).toBe(FLOOR_REST_Y);
        expect(boss.facing).toBe(-1);
        expect(boss.patternIndex).toBe(0);
      }
      // With a positive cooldown it must not walk either.
      boss.actionCooldown = 5;
      for (let i = 0; i < 30; i += 1) {
        expectEmpty(updateBossAi(boss, view, DT));
      }
      expect(boss.x).toBe(648);
      expect(boss.vx).toBe(0);
      expect(boss.state).toBe('idle');
    }
  });
});

describe('pattern cycle', () => {
  it('cycles volley -> charge -> slam -> volley with the documented timings', () => {
    const boss = createBoss(SPAWN);
    const player = playerAt();
    const introFrames = finishIntro(boss, player);
    expect(introFrames).toBe(72);
    boss.actionCooldown = 0;

    const { runs, outputs } = recordRuns(boss, player, 645);
    expect(runs.map((r) => `${r.state}:${r.frames}`)).toEqual([
      'windupVolley:33', // 0.55s, fires on frame 33
      'recoverVolley:30', // 0.50s
      'idle:60', // 1.0s cooldown
      'windupCharge:39', // 0.65s
      'charge:85', // 86 charge steps; this is the wall-impact step, counted under chargeStun
      'chargeStun:84', // 1.4s
      'idle:30', // 0.5s cooldown
      'windupSlam:27', // 0.45s
      'slamJump:38', // + landing step (39 jump steps, 0.65s)
      'recoverSlam:45', // 0.75s
      'idle:51', // 0.85s cooldown
      'windupVolley:33', // patternIndex 3 % 3 = 0 -> volley again
      'recoverVolley:30',
      'idle:60',
    ]);

    const firingFrames = outputs
      .map((o, i) => (o.projectiles.length > 0 ? i : -1))
      .filter((i) => i >= 0);
    expect(firingFrames).toEqual([33, 426, 555]);
    expect(outputs[33]!.projectiles).toHaveLength(3);
    expect(outputs[426]!.projectiles.map((p) => p.kind)).toEqual(['shockwave', 'shockwave']);
    expect(outputs[426]!.impact).toBe('slamLand');
    expect(outputs[555]!.projectiles).toHaveLength(3);

    const hitboxFrames = outputs
      .map((o, i) => (o.meleeHitbox !== null ? i : -1))
      .filter((i) => i >= 0);
    expect(hitboxFrames[0]).toBe(162); // first charge step
    expect(hitboxFrames[hitboxFrames.length - 1]).toBe(247); // wall impact step
    expect(hitboxFrames).toHaveLength(86);

    const wallFrames: number[] = [];
    const landFrames: number[] = [];
    outputs.forEach((o, i) => {
      if (o.impact === 'chargeWall') wallFrames.push(i);
      if (o.impact === 'slamLand') landFrames.push(i);
    });
    expect(wallFrames).toEqual([247]);
    expect(landFrames).toEqual([426]);
    expect(boss.patternIndex).toBe(4);
    expect(boss.x).toBeCloseTo(350.2, 6);
    expect(boss.y).toBe(FLOOR_REST_Y);
    expect(boss.state).toBe('idle');
    expect(boss.guardBrokenTimer).toBe(0);
  });
});

describe('volley', () => {
  it('phase 1 tracks during the early windup, locks facing, then fires 3 spores aimed at the player', () => {
    const boss = createBoss(SPAWN);
    primeState(boss, 'windupVolley');
    boss.stateTimer = 0.55;
    boss.invulnTimer = 0;
    const player = playerAt(360, 309);

    let fireFrame = -1;
    let fireOut: BossAiOutput | null = null;
    for (let i = 0; i < 60; i += 1) {
      // Player starts left, crosses to the right during the tracking window, then
      // moves back to the left while facing is already locked for the final ~30%.
      if (i === 10) {
        player.x = 900;
        player.y = 250;
      }
      if (i === 23) {
        player.x = 500;
        player.y = 260;
      }
      const out = updateBossAi(boss, player, DT);
      if (i <= 9) expect(boss.facing).toBe(-1);
      if (i >= 10 && i <= 22) expect(boss.facing).toBe(1); // tracking window
      if (i >= 23) expect(boss.facing).toBe(1); // locked for the last 30%
      if (out.projectiles.length > 0) {
        fireFrame = i;
        fireOut = out;
        break;
      }
      expectEmpty(out);
      expect(boss.state).toBe('windupVolley');
    }

    expect(fireFrame).toBe(32); // 33 windup ticks = 0.55s
    expect(fireOut).not.toBeNull();
    expect(fireOut!.meleeHitbox).toBeNull();
    expect(fireOut!.impact).toBe('none');
    expect(boss.state).toBe('recoverVolley');
    expect(boss.stateTimer).toBe(0.5);
    expect(boss.facing).toBe(1); // locked facing, even though the player is on the left

    const ox = 648;
    const oy = 294 - 6;
    const base = Math.atan2(260 - oy, 500 - ox); // aim at the player's fire-time position
    const offsets = [-0.3, 0, 0.3];
    expect(fireOut!.projectiles).toHaveLength(3);
    fireOut!.projectiles.forEach((spore, idx) => {
      const angle = base + offsets[idx]!;
      expect(spore).toEqual({
        kind: 'spore',
        x: ox,
        y: oy,
        vx: Math.cos(angle) * 92,
        vy: Math.sin(angle) * 92,
        radius: 3,
        damage: 1,
        ttl: 3.2,
      });
      expect(Math.hypot(spore.vx, spore.vy)).toBeCloseTo(92, 9);
    });
    // Middle spore points straight from the origin at the player's fire-time position.
    const middle = fireOut!.projectiles[1]!;
    const aimLen = Math.hypot(500 - ox, 260 - oy);
    expect(middle.vx).toBeCloseTo(((500 - ox) / aimLen) * 92, 9);
    expect(middle.vy).toBeCloseTo(((260 - oy) / aimLen) * 92, 9);

    // recoverVolley lasts 0.5s, then idle with a 1.0s cooldown.
    for (let i = 0; i < 29; i += 1) {
      expectEmpty(updateBossAi(boss, player, DT));
      expect(boss.state).toBe('recoverVolley');
      expect(boss.vx).toBe(0);
    }
    expect(boss.stateTimer).toBeGreaterThan(0);
    expectEmpty(updateBossAi(boss, player, DT));
    expect(boss.state).toBe('idle');
    expect(boss.stateTimer).toBe(0);
    expect(boss.actionCooldown).toBe(1.0);
  });

  it('phase 2 fires 5 faster spores from a wider fan with a shorter windup and recovery', () => {
    const boss = createBoss(SPAWN);
    boss.phase = 2;
    boss.hp = 10;
    primeState(boss, 'windupVolley');
    boss.stateTimer = 0.4;
    boss.invulnTimer = 0;
    const player = playerAt(360, 309);

    let fireFrame = -1;
    let fireOut: BossAiOutput | null = null;
    for (let i = 0; i < 60; i += 1) {
      const out = updateBossAi(boss, player, DT);
      if (out.projectiles.length > 0) {
        fireFrame = i;
        fireOut = out;
        break;
      }
      expectEmpty(out);
      expect(boss.state).toBe('windupVolley');
    }
    expect(fireFrame).toBe(23); // 24 windup ticks = 0.40s
    expect(fireOut).not.toBeNull();
    expect(boss.state).toBe('recoverVolley');
    expect(boss.stateTimer).toBe(0.4);

    const ox = 648;
    const oy = 294 - 6;
    const base = Math.atan2(309 - oy, 360 - ox);
    const offsets = [-0.5, -0.25, 0, 0.25, 0.5];
    expect(fireOut!.projectiles).toHaveLength(5);
    fireOut!.projectiles.forEach((spore, idx) => {
      const angle = base + offsets[idx]!;
      expect(spore).toEqual({
        kind: 'spore',
        x: ox,
        y: oy,
        vx: Math.cos(angle) * 105,
        vy: Math.sin(angle) * 105,
        radius: 3,
        damage: 1,
        ttl: 3.2,
      });
      expect(Math.hypot(spore.vx, spore.vy)).toBeCloseTo(105, 9);
    });

    // recoverVolley lasts 0.4s in phase 2, then idle with a 0.65s cooldown.
    for (let i = 0; i < 23; i += 1) {
      expectEmpty(updateBossAi(boss, player, DT));
      expect(boss.state).toBe('recoverVolley');
    }
    expectEmpty(updateBossAi(boss, player, DT));
    expect(boss.state).toBe('idle');
    expect(boss.actionCooldown).toBe(0.65);
  });

  it('aims horizontally in the facing direction when there is no target', () => {
    // Facing left + dead player -> angles PI + offset.
    const leftBoss = createBoss(SPAWN);
    primeState(leftBoss, 'windupVolley');
    leftBoss.stateTimer = 0.05;
    leftBoss.invulnTimer = 0;
    const deadPlayer = playerAt(360, 309, false);
    let leftFire: BossAiOutput | null = null;
    for (let i = 0; i < 10 && leftFire === null; i += 1) {
      const out = updateBossAi(leftBoss, deadPlayer, DT);
      if (out.projectiles.length > 0) leftFire = out;
    }
    expect(leftFire).not.toBeNull();
    expect(leftBoss.facing).toBe(-1);
    expect(leftFire!.projectiles).toHaveLength(3);
    [-0.3, 0, 0.3].forEach((offset, idx) => {
      const angle = Math.PI + offset;
      expect(leftFire!.projectiles[idx]!.vx).toBeCloseTo(Math.cos(angle) * 92, 9);
      expect(leftFire!.projectiles[idx]!.vy).toBeCloseTo(Math.sin(angle) * 92, 9);
    });
    expect(leftFire!.projectiles[1]!.vx).toBeCloseTo(-92, 9);
    expect(leftFire!.projectiles[1]!.vy).toBeCloseTo(0, 9);

    // Facing right + alive player with non-finite coordinates -> angles 0 + offset.
    const rightBoss = createBoss(SPAWN);
    primeState(rightBoss, 'windupVolley');
    rightBoss.stateTimer = 0.05;
    rightBoss.invulnTimer = 0;
    rightBoss.facing = 1;
    const nanPlayer = playerAt(Number.NaN, 309);
    let rightFire: BossAiOutput | null = null;
    for (let i = 0; i < 10 && rightFire === null; i += 1) {
      const out = updateBossAi(rightBoss, nanPlayer, DT);
      if (out.projectiles.length > 0) rightFire = out;
    }
    expect(rightFire).not.toBeNull();
    expect(rightBoss.facing).toBe(1);
    expect(rightFire!.projectiles).toHaveLength(3);
    [-0.3, 0, 0.3].forEach((offset, idx) => {
      expect(rightFire!.projectiles[idx]!.vx).toBeCloseTo(Math.cos(offset) * 92, 9);
      expect(rightFire!.projectiles[idx]!.vy).toBeCloseTo(Math.sin(offset) * 92, 9);
    });
  });
});

describe('charge', () => {
  it('tracks then locks facing, charges at 240 px/s, emits hitboxes only while charging, and wall-stuns', () => {
    const boss = createBoss(SPAWN);
    primeState(boss, 'windupCharge');
    boss.stateTimer = 0.65;
    boss.invulnTimer = 0;
    const player = playerAt(360, 309);

    // First 5 windup steps: player on the left, boss tracks facing -1.
    for (let i = 0; i < 5; i += 1) {
      const out = updateBossAi(boss, player, DT);
      expectEmpty(out);
      expect(boss.state).toBe('windupCharge');
      expect(boss.facing).toBe(-1);
      expect(boss.vx).toBe(0);
      expect(boss.x).toBe(648);
    }

    // Player crosses to the right during the tracking window (steps 6..27 of 39).
    player.x = 900;
    for (let i = 5; i < 27; i += 1) {
      const out = updateBossAi(boss, player, DT);
      expectEmpty(out);
      expect(boss.state).toBe('windupCharge');
      expect(boss.facing).toBe(1);
      expect(boss.vx).toBe(0);
      expect(boss.x).toBe(648);
    }

    // Player moves back behind the boss during the locked final 30% (steps 28..39).
    player.x = 200;
    for (let i = 27; i < 38; i += 1) {
      const out = updateBossAi(boss, player, DT);
      expectEmpty(out);
      expect(boss.state).toBe('windupCharge');
      expect(boss.facing).toBe(1);
      expect(boss.vx).toBe(0);
    }

    // 39th step: windup expires and the charge begins in the locked direction (+1).
    let out = updateBossAi(boss, player, DT);
    expect(boss.state).toBe('charge');
    expect(boss.facing).toBe(1);
    expect(boss.vx).toBe(240);
    expect(boss.vy).toBe(0);
    expect(boss.x).toBe(652);
    expect(boss.y).toBe(FLOOR_REST_Y);
    expect(boss.grounded).toBe(true);
    expect(boss.stateTimer).toBeCloseTo(2.0 - DT, 9);
    expect(boss.chargeRemaining).toBe(416);
    expect(out.impact).toBe('none');
    expect(out.projectiles).toEqual([]);
    expect(out.meleeHitbox).toEqual({
      x: 658,
      y: 294,
      halfW: 36,
      halfH: 26,
      damage: 1,
      knockbackX: 210,
    });

    // Continue to the right wall (maxX 944): 74 charge steps total at 4 px/frame.
    let chargeSteps = 1;
    let wallOut: BossAiOutput | null = null;
    while (wallOut === null && chargeSteps < 300) {
      const stepOut = updateBossAi(boss, player, DT);
      chargeSteps += 1;
      expect(stepOut.projectiles).toEqual([]);
      expect(stepOut.meleeHitbox).not.toBeNull();
      if (boss.state === 'charge') {
        expect(stepOut.impact).toBe('none');
        expect(boss.vx).toBe(240);
        expect(boss.facing).toBe(1); // never turns around mid-charge
        expect(boss.x).toBeCloseTo(648 + 4 * chargeSteps, 9);
        expect(stepOut.meleeHitbox).toEqual({
          x: boss.x + 6,
          y: 294,
          halfW: 36,
          halfH: 26,
          damage: 1,
          knockbackX: 210,
        });
      } else {
        wallOut = stepOut;
      }
    }
    expect(chargeSteps).toBe(74); // 296px to maxX at 4px per 1/60s step
    expect(wallOut).not.toBeNull();
    expect(boss.state).toBe('chargeStun');
    expect(boss.x).toBe(944);
    expect(boss.vx).toBe(0);
    expect(boss.chargeRemaining).toBe(0);
    expect(boss.facing).toBe(1);
    expect(boss.stateTimer).toBe(1.4);
    expect(boss.guardBrokenTimer).toBe(1.4);
    expect(wallOut!.impact).toBe('chargeWall');
    expect(wallOut!.projectiles).toEqual([]);
    expect(wallOut!.meleeHitbox).toEqual({
      x: 950,
      y: 294,
      halfW: 36,
      halfH: 26,
      damage: 1,
      knockbackX: 210,
    });

    // chargeStun: 1.4s, vx=0, no outputs, guardBrokenTimer >= remaining stun.
    let stunFrames = 0;
    while (boss.state === 'chargeStun' && stunFrames < 200) {
      const stunOut = updateBossAi(boss, player, DT);
      expectEmpty(stunOut);
      expect(boss.vx).toBe(0);
      expect(boss.x).toBe(944);
      expect(boss.y).toBe(FLOOR_REST_Y);
      stunFrames += 1;
      if (boss.state === 'chargeStun') {
        expect(boss.guardBrokenTimer).toBeGreaterThanOrEqual(boss.stateTimer - 1e-9);
        expect(boss.guardBrokenTimer).toBeCloseTo(boss.stateTimer, 9);
        expect(boss.stateTimer).toBeGreaterThan(0);
      } else {
        expect(boss.state).toBe('idle');
        expect(boss.stateTimer).toBe(0);
        expect(boss.guardBrokenTimer).toBe(0);
        expect(boss.actionCooldown).toBe(0.5);
      }
    }
    expect(stunFrames).toBe(84); // 1.4s
    expect(boss.state).toBe('idle');
    expect(boss.guardBrokenTimer).toBe(0);
    expect(boss.actionCooldown).toBe(0.5);

    // After the stun the boss resumes idle AI: faces the player (now on the left) and walks.
    expectEmpty(updateBossAi(boss, player, DT));
    expect(boss.state).toBe('idle');
    expect(boss.facing).toBe(-1);
    expect(boss.vx).toBe(-34);
    expect(boss.x).toBeLessThan(944);
  });

  it('stops after 420px without a wall, recovers for 0.45s and returns to idle with 0.9s cooldown', () => {
    const boss = createBoss(WIDE_SPAWN); // x=200, bounds [0, 2000]
    primeState(boss, 'windupCharge');
    boss.stateTimer = 0.65;
    boss.invulnTimer = 0;
    const player = playerAt(1500, 309);

    let windupFrames = 0;
    for (let i = 0; i < 60; i += 1) {
      const out = updateBossAi(boss, player, DT);
      windupFrames += 1;
      if (boss.state === 'charge') {
        expect(out.meleeHitbox).toEqual({
          x: 200 + 4 + 6,
          y: 294,
          halfW: 36,
          halfH: 26,
          damage: 1,
          knockbackX: 210,
        });
        break;
      }
      expect(boss.state).toBe('windupCharge');
      expectEmpty(out);
    }
    expect(windupFrames).toBe(39); // 0.65s

    let chargeSteps = 1;
    let stopOut: BossAiOutput | null = null;
    while (boss.state === 'charge' && chargeSteps < 300) {
      const out = updateBossAi(boss, player, DT);
      chargeSteps += 1;
      expect(out.meleeHitbox).not.toBeNull();
      expect(out.projectiles).toEqual([]);
      if (boss.state !== 'charge') stopOut = out;
    }
    expect(chargeSteps).toBe(105); // 420px / 240px/s = 1.75s
    expect(stopOut).not.toBeNull();
    expect(stopOut!.impact).toBe('none'); // ran out of distance, not a wall
    expect(stopOut!.meleeHitbox).not.toBeNull();
    expect(boss.state).toBe('recoverCharge');
    expect(boss.x).toBeCloseTo(200 + 420, 9);
    expect(boss.vx).toBe(0);
    expect(boss.y).toBe(FLOOR_REST_Y);
    expect(boss.chargeRemaining).toBe(0);
    expect(boss.stateTimer).toBe(0.45);
    expect(boss.guardBrokenTimer).toBe(0);

    let recoverFrames = 0;
    while (boss.state === 'recoverCharge' && recoverFrames < 100) {
      expectEmpty(updateBossAi(boss, player, DT));
      expect(boss.vx).toBe(0);
      recoverFrames += 1;
    }
    expect(boss.state).toBe('idle');
    expect(recoverFrames).toBe(27); // 0.45s
    expect(boss.actionCooldown).toBe(0.9);
  });

  it('phase 2 charges at 270 px/s with a 0.50s windup and 0.6s post-recovery cooldown', () => {
    const boss = createBoss(WIDE_SPAWN);
    boss.phase = 2;
    boss.hp = 10;
    primeState(boss, 'windupCharge');
    boss.stateTimer = 0.5;
    boss.invulnTimer = 0;
    const player = playerAt(1500, 309);

    let windupFrames = 0;
    let firstChargeOut: BossAiOutput | null = null;
    for (let i = 0; i < 60; i += 1) {
      const out = updateBossAi(boss, player, DT);
      windupFrames += 1;
      if (boss.state === 'charge') {
        firstChargeOut = out;
        break;
      }
      expect(boss.state).toBe('windupCharge');
      expectEmpty(out);
    }
    expect(windupFrames).toBe(30); // 0.50s
    expect(firstChargeOut).not.toBeNull();
    expect(boss.vx).toBe(270);
    expect(boss.y).toBe(FLOOR_REST_Y);
    expect(boss.x).toBe(204.5);
    expect(firstChargeOut!.meleeHitbox).toEqual({
      x: 204.5 + 6,
      y: 294,
      halfW: 36,
      halfH: 26,
      damage: 1,
      knockbackX: 210,
    });

    let chargeSteps = 1;
    while (boss.state === 'charge' && chargeSteps < 300) {
      const out = updateBossAi(boss, player, DT);
      chargeSteps += 1;
      expect(out.meleeHitbox).not.toBeNull();
      expect(out.impact).toBe('none');
      if (boss.state === 'charge') {
        expect(boss.vx).toBe(270);
        expect(boss.x).toBeCloseTo(200 + 4.5 * chargeSteps, 9);
      } else {
        expect(boss.vx).toBe(0);
      }
    }
    expect(chargeSteps).toBe(94); // 420 / 270 = 1.556s -> 94th step crosses the remaining distance
    expect(boss.state).toBe('recoverCharge');
    expect(boss.x).toBeCloseTo(200 + 4.5 * 94, 9);
    expect(boss.vx).toBe(0);
    expect(boss.y).toBe(FLOOR_REST_Y);
    expect(boss.stateTimer).toBe(0.45);

    let recoverFrames = 0;
    while (boss.state === 'recoverCharge' && recoverFrames < 100) {
      expectEmpty(updateBossAi(boss, player, DT));
      recoverFrames += 1;
    }
    expect(boss.state).toBe('idle');
    expect(recoverFrames).toBe(27); // 0.45s
    expect(boss.actionCooldown).toBe(0.6);
  });

  it('phase 2 wall impact stuns for 1.1s', () => {
    const boss = createBoss(SPAWN);
    boss.phase = 2;
    boss.hp = 10;
    primeState(boss, 'windupCharge');
    boss.stateTimer = 0.01; // already inside the locked final 30%
    boss.invulnTimer = 0;
    boss.facing = 1;
    const player = playerAt(360, 309);

    let out = updateBossAi(boss, player, DT);
    expect(boss.state).toBe('charge');
    expect(boss.facing).toBe(1);
    expect(boss.vx).toBe(270);
    expect(boss.x).toBe(652.5);

    let steps = 1;
    let wallOut: BossAiOutput | null = null;
    while (wallOut === null && steps < 300) {
      out = updateBossAi(boss, player, DT);
      steps += 1;
      if (boss.state === 'chargeStun') wallOut = out;
    }
    expect(wallOut).not.toBeNull();
    expect(steps).toBe(66); // 296px / 4.5px per frame = 65.8 -> 66th step hits maxX
    expect(wallOut!.impact).toBe('chargeWall');
    expect(wallOut!.meleeHitbox).not.toBeNull();
    expect(boss.x).toBe(944);
    expect(boss.vx).toBe(0);
    expect(boss.stateTimer).toBe(1.1);
    expect(boss.guardBrokenTimer).toBe(1.1);

    let stunFrames = 0;
    for (let i = 0; i < 100 && boss.state === 'chargeStun'; i += 1) {
      expectEmpty(updateBossAi(boss, player, DT));
      stunFrames += 1;
    }
    expect(stunFrames).toBe(66); // 1.1s
    expect(boss.state).toBe('idle');
    expect(boss.guardBrokenTimer).toBe(0);
    expect(boss.actionCooldown).toBe(0.5);
  });
});

describe('slam', () => {
  it('windup -> slamJump -> lands with two shockwaves -> recoverSlam -> idle', () => {
    const boss = createBoss(SPAWN);
    primeState(boss, 'windupSlam');
    boss.stateTimer = 0.45;
    boss.invulnTimer = 0;
    const player = playerAt();
    const startX = boss.x;

    // Windup: 27 updates (0.45s); the first 26 stay in windup, the 27th starts the jump.
    for (let i = 0; i < 26; i += 1) {
      const out = updateBossAi(boss, player, DT);
      expectEmpty(out);
      expect(boss.state).toBe('windupSlam');
      expect(boss.vx).toBe(0);
      expect(boss.vy).toBe(0);
      expect(boss.y).toBe(FLOOR_REST_Y);
      expect(boss.grounded).toBe(true);
    }

    // 27th update: windupSlam expires -> slamJump with vy=-300, gravity applied on the same step.
    let out = updateBossAi(boss, player, DT);
    expectEmpty(out);
    expect(boss.state).toBe('slamJump');
    expect(boss.grounded).toBe(false);
    expect(boss.vx).toBe(0);
    expect(boss.vy).toBeCloseTo(-300 + 900 * DT, 9);
    expect(boss.y).toBeCloseTo(FLOOR_REST_Y + (-300 + 900 * DT) * DT, 9);
    expect(boss.y).toBeCloseTo(289.25, 9);

    // Airborne steps: gravity +900 px/s^2, no outputs at all, x stays fixed.
    let minY = boss.y;
    let prevVy = boss.vy;
    let prevY = boss.y;
    let landFrame = -1;
    let landOut: BossAiOutput | null = null;
    for (let i = 0; i < 120; i += 1) {
      const prevX = boss.x;
      out = updateBossAi(boss, player, DT);
      if (out.projectiles.length > 0 || out.impact !== 'none') {
        landFrame = i;
        landOut = out;
        break;
      }
      expectEmpty(out);
      expect(boss.state).toBe('slamJump');
      expect(boss.grounded).toBe(false);
      expect(boss.vy - prevVy).toBeCloseTo(900 * DT, 9);
      expect(boss.y - prevY).toBeCloseTo(boss.vy * DT, 9);
      expect(boss.x).toBe(prevX);
      expect(boss.x).toBe(startX);
      expect(boss.y).toBeLessThan(FLOOR_REST_Y);
      minY = Math.min(minY, boss.y);
      prevVy = boss.vy;
      prevY = boss.y;
    }

    expect(landOut).not.toBeNull();
    expect(landFrame).toBe(37); // jump step 39 (after the first jump step and 37 more airborne outputs)
    expect(minY).toBeCloseTo(FLOOR_REST_Y - 47.5, 9); // apex height v0^2 / (2g) with the discrete integrator

    // Landing step: exactly two shockwaves, impact 'slamLand', recoverSlam starts.
    expect(landOut!.impact).toBe('slamLand');
    expect(landOut!.meleeHitbox).toBeNull();
    expect(boss.state).toBe('recoverSlam');
    expect(boss.x).toBe(startX);
    expect(boss.y).toBe(FLOOR_REST_Y);
    expect(boss.vy).toBe(0);
    expect(boss.vx).toBe(0);
    expect(boss.grounded).toBe(true);
    expect(boss.stateTimer).toBe(0.75);
    expect(landOut!.projectiles).toEqual([
      {
        kind: 'shockwave',
        x: startX - 38,
        y: 314,
        vx: -130,
        vy: 0,
        radius: 4,
        damage: 1,
        ttl: 2.4,
      },
      {
        kind: 'shockwave',
        x: startX + 38,
        y: 314,
        vx: 130,
        vy: 0,
        radius: 4,
        damage: 1,
        ttl: 2.4,
      },
    ]);

    // recoverSlam: 0.75s of silent recovery, then idle with 0.85s cooldown.
    let recoverFrames = 0;
    while (boss.state === 'recoverSlam' && recoverFrames < 100) {
      expectEmpty(updateBossAi(boss, player, DT));
      expect(boss.vx).toBe(0);
      expect(boss.vy).toBe(0);
      expect(boss.y).toBe(FLOOR_REST_Y);
      expect(boss.x).toBe(startX);
      recoverFrames += 1;
    }
    expect(boss.state).toBe('idle');
    expect(recoverFrames).toBe(45); // 0.75s
    expect(boss.actionCooldown).toBe(0.85);
    expect(boss.stateTimer).toBe(0);
  });

  it('phase 2 slam has a shorter windup/recovery and faster, shorter-lived shockwaves', () => {
    const boss = createBoss(SPAWN);
    boss.phase = 2;
    boss.hp = 10;
    primeState(boss, 'windupSlam');
    boss.stateTimer = 0.36;
    boss.invulnTimer = 0;
    const player = playerAt();

    let windupFrames = 0;
    let jumpStarted = false;
    for (let i = 0; i < 60; i += 1) {
      const out = updateBossAi(boss, player, DT);
      if (boss.state === 'slamJump') {
        jumpStarted = true;
        expectEmpty(out);
        break;
      }
      windupFrames += 1;
      expect(boss.state).toBe('windupSlam');
      expectEmpty(out);
    }
    expect(jumpStarted).toBe(true);
    expect(windupFrames).toBe(21); // transition on the 22nd frame: 0.3667s, within one frame of 0.36s
    expect(Math.abs((windupFrames + 1) * DT - 0.36)).toBeLessThanOrEqual(DT + 1e-9);

    const landingOutputs: BossAiOutput[] = [];
    for (let i = 0; i < 120 && landingOutputs.length === 0; i += 1) {
      const out = updateBossAi(boss, player, DT);
      if (out.projectiles.length > 0 || out.impact !== 'none') landingOutputs.push(out);
      else expectEmpty(out);
    }
    expect(landingOutputs).toHaveLength(1); // nothing mid-air; one landing step
    expect(landingOutputs[0]!.impact).toBe('slamLand');
    expect(boss.state).toBe('recoverSlam');
    expect(boss.x).toBe(648);
    expect(boss.y).toBe(FLOOR_REST_Y);
    expect(boss.grounded).toBe(true);
    expect(boss.stateTimer).toBe(0.55);
    expect(landingOutputs[0]!.projectiles).toEqual([
      {
        kind: 'shockwave',
        x: 648 - 38,
        y: 314,
        vx: -165,
        vy: 0,
        radius: 4,
        damage: 1,
        ttl: 2.2,
      },
      {
        kind: 'shockwave',
        x: 648 + 38,
        y: 314,
        vx: 165,
        vy: 0,
        radius: 4,
        damage: 1,
        ttl: 2.2,
      },
    ]);

    let recoverFrames = 0;
    while (boss.state === 'recoverSlam' && recoverFrames < 100) {
      expectEmpty(updateBossAi(boss, player, DT));
      recoverFrames += 1;
    }
    expect(boss.state).toBe('idle');
    expect(recoverFrames).toBe(33); // 0.55s
    expect(boss.actionCooldown).toBe(0.55);
  });
});

describe('guard break interactions', () => {
  it('guard break during windupVolley cancels the shot into staggered, then idle with 0.6s cooldown', () => {
    const boss = createBoss(SPAWN);
    primeState(boss, 'windupVolley');
    boss.stateTimer = 0.3;
    boss.invulnTimer = 0;
    boss.guardBrokenTimer = 1.2;
    const player = playerAt();

    let staggeredFrames = 0;
    let enteredIdle = false;
    for (let i = 0; i < 200; i += 1) {
      const out = updateBossAi(boss, player, DT);
      expectEmpty(out);
      if (boss.state === 'staggered') {
        staggeredFrames += 1;
        expect(boss.vx).toBe(0);
        expect(boss.x).toBe(648);
        expect(boss.y).toBe(FLOOR_REST_Y);
        expect(boss.guardBrokenTimer).toBeGreaterThan(0);
      } else {
        expect(boss.state).toBe('idle');
        enteredIdle = true;
        break;
      }
    }
    expect(enteredIdle).toBe(true);
    expect(staggeredFrames).toBe(71); // last frame of the 72-frame (1.2s) guard break expires into idle
    expect(boss.state).toBe('idle');
    expect(boss.guardBrokenTimer).toBe(0);
    expect(boss.actionCooldown).toBe(0.6);
    expect(boss.patternIndex).toBe(0);
    expect(boss.x).toBe(648);

    // Idle resumes (cooldown still ticking down): faces the player and walks.
    expectEmpty(updateBossAi(boss, player, DT));
    expect(boss.state).toBe('idle');
    expect(boss.facing).toBe(-1);
    expect(boss.vx).toBe(-34);
  });

  it('interrupts idle, windups and recoveries, but intro and phaseShift take priority', () => {
    const cases: Array<{ state: BossState; stateTimer: number; expectStaggered: boolean }> = [
      { state: 'idle', stateTimer: 0, expectStaggered: true },
      { state: 'windupVolley', stateTimer: 0.2, expectStaggered: true },
      { state: 'recoverVolley', stateTimer: 0.2, expectStaggered: true },
      { state: 'windupCharge', stateTimer: 0.2, expectStaggered: true },
      { state: 'recoverCharge', stateTimer: 0.2, expectStaggered: true },
      { state: 'windupSlam', stateTimer: 0.01, expectStaggered: true },
      { state: 'recoverSlam', stateTimer: 0.2, expectStaggered: true },
      { state: 'intro', stateTimer: 0.2, expectStaggered: false },
      { state: 'phaseShift', stateTimer: 0.2, expectStaggered: false },
    ];

    for (const c of cases) {
      const boss = createBoss(SPAWN);
      boss.phase = 2; // avoid phase-transition side effects
      boss.hp = 10;
      boss.state = c.state;
      boss.stateTimer = c.stateTimer;
      boss.actionCooldown = 0;
      boss.invulnTimer = 0;
      boss.guardBrokenTimer = 1.0;

      const out = updateBossAi(boss, playerAt(), DT);
      expectEmpty(out);
      if (c.expectStaggered) {
        expect(boss.state).toBe('staggered');
        expect(boss.vx).toBe(0);
        expect(boss.x).toBe(648);
        expect(boss.y).toBe(FLOOR_REST_Y);
        expect(boss.patternIndex).toBe(0); // idle never got to pick a pattern
        expect(boss.guardBrokenTimer).toBeGreaterThan(0);
      } else {
        expect(boss.state).toBe(c.state);
      }
    }
  });

  it('does not interrupt an in-progress charge; boss staggers afterward if still guard-broken', () => {
    const boss = createBoss(WIDE_SPAWN); // x=200, bounds [0, 2000]
    primeState(boss, 'windupCharge');
    boss.stateTimer = 0.01;
    boss.invulnTimer = 0;
    boss.facing = 1;
    const player = playerAt(1500, 309);

    // Windup expires into charge step 1.
    let out = updateBossAi(boss, player, DT);
    expect(boss.state).toBe('charge');
    expect(out.meleeHitbox).not.toBeNull();

    // 10 more charge steps before the guard break lands.
    for (let i = 0; i < 10; i += 1) {
      out = updateBossAi(boss, player, DT);
      expect(boss.state).toBe('charge');
      expect(out.meleeHitbox).not.toBeNull();
    }
    expect(boss.x).toBeCloseTo(244, 9); // 200 + 11 * 4

    boss.guardBrokenTimer = 1.8;
    let chargeFramesAfterBreak = 0;
    while (boss.state === 'charge' && chargeFramesAfterBreak < 400) {
      const beforeX = boss.x;
      out = updateBossAi(boss, player, DT);
      chargeFramesAfterBreak += 1;
      expect(out.meleeHitbox).not.toBeNull(); // the charge (even its final step) still emits
      expect(out.impact).toBe('none');
      expect(out.projectiles).toEqual([]);
      expect(boss.facing).toBe(1);
      if (boss.state === 'charge') {
        expect(boss.vx).toBe(240);
        expect(boss.x - beforeX).toBeCloseTo(4, 9);
      }
    }
    expect(chargeFramesAfterBreak).toBe(94); // 105 total charge steps - 11 already done
    expect(boss.state).toBe('staggered'); // guard was still broken when the charge ran out
    expect(boss.x).toBeCloseTo(620, 9);
    expect(boss.vx).toBe(0);
    expect(boss.guardBrokenTimer).toBeGreaterThan(0);

    let staggerFrames = 0;
    while (boss.state === 'staggered' && staggerFrames < 200) {
      out = updateBossAi(boss, player, DT);
      expectEmpty(out);
      expect(boss.vx).toBe(0);
      expect(boss.x).toBeCloseTo(620, 9);
      staggerFrames += 1;
    }
    expect(staggerFrames).toBeGreaterThanOrEqual(13); // 1.8 - 94/60 = 0.233s remaining
    expect(staggerFrames).toBeLessThanOrEqual(15);
    expect(boss.state).toBe('idle');
    expect(boss.guardBrokenTimer).toBe(0);
    expect(boss.actionCooldown).toBe(0.6);
  });

  it('does not interrupt slamJump; after landing it interrupts recoverSlam into staggered', () => {
    const boss = createBoss(SPAWN);
    primeState(boss, 'slamJump');
    boss.y = 274;
    boss.vy = -100;
    boss.grounded = false;
    boss.invulnTimer = 0;
    boss.guardBrokenTimer = 1.0;
    const player = playerAt();

    let landed = false;
    let sawStagger = false;
    for (let i = 0; i < 120; i += 1) {
      const out = updateBossAi(boss, player, DT);
      if (!landed) {
        if (out.impact === 'slamLand') {
          landed = true;
          expect(boss.state).toBe('recoverSlam');
          expect(out.projectiles).toHaveLength(2);
          expect(boss.y).toBe(FLOOR_REST_Y);
          expect(boss.grounded).toBe(true);
        } else {
          expect(boss.state).toBe('slamJump');
          expectEmpty(out);
        }
      } else if (boss.state === 'staggered') {
        sawStagger = true;
        expectEmpty(out);
        expect(boss.vx).toBe(0);
        expect(boss.x).toBe(648);
        break;
      } else {
        expect(boss.state).toBe('recoverSlam');
        expectEmpty(out);
      }
    }
    expect(landed).toBe(true);
    expect(sawStagger).toBe(true);
    expect(boss.guardBrokenTimer).toBeGreaterThan(0);
  });
});

describe('phase 2 transition', () => {
  it('triggers phaseShift once at hp <= 50%, grants invulnerability and resumes afterward', () => {
    const boss = createBoss(SPAWN);
    const player = playerAt();
    finishIntro(boss, player);
    boss.actionCooldown = 0;

    // Above half: no shift, normal windupVolley starts.
    boss.hp = 13;
    let out = updateBossAi(boss, player, DT);
    expect(boss.phase).toBe(1);
    expect(boss.state).toBe('windupVolley');
    expect(out.projectiles).toEqual([]);

    // Drop to exactly half while winding up: the shift interrupts on the next step.
    boss.hp = 12;
    out = updateBossAi(boss, player, DT);
    expectEmpty(out);
    expect(boss.phase).toBe(2);
    expect(boss.state).toBe('phaseShift');
    expect(boss.stateTimer).toBe(0.7);
    expect(boss.invulnTimer).toBeGreaterThanOrEqual(0.7);
    expect(boss.vx).toBe(0);
    expect(boss.vy).toBe(0);
    expect(boss.grounded).toBe(true);
    expect(boss.y).toBe(FLOOR_REST_Y);
    expect(boss.x).toBe(648);
    expect(boss.patternIndex).toBe(1); // the interrupted volley is not re-queued

    // phaseShift lasts 0.7s (42 frames): silent, no movement, invulnerable while active.
    for (let i = 0; i < 41; i += 1) {
      out = updateBossAi(boss, player, DT);
      expectEmpty(out);
      expect(boss.state).toBe('phaseShift');
      expect(boss.vx).toBe(0);
      expect(boss.x).toBe(648);
      expect(boss.invulnTimer).toBeGreaterThan(0);
      expect(boss.invulnTimer).toBeCloseTo(boss.stateTimer, 9);
    }
    out = updateBossAi(boss, player, DT);
    expectEmpty(out);
    expect(boss.state).toBe('idle');
    expect(boss.stateTimer).toBe(0);
    expect(boss.actionCooldown).toBe(0.6);
    expect(boss.invulnTimer).toBe(0);

    // Phase 2 resumes: walks toward the player at 46 px/s, then picks up at patternIndex 1 (charge).
    for (let i = 0; i < 36; i += 1) expectEmpty(updateBossAi(boss, player, DT));
    expect(boss.phase).toBe(2);
    expect(boss.state).toBe('windupCharge');
    expect(boss.stateTimer).toBe(0.5); // phase 2 charge windup
    expect(boss.facing).toBe(-1);
    expect(boss.x).toBeCloseTo(648 - 46 * 35 * DT, 6);

    // Lowering HP further in phase 2 must not trigger another phaseShift.
    boss.hp = 3;
    for (let i = 0; i < 20; i += 1) {
      out = updateBossAi(boss, player, DT);
      expect(boss.state).not.toBe('phaseShift');
      expect(out.projectiles).toEqual([]);
      expect(out.meleeHitbox).toBeNull();
    }
    expect(boss.phase).toBe(2);
    expect(boss.state).toBe('windupCharge');
  });

  it('triggers only for 0 < hp <= maxHp / 2 and is re-armed by resetBoss', () => {
    // Just above half: no trigger.
    let boss = createBoss(SPAWN);
    primeState(boss, 'idle');
    boss.actionCooldown = 5;
    boss.invulnTimer = 0;
    boss.hp = 12.0001;
    updateBossAi(boss, playerAt(), DT);
    expect(boss.phase).toBe(1);
    expect(boss.state).toBe('idle');

    // hp = 0 is not a phase trigger here (Simulation marks the boss dead instead).
    boss = createBoss(SPAWN);
    primeState(boss, 'idle');
    boss.actionCooldown = 5;
    boss.invulnTimer = 0;
    boss.hp = 0;
    updateBossAi(boss, playerAt(), DT);
    expect(boss.phase).toBe(1);
    expect(boss.state).toBe('idle');

    // hp = half triggers once; subsequent damage never re-enters phaseShift.
    boss = createBoss(SPAWN);
    primeState(boss, 'idle');
    boss.actionCooldown = 5;
    boss.invulnTimer = 0;
    boss.hp = 12;
    const trigger = updateBossAi(boss, playerAt(), DT);
    expectEmpty(trigger);
    expect(boss.phase).toBe(2);
    expect(boss.state).toBe('phaseShift');
    // Let the single phaseShift finish (42 frames).
    for (let i = 0; i < 42; i += 1) updateBossAi(boss, playerAt(), DT);
    expect(boss.phase).toBe(2);
    expect(boss.state).toBe('idle');
    // Further damage in phase 2 never re-enters phaseShift.
    for (let i = 0; i < 100; i += 1) {
      boss.hp = 1;
      const out = updateBossAi(boss, playerAt(), DT);
      expect(boss.state).not.toBe('phaseShift');
      expectEmpty(out);
    }
    expect(boss.phase).toBe(2);
    expect(boss.hp).toBe(1);
    // The AI never touches hp or alive.
    expect(boss.alive).toBe(true);

    resetBoss(boss, SPAWN);
    expect(boss.phase).toBe(1);
    expect(boss.hp).toBe(24);

    // After reset the trigger works again.
    primeState(boss, 'idle');
    boss.actionCooldown = 5;
    boss.invulnTimer = 0;
    boss.hp = 12;
    updateBossAi(boss, playerAt(), DT);
    expect(boss.phase).toBe(2);
    expect(boss.state).toBe('phaseShift');
  });

  it('clears in-progress attacks and snaps to the arena floor when interrupting charge or slamJump', () => {
    const charging = createBoss(SPAWN);
    primeState(charging, 'charge', 1.5);
    charging.chargeRemaining = 300;
    charging.vx = 240;
    charging.facing = 1;
    charging.invulnTimer = 0;
    charging.hp = 11;
    let out = updateBossAi(charging, playerAt(), DT);
    expectEmpty(out);
    expect(charging.phase).toBe(2);
    expect(charging.state).toBe('phaseShift');
    expect(charging.vx).toBe(0);
    expect(charging.invulnTimer).toBeGreaterThanOrEqual(0.7);
    expect(charging.x).toBe(648); // no charge movement on the transition step
    expect(charging.y).toBe(FLOOR_REST_Y);
    expect(charging.grounded).toBe(true);

    const airborne = createBoss(SPAWN);
    primeState(airborne, 'slamJump');
    airborne.y = 250;
    airborne.vy = -120;
    airborne.grounded = false;
    airborne.invulnTimer = 0;
    airborne.hp = 11;
    out = updateBossAi(airborne, playerAt(), DT);
    expectEmpty(out);
    expect(airborne.phase).toBe(2);
    expect(airborne.state).toBe('phaseShift');
    expect(airborne.y).toBe(FLOOR_REST_Y); // grounded phaseShift on the arena floor
    expect(airborne.vy).toBe(0);
    expect(airborne.grounded).toBe(true);
    expect(airborne.vx).toBe(0);

    // Phase shift interrupting a slam windup never spawns shockwaves.
    const winding = createBoss(SPAWN);
    primeState(winding, 'windupSlam', 0.01);
    winding.invulnTimer = 0;
    winding.hp = 11;
    out = updateBossAi(winding, playerAt(), DT);
    expectEmpty(out);
    expect(winding.phase).toBe(2);
    expect(winding.state).toBe('phaseShift');
    expect(winding.grounded).toBe(true);
  });
});

describe('determinism', () => {
  it('two identical runs produce identical output and state sequences', () => {
    const run = (): string[] => {
      const boss = createBoss(SPAWN);
      const frames: string[] = [];
      for (let i = 0; i < 1500; i += 1) {
        const player: EnemyPlayerView = {
          x: 360 + Math.sin(i * 0.05) * 90,
          y: 309 - (i % 180 >= 120 ? 40 : 0),
          alive: i % 500 < 480,
        };
        if (i === 700) boss.hp = 10; // cross the phase 2 threshold mid-fight
        if (i === 1100) {
          boss.alive = false;
          boss.state = 'dead';
          boss.stateTimer = 1.1;
        }
        const out = updateBossAi(boss, player, DT);
        frames.push(JSON.stringify({ out, boss }));
      }
      return frames;
    };

    const first = run();
    const second = run();
    expect(first).toHaveLength(1500);
    expect(first).toEqual(second);

    // Sanity: the scripted run exercised phase 2, all attacks and the dead state.
    const joined = first.join('\n');
    expect(joined).toContain('"phase":2');
    expect(joined).toContain('"kind":"spore"');
    expect(joined).toContain('"kind":"shockwave"');
    expect(joined).toContain('"impact":"chargeWall"');
    expect(joined).toContain('"impact":"slamLand"');
    expect(joined).toContain('"state":"dead"');
  });
});
