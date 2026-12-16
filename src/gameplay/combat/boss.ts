import type { BossKind, BossSpawn } from '../level/types';
import { clamp } from '../math';
import type { EnemyHitbox, EnemyPlayerView } from './enemies';

/** Display names by boss archetype (no proper nouns; functional labels only). */
export const BOSS_DISPLAY_NAMES: Readonly<Record<BossKind, string>> = Object.freeze({
  mossGuardian: '이끼 수호기계',
  steelSupervisor: '철골 감독기계',
});

export function bossKindOf(spawn: Pick<BossSpawn, 'kind'>): BossKind {
  return spawn.kind ?? 'mossGuardian';
}

export function getBossDisplayName(kind: BossKind): string {
  return BOSS_DISPLAY_NAMES[kind];
}

/**
 * M3 boss ("Moss Guardian") deterministic AI.
 * Pure TypeScript (no Phaser imports, no randomness, no wall clock).
 * See docs/m3-worklog.md "보스 계약" for the shared contract.
 *
 * The AI owns movement, pattern sequencing and attack spawn requests. Simulation
 * owns damage/HP (`hp`, `alive`), guard-break timers (`guardBrokenTimer`), hit
 * reactions (`hurtFlash`) and instantiating the returned projectiles/hitboxes.
 */

export type BossState =
  | 'intro'
  | 'idle'
  | 'windupVolley'
  | 'recoverVolley'
  | 'windupCharge'
  | 'charge'
  | 'chargeStun'
  | 'recoverCharge'
  | 'windupSlam'
  | 'slamJump'
  | 'recoverSlam'
  | 'phaseShift'
  | 'staggered'
  | 'dead';

export interface BossProjectileSpawn {
  kind: 'spore' | 'shockwave';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  ttl: number;
}

export type BossImpact = 'none' | 'chargeWall' | 'slamLand';

export interface BossAiOutput {
  meleeHitbox: EnemyHitbox | null;
  projectiles: BossProjectileSpawn[];
  impact: BossImpact;
}

export interface BossEntity {
  x: number;
  y: number;
  vx: number;
  vy: number;
  halfW: number;
  halfH: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  /** Archetype (drives display name and palette). */
  kind: BossKind;
  alive: boolean;
  phase: 1 | 2;
  state: BossState;
  stateTimer: number;
  actionCooldown: number;
  patternIndex: number;
  invulnTimer: number;
  hurtFlash: number;
  guardBrokenTimer: number;
  grounded: boolean;
  age: number;
  homeX: number;
  homeY: number;
  /** Arena bounds copied from the spawn for the AI. */
  floorY: number;
  minX: number;
  maxX: number;
  chargeRemaining: number;
}

// ---------------------------------------------------------------------------
// Tuning constants
// ---------------------------------------------------------------------------

export const BOSS_INTRO_TIME = 1.2;
export const BOSS_PHASE_SHIFT_TIME = 0.7;

/** HP fraction (inclusive) at or below which phase 2 begins. */
export const BOSS_PHASE2_HP_RATIO = 0.5;
export const BOSS_INTRO_END_COOLDOWN = 0.8;
export const BOSS_PHASE_SHIFT_END_COOLDOWN = 0.6;
export const BOSS_STAGGER_END_COOLDOWN = 0.6;
export const BOSS_CHARGE_STUN_END_COOLDOWN = 0.5;

export const BOSS_IDLE_SPEED = 34;
export const BOSS_IDLE_SPEED_PHASE2 = 46;

/** Facing tracks the player while remaining windup time exceeds this fraction of the total. */
export const BOSS_WINDUP_LOCK_FRACTION = 0.3;

