import { moveAndCollide } from '../collision/moveBody';
import { raycastSolid } from '../collision/TileGrid';
import type { TileGrid } from '../collision/TileGrid';
import type { EnemySpawn, EnemyType } from '../level/types';
import { approach, clamp, normalize } from '../math';

/**
 * M2 enemy model, deterministic AI and enemy grapple targeting.
 * Pure TypeScript (no Phaser imports). See docs/m2-worklog.md for full rules.
 *
 * NOTE: the interfaces, constants and exported function signatures below are
 * the shared contract used by Simulation, StageRenderer and tests.
 */

export type EnemyGrappleKind = 'light' | 'none';

export type EnemyState =
  | 'idle'
  | 'patrol'
  | 'chase'
  | 'windup'
  | 'lunge'
  | 'recover'
  | 'staggered'
  | 'hurt'
  | 'dead';

export interface EnemyConfig {
  type: EnemyType;
  halfW: number;
  halfH: number;
  maxHp: number;
  grapple: EnemyGrappleKind;
  guarded: boolean;
  /** Body-contact damage handled by Simulation while the enemy is not staggered/hurt/dead. */
  contactDamage: number;
  moveSpeed: number;
  aggroRange: number;
}

export const ENEMY_CONFIGS: Record<EnemyType, EnemyConfig> = {
  crawler: {
    type: 'crawler',
    halfW: 7,
    halfH: 7,
    maxHp: 3,
    grapple: 'light',
    guarded: false,
    contactDamage: 0,
    moveSpeed: 48,
    aggroRange: 112,
  },
  turret: {
    type: 'turret',
    halfW: 8,
    halfH: 10,
    maxHp: 4,
    grapple: 'none',
    guarded: true,
    contactDamage: 0,
    moveSpeed: 0,
    aggroRange: 210,
  },
  moth: {
    type: 'moth',
    halfW: 7,
    halfH: 6,
    maxHp: 2,
    grapple: 'light',
    guarded: false,
    contactDamage: 1,
    moveSpeed: 50,
    aggroRange: 125,
  },
  drone: {
    type: 'drone',
    halfW: 7,
    halfH: 6,
    maxHp: 3,
    grapple: 'light',
    guarded: false,
    contactDamage: 0,
    moveSpeed: 36,
    aggroRange: 190,
  },
};

/** Max distance (px) for hooking a light enemy. */
export const ENEMY_GRAPPLE_RANGE = 180;
/** Half-angle (radians) of the enemy auto-snap cone. */
export const ENEMY_GRAPPLE_CONE = 0.36;

export interface EnemyEntity {
  id: number;
  type: EnemyType;
  /** Body center (px). */
  x: number;
  y: number;
  vx: number;
  vy: number;
  halfW: number;
  halfH: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  alive: boolean;
  state: EnemyState;
  stateTimer: number;
  attackCooldown: number;
  fireTimer: number;
  hurtFlash: number;
  grounded: boolean;
  grapple: EnemyGrappleKind;
  guarded: boolean;
  guardBrokenTimer: number;
  homeX: number;
  homeY: number;
  patrolMinX: number;
  patrolMaxX: number;
  /** Deterministic animation/steering clock (seconds). */
  age: number;
}

export interface EnemyPlayerView {
  x: number;
  y: number;
  alive: boolean;
}

export interface EnemyHitbox {
  x: number;
  y: number;
  halfW: number;
  halfH: number;
  damage: number;
  knockbackX: number;
}

export interface EnemyProjectileSpawn {
  kind: 'spore' | 'bolt';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  ttl: number;
}

export interface EnemyAiOutput {
  /** Active melee hitbox for this step (crawler lunge only), or null. */
  meleeHitbox: EnemyHitbox | null;
  /** Projectiles the enemy wants to spawn this step (turret). */
  projectiles: EnemyProjectileSpawn[];
}

export interface EnemyGrappleCandidate {
  kind: 'enemy';
  enemyId: number;
  x: number;
  y: number;
  distance: number;
  nx: number;
  ny: number;
  tx: number;
  ty: number;
}

