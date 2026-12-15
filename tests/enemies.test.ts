import { describe, expect, it } from 'vitest';
import { TileGrid, TileKind } from '../src/gameplay/collision/TileGrid';
import {
  createEnemyEntities,
  ENEMY_CONFIGS,
  ENEMY_GRAPPLE_CONE,
  ENEMY_GRAPPLE_RANGE,
  getEnemyGrapplePoint,
  resetEnemy,
  updateEnemyAi,
  type EnemyAiOutput,
  type EnemyEntity,
  type EnemyPlayerView,
  type EnemyState,
} from '../src/gameplay/combat/enemies';
import type { EnemySpawn, EnemyType } from '../src/gameplay/level/types';

const TS = 16;
const DT = 1 / 60;

function makeGrid(rows: readonly string[]): TileGrid {
  const cols = rows[0]?.length ?? 0;
  const tiles: number[] = [];
  for (const row of rows) {
    expect(row.length).toBe(cols);
    for (const ch of row) {
      if (ch === '#') tiles.push(TileKind.Solid);
      else if (ch === '.') tiles.push(TileKind.Empty);
      else throw new Error(`Unknown test tile: ${ch}`);
    }
  }
  return new TileGrid(cols, rows.length, tiles, TS);
}

/** 32x16 arena; rows >= groundRow are solid. Ground top y=192 for groundRow=12. */
function openRows(cols = 32, rows = 16, groundRow = 12): string[] {
  const out: string[] = [];
  for (let y = 0; y < rows; y += 1) out.push(y >= groundRow ? '#'.repeat(cols) : '.'.repeat(cols));
  return out;
}

function setTile(rows: string[], tx: number, ty: number, ch = '#'): void {
  const row = rows[ty];
  if (row === undefined) throw new Error(`Row out of range: ${ty}`);
  rows[ty] = row.slice(0, tx) + ch + row.slice(tx + 1);
}

function flatGrid(): TileGrid {
  return makeGrid(openRows(32, 16, 12));
}

function spawnEnemy(
  type: EnemyType,
  spawn: Partial<EnemySpawn> & { x: number; y: number },
): EnemyEntity {
  return createEnemyEntities([{ type, ...spawn }])[0]!;
}

function playerAt(x: number, y: number, alive = true): EnemyPlayerView {
  return { x, y, alive };
}

function runFrames(
  enemy: EnemyEntity,
  player: EnemyPlayerView,
  grid: TileGrid,
  frames: number,
  dt = DT,
): EnemyAiOutput[] {
  const outputs: EnemyAiOutput[] = [];
  for (let i = 0; i < frames; i += 1) outputs.push(updateEnemyAi(enemy, player, grid, dt));
  return outputs;
}

function expectEmpty(outputs: readonly EnemyAiOutput[]): void {
  for (const output of outputs) {
    expect(output.meleeHitbox).toBeNull();
    expect(output.projectiles).toEqual([]);
  }
}

describe('enemy entity creation and reset', () => {
  it('exposes the documented configs and grapple constants', () => {
    expect(ENEMY_CONFIGS.crawler).toEqual({
      type: 'crawler',
      halfW: 7,
      halfH: 7,
      maxHp: 3,
      grapple: 'light',
      guarded: false,
      contactDamage: 0,
      moveSpeed: 48,
      aggroRange: 112,
    });
    expect(ENEMY_CONFIGS.turret).toEqual({
      type: 'turret',
      halfW: 8,
      halfH: 10,
      maxHp: 4,
      grapple: 'none',
      guarded: true,
      contactDamage: 0,
      moveSpeed: 0,
      aggroRange: 210,
    });
    expect(ENEMY_CONFIGS.moth).toEqual({
      type: 'moth',
      halfW: 7,
      halfH: 6,
      maxHp: 2,
      grapple: 'light',
      guarded: false,
      contactDamage: 1,
      moveSpeed: 50,
      aggroRange: 125,
    });
    expect(ENEMY_GRAPPLE_RANGE).toBe(180);
    expect(ENEMY_GRAPPLE_CONE).toBe(0.36);
  });

  it('returns an empty array for undefined or empty spawns', () => {
    expect(createEnemyEntities(undefined)).toEqual([]);
    expect(createEnemyEntities([])).toEqual([]);
  });

  it('builds entities with sequential ids, config fields and spawn defaults', () => {
    const spawns: EnemySpawn[] = [
      { type: 'crawler', x: 184, y: 377, patrolMinX: 152, patrolMaxX: 216 },
      { type: 'turret', x: 280, y: 310 },
      { type: 'moth', x: 680, y: 264, homeX: 680, homeY: 264 },
      { type: 'moth', x: 500, y: 200, homeX: 540 },
      { type: 'crawler', x: 440, y: 377 },
    ];
    const enemies = createEnemyEntities(spawns);
    expect(enemies).toHaveLength(5);
    expect(enemies.map((e) => e.id)).toEqual([1, 2, 3, 4, 5]);
    expect(enemies.map((e) => e.type)).toEqual(['crawler', 'turret', 'moth', 'moth', 'crawler']);

    for (const enemy of enemies) {
      const config = ENEMY_CONFIGS[enemy.type];
      expect(enemy.halfW).toBe(config.halfW);
      expect(enemy.halfH).toBe(config.halfH);
      expect(enemy.maxHp).toBe(config.maxHp);
      expect(enemy.hp).toBe(config.maxHp);
      expect(enemy.grapple).toBe(config.grapple);
      expect(enemy.guarded).toBe(config.guarded);
      expect(enemy.alive).toBe(true);
      expect(enemy.state).toBe('idle');
      expect(enemy.stateTimer).toBe(0);
      expect(enemy.attackCooldown).toBe(0);
      expect(enemy.fireTimer).toBe(0.7);
      expect(enemy.hurtFlash).toBe(0);
      expect(enemy.grounded).toBe(false);
      expect(enemy.guardBrokenTimer).toBe(0);
      expect(enemy.age).toBe(0);
      expect(enemy.vx).toBe(0);
      expect(enemy.vy).toBe(0);
      expect(enemy.facing).toBe(1);
    }

    const [crawler, turret, moth] = enemies;
    expect(crawler).toMatchObject({
      x: 184,
      y: 377,
      homeX: 184,
      homeY: 377,
      patrolMinX: 152,
      patrolMaxX: 216,
      halfW: 7,
      halfH: 7,
      maxHp: 3,
      grapple: 'light',
      guarded: false,
    });
    expect(turret).toMatchObject({
      x: 280,
      y: 310,
      homeX: 280,
      homeY: 310,
      patrolMinX: 256,
      patrolMaxX: 304,
      halfW: 8,
      halfH: 10,
      maxHp: 4,
      grapple: 'none',
      guarded: true,
    });
    expect(moth).toMatchObject({
      x: 680,
      y: 264,
      homeX: 680,
      homeY: 264,
      patrolMinX: 656,
      patrolMaxX: 704,
      halfW: 7,
      halfH: 6,
      maxHp: 2,
      grapple: 'light',
      guarded: false,
    });

    // Partial home override falls back per coordinate; default patrol is x +/- 24.
    const partialMoth = enemies[3]!;
    expect(partialMoth.homeX).toBe(540);
    expect(partialMoth.homeY).toBe(200);
    const secondCrawler = enemies[4]!;
    expect(secondCrawler.patrolMinX).toBe(416);
    expect(secondCrawler.patrolMaxX).toBe(464);
    expect(secondCrawler.homeX).toBe(440);
    expect(secondCrawler.homeY).toBe(377);
  });

  it('reports grapple points slightly above the enemy center', () => {
    const crawler = spawnEnemy('crawler', { x: 50, y: 100 });
    const turret = spawnEnemy('turret', { x: 50, y: 100 });
    const moth = spawnEnemy('moth', { x: 50, y: 100 });
    expect(getEnemyGrapplePoint(crawler)).toEqual({ x: 50, y: 96.5 });
    expect(getEnemyGrapplePoint(turret)).toEqual({ x: 50, y: 95 });
    expect(getEnemyGrapplePoint(moth)).toEqual({ x: 50, y: 97 });
  });

  it('resetEnemy restores initial state while keeping identity and config fields', () => {
    const enemies = createEnemyEntities([
      { type: 'crawler', x: 184, y: 377, patrolMinX: 152, patrolMaxX: 216 },
      { type: 'turret', x: 280, y: 310 },
      { type: 'moth', x: 680, y: 264, homeX: 660, homeY: 250 },
    ]);
    const original = enemies.map((e) => ({ ...e }));

    for (const [index, enemy] of enemies.entries()) {
      enemy.x += 33;
      enemy.y -= 17;
      enemy.vx = 55;
      enemy.vy = -22;
      enemy.facing = -1;
      enemy.hp = 1;
      enemy.alive = false;
      enemy.state = 'staggered';
      enemy.stateTimer = 1.25;
      enemy.attackCooldown = 0.6;
      enemy.fireTimer = 0;
      enemy.hurtFlash = 0.3;
      enemy.grounded = true;
      enemy.guardBrokenTimer = 1.5;
      enemy.age = 7.5;

      resetEnemy(enemy);

      const before = original[index]!;
      expect(enemy).toEqual({
        ...before,
        x: before.homeX,
        y: before.homeY,
        vx: 0,
        vy: 0,
        facing: 1,
        hp: before.maxHp,
        alive: true,
        state: 'idle',
        stateTimer: 0,
        attackCooldown: 0,
        fireTimer: 0.7,
        hurtFlash: 0,
        grounded: false,
        guardBrokenTimer: 0,
        age: 0,
      });
    }
  });
});