export const BOSS_VOLLEY_WINDUP = 0.55;
export const BOSS_VOLLEY_WINDUP_PHASE2 = 0.4;
export const BOSS_VOLLEY_RECOVER = 0.5;
export const BOSS_VOLLEY_RECOVER_PHASE2 = 0.4;
export const BOSS_VOLLEY_COOLDOWN = 1.0;
export const BOSS_VOLLEY_COOLDOWN_PHASE2 = 0.65;
export const BOSS_VOLLEY_ORIGIN_OFFSET_Y = 6;
export const BOSS_VOLLEY_FAN_OFFSETS = [-0.3, 0, 0.3] as const;
export const BOSS_VOLLEY_FAN_OFFSETS_PHASE2 = [-0.5, -0.25, 0, 0.25, 0.5] as const;
export const BOSS_SPORE_SPEED = 92;
export const BOSS_SPORE_SPEED_PHASE2 = 105;
export const BOSS_SPORE_RADIUS = 3;
export const BOSS_SPORE_DAMAGE = 1;
export const BOSS_SPORE_TTL = 3.2;

export const BOSS_CHARGE_WINDUP = 0.65;
export const BOSS_CHARGE_WINDUP_PHASE2 = 0.5;
export const BOSS_CHARGE_SPEED = 240;
export const BOSS_CHARGE_SPEED_PHASE2 = 270;
export const BOSS_CHARGE_DISTANCE = 420;
export const BOSS_CHARGE_MAX_TIME = 2.0;
export const BOSS_CHARGE_HITBOX_OFFSET_X = 6;
export const BOSS_CHARGE_HITBOX_EXTRA_HALF_W = 4;
export const BOSS_CHARGE_DAMAGE = 1;
export const BOSS_CHARGE_KNOCKBACK = 210;
export const BOSS_CHARGE_STUN_TIME = 1.4;
export const BOSS_CHARGE_STUN_TIME_PHASE2 = 1.1;
export const BOSS_CHARGE_RECOVER = 0.45;
export const BOSS_CHARGE_RECOVER_COOLDOWN = 0.9;
export const BOSS_CHARGE_RECOVER_COOLDOWN_PHASE2 = 0.6;

export const BOSS_SLAM_WINDUP = 0.45;
export const BOSS_SLAM_WINDUP_PHASE2 = 0.36;
export const BOSS_SLAM_JUMP_SPEED = 300;
export const BOSS_SLAM_GRAVITY = 900;
export const BOSS_SLAM_RECOVER = 0.75;
export const BOSS_SLAM_RECOVER_PHASE2 = 0.55;
export const BOSS_SLAM_RECOVER_COOLDOWN = 0.85;
export const BOSS_SLAM_RECOVER_COOLDOWN_PHASE2 = 0.55;
export const BOSS_SHOCKWAVE_OFFSET_X = 6;
export const BOSS_SHOCKWAVE_OFFSET_Y = 6;
export const BOSS_SHOCKWAVE_SPEED = 130;
export const BOSS_SHOCKWAVE_SPEED_PHASE2 = 165;
export const BOSS_SHOCKWAVE_RADIUS = 4;
export const BOSS_SHOCKWAVE_DAMAGE = 1;
export const BOSS_SHOCKWAVE_TTL = 2.4;
export const BOSS_SHOCKWAVE_TTL_PHASE2 = 2.2;

/** Timer values at or below this are snapped to zero so X/60s timings stay frame-exact. */
const TIMER_EPSILON = 1e-9;

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function emptyOutput(): BossAiOutput {
  return { meleeHitbox: null, projectiles: [], impact: 'none' };
}

function decTimer(value: number, dt: number): number {
  const next = value - dt;
  return next <= TIMER_EPSILON ? 0 : next;
}

/** True when the player view is a usable target (alive and finite coordinates). */
function hasValidTarget(player: EnemyPlayerView): boolean {
  return player.alive && Number.isFinite(player.x) && Number.isFinite(player.y);
}

function faceTarget(boss: BossEntity, player: EnemyPlayerView): void {
  if (player.x > boss.x) boss.facing = 1;
  else if (player.x < boss.x) boss.facing = -1;
}