export interface EnemyAimQuery {
  originX: number;
  originY: number;
  dirX: number;
  dirY: number;
  range: number;
  cone: number;
  grid: TileGrid;
  enemies: readonly EnemyEntity[];
}

/** Hook anchor point on an enemy (slightly above its center). */
export function getEnemyGrapplePoint(enemy: Readonly<EnemyEntity>): { x: number; y: number } {
  return { x: enemy.x, y: enemy.y - enemy.halfH * 0.5 };
}

// ---------------------------------------------------------------------------
// Internal tuning constants (see docs/m2-worklog.md "적 계약" and AI sections)
// ---------------------------------------------------------------------------

const DEFAULT_PATROL_RADIUS = 24;
const INITIAL_FIRE_TIMER = 0.7;

const CRAWLER_GRAVITY = 900;
const CRAWLER_MAX_FALL_SPEED = 380;
const CRAWLER_FRICTION = 900;
const CRAWLER_PATROL_SPEED = 22;
const CRAWLER_CHASE_SPEED = 48;
const CRAWLER_LUNGE_SPEED = 150;
const CRAWLER_WINDUP_TIME = 0.32;
const CRAWLER_LUNGE_TIME = 0.24;
const CRAWLER_RECOVER_TIME = 0.28;
const CRAWLER_ATTACK_COOLDOWN = 0.9;
const CRAWLER_AGGRO_X = 112;
const CRAWLER_AGGRO_Y = 34;
const CRAWLER_ATTACK_X = 30;
const CRAWLER_ATTACK_Y = 26;
const CRAWLER_LUNGE_DAMAGE = 1;
const CRAWLER_LUNGE_KNOCKBACK = 170;
const CRAWLER_PROBE_WALL_OFFSET = 2;
const CRAWLER_PROBE_LEDGE_OFFSET = 3;
const CRAWLER_LUNGE_OFFSET_X = 2;
const CRAWLER_LUNGE_HALF_W_EXTRA = 3;
const CRAWLER_LUNGE_HALF_H_EXTRA = 2;

const TURRET_MUZZLE_OFFSET_Y = 2;
const TURRET_RANGE_X = 210;
const TURRET_RANGE_Y = 80;
const TURRET_WINDUP_THRESHOLD = 0.28;
const TURRET_FIRE_RELOAD = 1.75;
const TURRET_RECOVER_TIME = 0.18;
const TURRET_LOS_EPSILON = 1e-6;
const TURRET_FIRE_EPSILON = 1e-9;
const TURRET_SHOT_SPEED = 85;
const TURRET_SHOT_RADIUS = 3;
const TURRET_SHOT_DAMAGE = 1;
const TURRET_SHOT_TTL = 2.6;

const MOTH_AGGRO_PLAYER_DIST = 125;
const MOTH_AGGRO_PLAYER_HOME_DIST = 190;
const MOTH_AGGRO_ENEMY_HOME_DIST = 160;
const MOTH_CHASE_SPEED = 50;
const MOTH_CHASE_ACCEL = 500;
const MOTH_CHASE_BOB_FREQ = 6;
const MOTH_CHASE_BOB_AMPLITUDE = 14;
const MOTH_HOVER_SPEED = 30;
const MOTH_HOVER_ACCEL = 300;
const MOTH_HOVER_AMPLITUDE_X = 8;
const MOTH_HOVER_AMPLITUDE_Y = 6;
const MOTH_HOVER_FREQ_X = 1.6;
const MOTH_HOVER_FREQ_Y = 2.3;
const MOTH_HOVER_MIN_DIST = 1;
const MOTH_FRICTION = 420;
const MOTH_FACING_EPSILON = 1e-6;