describe('crawler AI', () => {
  it('patrols back and forth between patrolMinX and patrolMaxX at 22 px/s', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('crawler', {
      x: 110,
      y: 185,
      patrolMinX: 80,
      patrolMaxX: 140,
    });
    const player = playerAt(480, 181);

    let minX = enemy.x;
    let maxX = enemy.x;
    let flips = 0;
    let previousFacing = enemy.facing;
    let allPatrol = true;
    let allGrounded = true;
    let maxSpeed = 0;
    for (let i = 0; i < 720; i += 1) {
      updateEnemyAi(enemy, player, grid, DT);
      minX = Math.min(minX, enemy.x);
      maxX = Math.max(maxX, enemy.x);
      maxSpeed = Math.max(maxSpeed, Math.abs(enemy.vx));
      if (enemy.facing !== previousFacing) {
        flips += 1;
        previousFacing = enemy.facing;
      }
      if (enemy.state !== 'patrol') allPatrol = false;
      if (!enemy.grounded) allGrounded = false;
    }

    expect(allPatrol).toBe(true);
    expect(allGrounded).toBe(true);
    expect(flips).toBeGreaterThanOrEqual(4);
    expect(maxSpeed).toBeCloseTo(22, 5);
    expect(minX).toBeGreaterThanOrEqual(80 - 1e-6);
    expect(maxX).toBeLessThanOrEqual(140 + 1e-6);
    expect(minX).toBeLessThanOrEqual(81);
    expect(maxX).toBeGreaterThanOrEqual(139);
    expect(enemy.y).toBeCloseTo(185, 2);
  });

  it('flips at the exact patrol bound before stepping past it', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('crawler', {
      x: 139.9,
      y: 185,
      patrolMinX: 80,
      patrolMaxX: 140,
    });
    updateEnemyAi(enemy, playerAt(480, 181), grid, DT);
    expect(enemy.facing).toBe(-1);
    expect(enemy.vx).toBeCloseTo(-22, 6);
    expect(enemy.x).toBeLessThan(139.9);

    const left = spawnEnemy('crawler', {
      x: 80.1,
      y: 185,
      patrolMinX: 80,
      patrolMaxX: 140,
    });
    left.facing = -1;
    updateEnemyAi(left, playerAt(480, 181), grid, DT);
    expect(left.facing).toBe(1);
    expect(left.vx).toBeCloseTo(22, 6);
    expect(left.x).toBeGreaterThan(80.1);
  });

  it('stays grounded on a platform and turns around at ledges', () => {
    const rows = Array.from({ length: 16 }, () => '.'.repeat(20));
    // Platform occupies columns 5..10 (x 80..176) on row 12; no floor below.
    rows[12] = '.....######.........';
    const grid = makeGrid(rows);
    const enemy = spawnEnemy('crawler', {
      x: 110,
      y: 185,
      patrolMinX: 0,
      patrolMaxX: 400,
    });
    const player = playerAt(310, 181);

    let minX = enemy.x;
    let maxX = enemy.x;
    let flips = 0;
    let previousFacing = enemy.facing;
    let allGrounded = true;
    let maxAbsYError = 0;
    for (let i = 0; i < 900; i += 1) {
      const output = updateEnemyAi(enemy, player, grid, DT);
      expect(output.meleeHitbox).toBeNull();
      minX = Math.min(minX, enemy.x);
      maxX = Math.max(maxX, enemy.x);
      if (enemy.facing !== previousFacing) {
        flips += 1;
        previousFacing = enemy.facing;
      }
      if (!enemy.grounded) allGrounded = false;
      maxAbsYError = Math.max(maxAbsYError, Math.abs(enemy.y - 185));
    }

    expect(allGrounded).toBe(true);
    expect(flips).toBeGreaterThanOrEqual(4);
    expect(maxAbsYError).toBeLessThan(0.01);
    expect(minX).toBeGreaterThanOrEqual(80);
    expect(maxX).toBeLessThanOrEqual(176);
    expect(minX).toBeLessThanOrEqual(92);
    expect(maxX).toBeGreaterThanOrEqual(163);
    expect(enemy.state).toBe('patrol');
  });

  it('turns around at walls while patrolling and stops at walls while chasing', () => {
    const rows = openRows();
    // Wall standing on the ground at column 12 (x 192..208), rows 9..11.
    setTile(rows, 12, 9);
    setTile(rows, 12, 10);
    setTile(rows, 12, 11);
    const grid = makeGrid(rows);

    const patroller = spawnEnemy('crawler', { x: 170, y: 185 });
    let maxX = patroller.x;
    let flipped = false;
    const startFacing = patroller.facing;
    for (let i = 0; i < 300; i += 1) {
      updateEnemyAi(patroller, playerAt(480, 181), grid, DT);
      maxX = Math.max(maxX, patroller.x);
      if (patroller.facing !== startFacing) flipped = true;
    }
    expect(flipped).toBe(true);
    expect(maxX).toBeLessThan(185);
    expect(patroller.state).toBe('patrol');
    expect(patroller.grounded).toBe(true);

    // Player is on the far side of the wall, inside the aggro box: chase runs
    // into the wall and holds position without passing through it.
    const chaser = spawnEnemy('crawler', { x: 170, y: 185 });
    const player = playerAt(222, 181);
    let chaserMaxX = chaser.x;
    for (let i = 0; i < 120; i += 1) {
      const output = updateEnemyAi(chaser, player, grid, DT);
      expect(output.meleeHitbox).toBeNull();
      chaserMaxX = Math.max(chaserMaxX, chaser.x);
    }
    expect(chaser.state).toBe('chase');
    expect(chaser.facing).toBe(1);
    expect(chaser.vx).toBe(0);
    expect(chaserMaxX).toBeLessThan(185);
    expect(chaserMaxX).toBeGreaterThan(180);
    expect(chaser.grounded).toBe(true);
  });

  it('chases the player inside the aggro box and ignores players outside it', () => {
    const grid = flatGrid();

    const chaser = spawnEnemy('crawler', { x: 100, y: 185 });
    const output = runFrames(chaser, playerAt(190, 181), grid, 30);
    expectEmpty(output);
    expect(chaser.state).toBe('chase');
    expect(chaser.facing).toBe(1);
    expect(chaser.vx).toBeCloseTo(48, 5);
    expect(chaser.grounded).toBe(true);
    expect(chaser.x).toBeGreaterThan(118);
    expect(chaser.x).toBeLessThan(130);
    expect(chaser.y).toBeCloseTo(185, 2);

    // Dead player never aggros.
    const deadPlayer = spawnEnemy('crawler', { x: 100, y: 185 });
    runFrames(deadPlayer, playerAt(120, 181, false), grid, 30);
    expect(deadPlayer.state).toBe('patrol');

    // |dy| = 35 is outside the vertical aggro window.
    const verticalOut = spawnEnemy('crawler', { x: 100, y: 185 });
    runFrames(verticalOut, playerAt(120, 185 - 35), grid, 5);
    expect(verticalOut.state).toBe('patrol');

    // |dx| = 113 is outside the horizontal aggro window; 112 is inside.
    // Patrol flips away from the player so the gap only grows during the check.
    const horizontalOut = spawnEnemy('crawler', {
      x: 100,
      y: 185,
      patrolMinX: 0,
      patrolMaxX: 100,
    });
    runFrames(horizontalOut, playerAt(100 + 113, 181), grid, 5);
    expect(horizontalOut.state).toBe('patrol');
    const horizontalIn = spawnEnemy('crawler', { x: 100, y: 185 });
    for (let i = 0; i < 5; i += 1) updateEnemyAi(horizontalIn, playerAt(100 + 112, 181), grid, DT);
    expect(horizontalIn.state).toBe('chase');

    // |dy| = 34 is inside aggro but outside melee range (|dy| <= 26), so it chases.
    const tall = spawnEnemy('crawler', { x: 100, y: 185 });
    for (let i = 0; i < 5; i += 1) updateEnemyAi(tall, playerAt(120, 185 - 34), grid, DT);
    expect(tall.state).toBe('chase');
  });

  it('runs windup -> lunge -> recover -> idle with hitbox only during lunge and cooldown gating', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('crawler', { x: 100, y: 185 });
    const player = playerAt(125, 181);

    const outputs: EnemyAiOutput[] = [];
    const statesBefore: EnemyState[] = [];
    const statesAfter: EnemyState[] = [];
    const cooldowns: number[] = [];
    const facingsAfter: number[] = [];
    const beforeX: number[] = [];
    const beforeY: number[] = [];
    for (let i = 0; i < 60; i += 1) {
      beforeX.push(enemy.x);
      beforeY.push(enemy.y);
      statesBefore.push(enemy.state);
      outputs.push(updateEnemyAi(enemy, player, grid, DT));
      statesAfter.push(enemy.state);
      cooldowns.push(enemy.attackCooldown);
      facingsAfter.push(enemy.facing);
    }

    // Frame 0 enters windup with facing locked toward the player.
    expect(statesBefore[0]).toBe('idle');
    expect(statesAfter[0]).toBe('windup');
    expect(enemy.hurtFlash).toBe(0);

    const firstHit = outputs.findIndex((o) => o.meleeHitbox !== null);
    expect(firstHit).toBeGreaterThan(0);
    expect(Math.abs(firstHit * DT - 0.32)).toBeLessThanOrEqual(DT + 1e-9);

    // Windup frames: no hitbox, velocity damped to zero, facing locked at 1.
    for (let i = 1; i < firstHit; i += 1) {
      expect(statesBefore[i]).toBe('windup');
      expect(statesAfter[i]).toBe('windup');
      expect(outputs[i]!.meleeHitbox).toBeNull();
      expect(outputs[i]!.projectiles).toEqual([]);
    }

    // Lunge: hitbox every frame, moving at 150 px/s, cooldown armed at start.
    const firstRecover = statesAfter.indexOf('recover', firstHit);
    expect(firstRecover).toBeGreaterThanOrEqual(firstHit);
    const lungeFrames = firstRecover - firstHit + 1;
    expect(Math.abs(lungeFrames * DT - 0.24)).toBeLessThanOrEqual(DT + 1e-9);
    for (let i = firstHit; i <= firstRecover; i += 1) {
      // The first hit frame is the call where windup expires into lunge.
      expect(statesBefore[i]).toBe(i === firstHit ? 'windup' : 'lunge');
      expect(facingsAfter[i]).toBe(1);
      expect(beforeX[i]).toBeGreaterThanOrEqual(100);
      const hitbox = outputs[i]!.meleeHitbox;
      expect(hitbox).not.toBeNull();
      expect(hitbox).toEqual({
        x: beforeX[i]! + 2,
        y: beforeY[i]!,
        halfW: 10,
        halfH: 9,
        damage: 1,
        knockbackX: 170,
      });
      expect(outputs[i]!.projectiles).toEqual([]);
    }
    // Facing stays locked at +1 even once the crawler has moved past the player.
    const lastHit = firstRecover;
    expect(beforeX[lastHit]!).toBeGreaterThan(125);
    // Still lunging on the first hit frame.
    expect(statesAfter[firstHit]).toBe('lunge');
    const lungeDistance = beforeX[lastHit]! - beforeX[firstHit]!;
    expect(lungeDistance).toBeGreaterThan(30);
    expect(lungeDistance).toBeLessThan(45);

    // Recover: no hitbox, friction slows to zero, then idle with timer cleared.
    const firstIdleAfterRecover = statesAfter.indexOf('idle', firstRecover);
    expect(firstIdleAfterRecover).toBeGreaterThan(firstRecover);
    const recoverFrames = firstIdleAfterRecover - firstRecover;
    expect(Math.abs(recoverFrames * DT - 0.28)).toBeLessThanOrEqual(DT + 1e-9);
    for (let i = firstRecover + 1; i <= firstIdleAfterRecover; i += 1) {
      expect(statesBefore[i]).toBe('recover');
      expect(outputs[i]!.meleeHitbox).toBeNull();
    }
    expect(statesAfter[firstRecover]).toBe('recover');
    expect(statesAfter[firstIdleAfterRecover]).toBe('idle');

    // Cooldown prevents an immediate second windup: the next step starts chasing
    // even though the player is within melee distance.
    const nextIndex = firstIdleAfterRecover + 1;
    expect(nextIndex).toBeLessThan(statesAfter.length);
    expect(statesBefore[nextIndex]).toBe('idle');
    expect(statesAfter[nextIndex]).toBe('chase');
    expect(facingsAfter[nextIndex]).toBe(-1); // now faces the player on the left
    expect(cooldowns[nextIndex]).toBeGreaterThan(0.25);

    // The next attack can only begin after the 0.9s cooldown plus a new windup.
    const longOutputs: EnemyAiOutput[] = [];
    const longEnemy = spawnEnemy('crawler', { x: 100, y: 185 });
    for (let i = 0; i < 200; i += 1) longOutputs.push(updateEnemyAi(longEnemy, player, grid, DT));
    const hitFrames = longOutputs
      .map((o, i) => (o.meleeHitbox !== null ? i : -1))
      .filter((i) => i >= 0);
    expect(hitFrames.length).toBeGreaterThan(0);
    // Find the start of each lunge (first hit frame after a gap).
    const lungeStarts: number[] = [];
    for (const frame of hitFrames) {
      const previous = lungeStarts[lungeStarts.length - 1];
      if (previous === undefined || frame > previous + lungeFrames + 1) lungeStarts.push(frame);
    }
    expect(lungeStarts.length).toBeGreaterThanOrEqual(2);
    const gapSeconds = (lungeStarts[1]! - lungeStarts[0]!) * DT;
    expect(gapSeconds).toBeGreaterThanOrEqual(0.9 + 0.32 - 0.02);
    expect(gapSeconds).toBeLessThanOrEqual(0.9 + 0.32 + 0.08);
    // Every lunge hit frame is contiguous with its start.
    expect(longOutputs[lungeStarts[0]!]!.meleeHitbox).not.toBeNull();
    expect(longEnemy.attackCooldown).toBeGreaterThanOrEqual(0);
  });

  it('arms the attack cooldown to 0.9 on the first lunge frame', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('crawler', { x: 100, y: 185 });
    const player = playerAt(125, 181);
    for (let i = 0; i < 60; i += 1) {
      const output = updateEnemyAi(enemy, player, grid, DT);
      if (output.meleeHitbox !== null) {
        expect(enemy.state).toBe('lunge');
        expect(enemy.attackCooldown).toBeCloseTo(0.9, 9);
        expect(enemy.vx).toBeCloseTo(150, 6);
        return;
      }
    }
    throw new Error('Crawler never started lunging');
  });

  it('lunges left with a mirrored hitbox when the player is on the left', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('crawler', { x: 200, y: 185 });
    const player = playerAt(160, 181);
    let found = false;
    for (let i = 0; i < 90; i += 1) {
      const beforeX = enemy.x;
      const beforeY = enemy.y;
      const output = updateEnemyAi(enemy, player, grid, DT);
      if (output.meleeHitbox !== null) {
        expect(enemy.facing).toBe(-1);
        expect(output.meleeHitbox).toEqual({
          x: beforeX - 2,
          y: beforeY,
          halfW: 10,
          halfH: 9,
          damage: 1,
          knockbackX: -170,
        });
        expect(enemy.vx).toBeCloseTo(-150, 6);
        expect(enemy.x).toBeLessThan(beforeX);
        found = true;
        break;
      }
    }
    expect(found).toBe(true);
  });

  it('applies gravity and friction and falls when spawned in the air', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('crawler', { x: 100, y: 80 });
    enemy.vx = 30;
    const player = playerAt(125, 181); // within aggro horizontally but far vertically
    updateEnemyAi(enemy, player, grid, DT);
    // Grid distance dy = 101 > 34: patrol mode sets vx to 22; gravity adds 15.
    expect(enemy.state).toBe('patrol');
    expect(enemy.vy).toBeCloseTo(15, 6);
    expect(enemy.grounded).toBe(false);
    expect(enemy.y).toBeGreaterThan(80);

    let maxFall = 0;
    for (let i = 0; i < 120; i += 1) {
      updateEnemyAi(enemy, player, grid, DT);
      maxFall = Math.max(maxFall, enemy.vy);
    }
    expect(maxFall).toBeLessThanOrEqual(380 + 1e-6);
    expect(enemy.grounded).toBe(true);
    expect(enemy.y).toBeCloseTo(185, 2);
    expect(enemy.vy).toBe(0);
  });

  it('staggered and hurt states suppress AI outputs, damp velocity and count down to idle', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('crawler', { x: 100, y: 185 });
    const player = playerAt(125, 181); // would trigger windup immediately if AI ran
    enemy.vx = 60;
    enemy.state = 'staggered';
    enemy.stateTimer = 0.2;
    enemy.hurtFlash = 0.1;
    enemy.attackCooldown = 0.5;
    enemy.guardBrokenTimer = 0.4;
    const startX = enemy.x;

    const first = updateEnemyAi(enemy, player, grid, DT);
    expect(first.meleeHitbox).toBeNull();
    expect(first.projectiles).toEqual([]);
    expect(enemy.state).toBe('staggered');
    expect(enemy.vx).toBeCloseTo(45, 6);
    expect(enemy.x - startX).toBeCloseTo(45 * DT, 6);
    expect(enemy.hurtFlash).toBeCloseTo(0.1 - DT, 9);
    expect(enemy.attackCooldown).toBeCloseTo(0.5 - DT, 9);
    expect(enemy.guardBrokenTimer).toBeCloseTo(0.4 - DT, 9);
    expect(enemy.grounded).toBe(true);

    let staggerFrames = 1;
    let minVx = enemy.vx;
    while (enemy.state === 'staggered' && staggerFrames < 30) {
      const output = updateEnemyAi(enemy, player, grid, DT);
      expect(output.meleeHitbox).toBeNull();
      expect(output.projectiles).toEqual([]);
      staggerFrames += 1;
      if (enemy.state === 'staggered') {
        expect(enemy.vx).toBeGreaterThanOrEqual(0);
        expect(enemy.vx).toBeLessThanOrEqual(minVx + 1e-9);
        minVx = enemy.vx;
      }
    }
    expect(staggerFrames).toBeGreaterThanOrEqual(12);
    expect(staggerFrames).toBeLessThanOrEqual(14);
    expect(enemy.state).toBe('idle');
    expect(enemy.stateTimer).toBe(0);
    expect(enemy.vx).toBeCloseTo(0, 9);
    // Crawler only slid ~1.5px while staggered; y settled on the floor.
    expect(enemy.y).toBeCloseTo(185, 2);

    // Next frame resumes regular AI (chase because cooldown is still active).
    updateEnemyAi(enemy, player, grid, DT);
    expect(enemy.state).toBe('chase');

    // Hurt behaves the same with a negative knockback velocity.
    const hurt = spawnEnemy('crawler', { x: 200, y: 185 });
    hurt.state = 'hurt';
    hurt.stateTimer = 0.15;
    hurt.vx = -30;
    hurt.attackCooldown = 0.5;
    const hurtStartX = hurt.x;
    let hurtFrames = 0;
    while (hurt.state === 'hurt' && hurtFrames < 30) {
      const output = updateEnemyAi(hurt, playerAt(180, 181), grid, DT);
      expect(output.meleeHitbox).toBeNull();
      expect(output.projectiles).toEqual([]);
      hurtFrames += 1;
      if (hurt.state === 'hurt') {
        expect(hurt.stateTimer).toBeGreaterThanOrEqual(0);
      }
    }
    expect(hurtFrames).toBeGreaterThanOrEqual(9);
    expect(hurtFrames).toBeLessThanOrEqual(11);
    expect(hurt.state).toBe('idle');
    expect(hurt.stateTimer).toBe(0);
    expect(hurt.vx).toBeCloseTo(0, 9);
    expect(hurt.x).toBeLessThan(hurtStartX);
    // Once idle, AI resumes with the player nearby.
    updateEnemyAi(hurt, playerAt(180, 181), grid, DT);
    expect(['chase', 'windup']).toContain(hurt.state);
  });

  it('clamps timers at zero', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('crawler', { x: 100, y: 185 });
    enemy.hurtFlash = 0.005;
    enemy.guardBrokenTimer = 0.005;
    enemy.attackCooldown = 0.005;
    updateEnemyAi(enemy, playerAt(480, 181), grid, DT);
    expect(enemy.hurtFlash).toBe(0);
    expect(enemy.guardBrokenTimer).toBe(0);
    expect(enemy.attackCooldown).toBe(0);
  });

  it('dead crawlers produce no outputs and only run physics', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('crawler', { x: 100, y: 80 });
    enemy.state = 'dead';
    enemy.alive = false;
    enemy.vx = 50;
    enemy.hurtFlash = 1;
    const player = playerAt(110, 150);

    const outputs: EnemyAiOutput[] = [];
    for (let i = 0; i < 180; i += 1) outputs.push(updateEnemyAi(enemy, player, grid, DT));
    expectEmpty(outputs);
    expect(enemy.state).toBe('dead');
    expect(enemy.alive).toBe(false);
    expect(enemy.hurtFlash).toBe(0);
    expect(enemy.x).toBeGreaterThan(100);
    expect(enemy.x).toBeLessThan(110);
    expect(enemy.grounded).toBe(true);
    expect(enemy.y).toBeCloseTo(185, 2);
    // Gravity kept accumulating until landing; vy is now resting at zero.
    expect(enemy.vy).toBe(0);

    // !alive suppresses AI even when state is not 'dead'.
    const downed = spawnEnemy('crawler', { x: 100, y: 185 });
    downed.alive = false;
    downed.vx = 45;
    const output = updateEnemyAi(downed, playerAt(110, 181), grid, DT);
    expect(output.meleeHitbox).toBeNull();
    expect(output.projectiles).toEqual([]);
    expect(downed.state).toBe('idle');
    expect(downed.vx).toBeCloseTo(30, 6);
  });

  it('handles invalid dt as a no-op and works at other step sizes', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('crawler', { x: 100, y: 185, patrolMinX: 40, patrolMaxX: 400 });
    enemy.hurtFlash = 0.5;
    enemy.attackCooldown = 0.4;
    enemy.guardBrokenTimer = 0.3;
    enemy.age = 1;
    const snapshot = { ...enemy };
    for (const badDt of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0.1, 0]) {
      const output = updateEnemyAi(enemy, playerAt(480, 181), grid, badDt);
      expect(output).toEqual({ meleeHitbox: null, projectiles: [] });
      expect(enemy).toEqual(snapshot);
    }

    updateEnemyAi(enemy, playerAt(480, 181), grid, DT);
    expect(enemy.age).toBeCloseTo(1 + DT, 9);
    expect(enemy.hurtFlash).toBeCloseTo(0.5 - DT, 9);
    expect(enemy.attackCooldown).toBeCloseTo(0.4 - DT, 9);
    expect(enemy.guardBrokenTimer).toBeCloseTo(0.3 - DT, 9);
    expect(enemy.state).toBe('patrol');
    expect(enemy.facing).toBe(1);

    // 1 second of patrol covers ~22px at 1/30, 1/60 and 1/120.
    const positions: number[] = [];
    for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
      const walker = spawnEnemy('crawler', { x: 100, y: 185, patrolMinX: 40, patrolMaxX: 400 });
      const frames = Math.round(1 / dt);
      for (let i = 0; i < frames; i += 1) {
        updateEnemyAi(walker, playerAt(480, 181), grid, dt);
      }
      expect(walker.x - 100).toBeCloseTo(22, 0);
      positions.push(walker.x);
    }
    expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(0.25);
  });
});