/** Clamp to arena bounds; snap to the arena floor while grounded. */
function enforceArena(boss: BossEntity): void {
  boss.x = clamp(boss.x, boss.minX, boss.maxX);
  if (boss.grounded) {
    boss.y = boss.floorY - boss.halfH;
    boss.vy = 0;
  }
}

function windupDuration(state: BossState, phase: 1 | 2): number {
  const p2 = phase === 2;
  switch (state) {
    case 'windupVolley':
      return p2 ? BOSS_VOLLEY_WINDUP_PHASE2 : BOSS_VOLLEY_WINDUP;
    case 'windupCharge':
      return p2 ? BOSS_CHARGE_WINDUP_PHASE2 : BOSS_CHARGE_WINDUP;
    case 'windupSlam':
      return p2 ? BOSS_SLAM_WINDUP_PHASE2 : BOSS_SLAM_WINDUP;
    default:
      return 0;
  }
}

function spawnVolley(
  boss: BossEntity,
  player: EnemyPlayerView,
  target: boolean,
): BossProjectileSpawn[] {
  const p2 = boss.phase === 2;
  const ox = boss.x;
  const oy = boss.y - BOSS_VOLLEY_ORIGIN_OFFSET_Y;
  const speed = p2 ? BOSS_SPORE_SPEED_PHASE2 : BOSS_SPORE_SPEED;
  const offsets = p2 ? BOSS_VOLLEY_FAN_OFFSETS_PHASE2 : BOSS_VOLLEY_FAN_OFFSETS;
  let baseAngle: number;
  if (target) {
    baseAngle = Math.atan2(player.y - oy, player.x - ox);
  } else {
    baseAngle = boss.facing === 1 ? 0 : Math.PI;
  }

  const projectiles: BossProjectileSpawn[] = [];
  for (const offset of offsets) {
    const angle = baseAngle + offset;
    projectiles.push({
      kind: 'spore',
      x: ox,
      y: oy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: BOSS_SPORE_RADIUS,
      damage: BOSS_SPORE_DAMAGE,
      ttl: BOSS_SPORE_TTL,
    });
  }
  return projectiles;
}

function spawnShockwaves(boss: BossEntity): BossProjectileSpawn[] {
  const p2 = boss.phase === 2;
  const speed = p2 ? BOSS_SHOCKWAVE_SPEED_PHASE2 : BOSS_SHOCKWAVE_SPEED;
  const ttl = p2 ? BOSS_SHOCKWAVE_TTL_PHASE2 : BOSS_SHOCKWAVE_TTL;
  const y = boss.floorY - BOSS_SHOCKWAVE_OFFSET_Y;
  const offset = boss.halfW + BOSS_SHOCKWAVE_OFFSET_X;
  return [
    {
      kind: 'shockwave',
      x: boss.x - offset,
      y,
      vx: -speed,
      vy: 0,
      radius: BOSS_SHOCKWAVE_RADIUS,
      damage: BOSS_SHOCKWAVE_DAMAGE,
      ttl,
    },
    {
      kind: 'shockwave',
      x: boss.x + offset,
      y,
      vx: speed,
      vy: 0,
      radius: BOSS_SHOCKWAVE_RADIUS,
      damage: BOSS_SHOCKWAVE_DAMAGE,
      ttl,
    },
  ];
}

function chargeHitbox(boss: BossEntity): EnemyHitbox {
  return {
    x: boss.x + boss.facing * BOSS_CHARGE_HITBOX_OFFSET_X,
    y: boss.y,
    halfW: boss.halfW + BOSS_CHARGE_HITBOX_EXTRA_HALF_W,
    halfH: boss.halfH,
    damage: BOSS_CHARGE_DAMAGE,
    knockbackX: boss.facing * BOSS_CHARGE_KNOCKBACK,
  };
}