// Security drone (M5): hovering sentry that keeps its distance, fires aimed
// bolts on a reload, and can be hooked (light grapple) to zip toward it.
const DRONE_LEASH_RANGE = 290;
const DRONE_PREFERRED_RANGE = 88;
const DRONE_HOVER_OFFSET_Y = 38;
const DRONE_SPEED = 36;
const DRONE_ACCEL = 260;
const DRONE_HOVER_AMPLITUDE_X = 10;
const DRONE_HOVER_AMPLITUDE_Y = 6;
const DRONE_HOVER_FREQ_X = 1.7;
const DRONE_HOVER_FREQ_Y = 2.3;
const DRONE_FIRE_RELOAD = 1.8;
const DRONE_FIRE_WINDUP = 0.28;
const DRONE_RECOVER_TIME = 0.18;
const DRONE_BOLT_SPEED = 126;
const DRONE_BOLT_RADIUS = 2;
const DRONE_BOLT_DAMAGE = 1;
const DRONE_BOLT_TTL = 2.6;
const DRONE_LOS_EPSILON = 1e-6;
const DRONE_MUZZLE_OFFSET_Y = 1;

const GRAPPLE_LOS_INSET = 12;
const GRAPPLE_MIN_DISTANCE = 1e-6;
const GRAPPLE_CONE_EPSILON = 1e-9;
const GRAPPLE_RANGE_EPSILON = 1e-9;
const GRAPPLE_ANGLE_TIE_EPSILON = 1e-12;

function emptyOutput(): EnemyAiOutput {
  return { meleeHitbox: null, projectiles: [] };
}

function isSolidAt(grid: TileGrid, px: number, py: number): boolean {
  return grid.isSolid(Math.floor(px / grid.tileSize), Math.floor(py / grid.tileSize));
}

/** Build enemy entities from level spawn data. Ids start at 1 in spawn order. */
export function createEnemyEntities(spawns: readonly EnemySpawn[] | undefined): EnemyEntity[] {
  if (!spawns || spawns.length === 0) return [];
  return spawns.map((spawn, index): EnemyEntity => {
    const config = ENEMY_CONFIGS[spawn.type];
    return {
      id: index + 1,
      type: spawn.type,
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      halfW: config.halfW,
      halfH: config.halfH,
      facing: 1,
      hp: config.maxHp,
      maxHp: config.maxHp,
      alive: true,
      state: 'idle',
      stateTimer: 0,
      attackCooldown: 0,
      fireTimer: INITIAL_FIRE_TIMER,
      hurtFlash: 0,
      grounded: false,
      grapple: config.grapple,
      guarded: config.guarded,
      guardBrokenTimer: 0,
      homeX: spawn.homeX ?? spawn.x,
      homeY: spawn.homeY ?? spawn.y,
      patrolMinX: spawn.patrolMinX ?? spawn.x - DEFAULT_PATROL_RADIUS,
      patrolMaxX: spawn.patrolMaxX ?? spawn.x + DEFAULT_PATROL_RADIUS,
      age: 0,
    };
  });
}

/** Restore an enemy to its initial spawn state (full HP, home position, idle). */
export function resetEnemy(enemy: EnemyEntity): void {
  enemy.x = enemy.homeX;
  enemy.y = enemy.homeY;
  enemy.vx = 0;
  enemy.vy = 0;
  enemy.facing = 1;
  enemy.hp = enemy.maxHp;
  enemy.alive = true;
  enemy.state = 'idle';
  enemy.stateTimer = 0;
  enemy.attackCooldown = 0;
  enemy.fireTimer = INITIAL_FIRE_TIMER;
  enemy.hurtFlash = 0;
  enemy.grounded = false;
  enemy.guardBrokenTimer = 0;
  enemy.age = 0;
}

function stepCrawlerPhysics(enemy: EnemyEntity, grid: TileGrid, step: number): void {
  enemy.vy = Math.min(enemy.vy + CRAWLER_GRAVITY * step, CRAWLER_MAX_FALL_SPEED);
  const result = moveAndCollide(grid, {
    x: enemy.x,
    y: enemy.y,
    halfW: enemy.halfW,
    halfH: enemy.halfH,
    dx: enemy.vx * step,
    dy: enemy.vy * step,
    vx: enemy.vx,
    vy: enemy.vy,
  });
  enemy.x = result.x;
  enemy.y = result.y;
  enemy.vx = result.vx;
  enemy.vy = result.vy;
  enemy.grounded = result.hitBottom;
}