describe('turret AI', () => {
  it('stays fixed, grounded and silent without a target', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('turret', { x: 200, y: 182 });
    expect(enemy.grounded).toBe(false);

    const farRight = playerAt(411, 182); // |dx| = 211 > 210
    const outputs = runFrames(enemy, farRight, grid, 180);
    expectEmpty(outputs);
    expect(enemy.x).toBe(200);
    expect(enemy.y).toBe(182);
    expect(enemy.vx).toBe(0);
    expect(enemy.vy).toBe(0);
    expect(enemy.grounded).toBe(true);
    expect(enemy.state).toBe('idle');
    expect(enemy.fireTimer).toBe(0.7);

    // |dy| = 81 is out of range vertically.
    const tooHigh = spawnEnemy('turret', { x: 200, y: 182 });
    runFrames(tooHigh, playerAt(300, 182 - 81), grid, 180);
    expect(tooHigh.fireTimer).toBe(0.7);
    expect(tooHigh.state).toBe('idle');

    // Dead player is not a target.
    const deadPlayerTarget = spawnEnemy('turret', { x: 200, y: 182 });
    const deadOutputs = runFrames(deadPlayerTarget, playerAt(260, 181, false), grid, 180);
    expectEmpty(deadOutputs);
    expect(deadPlayerTarget.fireTimer).toBe(0.7);
    expect(deadPlayerTarget.state).toBe('idle');
  });

  it('treats the range boundary as inclusive', () => {
    const grid = flatGrid();
    const atEdge = spawnEnemy('turret', { x: 200, y: 182 });
    runFrames(atEdge, playerAt(410, 182), grid, 1); // |dx| = 210
    expect(atEdge.fireTimer).toBeCloseTo(0.7 - DT, 9);

    const atTopEdge = spawnEnemy('turret', { x: 200, y: 182 });
    runFrames(atTopEdge, playerAt(300, 182 - 80), grid, 1); // |dy| = 80, clear LOS above
    expect(atTopEdge.fireTimer).toBeCloseTo(0.7 - DT, 9);

    const justAbove = spawnEnemy('turret', { x: 200, y: 182 });
    runFrames(justAbove, playerAt(300, 182 - 81), grid, 1);
    expect(justAbove.fireTimer).toBe(0.7);
  });

  it('requires line of sight from the muzzle to the player center', () => {
    const rows = openRows();
    // Wall tile at column 14, row 11 (x 224..240, y 176..192) blocks the ray.
    setTile(rows, 14, 11);
    const blockedGrid = makeGrid(rows);
    const blocked = spawnEnemy('turret', { x: 200, y: 182 });
    const player = playerAt(260, 181);
    const blockedOutputs = runFrames(blocked, player, blockedGrid, 180);
    expectEmpty(blockedOutputs);
    expect(blocked.fireTimer).toBe(0.7);
    expect(blocked.state).toBe('idle');

    // A tile above the ray does not block.
    const clearRows = openRows();
    setTile(clearRows, 14, 9);
    const clearGrid = makeGrid(clearRows);
    const clear = spawnEnemy('turret', { x: 200, y: 182 });
    const clearOutputs = runFrames(clear, player, clearGrid, 45);
    expect(clearOutputs.filter((o) => o.projectiles.length > 0)).toHaveLength(1);
    expect(clear.fireTimer).toBeGreaterThan(1.5);

    // Losing LOS during windup cancels the windup, preserves fireTimer and
    // resets state to idle.
    const toggled = spawnEnemy('turret', { x: 200, y: 182 });
    runFrames(toggled, player, clearGrid, 30);
    expect(toggled.state).toBe('windup');
    const pausedTimer = toggled.fireTimer;
    expect(pausedTimer).toBeGreaterThan(0.15);
    expect(pausedTimer).toBeLessThan(0.25);
    for (let i = 0; i < 60; i += 1) {
      const output = updateEnemyAi(toggled, player, blockedGrid, DT);
      expect(output.projectiles).toEqual([]);
    }
    expect(toggled.state).toBe('idle');
    expect(toggled.fireTimer).toBeCloseTo(pausedTimer, 9);
  });

  it('fires a spore from the muzzle at the player once fireTimer reaches zero', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('turret', { x: 200, y: 182 });
    const player = playerAt(260, 181);
    let fireFrame = -1;
    let fireOutput: EnemyAiOutput | null = null;
    for (let i = 0; i < 120; i += 1) {
      const output = updateEnemyAi(enemy, player, grid, DT);
      if (output.projectiles.length > 0) {
        fireFrame = i;
        fireOutput = output;
        break;
      }
      expect(output.meleeHitbox).toBeNull();
      expect(output.projectiles).toEqual([]);
    }
    expect(fireFrame).toBeGreaterThanOrEqual(41);
    expect(fireFrame).toBeLessThanOrEqual(43);
    expect(fireOutput).not.toBeNull();
    expect(fireOutput!.meleeHitbox).toBeNull();
    expect(fireOutput!.projectiles).toHaveLength(1);

    const shot = fireOutput!.projectiles[0]!;
    const len = Math.hypot(60, 1);
    expect(shot.kind).toBe('spore');
    expect(shot.x).toBe(200);
    expect(shot.y).toBe(180);
    expect(shot.radius).toBe(3);
    expect(shot.damage).toBe(1);
    expect(shot.ttl).toBe(2.6);
    expect(shot.vx).toBeCloseTo((60 / len) * 85, 6);
    expect(shot.vy).toBeCloseTo((1 / len) * 85, 6);
    expect(Math.hypot(shot.vx, shot.vy)).toBeCloseTo(85, 6);

    expect(enemy.x).toBe(200);
    expect(enemy.y).toBe(182);
    expect(enemy.vx).toBe(0);
    expect(enemy.vy).toBe(0);
    expect(enemy.grounded).toBe(true);
    expect(enemy.facing).toBe(1);
    expect(enemy.fireTimer).toBe(1.75);
    expect(enemy.state).toBe('recover');
    expect(enemy.stateTimer).toBeCloseTo(0.18, 9);
  });

  it('aims at elevated and left-side targets and falls back to facing for a zero vector', () => {
    const grid = flatGrid();

    const high = spawnEnemy('turret', { x: 200, y: 182 });
    let highShot: EnemyAiOutput['projectiles'][number] | null = null;
    for (let i = 0; i < 120 && highShot === null; i += 1) {
      const output = updateEnemyAi(high, playerAt(230, 120), grid, DT);
      if (output.projectiles.length > 0) highShot = output.projectiles[0]!;
    }
    expect(highShot).not.toBeNull();
    const highLen = Math.hypot(30, -60);
    expect(high.facing).toBe(1);
    expect(highShot!.vx).toBeCloseTo((30 / highLen) * 85, 6);
    expect(highShot!.vy).toBeCloseTo((-60 / highLen) * 85, 6);

    const left = spawnEnemy('turret', { x: 200, y: 182 });
    let leftShot: EnemyAiOutput['projectiles'][number] | null = null;
    for (let i = 0; i < 120 && leftShot === null; i += 1) {
      const output = updateEnemyAi(left, playerAt(150, 140), grid, DT);
      if (output.projectiles.length > 0) leftShot = output.projectiles[0]!;
    }
    expect(leftShot).not.toBeNull();
    const leftLen = Math.hypot(-50, -40);
    expect(left.facing).toBe(-1);
    expect(leftShot!.vx).toBeCloseTo((-50 / leftLen) * 85, 6);
    expect(leftShot!.vy).toBeCloseTo((-40 / leftLen) * 85, 6);

    // Player center exactly at the muzzle: zero vector uses facing (initial +1).
    const zero = spawnEnemy('turret', { x: 200, y: 182 });
    let zeroShot: EnemyAiOutput['projectiles'][number] | null = null;
    for (let i = 0; i < 120 && zeroShot === null; i += 1) {
      const output = updateEnemyAi(zero, playerAt(200, 180), grid, DT);
      if (output.projectiles.length > 0) zeroShot = output.projectiles[0]!;
    }
    expect(zeroShot).not.toBeNull();
    expect(zero.facing).toBe(1);
    expect(zeroShot!.vx).toBe(85);
    expect(zeroShot!.vy).toBe(0);
  });

  it('telegraphs windup during the last 0.28s, fires, then recovers for 0.18s', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('turret', { x: 200, y: 182 });
    const player = playerAt(260, 181);

    const states: EnemyState[] = [];
    const timers: number[] = [];
    const shotFrames: number[] = [];
    for (let i = 0; i < 80; i += 1) {
      const output = updateEnemyAi(enemy, player, grid, DT);
      states.push(enemy.state);
      timers.push(enemy.fireTimer);
      if (output.projectiles.length > 0) shotFrames.push(i);
    }
    expect(shotFrames).toHaveLength(1);
    const fireFrame = shotFrames[0]!;

    let idleFrames = 0;
    let windupFrames = 0;
    for (let i = 0; i < fireFrame; i += 1) {
      const timer = timers[i]!;
      if (timer > 0.28) {
        expect(states[i]).toBe('idle');
        idleFrames += 1;
      } else if (timer > 0) {
        expect(states[i]).toBe('windup');
        windupFrames += 1;
      }
    }
    expect(idleFrames).toBeGreaterThan(20);
    expect(windupFrames).toBeGreaterThanOrEqual(15);
    expect(windupFrames).toBeLessThanOrEqual(17);
    expect(Math.abs(windupFrames * DT - 0.28)).toBeLessThanOrEqual(DT + 1e-9);
    expect(states[fireFrame]).toBe('recover');
    expect(states[fireFrame - 1]).toBe('windup');

    // Recover lasts ~0.18s and then returns to idle while the timer keeps running.
    let recoverFrames = 0;
    for (let i = fireFrame; i < states.length; i += 1) {
      if (states[i] === 'recover') recoverFrames += 1;
      else break;
    }
    expect(recoverFrames).toBeGreaterThanOrEqual(10);
    expect(recoverFrames).toBeLessThanOrEqual(12);
    expect(Math.abs(recoverFrames * DT - 0.18)).toBeLessThanOrEqual(DT + 1e-9);
    expect(states[fireFrame + recoverFrames]).toBe('idle');
    // Timer keeps counting down during recover (next shot is 1.75s after firing).
    expect(enemy.fireTimer).toBeLessThan(1.75);
    expect(enemy.fireTimer).toBeGreaterThan(0);
  });

  it('repeats shots at a 1.75s interval while the target stays in view', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('turret', { x: 200, y: 182 });
    const player = playerAt(260, 181);
    const shotFrames: number[] = [];
    for (let i = 0; i < 420; i += 1) {
      const output = updateEnemyAi(enemy, player, grid, DT);
      if (output.projectiles.length > 0) {
        expect(output.projectiles).toHaveLength(1);
        expect(enemy.state).toBe('recover');
        expect(enemy.stateTimer).toBeCloseTo(0.18, 9);
        expect(enemy.fireTimer).toBe(1.75);
        const shot = output.projectiles[0]!;
        const len = Math.hypot(60, 1);
        expect(shot.vx).toBeCloseTo((60 / len) * 85, 6);
        expect(shot.vy).toBeCloseTo((1 / len) * 85, 6);
        shotFrames.push(i);
      }
    }
    expect(shotFrames.length).toBeGreaterThanOrEqual(4);
    expect(shotFrames[0]).toBeGreaterThanOrEqual(41);
    expect(shotFrames[0]).toBeLessThanOrEqual(43);
    for (let i = 1; i < shotFrames.length; i += 1) {
      const intervalFrames = shotFrames[i]! - shotFrames[i - 1]!;
      expect(intervalFrames).toBeGreaterThanOrEqual(104);
      expect(intervalFrames).toBeLessThanOrEqual(106);
      expect(Math.abs(intervalFrames * DT - 1.75)).toBeLessThanOrEqual(0.02);
    }
  });

  it('pauses firing while guardBrokenTimer > 0 and resumes after it expires', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('turret', { x: 200, y: 182 });
    const player = playerAt(150, 181); // left side: facing should update to -1
    enemy.guardBrokenTimer = 0.5; // 30 frames

    const shotFrames: number[] = [];
    for (let i = 0; i < 120; i += 1) {
      const output = updateEnemyAi(enemy, player, grid, DT);
      if (output.projectiles.length > 0) {
        shotFrames.push(i);
        break;
      }
      if (i < 29) {
        expect(enemy.guardBrokenTimer).toBeGreaterThan(0);
        expect(enemy.fireTimer).toBe(0.7);
        expect(enemy.state).toBe('idle');
        expect(output.projectiles).toEqual([]);
      }
    }
    expect(enemy.facing).toBe(-1);
    expect(shotFrames).toHaveLength(1);
    // 30 frames paused + 42 frames to reach zero fireTimer.
    expect(shotFrames[0]!).toBeGreaterThanOrEqual(71);
    expect(shotFrames[0]!).toBeLessThanOrEqual(74);

    // Guard break arriving mid-windup also pauses the countdown.
    const interrupted = spawnEnemy('turret', { x: 200, y: 182 });
    const target = playerAt(260, 181);
    runFrames(interrupted, target, grid, 30);
    expect(interrupted.state).toBe('windup');
    const timerAtBreak = interrupted.fireTimer;
    expect(timerAtBreak).toBeGreaterThan(0.15);
    expect(timerAtBreak).toBeLessThan(0.25);
    interrupted.guardBrokenTimer = 0.2; // 12 frames
    for (let i = 0; i < 10; i += 1) {
      const output = updateEnemyAi(interrupted, target, grid, DT);
      expect(output.projectiles).toEqual([]);
      expect(interrupted.state).toBe('idle');
      expect(interrupted.fireTimer).toBeCloseTo(timerAtBreak, 9);
    }
    let resumeShotFrame = -1;
    for (let i = 10; i < 60; i += 1) {
      const output = updateEnemyAi(interrupted, target, grid, DT);
      if (output.projectiles.length > 0) {
        resumeShotFrame = i;
        break;
      }
    }
    expect(resumeShotFrame).toBeGreaterThanOrEqual(20);
    expect(resumeShotFrame).toBeLessThanOrEqual(27);
    expect(interrupted.facing).toBe(1);
  });

  it('hurt pauses firing and timers, then recovers to idle and resumes', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('turret', { x: 200, y: 182 });
    const player = playerAt(260, 181);
    runFrames(enemy, player, grid, 10);
    const timerBeforeHurt = enemy.fireTimer;
    expect(timerBeforeHurt).toBeCloseTo(0.7 - 10 * DT, 9);

    enemy.state = 'hurt';
    enemy.stateTimer = 0.25;
    enemy.hurtFlash = 0.15;
    let hurtFrames = 0;
    while (enemy.state === 'hurt' && hurtFrames < 40) {
      const output = updateEnemyAi(enemy, player, grid, DT);
      expect(output.meleeHitbox).toBeNull();
      expect(output.projectiles).toEqual([]);
      expect(enemy.fireTimer).toBeCloseTo(timerBeforeHurt, 9);
      expect(enemy.x).toBe(200);
      expect(enemy.y).toBe(182);
      expect(enemy.grounded).toBe(true);
      hurtFrames += 1;
    }
    expect(hurtFrames).toBeGreaterThanOrEqual(15);
    expect(hurtFrames).toBeLessThanOrEqual(16);
    expect(enemy.state).toBe('idle');
    expect(enemy.stateTimer).toBe(0);
    expect(enemy.hurtFlash).toBe(0);

    // After recovering, fireTimer resumes from its paused value (~0.533s left).
    let resumeShotFrame = -1;
    let framesAfterHurt = 0;
    for (let i = 0; i < 90; i += 1) {
      const output = updateEnemyAi(enemy, player, grid, DT);
      framesAfterHurt += 1;
      if (output.projectiles.length > 0) {
        resumeShotFrame = framesAfterHurt;
        break;
      }
    }
    expect(resumeShotFrame).toBeGreaterThanOrEqual(31);
    expect(resumeShotFrame).toBeLessThanOrEqual(34);
  });

  it('does not fire while in hurt even when fireTimer is already zero', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('turret', { x: 200, y: 182 });
    const player = playerAt(260, 181);
    enemy.fireTimer = 0;
    enemy.state = 'hurt';
    enemy.stateTimer = 0.1;
    const hurtOutputs = runFrames(enemy, player, grid, 5);
    expectEmpty(hurtOutputs);
    expect(enemy.fireTimer).toBe(0);
    expect(enemy.state).toBe('hurt');

    // Let hurt expire, then the very next frame fires immediately because the
    // timer was already zero.
    let frames = 5;
    let firedOn: number | null = null;
    for (; frames < 20 && firedOn === null; frames += 1) {
      const output = updateEnemyAi(enemy, player, grid, DT);
      if (output.projectiles.length > 0) firedOn = frames;
    }
    expect(firedOn).not.toBeNull();
    // 0.1s hurt = 6 frames total; fires on the frame after recovery.
    expect(firedOn!).toBeGreaterThanOrEqual(6);
    expect(firedOn!).toBeLessThanOrEqual(8);
  });

  it('dead turrets never fire and stay fixed', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('turret', { x: 200, y: 182 });
    enemy.state = 'dead';
    enemy.alive = false;
    enemy.fireTimer = 0;
    enemy.guardBrokenTimer = 1;
    const outputs = runFrames(enemy, playerAt(260, 181), grid, 60);
    expectEmpty(outputs);
    expect(enemy.state).toBe('dead');
    expect(enemy.fireTimer).toBe(0);
    expect(enemy.guardBrokenTimer).toBe(0);
    expect(enemy.x).toBe(200);
    expect(enemy.y).toBe(182);
    expect(enemy.grounded).toBe(true);
  });

  it('works at alternate step sizes', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('turret', { x: 200, y: 182 });
    const player = playerAt(260, 181);
    let shotFrame = -1;
    for (let i = 0; i < 60; i += 1) {
      const output = updateEnemyAi(enemy, player, grid, 1 / 30);
      if (output.projectiles.length > 0) {
        shotFrame = i;
        break;
      }
    }
    // 0.7s at 1/30 = frame 21.
    expect(shotFrame).toBeGreaterThanOrEqual(20);
    expect(shotFrame).toBeLessThanOrEqual(22);
    expect(enemy.fireTimer).toBe(1.75);
  });
});