/**
 * Advance an in-progress charge by dt. The boss is already in state 'charge'
 * with vx/stateTimer/chargeRemaining set. Emits the charge melee hitbox for
 * this step, and reports wall collisions / end of the charge.
 */
function stepCharge(boss: BossEntity, dt: number): BossAiOutput {
  const speed = boss.phase === 2 ? BOSS_CHARGE_SPEED_PHASE2 : BOSS_CHARGE_SPEED;
  boss.vx = boss.facing * speed;
  boss.vy = 0;
  boss.grounded = true;
  boss.y = boss.floorY - boss.halfH;

  const nextX = boss.x + boss.vx * dt;
  const remaining = boss.chargeRemaining - Math.abs(boss.vx) * dt;
  boss.chargeRemaining = remaining <= TIMER_EPSILON ? 0 : remaining;
  boss.stateTimer = decTimer(boss.stateTimer, dt);

  const hitMin = nextX <= boss.minX;
  const hitMax = nextX >= boss.maxX;
  if (hitMin || hitMax) {
    boss.x = hitMin ? boss.minX : boss.maxX;
    boss.vx = 0;
    boss.chargeRemaining = 0;
    boss.state = 'chargeStun';
    boss.stateTimer = boss.phase === 2 ? BOSS_CHARGE_STUN_TIME_PHASE2 : BOSS_CHARGE_STUN_TIME;
    boss.guardBrokenTimer = Math.max(boss.guardBrokenTimer, boss.stateTimer);
    return { meleeHitbox: chargeHitbox(boss), projectiles: [], impact: 'chargeWall' };
  }

  boss.x = nextX;

  if (boss.chargeRemaining <= 0 || boss.stateTimer <= 0) {
    boss.chargeRemaining = 0;
    boss.stateTimer = 0;
    boss.vx = 0;
    if (boss.guardBrokenTimer > 0) {
      boss.state = 'staggered';
    } else {
      boss.state = 'recoverCharge';
      boss.stateTimer = BOSS_CHARGE_RECOVER;
    }
  }

  return { meleeHitbox: chargeHitbox(boss), projectiles: [], impact: 'none' };
}

/**
 * Advance an in-progress slam jump by dt. The boss is already in state
 * 'slamJump' with vy set. Emits the two ground shockwaves on the landing step.
 */
function stepSlamJump(boss: BossEntity, dt: number): BossAiOutput {
  boss.vx = 0;
  boss.vy += BOSS_SLAM_GRAVITY * dt;
  boss.y += boss.vy * dt;

  const restY = boss.floorY - boss.halfH;
  if (boss.y >= restY) {
    boss.y = restY;
    boss.vy = 0;
    boss.grounded = true;
    boss.state = 'recoverSlam';
    boss.stateTimer = boss.phase === 2 ? BOSS_SLAM_RECOVER_PHASE2 : BOSS_SLAM_RECOVER;
    return { meleeHitbox: null, projectiles: spawnShockwaves(boss), impact: 'slamLand' };
  }

  boss.grounded = false;
  return emptyOutput();
}

function updateIdle(
  boss: BossEntity,
  player: EnemyPlayerView,
  target: boolean,
  dt: number,
): BossAiOutput {
  boss.stateTimer = 0;
  boss.vy = 0;
  boss.grounded = true;

  if (!target) {
    boss.vx = 0;
    enforceArena(boss);
    return emptyOutput();
  }

  faceTarget(boss, player);

  if (boss.actionCooldown <= 0) {
    const pattern = boss.patternIndex % 3;
    boss.patternIndex += 1;
    boss.state = pattern === 0 ? 'windupVolley' : pattern === 1 ? 'windupCharge' : 'windupSlam';
    boss.stateTimer = windupDuration(boss.state, boss.phase);
    boss.vx = 0;
    enforceArena(boss);
    return emptyOutput();
  }

  const speed = boss.phase === 2 ? BOSS_IDLE_SPEED_PHASE2 : BOSS_IDLE_SPEED;
  let dir = 0;
  if (player.x > boss.x) dir = 1;
  else if (player.x < boss.x) dir = -1;
  boss.vx = dir * speed;
  boss.x += boss.vx * dt;
  enforceArena(boss);
  return emptyOutput();
}