/** Physics-only step for stunned / hurt / dead enemies. */
function stepStunnedPhysics(enemy: EnemyEntity, grid: TileGrid, step: number): void {
  if (enemy.type === 'crawler') {
    enemy.vx = approach(enemy.vx, 0, CRAWLER_FRICTION * step);
    stepCrawlerPhysics(enemy, grid, step);
  } else if (enemy.type === 'turret') {
    enemy.vx = 0;
    enemy.vy = 0;
    enemy.grounded = true;
  } else {
    enemy.vx = approach(enemy.vx, 0, MOTH_FRICTION * step);
    enemy.vy = approach(enemy.vy, 0, MOTH_FRICTION * step);
    enemy.x += enemy.vx * step;
    enemy.y += enemy.vy * step;
    enemy.grounded = false;
  }
}

function updateCrawler(
  enemy: EnemyEntity,
  player: EnemyPlayerView,
  grid: TileGrid,
  step: number,
): EnemyAiOutput {
  const dx = player.x - enemy.x;
  const dy = player.y - enemy.y;
  const aggro =
    player.alive && Math.abs(dx) <= CRAWLER_AGGRO_X && Math.abs(dy) <= CRAWLER_AGGRO_Y;

  let hitbox: EnemyHitbox | null = null;

  if (enemy.state === 'windup') {
    enemy.stateTimer -= step;
    if (enemy.stateTimer <= 0) {
      enemy.state = 'lunge';
      enemy.stateTimer = CRAWLER_LUNGE_TIME;
      enemy.attackCooldown = CRAWLER_ATTACK_COOLDOWN;
    }
  }

  switch (enemy.state) {
    case 'windup':
      enemy.vx = approach(enemy.vx, 0, CRAWLER_FRICTION * step);
      break;
    case 'lunge':
      enemy.vx = enemy.facing * CRAWLER_LUNGE_SPEED;
      hitbox = {
        x: enemy.x + enemy.facing * CRAWLER_LUNGE_OFFSET_X,
        y: enemy.y,
        halfW: enemy.halfW + CRAWLER_LUNGE_HALF_W_EXTRA,
        halfH: enemy.halfH + CRAWLER_LUNGE_HALF_H_EXTRA,
        damage: CRAWLER_LUNGE_DAMAGE,
        knockbackX: enemy.facing * CRAWLER_LUNGE_KNOCKBACK,
      };
      enemy.stateTimer -= step;
      if (enemy.stateTimer <= 0) {
        enemy.state = 'recover';
        enemy.stateTimer = CRAWLER_RECOVER_TIME;
      }
      break;
    case 'recover':
      enemy.vx = approach(enemy.vx, 0, CRAWLER_FRICTION * step);
      enemy.stateTimer -= step;
      if (enemy.stateTimer <= 0) {
        enemy.state = 'idle';
        enemy.stateTimer = 0;
      }
      break;
    default: {
      // idle / patrol / chase: (re)evaluate aggro and steering.
      if (!aggro) {
        enemy.state = 'patrol';
        enemy.stateTimer = 0;
        const probeX = enemy.x + enemy.facing * (enemy.halfW + CRAWLER_PROBE_WALL_OFFSET);
        const wallAhead = isSolidAt(grid, probeX, enemy.y);
        const ledgeAhead = !isSolidAt(
          grid,
          probeX,
          enemy.y + enemy.halfH + CRAWLER_PROBE_LEDGE_OFFSET,
        );
        const predictedX = enemy.x + enemy.facing * CRAWLER_PATROL_SPEED * step;
        const atMax = enemy.facing === 1 && predictedX >= enemy.patrolMaxX;
        const atMin = enemy.facing === -1 && predictedX <= enemy.patrolMinX;
        if (atMax || atMin || wallAhead || ledgeAhead) {
          enemy.facing = enemy.facing === 1 ? -1 : 1;
        }
        enemy.vx = enemy.facing * CRAWLER_PATROL_SPEED;
      } else {
        if (dx > 0) enemy.facing = 1;
        else if (dx < 0) enemy.facing = -1;
        const inAttackRange =
          enemy.attackCooldown <= 0 &&
          Math.abs(dx) <= CRAWLER_ATTACK_X &&
          Math.abs(dy) <= CRAWLER_ATTACK_Y;
        if (inAttackRange) {
          enemy.state = 'windup';
          enemy.stateTimer = CRAWLER_WINDUP_TIME;
          enemy.vx = approach(enemy.vx, 0, CRAWLER_FRICTION * step);
        } else {
          enemy.state = 'chase';
          enemy.stateTimer = 0;
          const probeX = enemy.x + enemy.facing * (enemy.halfW + CRAWLER_PROBE_WALL_OFFSET);
          const wallAhead = isSolidAt(grid, probeX, enemy.y);
          const ledgeAhead = !isSolidAt(
            grid,
            probeX,
            enemy.y + enemy.halfH + CRAWLER_PROBE_LEDGE_OFFSET,
          );
          enemy.vx = wallAhead || ledgeAhead ? 0 : enemy.facing * CRAWLER_CHASE_SPEED;
        }
      }
      break;
    }
  }

  stepCrawlerPhysics(enemy, grid, step);
  return { meleeHitbox: hitbox, projectiles: [] };
}