describe('moth AI', () => {
  it('hovers near home when the player is far and ignores gravity', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('moth', { x: 160, y: 100 });
    const player = playerAt(480, 40);
    const homeX = enemy.homeX;
    const homeY = enemy.homeY;

    let maxDistance = 0;
    let maxSpeed = 0;
    let allIdle = true;
    for (let i = 0; i < 600; i += 1) {
      const output = updateEnemyAi(enemy, player, grid, DT);
      expect(output.meleeHitbox).toBeNull();
      expect(output.projectiles).toEqual([]);
      maxDistance = Math.max(maxDistance, Math.hypot(enemy.x - homeX, enemy.y - homeY));
      maxSpeed = Math.max(maxSpeed, Math.hypot(enemy.vx, enemy.vy));
      if (enemy.state !== 'idle') allIdle = false;
    }

    expect(allIdle).toBe(true);
    expect(maxDistance).toBeGreaterThan(2);
    expect(maxDistance).toBeLessThan(14);
    expect(maxSpeed).toBeLessThanOrEqual(30 + 1e-6);
    expect(enemy.x).toBeGreaterThan(homeX - 14);
    expect(enemy.x).toBeLessThan(homeX + 14);
    expect(enemy.y).toBeGreaterThan(homeY - 12);
    expect(enemy.y).toBeLessThan(homeY + 12);
    // Hovers ~92px above the floor rather than falling to it.
    expect(enemy.y).toBeLessThan(130);
    expect(enemy.grounded).toBe(false);
    expect(enemy.age).toBeCloseTo(10, 6);
  });

  it('steers toward the player with the documented acceleration and bob', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('moth', { x: 160, y: 100 });
    const player = playerAt(200, 100);
    const output = updateEnemyAi(enemy, player, grid, DT);
    expect(output.meleeHitbox).toBeNull();
    expect(output.projectiles).toEqual([]);
    expect(enemy.state).toBe('chase');
    expect(enemy.facing).toBe(1);
    const age = 1 / 60;
    expect(enemy.age).toBeCloseTo(age, 12);
    const expectedVx = 500 / 60;
    const expectedVy = Math.sin(age * 6) * 14;
    expect(enemy.vx).toBeCloseTo(expectedVx, 9);
    expect(enemy.vy).toBeCloseTo(expectedVy, 9);
    expect(enemy.x).toBeCloseTo(160 + expectedVx * DT, 9);
    expect(enemy.y).toBeCloseTo(100 + expectedVy * DT, 9);
    expect(enemy.grounded).toBe(false);

    // Continued chase closes in on the player.
    const chase = spawnEnemy('moth', { x: 160, y: 100 });
    const chaseOutputs = runFrames(chase, player, grid, 30);
    for (const o of chaseOutputs) {
      expect(o.meleeHitbox).toBeNull();
      expect(o.projectiles).toEqual([]);
    }
    expect(chase.state).toBe('chase');
    expect(chase.x).toBeGreaterThan(175);
    expect(chase.x).toBeLessThan(200);
    expect(Math.hypot(chase.x - 200, chase.y - 100)).toBeLessThan(20);
    expect(chase.facing).toBe(1);
  });

  it('turns to face a player on the left while chasing', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('moth', { x: 160, y: 100 });
    const player = playerAt(120, 100);
    updateEnemyAi(enemy, player, grid, DT);
    expect(enemy.state).toBe('chase');
    expect(enemy.facing).toBe(-1);
    expect(enemy.vx).toBeCloseTo(-500 / 60, 9);
    expect(enemy.x).toBeLessThan(160);

    // Nearly aligned vertically: facing is kept when |dx| is tiny.
    const above = spawnEnemy('moth', { x: 160, y: 100 });
    above.facing = -1;
    updateEnemyAi(above, playerAt(160 + 1e-8, 100), grid, DT);
    expect(above.state).toBe('chase');
    expect(above.facing).toBe(-1);
  });

  it('checks all three aggro distance conditions and player.alive', () => {
    const grid = flatGrid();

    // dist(player, enemy) <= 125 boundary.
    const near = spawnEnemy('moth', { x: 160, y: 100 });
    updateEnemyAi(near, playerAt(285, 100), grid, DT);
    expect(near.state).toBe('chase');
    const far = spawnEnemy('moth', { x: 160, y: 100 });
    updateEnemyAi(far, playerAt(286, 100), grid, DT);
    expect(far.state).toBe('idle');

    const dead = spawnEnemy('moth', { x: 160, y: 100 });
    updateEnemyAi(dead, playerAt(180, 100, false), grid, DT);
    expect(dead.state).toBe('idle');

    // dist(player, home) <= 190 boundary.
    const atEdge = spawnEnemy('moth', { x: 310, y: 100, homeX: 160, homeY: 100 });
    updateEnemyAi(atEdge, playerAt(350, 100), grid, DT);
    expect(atEdge.state).toBe('chase');
    const pastEdge = spawnEnemy('moth', { x: 310, y: 100, homeX: 160, homeY: 100 });
    updateEnemyAi(pastEdge, playerAt(351, 100), grid, DT);
    expect(pastEdge.state).toBe('idle');

    // dist(enemy, home) <= 160 boundary.
    const homeEdge = spawnEnemy('moth', { x: 320, y: 100, homeX: 160, homeY: 100 });
    updateEnemyAi(homeEdge, playerAt(330, 100), grid, DT);
    expect(homeEdge.state).toBe('chase');
    const awayFromHome = spawnEnemy('moth', { x: 321, y: 100, homeX: 160, homeY: 100 });
    updateEnemyAi(awayFromHome, playerAt(330, 100), grid, DT);
    expect(awayFromHome.state).toBe('idle');
  });

  it('returns to its hover home after the player leaves', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('moth', { x: 300, y: 60, homeX: 160, homeY: 100 });
    const farPlayer = playerAt(480, 230);
    const initialDistance = Math.hypot(enemy.x - 160, enemy.y - 100);
    expect(initialDistance).toBeGreaterThan(130);

    runFrames(enemy, farPlayer, grid, 60);
    const afterOneSecond = Math.hypot(enemy.x - 160, enemy.y - 100);
    expect(enemy.state).toBe('idle');
    expect(afterOneSecond).toBeLessThan(initialDistance - 20);

    let reachedAt = -1;
    let maxLateDistance = 0;
    for (let i = 0; i < 600; i += 1) {
      const output = updateEnemyAi(enemy, farPlayer, grid, DT);
      expect(output.meleeHitbox).toBeNull();
      expect(output.projectiles).toEqual([]);
      expect(enemy.state).toBe('idle');
      const d = Math.hypot(enemy.x - 160, enemy.y - 100);
      if (reachedAt === -1 && d <= 12) reachedAt = i;
      if (reachedAt !== -1) maxLateDistance = Math.max(maxLateDistance, d);
    }
    expect(reachedAt).toBeGreaterThanOrEqual(0);
    expect(reachedAt).toBeLessThanOrEqual(400);
    expect(maxLateDistance).toBeLessThanOrEqual(13);
    expect(Math.hypot(enemy.x - 160, enemy.y - 100)).toBeLessThan(12);
  });

  it('damps velocity while staggered without steering, then recovers to idle', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('moth', { x: 160, y: 100 });
    const player = playerAt(140, 100); // within aggro if AI ran
    enemy.vx = 80;
    enemy.vy = -40;
    enemy.state = 'staggered';
    enemy.stateTimer = 0.2;
    enemy.hurtFlash = 0.05;
    enemy.attackCooldown = 0.3;
    enemy.guardBrokenTimer = 0.2;
    const startX = enemy.x;
    const startY = enemy.y;

    const outputs: EnemyAiOutput[] = [];
    let staggerFrames = 0;
    while (enemy.state === 'staggered' && staggerFrames < 30) {
      const output = updateEnemyAi(enemy, player, grid, DT);
      outputs.push(output);
      staggerFrames += 1;
      if (enemy.state === 'staggered') {
        // Constant friction toward zero, never steered toward the player (left).
        expect(enemy.vx).toBeGreaterThanOrEqual(0);
        expect(enemy.vy).toBeLessThanOrEqual(0);
      }
    }
    expectEmpty(outputs);
    expect(staggerFrames).toBeGreaterThanOrEqual(12);
    expect(staggerFrames).toBeLessThanOrEqual(14);
    expect(enemy.state).toBe('idle');
    expect(enemy.stateTimer).toBe(0);
    expect(enemy.hurtFlash).toBe(0);
    expect(enemy.vx).toBe(0);
    expect(enemy.vy).toBe(0);
    expect(enemy.attackCooldown).toBeCloseTo(0.3 - staggerFrames * DT, 9);
    expect(enemy.guardBrokenTimer).toBeCloseTo(Math.max(0, 0.2 - staggerFrames * DT), 9);
    // Moved right/down by the damped velocity and never reversed toward the player.
    expect(enemy.x).toBeGreaterThan(startX + 6);
    expect(enemy.x).toBeLessThan(startX + 8);
    expect(enemy.y).toBeLessThan(startY - 1);
    expect(enemy.y).toBeGreaterThan(startY - 2.5);

    // The very next frame steers toward the nearby player again.
    updateEnemyAi(enemy, player, grid, DT);
    expect(enemy.state).toBe('chase');
    expect(enemy.facing).toBe(-1);
    expect(enemy.vx).toBeLessThan(0);
  });

  it('damps and integrates dead moths without outputs and keeps aging', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('moth', { x: 160, y: 100 });
    enemy.state = 'dead';
    enemy.alive = false;
    enemy.vx = 50;
    enemy.vy = 20;
    const outputs = runFrames(enemy, playerAt(170, 100), grid, 10);
    expectEmpty(outputs);
    expect(enemy.state).toBe('dead');
    // 420 px/s^2 -> 7 px/s per 1/60 step; starting from 50/20 takes 8 steps to stop.
    expect(enemy.vx).toBe(0);
    expect(enemy.vy).toBe(0);
    expect(enemy.x).toBeGreaterThan(160);
    expect(enemy.x).toBeLessThan(166);
    expect(enemy.y).toBeGreaterThan(100);
    expect(enemy.y).toBeLessThan(102);
    expect(enemy.age).toBeCloseTo(10 * DT, 9);
  });

  it('handles hurt state with damping and no outputs', () => {
    const grid = flatGrid();
    const enemy = spawnEnemy('moth', { x: 160, y: 100 });
    enemy.state = 'hurt';
    enemy.stateTimer = 0.1;
    enemy.vx = -30;
    enemy.vy = 10;
    const outputs: EnemyAiOutput[] = [];
    let frames = 0;
    while (enemy.state === 'hurt' && frames < 20) {
      outputs.push(updateEnemyAi(enemy, playerAt(150, 100), grid, DT));
      frames += 1;
    }
    expectEmpty(outputs);
    expect(frames).toBeGreaterThanOrEqual(6);
    expect(frames).toBeLessThanOrEqual(7);
    expect(enemy.state).toBe('idle');
    expect(enemy.stateTimer).toBe(0);
    expect(enemy.age).toBeCloseTo(frames * DT, 9);
  });
});