function updateWindup(
  boss: BossEntity,
  player: EnemyPlayerView,
  target: boolean,
  dt: number,
): BossAiOutput {
  const total = windupDuration(boss.state, boss.phase);
  boss.vx = 0;
  boss.vy = 0;
  boss.grounded = true;
  boss.stateTimer = decTimer(boss.stateTimer, dt);

  // Track the player during the first ~70% of the windup, then lock facing for
  // the final ~30% (the locked facing is the charge direction).
  if (target && boss.stateTimer > total * BOSS_WINDUP_LOCK_FRACTION) {
    faceTarget(boss, player);
  }

  if (boss.stateTimer > 0) {
    enforceArena(boss);
    return emptyOutput();
  }

  // Windup expired: transition and execute the attack's first step on this call.
  if (boss.state === 'windupVolley') {
    boss.state = 'recoverVolley';
    boss.stateTimer = boss.phase === 2 ? BOSS_VOLLEY_RECOVER_PHASE2 : BOSS_VOLLEY_RECOVER;
    const projectiles = spawnVolley(boss, player, target);
    enforceArena(boss);
    return { meleeHitbox: null, projectiles, impact: 'none' };
  }

  if (boss.state === 'windupCharge') {
    const speed = boss.phase === 2 ? BOSS_CHARGE_SPEED_PHASE2 : BOSS_CHARGE_SPEED;
    boss.state = 'charge';
    boss.stateTimer = BOSS_CHARGE_MAX_TIME;
    boss.chargeRemaining = BOSS_CHARGE_DISTANCE;
    boss.vx = boss.facing * speed;
    boss.vy = 0;
    boss.grounded = true;
    enforceArena(boss);
    const result = stepCharge(boss, dt);
    enforceArena(boss);
    return result;
  }

  // windupSlam
  boss.state = 'slamJump';
  boss.stateTimer = 0;
  boss.vx = 0;
  boss.vy = -BOSS_SLAM_JUMP_SPEED;
  boss.grounded = false;
  const result = stepSlamJump(boss, dt);
  enforceArena(boss);
  return result;
}