function hasTurretTarget(
  enemy: EnemyEntity,
  player: EnemyPlayerView,
  grid: TileGrid,
): boolean {
  const dx = player.x - enemy.x;
  const dy = player.y - enemy.y;
  if (Math.abs(dx) > TURRET_RANGE_X || Math.abs(dy) > TURRET_RANGE_Y) return false;
  const muzzleX = enemy.x;
  const muzzleY = enemy.y - TURRET_MUZZLE_OFFSET_Y;
  const toX = player.x - muzzleX;
  const toY = player.y - muzzleY;
  const dist = Math.hypot(toX, toY);
  if (!Number.isFinite(dist)) return false;
  const hit = raycastSolid(grid, muzzleX, muzzleY, toX, toY, dist);
  return hit === null || hit.distance >= dist - TURRET_LOS_EPSILON;
}

function updateTurret(
  enemy: EnemyEntity,
  player: EnemyPlayerView,
  grid: TileGrid,
  step: number,
): EnemyAiOutput {
  // Turrets never move.
  enemy.vx = 0;
  enemy.vy = 0;
  enemy.grounded = true;

  const target = player.alive && hasTurretTarget(enemy, player, grid);

  if (!target) {
    enemy.state = 'idle';
    enemy.stateTimer = 0;
    return emptyOutput();
  }

  const dx = player.x - enemy.x;
  if (dx > 0) enemy.facing = 1;
  else if (dx < 0) enemy.facing = -1;

  if (enemy.guardBrokenTimer > 0) {
    enemy.state = 'idle';
    enemy.stateTimer = 0;
    return emptyOutput();
  }

  enemy.fireTimer = Math.max(0, enemy.fireTimer - step);

  if (enemy.state === 'recover' && enemy.stateTimer > 0 && enemy.fireTimer > 0) {
    enemy.stateTimer = Math.max(0, enemy.stateTimer - step);
    if (enemy.stateTimer > 0) {
      return emptyOutput();
    }
  }

  if (enemy.fireTimer <= TURRET_FIRE_EPSILON) {
    const muzzleX = enemy.x;
    const muzzleY = enemy.y - TURRET_MUZZLE_OFFSET_Y;
    const aim = normalize(player.x - muzzleX, player.y - muzzleY);
    let dirX: number;
    let dirY: number;
    if (aim.x === 0 && aim.y === 0) {
      dirX = enemy.facing;
      dirY = 0;
    } else {
      dirX = aim.x;
      dirY = aim.y;
    }
    enemy.fireTimer = TURRET_FIRE_RELOAD;
    enemy.state = 'recover';
    enemy.stateTimer = TURRET_RECOVER_TIME;
    return {
      meleeHitbox: null,
      projectiles: [
        {
          kind: 'spore',
          x: muzzleX,
          y: muzzleY,
          vx: dirX * TURRET_SHOT_SPEED,
          vy: dirY * TURRET_SHOT_SPEED,
          radius: TURRET_SHOT_RADIUS,
          damage: TURRET_SHOT_DAMAGE,
          ttl: TURRET_SHOT_TTL,
        },
      ],
    };
  }

  enemy.stateTimer = 0;
  enemy.state = enemy.fireTimer > TURRET_WINDUP_THRESHOLD ? 'idle' : 'windup';
  return emptyOutput();
}

/** Line of sight from the drone's muzzle to the player center. */
function droneHasLineOfSight(
  enemy: EnemyEntity,
  player: EnemyPlayerView,
  grid: TileGrid,
): boolean {
  const muzzleX = enemy.x;
  const muzzleY = enemy.y + DRONE_MUZZLE_OFFSET_Y;
  const toX = player.x - muzzleX;
  const toY = player.y - muzzleY;
  const dist = Math.hypot(toX, toY);
  if (!Number.isFinite(dist)) return false;
  if (dist < 1e-6) return true;
  const hit = raycastSolid(grid, muzzleX, muzzleY, toX, toY, dist);
  return hit === null || hit.distance >= dist - DRONE_LOS_EPSILON;
}

function updateDrone(
  enemy: EnemyEntity,
  player: EnemyPlayerView,
  grid: TileGrid,
  step: number,
): EnemyAiOutput {
  const cfg = ENEMY_CONFIGS.drone;
  const dx = player.x - enemy.x;
  const dy = player.y - enemy.y;
  const dist = Math.hypot(dx, dy);
  const distHome = Math.hypot(player.x - enemy.homeX, player.y - enemy.homeY);
  const aggro =
    player.alive && dist <= cfg.aggroRange && distHome <= DRONE_LEASH_RANGE;

  let fired: EnemyProjectileSpawn | null = null;
  let targetVx = 0;
  let targetVy = 0;

  if (aggro) {
    if (dx > MOTH_FACING_EPSILON) enemy.facing = 1;
    else if (dx < -MOTH_FACING_EPSILON) enemy.facing = -1;

    // Hold a readable stand-off position around the player while bobbing.
    const side = enemy.x >= player.x ? 1 : -1;
    const targetX = clamp(
      player.x + side * DRONE_PREFERRED_RANGE,
      enemy.homeX - DRONE_LEASH_RANGE * 0.55,
      enemy.homeX + DRONE_LEASH_RANGE * 0.55,
    );
    const targetY = clamp(
      player.y - DRONE_HOVER_OFFSET_Y + Math.sin(enemy.age * 4.2) * 5,
      enemy.homeY - 90,
      enemy.homeY + 70,
    );
    const toX = targetX - enemy.x;
    const toY = targetY - enemy.y;
    const toDist = Math.hypot(toX, toY);
    if (toDist > 6) {
      targetVx = (toX / toDist) * DRONE_SPEED;
      targetVy = (toY / toDist) * DRONE_SPEED;
    }

    if (enemy.state === 'recover' && enemy.stateTimer > 0) {
      enemy.stateTimer = Math.max(0, enemy.stateTimer - step);
      if (enemy.stateTimer <= 0) enemy.state = 'chase';
    } else {
      enemy.fireTimer = Math.max(0, enemy.fireTimer - step);
      const canSee = droneHasLineOfSight(enemy, player, grid);
      if (!canSee) {
        enemy.fireTimer = Math.max(enemy.fireTimer, DRONE_FIRE_WINDUP + 0.05);
        enemy.state = 'chase';
        enemy.stateTimer = 0;
      } else if (enemy.fireTimer <= 0) {
        const aim = normalize(player.x - enemy.x, player.y - (enemy.y + DRONE_MUZZLE_OFFSET_Y));
        const dirX = aim.x === 0 && aim.y === 0 ? enemy.facing : aim.x;
        const dirY = aim.x === 0 && aim.y === 0 ? 0 : aim.y;
        fired = {
          kind: 'bolt',
          x: enemy.x,
          y: enemy.y + DRONE_MUZZLE_OFFSET_Y,
          vx: dirX * DRONE_BOLT_SPEED,
          vy: dirY * DRONE_BOLT_SPEED,
          radius: DRONE_BOLT_RADIUS,
          damage: DRONE_BOLT_DAMAGE,
          ttl: DRONE_BOLT_TTL,
        };
        enemy.fireTimer = DRONE_FIRE_RELOAD;
        enemy.state = 'recover';
        enemy.stateTimer = DRONE_RECOVER_TIME;
      } else if (enemy.fireTimer <= DRONE_FIRE_WINDUP) {
        enemy.state = 'windup';
        enemy.stateTimer = enemy.fireTimer;
      } else {
        enemy.state = 'chase';
        enemy.stateTimer = 0;
      }
    }
  } else {
    enemy.state = 'idle';
    enemy.stateTimer = 0;
    enemy.fireTimer = Math.max(enemy.fireTimer, 0.45);
    const hoverX = enemy.homeX + Math.cos(enemy.age * DRONE_HOVER_FREQ_X) * DRONE_HOVER_AMPLITUDE_X;
    const hoverY = enemy.homeY + Math.sin(enemy.age * DRONE_HOVER_FREQ_Y) * DRONE_HOVER_AMPLITUDE_Y;
    const toX = hoverX - enemy.x;
    const toY = hoverY - enemy.y;
    const toDist = Math.hypot(toX, toY);
    if (toDist > 1) {
      targetVx = (toX / toDist) * cfg.moveSpeed;
      targetVy = (toY / toDist) * cfg.moveSpeed;
    }
  }

  const accel = DRONE_ACCEL * step;
  enemy.vx = approach(enemy.vx, targetVx, accel);
  enemy.vy = approach(enemy.vy, targetVy, accel);
  enemy.x += enemy.vx * step;
  enemy.y += enemy.vy * step;
  enemy.grounded = false;
  return { meleeHitbox: null, projectiles: fired ? [fired] : [] };
}