function updateRecover(boss: BossEntity, dt: number): BossAiOutput {
  boss.vx = 0;
  boss.vy = 0;
  boss.grounded = true;
  boss.stateTimer = decTimer(boss.stateTimer, dt);

  if (boss.stateTimer > 0) {
    enforceArena(boss);
    return emptyOutput();
  }

  boss.stateTimer = 0;
  const p2 = boss.phase === 2;

  if (boss.state === 'recoverVolley') {
    boss.state = 'idle';
    boss.actionCooldown = Math.max(
      boss.actionCooldown,
      p2 ? BOSS_VOLLEY_COOLDOWN_PHASE2 : BOSS_VOLLEY_COOLDOWN,
    );
  } else if (boss.state === 'recoverCharge') {
    if (boss.guardBrokenTimer > 0) {
      boss.state = 'staggered';
    } else {
      boss.state = 'idle';
      boss.actionCooldown = Math.max(
        boss.actionCooldown,
        p2 ? BOSS_CHARGE_RECOVER_COOLDOWN_PHASE2 : BOSS_CHARGE_RECOVER_COOLDOWN,
      );
    }
  } else if (boss.state === 'recoverSlam') {
    if (boss.guardBrokenTimer > 0) {
      boss.state = 'staggered';
    } else {
      boss.state = 'idle';
      boss.actionCooldown = Math.max(
        boss.actionCooldown,
        p2 ? BOSS_SLAM_RECOVER_COOLDOWN_PHASE2 : BOSS_SLAM_RECOVER_COOLDOWN,
      );
    }
  }

  enforceArena(boss);
  return emptyOutput();
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function createBoss(spawn: BossSpawn): BossEntity {
  return {
    x: spawn.x,
    y: spawn.y,
    vx: 0,
    vy: 0,
    halfW: spawn.halfW,
    halfH: spawn.halfH,
    facing: -1,
    hp: spawn.maxHp,
    maxHp: spawn.maxHp,
    kind: bossKindOf(spawn),
    alive: true,
    phase: 1,
    state: 'intro',
    stateTimer: BOSS_INTRO_TIME,
    actionCooldown: 0,
    patternIndex: 0,
    invulnTimer: BOSS_INTRO_TIME,
    hurtFlash: 0,
    guardBrokenTimer: 0,
    grounded: true,
    age: 0,
    homeX: spawn.x,
    homeY: spawn.y,
    floorY: spawn.floorY,
    minX: spawn.minX,
    maxX: spawn.maxX,
    chargeRemaining: 0,
  };
}

export function resetBoss(boss: BossEntity, spawn: BossSpawn): void {
  boss.x = spawn.x;
  boss.y = spawn.y;
  boss.vx = 0;
  boss.vy = 0;
  boss.halfW = spawn.halfW;
  boss.halfH = spawn.halfH;
  boss.facing = -1;
  boss.hp = spawn.maxHp;
  boss.maxHp = spawn.maxHp;
  boss.kind = bossKindOf(spawn);
  boss.alive = true;
  boss.phase = 1;
  boss.state = 'intro';
  boss.stateTimer = BOSS_INTRO_TIME;
  boss.actionCooldown = 0;
  boss.patternIndex = 0;
  boss.invulnTimer = BOSS_INTRO_TIME;
  boss.hurtFlash = 0;
  boss.guardBrokenTimer = 0;
  boss.grounded = true;
  boss.age = 0;
  boss.homeX = spawn.x;
  boss.homeY = spawn.y;
  boss.floorY = spawn.floorY;
  boss.minX = spawn.minX;
  boss.maxX = spawn.maxX;
  boss.chargeRemaining = 0;
}

/**
 * Advance the boss AI by dt seconds. Updates timers, position and state, and
 * returns melee hitboxes / projectile spawn requests / impact flags for
 * Simulation to apply. Invalid dt (non-finite or <= 0) is a pure no-op.
 */
export function updateBossAi(
  boss: BossEntity,
  player: EnemyPlayerView,
  dt: number,
): BossAiOutput {
  if (!Number.isFinite(dt) || dt <= 0) return emptyOutput();

  // Global timers tick at the start of every valid step.
  boss.age += dt;
  boss.hurtFlash = decTimer(boss.hurtFlash, dt);
  boss.invulnTimer = decTimer(boss.invulnTimer, dt);
  boss.guardBrokenTimer = decTimer(boss.guardBrokenTimer, dt);
  boss.actionCooldown = decTimer(boss.actionCooldown, dt);

  // Dead: only the death timer runs.
  if (!boss.alive || boss.state === 'dead') {
    boss.stateTimer = decTimer(boss.stateTimer, dt);
    boss.vx = 0;
    enforceArena(boss);
    return emptyOutput();
  }

  // Phase 2 transition: triggers once, interrupts any active state from the next step.
  if (boss.phase === 1 && boss.hp > 0 && boss.hp <= boss.maxHp * BOSS_PHASE2_HP_RATIO) {
    boss.phase = 2;
    boss.state = 'phaseShift';
    boss.stateTimer = BOSS_PHASE_SHIFT_TIME;
    boss.invulnTimer = Math.max(boss.invulnTimer, BOSS_PHASE_SHIFT_TIME);
    boss.vx = 0;
    boss.vy = 0;
    boss.grounded = true;
    boss.chargeRemaining = 0;
    enforceArena(boss);
    return emptyOutput();
  }

  // Intro: invulnerable entrance, no movement or attacks.
  if (boss.state === 'intro') {
    boss.vx = 0;
    boss.vy = 0;
    boss.grounded = true;
    boss.stateTimer = decTimer(boss.stateTimer, dt);
    if (boss.stateTimer <= 0) {
      boss.state = 'idle';
      boss.stateTimer = 0;
      boss.actionCooldown = Math.max(boss.actionCooldown, BOSS_INTRO_END_COOLDOWN);
    }
    enforceArena(boss);
    return emptyOutput();
  }

  // Phase-shift transition: invulnerable, no movement or attacks.
  if (boss.state === 'phaseShift') {
    boss.vx = 0;
    boss.vy = 0;
    boss.grounded = true;
    boss.stateTimer = decTimer(boss.stateTimer, dt);
    if (boss.stateTimer <= 0) {
      boss.state = 'idle';
      boss.stateTimer = 0;
      boss.actionCooldown = Math.max(boss.actionCooldown, BOSS_PHASE_SHIFT_END_COOLDOWN);
    }
    enforceArena(boss);
    return emptyOutput();
  }

  // Wall-impact stun: guard stays broken for the whole stun.
  if (boss.state === 'chargeStun') {
    boss.vx = 0;
    boss.vy = 0;
    boss.grounded = true;
    boss.stateTimer = decTimer(boss.stateTimer, dt);
    if (boss.stateTimer <= 0) {
      boss.state = 'idle';
      boss.stateTimer = 0;
      boss.actionCooldown = Math.max(boss.actionCooldown, BOSS_CHARGE_STUN_END_COOLDOWN);
      boss.guardBrokenTimer = 0;
    } else {
      boss.guardBrokenTimer = Math.max(boss.guardBrokenTimer, boss.stateTimer);
    }
    enforceArena(boss);
    return emptyOutput();
  }

  // Guard-broken stagger: waits for Simulation's guardBrokenTimer to run out.
  if (boss.state === 'staggered') {
    boss.vx = 0;
    boss.vy = 0;
    boss.grounded = true;
    boss.stateTimer = 0;
    if (boss.guardBrokenTimer <= 0) {
      boss.state = 'idle';
      boss.actionCooldown = Math.max(boss.actionCooldown, BOSS_STAGGER_END_COOLDOWN);
    }
    enforceArena(boss);
    return emptyOutput();
  }

  // Charge and slam jump finish their motion even if guard-broken mid-way.
  if (boss.state === 'charge') {
    const result = stepCharge(boss, dt);
    enforceArena(boss);
    return result;
  }

  if (boss.state === 'slamJump') {
    const result = stepSlamJump(boss, dt);
    enforceArena(boss);
    return result;
  }

  // Guard-break interruption for all remaining grounded states
  // (idle, windup*, recover*): cancels attacks immediately.
  if (boss.guardBrokenTimer > 0) {
    boss.state = 'staggered';
    boss.stateTimer = 0;
    boss.vx = 0;
    boss.vy = 0;
    boss.grounded = true;
    enforceArena(boss);
    return emptyOutput();
  }

  const target = hasValidTarget(player);

  switch (boss.state) {
    case 'idle':
      return updateIdle(boss, player, target, dt);
    case 'windupVolley':
    case 'windupCharge':
    case 'windupSlam':
      return updateWindup(boss, player, target, dt);
    case 'recoverVolley':
    case 'recoverCharge':
    case 'recoverSlam':
      return updateRecover(boss, dt);
    default:
      // Should be unreachable for a valid BossState; recover safely into idle.
      boss.state = 'idle';
      boss.stateTimer = 0;
      boss.vx = 0;
      boss.vy = 0;
      boss.grounded = true;
      enforceArena(boss);
      return emptyOutput();
  }
}