function updateMoth(enemy: EnemyEntity, player: EnemyPlayerView, step: number): EnemyAiOutput {
  const dx = player.x - enemy.x;
  const dy = player.y - enemy.y;
  const distPlayerEnemy = Math.hypot(dx, dy);
  const distPlayerHome = Math.hypot(player.x - enemy.homeX, player.y - enemy.homeY);
  const distEnemyHome = Math.hypot(enemy.x - enemy.homeX, enemy.y - enemy.homeY);
  const aggro =
    player.alive &&
    distPlayerEnemy <= MOTH_AGGRO_PLAYER_DIST &&
    distPlayerHome <= MOTH_AGGRO_PLAYER_HOME_DIST &&
    distEnemyHome <= MOTH_AGGRO_ENEMY_HOME_DIST;

  if (aggro) {
    enemy.state = 'chase';
    enemy.stateTimer = 0;
    const dir = normalize(dx, dy);
    enemy.vx = approach(enemy.vx, dir.x * MOTH_CHASE_SPEED, MOTH_CHASE_ACCEL * step);
    enemy.vy = approach(
      enemy.vy,
      dir.y * MOTH_CHASE_SPEED +
        Math.sin(enemy.age * MOTH_CHASE_BOB_FREQ) * MOTH_CHASE_BOB_AMPLITUDE,
      MOTH_CHASE_ACCEL * step,
    );
    if (dx > MOTH_FACING_EPSILON) enemy.facing = 1;
    else if (dx < -MOTH_FACING_EPSILON) enemy.facing = -1;
  } else {
    enemy.state = 'idle';
    enemy.stateTimer = 0;
    const targetX =
      enemy.homeX + Math.cos(enemy.age * MOTH_HOVER_FREQ_X) * MOTH_HOVER_AMPLITUDE_X;
    const targetY =
      enemy.homeY + Math.sin(enemy.age * MOTH_HOVER_FREQ_Y) * MOTH_HOVER_AMPLITUDE_Y;
    const toX = targetX - enemy.x;
    const toY = targetY - enemy.y;
    const dist = Math.hypot(toX, toY);
    let targetVx = 0;
    let targetVy = 0;
    if (dist >= MOTH_HOVER_MIN_DIST) {
      targetVx = (toX / dist) * MOTH_HOVER_SPEED;
      targetVy = (toY / dist) * MOTH_HOVER_SPEED;
    }
    enemy.vx = approach(enemy.vx, targetVx, MOTH_HOVER_ACCEL * step);
    enemy.vy = approach(enemy.vy, targetVy, MOTH_HOVER_ACCEL * step);
  }

  enemy.x += enemy.vx * step;
  enemy.y += enemy.vy * step;
  enemy.grounded = false;
  return emptyOutput();
}

/**
 * Advance one enemy by dt seconds. Updates timers, position and state, and
 * returns melee hitboxes / projectile spawn requests for Simulation to apply.
 */
export function updateEnemyAi(
  enemy: EnemyEntity,
  player: EnemyPlayerView,
  grid: TileGrid,
  dt: number,
): EnemyAiOutput {
  if (!Number.isFinite(dt) || dt <= 0) return emptyOutput();
  const step = dt;

  enemy.age += step;
  enemy.hurtFlash = Math.max(0, enemy.hurtFlash - step);
  enemy.guardBrokenTimer = Math.max(0, enemy.guardBrokenTimer - step);
  enemy.attackCooldown = Math.max(0, enemy.attackCooldown - step);

  if (!enemy.alive || enemy.state === 'dead') {
    stepStunnedPhysics(enemy, grid, step);
    return emptyOutput();
  }

  if (enemy.state === 'hurt' || enemy.state === 'staggered') {
    enemy.stateTimer = Math.max(0, enemy.stateTimer - step);
    if (enemy.stateTimer <= 0) {
      enemy.state = 'idle';
      enemy.stateTimer = 0;
    }
    stepStunnedPhysics(enemy, grid, step);
    return emptyOutput();
  }

  if (enemy.type === 'crawler') return updateCrawler(enemy, player, grid, step);
  if (enemy.type === 'turret') return updateTurret(enemy, player, grid, step);
  if (enemy.type === 'drone') return updateDrone(enemy, player, grid, step);
  return updateMoth(enemy, player, step);
}

/** Pick the best light enemy to hook for the current aim direction, or null. */
export function findEnemyGrappleTarget(query: EnemyAimQuery): EnemyGrappleCandidate | null {
  const { originX, originY, dirX, dirY, range, cone, grid, enemies } = query;
  if (
    !Number.isFinite(originX) ||
    !Number.isFinite(originY) ||
    !Number.isFinite(dirX) ||
    !Number.isFinite(dirY) ||
    !Number.isFinite(range) ||
    !Number.isFinite(cone)
  ) {
    return null;
  }
  if (range <= 0 || cone < 0) return null;

  const aim = normalize(dirX, dirY);
  if (aim.x === 0 && aim.y === 0) return null;

  let best: EnemyGrappleCandidate | null = null;
  let bestAngle = Infinity;

  for (const enemy of enemies) {
    if (!enemy.alive || enemy.state === 'dead' || enemy.grapple !== 'light') continue;
    const point = getEnemyGrapplePoint(enemy);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const toX = point.x - originX;
    const toY = point.y - originY;
    const d = Math.hypot(toX, toY);
    if (!Number.isFinite(d) || d < GRAPPLE_MIN_DISTANCE || d > range + GRAPPLE_RANGE_EPSILON) {
      continue;
    }

    const uxToPoint = toX / d;
    const uyToPoint = toY / d;
    const dot = clamp(aim.x * uxToPoint + aim.y * uyToPoint, -1, 1);
    const angle = Math.acos(dot);
    if (angle > cone + GRAPPLE_CONE_EPSILON) continue;

    if (d > GRAPPLE_LOS_INSET) {
      const hit = raycastSolid(grid, originX, originY, toX, toY, d - GRAPPLE_LOS_INSET);
      if (hit !== null) continue;
    }

    if (best !== null) {
      if (angle > bestAngle + GRAPPLE_ANGLE_TIE_EPSILON) continue;
      if (
        Math.abs(angle - bestAngle) <= GRAPPLE_ANGLE_TIE_EPSILON &&
        d >= best.distance
      ) {
        continue;
      }
    }

    best = {
      kind: 'enemy',
      enemyId: enemy.id,
      x: point.x,
      y: point.y,
      distance: d,
      nx: -uxToPoint || 0,
      ny: -uyToPoint || 0,
      tx: Math.floor(point.x / grid.tileSize),
      ty: Math.floor(point.y / grid.tileSize),
    };
    bestAngle = angle;
  }

  return best;
}
