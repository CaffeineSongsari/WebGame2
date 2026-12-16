import { moveAndCollide } from './collision/moveBody';
import { TileKind, type TileGrid } from './collision/TileGrid';
import {
  AIR_ATTACK_STALL,
  ATTACKS,
  COMBO_WINDOW,
  GROUND_ATTACK_FRICTION,
  GUARD_BREAK_TIME,
  MOMENTUM_WINDOW,
  PLAYER_DEATH_TIME,
  PLAYER_HURT_LOCK,
  PLAYER_HURTSTOP,
  PLAYER_IFRAME_TIME,
  PLAYER_KNOCKBACK_X,
  PLAYER_KNOCKBACK_Y,
  attackBreaksGuard,
  getAttackHitbox,
  hitboxesOverlap,
  momentumBonusDamage,
  type AttackDefinition,
} from './combat/attacks';
import { createBoss, resetBoss, updateBossAi, type BossEntity } from './combat/boss';
import {
  ENEMY_CONFIGS,
  ENEMY_GRAPPLE_CONE,
  ENEMY_GRAPPLE_RANGE,
  createEnemyEntities,
  findEnemyGrappleTarget,
  getEnemyGrapplePoint,
  resetEnemy,
  updateEnemyAi,
  type EnemyEntity,
  type EnemyPlayerView,
} from './combat/enemies';
import type {
  AimTarget,
  AttackPhase,
  AttackSnapshot,
  AttackStep,
  Hitbox,
  MomentumSnapshot,
  PlayerState,
  ProjectileSnapshot,
  RopeSnapshot,
  SimEvent,
} from './combat/state';
import {
  AIR_ACCEL,
  COYOTE_TIME,
  DASH_COOLDOWN,
  DASH_DURATION,
  DASH_END_SPEED,
  DASH_SPEED,
  FIXED_DT,
  GRAVITY,
  HOOK_ANCHOR_CONE,
  HOOK_ANCHOR_RANGE,
  HOOK_SURFACE_OFFSET,
  HOOK_SURFACE_RANGE,
  JUMP_BUFFER_TIME,
  JUMP_CUT_MULTIPLIER,
  JUMP_SPEED,
  MAX_FALL_SPEED,
  MAX_FRAME_DELTA,
  MAX_PLAYER_SPEED,
  MAX_STEPS_PER_FRAME,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  REEL_SPEED,
  ROPE_MAX_LENGTH,
  ROPE_MIN_LENGTH,
  RUN_ACCEL,
  RUN_DECEL,
  RUN_SPEED,
  SWING_PUMP_ACCEL,
} from './constants';
import { adjustRopeLength, applyRopeConstraint } from './grapple/rope';
import { findGrappleTarget } from './grapple/targeting';
import type { BossSpawn, LevelData } from './level/types';
import { approach, clamp, lerp, signOr } from './math';

export type {
  AimTarget,
  AimTargetKind,
  AttackPhase,
  AttackSnapshot,
  AttackStep,
  Hitbox,
  MomentumSnapshot,
  PlayerState,
  ProjectileSnapshot,
  RopeSnapshot,
  SimEvent,
} from './combat/state';

// --- M2 combat/enemy tuning (Simulation-level rules) -------------------------

/** How fast the rope auto-reels while hooked onto a light enemy (px/s). */
export const ENEMY_ZIP_REEL_SPEED = 240;
/** Minimum stagger applied to an attached enemy each step (seconds). */
export const ENEMY_GRAPPLE_STAGGER = 0.3;
/** Knockback multiplier for Momentum Slashes. */
export const MOMENTUM_KNOCKBACK_MULT = 1.35;
/** Extra enemy hitstun/hitstop for Momentum Slashes (seconds). */
export const MOMENTUM_HITSTUN_BONUS = 0.12;
export const MOMENTUM_HITSTOP_BONUS = 0.02;
/** Tiny hitstop when an armored enemy blocks an attack. */
export const BLOCKED_HITSTOP = 0.02;
/** Invulnerability granted on respawn (seconds). */
export const RESPAWN_IFRAME_TIME = 1.0;
/** Guard-broken stagger duration applied to the boss by finishers / Momentum Slashes. */
export const BOSS_GUARD_BREAK_TIME = 1.8;
/** Tiny hitstop when a player attack shatters a breakable obstacle tile. */
export const BREAKABLE_HITSTOP = 0.045;
/** Half extents of the hook pickup trigger around the player center (px). */
export const HOOK_PICKUP_HALF_W = 12;
export const HOOK_PICKUP_HALF_H = 16;
/** Half extents of a lore sign/terminal trigger around the player center (px). */
export const LORE_TRIGGER_HALF_W = 24;
export const LORE_TRIGGER_HALF_H = 24;
/** Trigger half extents for the manager-only authentication door. */
export const AUTH_DOOR_HALF_W = 28;
export const AUTH_DOOR_HALF_H = 40;
export const DEFAULT_MANAGER_DOOR_LABEL = '관리자 전용';
export const DEFAULT_MANAGER_DOOR_MESSAGE = '관리자 인증 — 접근 허용';

/** One rendered frame worth of player intent, sampled from InputService. */
export interface FrameInput {
  /** -1 left, +1 right. Analog values in between are allowed. */
  moveX: number;
  /** -1 reel in (shorter rope), +1 reel out. */
  reel: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  dashPressed: boolean;
  grapplePressed: boolean;
  grappleHeld: boolean;
  /** Attack press edge (J / left click / gamepad X). */
  attackPressed: boolean;
  respawnPressed: boolean;
  /** Aim direction; a zero vector falls back to the facing direction. */
  aimX: number;
  aimY: number;
}

export function makeFrameInput(overrides: Partial<FrameInput> = {}): FrameInput {
  return {
    moveX: 0,
    reel: 0,
    jumpPressed: false,
    jumpHeld: false,
    dashPressed: false,
    grapplePressed: false,
    grappleHeld: false,
    attackPressed: false,
    respawnPressed: false,
    aimX: 0,
    aimY: 0,
    ...overrides,
  };
}

export interface PlayerSnapshot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  state: PlayerState;
  grounded: boolean;
  rope: RopeSnapshot;
  /** Current aim preview target (null while attached, stunned or when nothing is aimable). */
  target: AimTarget | null;
  /** True once the hook part is held. Always true on levels without a hookPickup. */
  hasHook: boolean;
  /** Short objective line shown in the HUD after the hook pickup (null when none). */
  objective: string | null;
  /** True once the manager-only door has authenticated the player. */
  authDoorOpen: boolean;
  coyote: number;
  jumpBuffer: number;
  dashCooldown: number;
  dashTimeLeft: number;
  airDashAvailable: boolean;
  checkpointIndex: number;
  elapsed: number;
  finished: boolean;
  finishTime: number | null;
  hp: number;
  maxHp: number;
  /** Remaining invulnerability (seconds). */
  invuln: number;
  /** Remaining hit-stun lock (seconds). */
  hurtTimer: number;
  /** Remaining death timer (seconds); > 0 while dead and waiting to respawn. */
  deadTimer: number;
  attack: AttackSnapshot;
  momentum: MomentumSnapshot;
  /** Remaining global hitstop (seconds). */
  hitstop: number;
}

export interface SimulationOptions {
  /** Player max HP, normally saveData.progress.maxHp (default 5). */
  maxHp?: number;
  /** Starting/initial checkpoint index (0 = stage spawn; used when continuing from a saved checkpoint). */
  startCheckpointIndex?: number;
}

const TILE_EPSILON = 1e-4;

/**
 * Pure fixed-timestep simulation of the player, grapple, combat, enemies,
 * projectiles and level. No Phaser dependencies: StageScene feeds FrameInput
 * and renders snapshots + enemy/projectile lists.
 *
 * Frame lifecycle:
 *   advance(frameDtSeconds, input) accumulates time and runs 0..N fixed steps.
 *   Press edges are latched until the next fixed step consumes them, so fast
 *   taps are never lost on high-refresh displays. Held/axis values apply to
 *   every step of the frame. Hitstop freezes all timers/actors for a few steps.
 */
export class Simulation {
  private readonly level: LevelData;
  private readonly grid: TileGrid;
  private readonly dt: number;
  private readonly initialCheckpointIndex: number;
  private readonly snap: PlayerSnapshot;

  private readonly enemies: EnemyEntity[];
  private readonly bossSpawn: BossSpawn | null;
  private readonly boss: BossEntity | null;
  private projectiles: ProjectileSnapshot[] = [];
  private nextProjectileId = 1;

  private prevX: number;
  private prevY: number;
  private accumulator = 0;
  private lastSteps = 0;
  /** Lore ids already shown during this run (cleared by a full reset, kept on respawn). */
  private readonly triggeredLore = new Set<string>();

  private pendingJump = false;
  private pendingDash = false;
  private pendingGrapple = false;
  private pendingAttack = false;
  private pendingRespawn = false;

  private heldMoveX = 0;
  private heldReel = 0;
  private heldJump = false;
  private heldGrapple = false;
  private heldAimX = 0;
  private heldAimY = 0;

  private dashActive = false;
  private dashDir: 1 | -1 = 1;
  private jumpCutAvailable = false;

  // Player attack state machine.
  private atkStep: 0 | AttackStep = 0;
  private atkPhase: AttackPhase = 'none';
  private atkPhaseTimer = 0;
  private atkPhaseTotal = 0;
  private atkMomentum = false;
  private atkMomentumSpeed = 0;
  private atkBuffered = false;
  private atkHitbox: Hitbox | null = null;
  private readonly atkHitIds = new Set<number>();
  private atkBossHit = false;
  private comboNextStep: AttackStep = 1;
  private comboWindowTimer = 0;

  // Momentum Slash availability after releasing the hook.
  private momentumSpeed = 0;
  private momentumTimer = 0;

  private hitstopTimer = 0;

  private events: SimEvent[] = [];

  constructor(level: LevelData, fixedDt = FIXED_DT, options: SimulationOptions = {}) {
    this.level = level;
    this.grid = level.grid;
    this.dt = fixedDt;
    const maxHp = Math.max(1, Math.floor(options.maxHp ?? 5));
    this.initialCheckpointIndex = clamp(
      Math.floor(options.startCheckpointIndex ?? 0),
      0,
      Math.max(0, level.checkpoints.length - 1),
    );
    this.enemies = createEnemyEntities(level.enemies);
    this.bossSpawn = level.boss ?? null;
    this.boss = this.bossSpawn ? createBoss(this.bossSpawn) : null;
    this.snap = {
      x: level.spawn.x,
      y: level.spawn.y,
      vx: 0,
      vy: 0,
      facing: 1,
      state: 'grounded',
      grounded: true,
      rope: {
        attached: false,
        anchorX: 0,
        anchorY: 0,
        length: 0,
        taut: false,
        targetKind: null,
        anchorTileX: -1,
        anchorTileY: -1,
        enemyId: null,
      },
      target: null,
      hasHook: !level.hookPickup,
      objective: null,
      authDoorOpen: false,
      coyote: 0,
      jumpBuffer: 0,
      dashCooldown: 0,
      dashTimeLeft: 0,
      airDashAvailable: true,
      checkpointIndex: 0,
      elapsed: 0,
      finished: false,
      finishTime: null,
      hp: maxHp,
      maxHp,
      invuln: 0,
      hurtTimer: 0,
      deadTimer: 0,
      attack: {
        active: false,
        step: 0,
        phase: 'none',
        timer: 0,
        total: 0,
        momentum: false,
        momentumSpeed: 0,
        hitbox: null,
      },
      momentum: { ready: false, speed: 0, timeLeft: 0, bonus: 0 },
      hitstop: 0,
    };
    this.prevX = level.spawn.x;
    this.prevY = level.spawn.y;
    this.resetRunInternal();
  }

  /** Full reset to the start checkpoint and a zeroed timer. Does not emit events. */
  resetRun(): void {
    this.resetRunInternal();
  }

  /** Advance the simulation by one rendered frame. */
  advance(frameDtSeconds: number, input: FrameInput): void {
    if (input.jumpPressed) this.pendingJump = true;
    if (input.dashPressed) this.pendingDash = true;
    if (input.grapplePressed) this.pendingGrapple = true;
    if (input.attackPressed) this.pendingAttack = true;
    if (input.respawnPressed) this.pendingRespawn = true;

    this.heldMoveX = clamp(input.moveX, -1, 1);
    this.heldReel = clamp(input.reel, -1, 1);
    this.heldJump = input.jumpHeld;
    this.heldGrapple = input.grappleHeld;
    this.heldAimX = input.aimX;
    this.heldAimY = input.aimY;

    if (this.snap.finished) {
      this.accumulator = 0;
      this.lastSteps = 0;
      if (this.pendingRespawn) {
        this.clearPendingPresses();
        this.resetRunInternal();
        this.emit({ type: 'respawn', reason: 'manual' });
      } else {
        this.clearPendingPresses();
      }
      return;
    }

    const frameDt = Number.isFinite(frameDtSeconds)
      ? clamp(frameDtSeconds, 0, MAX_FRAME_DELTA)
      : 0;
    this.accumulator += frameDt;

    let steps = 0;
    while (this.accumulator >= this.dt - 1e-9 && steps < MAX_STEPS_PER_FRAME) {
      this.accumulator = Math.max(0, this.accumulator - this.dt);
      this.step();
      steps += 1;
      if (this.snap.finished) {
        this.accumulator = 0;
        break;
      }
    }
    if (steps === MAX_STEPS_PER_FRAME && this.accumulator > this.dt) {
      // A stalled tab must not cause a spiral of death: drop excess time.
      this.accumulator %= this.dt;
    }
    this.lastSteps = steps;
  }

  getState(): Readonly<PlayerSnapshot> {
    return this.snap;
  }

  getEnemies(): readonly EnemyEntity[] {
    return this.enemies;
  }

  getProjectiles(): readonly ProjectileSnapshot[] {
    return this.projectiles;
  }

  /** Active boss entity for boss stages, or null for regular stages. */
  getBoss(): BossEntity | null {
    return this.boss;
  }

  /** 0..1 interpolation factor between the previous and current fixed step. */
  getAlpha(): number {
    return clamp(this.accumulator / this.dt, 0, 1);
  }

  getRenderPosition(alpha = this.getAlpha()): { x: number; y: number } {
    return {
      x: lerp(this.prevX, this.snap.x, alpha),
      y: lerp(this.prevY, this.snap.y, alpha),
    };
  }

  /** Number of fixed steps executed by the most recent advance() call. */
  getLastStepCount(): number {
    return this.lastSteps;
  }

  getLevel(): LevelData {
    return this.level;
  }

  drainEvents(): SimEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  // --- internal helpers ------------------------------------------------------

  private emit(event: SimEvent): void {
    this.events.push(event);
  }

  private clearPendingPresses(): void {
    this.pendingJump = false;
    this.pendingDash = false;
    this.pendingGrapple = false;
    this.pendingAttack = false;
    this.pendingRespawn = false;
  }

  private syncAttackSnapshot(): void {
    const s = this.snap;
    const a = s.attack;
    const active = this.atkStep !== 0;
    if (!active || this.atkPhase !== 'active') this.atkHitbox = null;
    a.active = active;
    a.step = this.atkStep;
    a.phase = active ? this.atkPhase : 'none';
    a.timer = active ? Math.max(0, this.atkPhaseTimer) : 0;
    a.total = active ? this.atkPhaseTotal : 0;
    a.momentum = active && this.atkMomentum;
    a.momentumSpeed = active && this.atkMomentum ? this.atkMomentumSpeed : 0;
    a.hitbox = active && this.atkPhase === 'active' ? this.atkHitbox : null;
  }

  private syncMomentumSnapshot(): void {
    const m = this.snap.momentum;
    const bonus = this.momentumTimer > 0 ? momentumBonusDamage(this.momentumSpeed) : 0;
    m.ready = bonus > 0;
    m.speed = this.momentumSpeed;
    m.timeLeft = this.momentumTimer;
    m.bonus = bonus;
  }

  private syncState(): void {
    const s = this.snap;
    if (s.deadTimer > 0) s.state = 'dead';
    else if (s.hurtTimer > 0) s.state = 'hurt';
    else if (this.atkStep !== 0) s.state = 'attacking';
    else if (this.dashActive) s.state = 'dashing';
    else if (s.rope.attached) s.state = 'swinging';
    else if (s.grounded) s.state = 'grounded';
    else s.state = 'airborne';
  }

  private syncView(): void {
    this.snap.hitstop = this.hitstopTimer;
    this.syncAttackSnapshot();
    this.syncMomentumSnapshot();
    this.syncState();
  }

  private clearAttack(): void {
    this.atkStep = 0;
    this.atkPhase = 'none';
    this.atkPhaseTimer = 0;
    this.atkPhaseTotal = 0;
    this.atkMomentum = false;
    this.atkMomentumSpeed = 0;
    this.atkBuffered = false;
    this.atkHitbox = null;
    this.atkHitIds.clear();
    this.atkBossHit = false;
    this.comboWindowTimer = 0;
    this.comboNextStep = 1;
  }

  private clearMomentum(): void {
    this.momentumTimer = 0;
    this.momentumSpeed = 0;
  }

  private resetEnemiesAndProjectiles(): void {
    for (const enemy of this.enemies) resetEnemy(enemy);
    this.projectiles = [];
    this.nextProjectileId = 1;
  }

  private resetRopeFields(): void {
    const rope = this.snap.rope;
    rope.attached = false;
    rope.taut = false;
    rope.targetKind = null;
    rope.anchorTileX = -1;
    rope.anchorTileY = -1;
    rope.enemyId = null;
    rope.length = 0;
    rope.anchorX = 0;
    rope.anchorY = 0;
  }

  /** Whether a run starting at `checkpointIndex` already holds the hook. */
  private hookAvailableAtCheckpoint(checkpointIndex: number): boolean {
    if (!this.level.hookPickup) return true;
    const checkpoint = this.level.checkpoints[checkpointIndex];
    return checkpoint?.hookCollected ?? checkpointIndex > 0;
  }

  private resetRunInternal(): void {
    const s = this.snap;
    this.grid.restoreBreakables();
    this.triggeredLore.clear();
    const spawn = this.level.checkpoints[this.initialCheckpointIndex] ?? this.level.spawn;
    const startsWithHook = this.hookAvailableAtCheckpoint(this.initialCheckpointIndex);
    s.x = spawn.x;
    s.y = spawn.y;
    s.vx = 0;
    s.vy = 0;
    s.facing = 1;
    s.grounded = true;
    s.rope.attached = false;
    s.target = null;
    s.hasHook = startsWithHook;
    s.objective = startsWithHook ? (this.level.hookPickup?.objective ?? null) : null;
    s.authDoorOpen = false;
    s.coyote = COYOTE_TIME;
    s.jumpBuffer = 0;
    s.dashCooldown = 0;
    s.dashTimeLeft = 0;
    s.airDashAvailable = true;
    s.checkpointIndex = this.initialCheckpointIndex;
    s.elapsed = 0;
    s.finished = false;
    s.finishTime = null;
    s.hp = s.maxHp;
    s.invuln = 0;
    s.hurtTimer = 0;
    s.deadTimer = 0;
    this.resetRopeFields();
    this.resetEnemiesAndProjectiles();
    if (this.boss && this.bossSpawn) resetBoss(this.boss, this.bossSpawn);

    this.prevX = spawn.x;
    this.prevY = spawn.y;
    this.accumulator = 0;
    this.lastSteps = 0;
    this.dashActive = false;
    this.jumpCutAvailable = false;
    this.hitstopTimer = 0;
    this.clearAttack();
    this.clearMomentum();
    this.clearPendingPresses();
    this.heldMoveX = 0;
    this.heldReel = 0;
    this.heldJump = false;
    this.heldGrapple = false;
    this.heldAimX = 0;
    this.heldAimY = 0;
    this.syncView();
  }

  private respawnAtCheckpoint(reason: 'hazard' | 'fall' | 'death'): void {
    const s = this.snap;
    const checkpoint = this.level.checkpoints[s.checkpointIndex] ?? this.level.spawn;
    this.detachRope(false, { grantMomentum: false });
    this.clearAttack();
    this.clearMomentum();
    this.dashActive = false;
    this.jumpCutAvailable = false;
    s.x = checkpoint.x;
    s.y = checkpoint.y;
    s.vx = 0;
    s.vy = 0;
    s.grounded = true;
    s.coyote = COYOTE_TIME;
    s.jumpBuffer = 0;
    s.dashTimeLeft = 0;
    s.airDashAvailable = true;
    s.target = null;
    s.hp = s.maxHp;
    s.invuln = RESPAWN_IFRAME_TIME;
    s.hurtTimer = 0;
    s.deadTimer = 0;
    this.hitstopTimer = 0;
    this.prevX = s.x;
    this.prevY = s.y;
    this.resetEnemiesAndProjectiles();
    if (this.boss && this.bossSpawn) resetBoss(this.boss, this.bossSpawn);
    this.syncView();
    this.emit({ type: 'respawn', reason });
  }

  private attachRope(target: AimTarget): void {
    const s = this.snap;
    const distance = Math.hypot(target.x - s.x, target.y - s.y);
    const enemyId = target.kind === 'enemy' ? (target.enemyId ?? null) : null;
    s.rope.attached = true;
    s.rope.anchorX = target.x;
    s.rope.anchorY = target.y;
    s.rope.length = clamp(distance, ROPE_MIN_LENGTH, ROPE_MAX_LENGTH);
    s.rope.taut = false;
    s.rope.targetKind = target.kind;
    s.rope.anchorTileX = target.tx;
    s.rope.anchorTileY = target.ty;
    s.rope.enemyId = enemyId;
    s.target = null;
    this.jumpCutAvailable = false;
    if (enemyId !== null) {
      const enemy = this.enemies.find((candidate) => candidate.id === enemyId);
      if (enemy && enemy.alive) {
        enemy.state = 'staggered';
        enemy.stateTimer = Math.max(enemy.stateTimer, ENEMY_GRAPPLE_STAGGER);
      }
    }
    this.emit({ type: 'attach', targetKind: target.kind, ...(enemyId !== null ? { enemyId } : {}) });
  }

  private detachRope(emitEvent: boolean, options: { grantMomentum?: boolean } = {}): void {
    const s = this.snap;
    if (!s.rope.attached) return;
    const grantMomentum = options.grantMomentum ?? true;
    s.rope.attached = false;
    s.rope.taut = false;
    s.rope.targetKind = null;
    s.rope.anchorTileX = -1;
    s.rope.anchorTileY = -1;
    s.rope.enemyId = null;
    if (grantMomentum) {
      const speed = Math.hypot(s.vx, s.vy);
      if (momentumBonusDamage(speed) > 0) {
        this.momentumSpeed = speed;
        this.momentumTimer = MOMENTUM_WINDOW;
      } else {
        this.clearMomentum();
      }
      this.syncMomentumSnapshot();
    }
    if (emitEvent) this.emit({ type: 'release' });
  }

  /** Collect the fallen hook part when the player walks over it. */
  private updateHookPickup(): void {
    const s = this.snap;
    const pickup = this.level.hookPickup;
    if (!pickup || s.hasHook) return;
    if (
      Math.abs(s.x - pickup.x) <= HOOK_PICKUP_HALF_W &&
      Math.abs(s.y - pickup.y) <= HOOK_PICKUP_HALF_H
    ) {
      s.hasHook = true;
      s.objective = pickup.objective ?? null;
      this.emit({
        type: 'hookPickup',
        x: pickup.x,
        y: pickup.y,
        objective: pickup.objective ?? null,
      });
    }
  }

  /** Fire environmental sign/terminal lines the first time the player walks past. */
  private updateLoreTriggers(): void {
    const lore = this.level.lore;
    if (!lore || lore.length === 0) return;
    const s = this.snap;
    for (const trigger of lore) {
      if (this.triggeredLore.has(trigger.id)) continue;
      if (
        Math.abs(s.x - trigger.x) > LORE_TRIGGER_HALF_W ||
        Math.abs(s.y - trigger.y) > LORE_TRIGGER_HALF_H
      ) {
        continue;
      }
      this.triggeredLore.add(trigger.id);
      this.emit({
        type: 'lore',
        id: trigger.id,
        kind: trigger.kind,
        text: trigger.text,
        x: trigger.x,
        y: trigger.y,
      });
    }
  }

  /** Authenticate and open the manager-only door once the player reaches it. */
  private updateManagerDoor(): void {
    const s = this.snap;
    const door = this.level.managerDoor;
    if (!door || s.authDoorOpen) return;
    if (
      Math.abs(s.x - door.x) > AUTH_DOOR_HALF_W ||
      Math.abs(s.y - door.y) > AUTH_DOOR_HALF_H
    ) {
      return;
    }
    s.authDoorOpen = true;
    this.emit({
      type: 'authDoor',
      x: door.x,
      y: door.y,
      label: door.label ?? DEFAULT_MANAGER_DOOR_LABEL,
      message: door.message ?? DEFAULT_MANAGER_DOOR_MESSAGE,
    });
  }

  private overlapsTile(kind: TileKind): boolean {
    const s = this.snap;
    const ts = this.grid.tileSize;
    const left = s.x - PLAYER_HALF_W + TILE_EPSILON;
    const right = s.x + PLAYER_HALF_W - TILE_EPSILON;
    const top = s.y - PLAYER_HALF_H + TILE_EPSILON;
    const bottom = s.y + PLAYER_HALF_H - TILE_EPSILON;
    const minTx = Math.floor(left / ts);
    const maxTx = Math.floor(right / ts);
    const minTy = Math.floor(top / ts);
    const maxTy = Math.floor(bottom / ts);
    for (let ty = minTy; ty <= maxTy; ty += 1) {
      for (let tx = minTx; tx <= maxTx; tx += 1) {
        if (this.grid.tileAt(tx, ty) === kind) return true;
      }
    }
    return false;
  }

  private updateAimTarget(): void {
    const s = this.snap;
    if (!s.hasHook || s.rope.attached || s.deadTimer > 0 || s.hurtTimer > 0) {
      s.target = null;
      return;
    }
    let aimX = this.heldAimX;
    let aimY = this.heldAimY;
    if (Math.hypot(aimX, aimY) < 1e-6) {
      aimX = s.facing;
      aimY = 0;
    }
    const enemyTarget = findEnemyGrappleTarget({
      originX: s.x,
      originY: s.y,
      dirX: aimX,
      dirY: aimY,
      range: ENEMY_GRAPPLE_RANGE,
      cone: ENEMY_GRAPPLE_CONE,
      grid: this.grid,
      enemies: this.enemies,
    });
    if (enemyTarget) {
      s.target = enemyTarget;
      return;
    }
    const gridTarget = findGrappleTarget({
      grid: this.grid,
      originX: s.x,
      originY: s.y,
      dirX: aimX,
      dirY: aimY,
      surfaceRange: HOOK_SURFACE_RANGE,
      anchorRange: HOOK_ANCHOR_RANGE,
      anchorCone: HOOK_ANCHOR_CONE,
      surfaceOffset: HOOK_SURFACE_OFFSET,
    });
    s.target = gridTarget ? { ...gridTarget } : null;
  }

  // --- attack state machine --------------------------------------------------

  private updateAttackTimeline(dt: number): void {
    if (this.atkStep === 0) return;
    this.atkPhaseTimer -= dt;
    if (this.atkPhaseTimer > 0) return;
    const step = this.atkStep;
    const def = ATTACKS[step];
    if (this.atkPhase === 'startup') {
      this.atkPhase = 'active';
      this.atkPhaseTimer = def.active;
      this.atkPhaseTotal = def.active;
      this.atkHitIds.clear();
      this.atkBossHit = false;
    } else if (this.atkPhase === 'active') {
      this.atkPhase = 'recovery';
      this.atkPhaseTimer = def.recovery;
      this.atkPhaseTotal = def.recovery;
      this.atkHitbox = null;
    } else {
      // Recovery finished: attack ends and opens the combo window.
      this.atkStep = 0;
      this.atkPhase = 'none';
      this.atkPhaseTimer = 0;
      this.atkPhaseTotal = 0;
      this.atkMomentum = false;
      this.atkMomentumSpeed = 0;
      this.atkBuffered = false;
      this.atkHitbox = null;
      this.atkHitIds.clear();
      this.atkBossHit = false;
      this.comboNextStep = (step < 3 ? step + 1 : 1) as AttackStep;
      this.comboWindowTimer = COMBO_WINDOW;
    }
  }

  private startAttack(step: AttackStep): void {
    const s = this.snap;
    const def = ATTACKS[step];
    this.atkStep = step;
    this.atkPhase = 'startup';
    this.atkPhaseTimer = def.startup;
    this.atkPhaseTotal = def.startup;
    this.atkHitIds.clear();
    this.atkBossHit = false;
    this.atkHitbox = null;
    this.atkBuffered = false;
    this.comboWindowTimer = 0;
    this.comboNextStep = 1;

    if (this.momentumTimer > 0 && momentumBonusDamage(this.momentumSpeed) > 0) {
      this.atkMomentum = true;
      this.atkMomentumSpeed = this.momentumSpeed;
      this.clearMomentum();
    } else {
      this.atkMomentum = false;
      this.atkMomentumSpeed = 0;
    }

    if (this.dashActive) {
      this.dashActive = false;
      s.dashTimeLeft = 0;
    }
    if (!s.rope.attached) {
      if (s.grounded) {
        s.vx = s.facing * def.lungeSpeed;
      } else if (s.vy > 0) {
        s.vy *= AIR_ATTACK_STALL;
      }
    }
    this.emit({ type: 'attack', step, momentum: this.atkMomentum });
  }

  private resolvePlayerAttackHit(enemy: EnemyEntity, def: AttackDefinition): void {
    const s = this.snap;
    const momentum = this.atkMomentum;
    const guardBreakMove = attackBreaksGuard(def.step, momentum);
    const knockDir: 1 | -1 = s.facing;
    const bonus = momentum ? momentumBonusDamage(this.atkMomentumSpeed) : 0;

    const armorActive = enemy.guarded && enemy.guardBrokenTimer <= 0;
    if (armorActive && !guardBreakMove) {
      // Armored block: no damage, no knockback, tiny hitstop/spark only.
      enemy.hurtFlash = Math.max(enemy.hurtFlash, 0.06);
      this.hitstopTimer = Math.max(this.hitstopTimer, BLOCKED_HITSTOP);
      this.emit({
        type: 'hit',
        x: enemy.x,
        y: enemy.y,
        enemyId: enemy.id,
        enemyType: enemy.type,
        damage: 0,
        bonus: 0,
        momentum,
        guardBroken: false,
        blocked: true,
        killed: false,
        dirX: knockDir,
      });
      return;
    }

    const breaksGuardNow = guardBreakMove && armorActive;
    if (guardBreakMove && enemy.guarded) {
      enemy.guardBrokenTimer = Math.max(enemy.guardBrokenTimer, GUARD_BREAK_TIME);
    }

    const damage = def.damage + bonus;
    enemy.hp = Math.max(0, enemy.hp - damage);
    enemy.hurtFlash = 0.14;
    const killed = enemy.hp <= 0;
    const kbMult = momentum ? MOMENTUM_KNOCKBACK_MULT : 1;
    const hitstun = def.hitstun + (momentum ? MOMENTUM_HITSTUN_BONUS : 0);

    if (enemy.type === 'crawler') {
      enemy.vx = knockDir * def.knockbackX * kbMult;
      enemy.vy = -def.knockbackY * kbMult;
    } else if (enemy.type === 'moth') {
      enemy.vx = knockDir * def.knockbackX * kbMult * 0.9;
      enemy.vy = -(40 + def.knockbackY) * kbMult;
    } else {
      enemy.vx = 0;
      enemy.vy = 0;
    }

    if (killed) {
      enemy.alive = false;
      enemy.state = 'dead';
      enemy.stateTimer = 0.3;
      enemy.vx *= 0.6;
      enemy.vy = Math.min(enemy.vy, -40);
      if (s.rope.attached && s.rope.enemyId === enemy.id) {
        this.detachRope(false, { grantMomentum: false });
      }
    } else {
      enemy.state = 'hurt';
      enemy.stateTimer = hitstun;
    }

    this.hitstopTimer = Math.max(
      this.hitstopTimer,
      def.hitstop + (momentum ? MOMENTUM_HITSTOP_BONUS : 0),
    );
    this.emit({
      type: 'hit',
      x: enemy.x,
      y: enemy.y,
      enemyId: enemy.id,
      enemyType: enemy.type,
      damage,
      bonus,
      momentum,
      guardBroken: breaksGuardNow,
      blocked: false,
      killed,
      dirX: knockDir,
    });
    if (killed) {
      this.emit({ type: 'enemyDied', enemyId: enemy.id, enemyType: enemy.type, x: enemy.x, y: enemy.y });
    }
  }

  private resolvePlayerAttackHits(): void {
    this.atkHitbox = null;
    if (this.atkStep === 0 || this.atkPhase !== 'active') return;
    const s = this.snap;
    const def = ATTACKS[this.atkStep];
    const hitbox = getAttackHitbox(this.atkStep, s.x, s.y, s.facing, this.atkMomentum);
    this.atkHitbox = hitbox;
    for (const enemy of this.enemies) {
      if (!enemy.alive || this.atkHitIds.has(enemy.id)) continue;
      const enemyBox: Hitbox = { x: enemy.x, y: enemy.y, halfW: enemy.halfW, halfH: enemy.halfH };
      if (!hitboxesOverlap(hitbox, enemyBox)) continue;
      this.atkHitIds.add(enemy.id);
      this.resolvePlayerAttackHit(enemy, def);
    }
    const boss = this.boss;
    if (boss && boss.alive && !this.atkBossHit) {
      const bossBox: Hitbox = { x: boss.x, y: boss.y, halfW: boss.halfW, halfH: boss.halfH };
      if (hitboxesOverlap(hitbox, bossBox)) {
        this.atkBossHit = true;
        this.resolveBossHit(boss, def);
      }
    }
    this.resolveAttackBreakables(hitbox);
  }

  /** Any active attack hitbox shatters overlapping Breakable tiles. */
  private resolveAttackBreakables(hitbox: Hitbox): void {
    const ts = this.grid.tileSize;
    const minTx = Math.floor((hitbox.x - hitbox.halfW) / ts);
    const maxTx = Math.floor((hitbox.x + hitbox.halfW) / ts);
    const minTy = Math.floor((hitbox.y - hitbox.halfH) / ts);
    const maxTy = Math.floor((hitbox.y + hitbox.halfH) / ts);
    const tiles: { tx: number; ty: number }[] = [];
    let sumX = 0;
    let sumY = 0;
    for (let ty = minTy; ty <= maxTy; ty += 1) {
      for (let tx = minTx; tx <= maxTx; tx += 1) {
        if (!this.grid.inBounds(tx, ty) || this.grid.tileAt(tx, ty) !== TileKind.Breakable) continue;
        const cx = tx * ts + ts / 2;
        const cy = ty * ts + ts / 2;
        if (!hitboxesOverlap(hitbox, { x: cx, y: cy, halfW: ts / 2, halfH: ts / 2 })) continue;
        if (!this.grid.breakTile(tx, ty)) continue;
        tiles.push({ tx, ty });
        sumX += cx;
        sumY += cy;
      }
    }
    if (tiles.length === 0) return;
    this.hitstopTimer = Math.max(this.hitstopTimer, BREAKABLE_HITSTOP);
    this.emit({
      type: 'breakableBroken',
      tiles,
      x: sumX / tiles.length,
      y: sumY / tiles.length,
    });
  }

  private resolveBossHit(boss: BossEntity, def: AttackDefinition): void {
    const s = this.snap;
    const momentum = this.atkMomentum;
    const guardBreakMove = attackBreaksGuard(def.step, momentum);
    const knockDir: 1 | -1 = s.facing;
    const bonus = momentum ? momentumBonusDamage(this.atkMomentumSpeed) : 0;
    const invulnerable = boss.invulnTimer > 0;
    const armorActive = boss.guardBrokenTimer <= 0;

    if (invulnerable || (armorActive && !guardBreakMove)) {
      boss.hurtFlash = Math.max(boss.hurtFlash, 0.06);
      this.hitstopTimer = Math.max(this.hitstopTimer, BLOCKED_HITSTOP);
      this.emit({
        type: 'hit',
        x: boss.x,
        y: boss.y - 4,
        enemyId: 0,
        enemyType: 'boss',
        damage: 0,
        bonus: 0,
        momentum,
        guardBroken: false,
        blocked: true,
        killed: false,
        dirX: knockDir,
      });
      return;
    }

    const breaksGuardNow = guardBreakMove && armorActive;
    if (guardBreakMove) {
      boss.guardBrokenTimer = Math.max(boss.guardBrokenTimer, BOSS_GUARD_BREAK_TIME);
    }
    const damage = def.damage + bonus;
    boss.hp = Math.max(0, boss.hp - damage);
    boss.hurtFlash = 0.16;
    const killed = boss.hp <= 0;
    this.hitstopTimer = Math.max(
      this.hitstopTimer,
      def.hitstop + (momentum ? MOMENTUM_HITSTOP_BONUS : 0),
    );
    this.emit({
      type: 'hit',
      x: boss.x,
      y: boss.y - 4,
      enemyId: 0,
      enemyType: 'boss',
      damage,
      bonus,
      momentum,
      guardBroken: breaksGuardNow,
      blocked: false,
      killed,
      dirX: knockDir,
    });
    if (killed) {
      boss.alive = false;
      boss.state = 'dead';
      boss.stateTimer = 1.1;
      boss.vx = 0;
      boss.vy = 0;
      this.emit({ type: 'bossDefeated', x: boss.x, y: boss.y });
    }
  }

  private updateBossEncounter(dt: number): void {
    const boss = this.boss;
    if (!boss) return;
    const s = this.snap;
    const playerView: EnemyPlayerView = {
      x: s.x,
      y: s.y,
      alive: s.deadTimer <= 0 && !s.finished,
    };
    const out = updateBossAi(boss, playerView, dt);
    if (out.impact !== 'none') {
      this.emit({ type: 'bossImpact', kind: out.impact, x: boss.x, y: boss.y + boss.halfH });
    }
    if (out.meleeHitbox) {
      const hb = out.meleeHitbox;
      const playerBox: Hitbox = { x: s.x, y: s.y, halfW: PLAYER_HALF_W, halfH: PLAYER_HALF_H };
      if (hitboxesOverlap(hb, playerBox)) {
        this.hurtPlayer(hb.damage, 'melee', hb.knockbackX >= 0 ? 1 : -1);
      }
    }
    for (const spawn of out.projectiles) {
      this.projectiles.push({
        id: this.nextProjectileId,
        kind: spawn.kind,
        x: spawn.x,
        y: spawn.y,
        vx: spawn.vx,
        vy: spawn.vy,
        radius: spawn.radius,
        damage: spawn.damage,
        ttl: spawn.ttl,
      });
      this.nextProjectileId += 1;
    }
  }

  private hurtPlayer(
    damage: number,
    source: 'melee' | 'contact' | 'projectile',
    knockDir: 1 | -1,
  ): boolean {
    const s = this.snap;
    if (damage <= 0 || s.finished) return false;
    if (s.deadTimer > 0 || s.invuln > 0 || this.dashActive) return false;

    s.hp = Math.max(0, s.hp - damage);
    s.invuln = PLAYER_IFRAME_TIME;
    s.hurtTimer = PLAYER_HURT_LOCK;
    this.hitstopTimer = Math.max(this.hitstopTimer, PLAYER_HURTSTOP);
    this.clearAttack();
    this.detachRope(false, { grantMomentum: false });
    this.clearMomentum();
    this.dashActive = false;
    s.dashTimeLeft = 0;
    this.jumpCutAvailable = false;
    s.vx = knockDir * PLAYER_KNOCKBACK_X;
    s.vy = -PLAYER_KNOCKBACK_Y;
    s.grounded = false;
    s.target = null;
    this.emit({ type: 'playerHurt', damage, hp: s.hp, source });

    if (s.hp <= 0) {
      s.deadTimer = PLAYER_DEATH_TIME;
      s.hurtTimer = 0;
      this.emit({ type: 'playerDied' });
    }
    this.syncView();
    return true;
  }

  private updateEnemies(dt: number): void {
    const s = this.snap;
    const playerView: EnemyPlayerView = {
      x: s.x,
      y: s.y,
      alive: s.deadTimer <= 0 && !s.finished,
    };
    const playerBox: Hitbox = { x: s.x, y: s.y, halfW: PLAYER_HALF_W, halfH: PLAYER_HALF_H };

    for (const enemy of this.enemies) {
      const out = updateEnemyAi(enemy, playerView, this.grid, dt);

      if (out.meleeHitbox) {
        const hb = out.meleeHitbox;
        if (hitboxesOverlap(hb, playerBox)) {
          this.hurtPlayer(hb.damage, 'melee', hb.knockbackX >= 0 ? 1 : -1);
        }
      }

      const contactDamage = ENEMY_CONFIGS[enemy.type].contactDamage;
      if (
        enemy.alive &&
        contactDamage > 0 &&
        enemy.state !== 'staggered' &&
        enemy.state !== 'hurt' &&
        enemy.state !== 'dead'
      ) {
        const enemyBox: Hitbox = { x: enemy.x, y: enemy.y, halfW: enemy.halfW, halfH: enemy.halfH };
        if (hitboxesOverlap(enemyBox, playerBox)) {
          this.hurtPlayer(contactDamage, 'contact', enemy.x <= s.x ? 1 : -1);
        }
      }

      for (const spawn of out.projectiles) {
        this.projectiles.push({
          id: this.nextProjectileId,
          kind: spawn.kind,
          x: spawn.x,
          y: spawn.y,
          vx: spawn.vx,
          vy: spawn.vy,
          radius: spawn.radius,
          damage: spawn.damage,
          ttl: spawn.ttl,
        });
        this.nextProjectileId += 1;
      }
    }
  }

  private updateProjectiles(dt: number): void {
    const s = this.snap;
    const ts = this.grid.tileSize;
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const p = this.projectiles[i]!;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.ttl -= dt;

      let remove = false;
      let hitPlayer = false;

      const tx = Math.floor(p.x / ts);
      const ty = Math.floor(p.y / ts);
      if (!this.grid.inBounds(tx, ty) || this.grid.isSolid(tx, ty)) remove = true;
      if (p.ttl <= 0) remove = true;

      if (!remove && s.deadTimer <= 0 && !s.finished) {
        const overlapX = Math.abs(p.x - s.x) <= PLAYER_HALF_W + p.radius;
        const overlapY = Math.abs(p.y - s.y) <= PLAYER_HALF_H + p.radius;
        if (overlapX && overlapY) {
          hitPlayer = this.hurtPlayer(p.damage, 'projectile', p.vx >= 0 ? 1 : -1);
          remove = true;
        }
      }

      if (remove) {
        this.projectiles.splice(i, 1);
        this.emit({ type: 'projectileBurst', x: p.x, y: p.y, hitPlayer });
      }
    }
  }

  // --- fixed step ------------------------------------------------------------

  private step(): void {
    const s = this.snap;
    const dt = this.dt;

    const jumpPressed = this.pendingJump;
    const dashPressed = this.pendingDash;
    const grapplePressed = this.pendingGrapple;
    const attackPressed = this.pendingAttack;
    const respawnPressed = this.pendingRespawn;
    this.clearPendingPresses();

    if (respawnPressed) {
      this.resetRunInternal();
      this.emit({ type: 'respawn', reason: 'manual' });
      return;
    }

    // Global hitstop: freeze every actor and timer, only tick the freeze itself.
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      s.hitstop = this.hitstopTimer;
      return;
    }

    // Death timer: when it expires, respawn at the last checkpoint.
    if (s.deadTimer > 0) {
      s.deadTimer = Math.max(0, s.deadTimer - dt);
      if (s.deadTimer <= 0) {
        this.respawnAtCheckpoint('death');
        return;
      }
    }

    s.elapsed += dt;
    this.prevX = s.x;
    this.prevY = s.y;

    const dead = s.deadTimer > 0;
    if (s.hurtTimer > 0) s.hurtTimer = Math.max(0, s.hurtTimer - dt);
    if (s.invuln > 0) s.invuln = Math.max(0, s.invuln - dt);
    const stunned = dead || s.hurtTimer > 0;

    // Previous step's attack phase decides whether facing is locked this step.
    const attackingAtStart = this.atkStep !== 0;
    const moveXInput = stunned ? 0 : this.heldMoveX;
    const reelInput = stunned ? 0 : this.heldReel;
    if (!stunned && !attackingAtStart) {
      if (moveXInput > 0.01) s.facing = 1;
      else if (moveXInput < -0.01) s.facing = -1;
    }
    let moveX = moveXInput;
    const wasGrounded = s.grounded;

    // --- timers -------------------------------------------------------------
    if (s.grounded) s.coyote = COYOTE_TIME;
    else s.coyote = Math.max(0, s.coyote - dt);

    if (jumpPressed && !stunned) s.jumpBuffer = JUMP_BUFFER_TIME;
    else s.jumpBuffer = Math.max(0, s.jumpBuffer - dt);

    if (s.dashCooldown > 0) s.dashCooldown = Math.max(0, s.dashCooldown - dt);

    if (this.atkStep === 0 && this.comboWindowTimer > 0) {
      this.comboWindowTimer = Math.max(0, this.comboWindowTimer - dt);
      if (this.comboWindowTimer <= 0) this.comboNextStep = 1;
    }

    if (this.momentumTimer > 0) {
      this.momentumTimer = Math.max(0, this.momentumTimer - dt);
      if (this.momentumTimer <= 0) this.momentumSpeed = 0;
      this.syncMomentumSnapshot();
    }

    if (this.dashActive) {
      s.dashTimeLeft -= dt;
      if (s.dashTimeLeft <= 0) {
        this.dashActive = false;
        s.dashTimeLeft = 0;
        s.vx = this.dashDir * DASH_END_SPEED;
        s.vy = 0;
      }
    }

    // --- aim preview target (only while not attached and able to act) --------
    this.updateAimTarget();

    // --- dash start (breaks the rope, grants momentum) -----------------------
    if (
      dashPressed &&
      !stunned &&
      this.atkStep === 0 &&
      !this.dashActive &&
      s.dashCooldown <= 0 &&
      (s.grounded || s.airDashAvailable)
    ) {
      this.dashActive = true;
      this.dashDir = (signOr(moveX, s.facing) > 0 ? 1 : -1) as 1 | -1;
      s.dashTimeLeft = DASH_DURATION;
      s.dashCooldown = DASH_COOLDOWN;
      if (s.rope.attached) this.detachRope(false, { grantMomentum: true });
      if (!s.grounded) s.airDashAvailable = false;
      s.vx = this.dashDir * DASH_SPEED;
      s.vy = 0;
      this.jumpCutAvailable = false;
      this.emit({ type: 'dash' });
    }

    // --- grapple attach / release / reel --------------------------------------
    if (s.hasHook && grapplePressed && !stunned && !s.rope.attached && s.target) {
      const target = s.target;
      this.attachRope(target);
      if (this.dashActive) {
        this.dashActive = false;
        s.dashTimeLeft = 0;
      }
    }
    if (s.rope.attached && (!this.heldGrapple || stunned)) {
      this.detachRope(true, { grantMomentum: true });
    }
    if (s.rope.attached && s.rope.targetKind === 'enemy' && s.rope.enemyId !== null) {
      const enemy = this.enemies.find((candidate) => candidate.id === s.rope.enemyId);
      if (!enemy || !enemy.alive) {
        this.detachRope(false, { grantMomentum: false });
      } else {
        const point = getEnemyGrapplePoint(enemy);
        s.rope.anchorX = point.x;
        s.rope.anchorY = point.y;
        enemy.state = 'staggered';
        enemy.stateTimer = Math.max(enemy.stateTimer, ENEMY_GRAPPLE_STAGGER);
        s.rope.length = Math.max(ROPE_MIN_LENGTH, s.rope.length - ENEMY_ZIP_REEL_SPEED * dt);
        // Pull the player in with real velocity (not just position projection)
        // so releasing the hook carries the zip speed into Momentum Slashes.
        const toX = point.x - s.x;
        const toY = point.y - s.y;
        const toDist = Math.hypot(toX, toY);
        if (toDist > 1e-6) {
          const ux = toX / toDist;
          const uy = toY / toDist;
          const inward = s.vx * ux + s.vy * uy;
          if (inward < ENEMY_ZIP_REEL_SPEED) {
            const add = ENEMY_ZIP_REEL_SPEED - inward;
            s.vx += ux * add;
            s.vy += uy * add;
          }
        }
      }
    } else if (s.rope.attached) {
      s.rope.length = adjustRopeLength(
        s.rope.length,
        reelInput,
        dt,
        REEL_SPEED,
        ROPE_MIN_LENGTH,
        ROPE_MAX_LENGTH,
      );
    }

    // --- attack state machine --------------------------------------------------
    this.updateAttackTimeline(dt);
    if (attackPressed && !stunned) {
      if (this.atkStep === 0) {
        this.atkBuffered = true;
      } else if (this.atkStep < 3) {
        this.atkBuffered = true;
      }
    }
    if (this.atkStep !== 0 && this.atkPhase === 'recovery' && this.atkBuffered && this.atkStep < 3) {
      this.startAttack((this.atkStep + 1) as AttackStep);
    } else if (this.atkStep === 0 && this.atkBuffered && !stunned) {
      const step: AttackStep = this.comboWindowTimer > 0 ? this.comboNextStep : 1;
      this.startAttack(step);
    }
    const attacking = this.atkStep !== 0;

    // --- jump (variable height, coyote time, input buffer) --------------------
    if (this.jumpCutAvailable) {
      if (s.vy >= 0) this.jumpCutAvailable = false;
      else if (!this.heldJump) {
        s.vy *= JUMP_CUT_MULTIPLIER;
        this.jumpCutAvailable = false;
      }
    }
    if (
      s.jumpBuffer > 0 &&
      !stunned &&
      !attacking &&
      !this.dashActive &&
      !s.rope.attached &&
      (s.grounded || s.coyote > 0)
    ) {
      s.vy = -JUMP_SPEED;
      s.grounded = false;
      s.coyote = 0;
      s.jumpBuffer = 0;
      this.jumpCutAvailable = true;
      this.emit({ type: 'jump' });
    }

    // --- movement forces --------------------------------------------------------
    if (this.dashActive) {
      s.vx = this.dashDir * DASH_SPEED;
      s.vy = 0;
    } else if (s.rope.attached) {
      const rx = s.x - s.rope.anchorX;
      const ry = s.y - s.rope.anchorY;
      const dist = Math.hypot(rx, ry);
      if (dist > 1e-6 && Math.abs(moveX) > 0.01) {
        // Pump along the rightward tangent (uy, -ux) scaled by moveX.
        const ux = rx / dist;
        const uy = ry / dist;
        const accel = moveX * SWING_PUMP_ACCEL * dt;
        s.vx += uy * accel;
        s.vy += -ux * accel;
      }
      s.vy += GRAVITY * dt;
      if (s.vy > MAX_FALL_SPEED) s.vy = MAX_FALL_SPEED;
    } else {
      if (s.grounded) {
        if (attacking || stunned) {
          const friction = attacking ? GROUND_ATTACK_FRICTION : RUN_DECEL;
          s.vx = approach(s.vx, 0, friction * dt);
        } else if (Math.abs(moveX) > 0.01) {
          s.vx = approach(s.vx, moveX * RUN_SPEED, RUN_ACCEL * dt);
        } else {
          s.vx = approach(s.vx, 0, RUN_DECEL * dt);
        }
      } else if (!attacking && !stunned && Math.abs(moveX) > 0.01) {
        // Air control steers toward run speed, but steering the same way as
        // fast retained momentum (swing release, dash, reel launch) must not
        // brake it. Opposite input still air-brakes.
        const preservingMomentum = s.vx * moveX > 0 && Math.abs(s.vx) > RUN_SPEED;
        if (!preservingMomentum) s.vx = approach(s.vx, moveX * RUN_SPEED, AIR_ACCEL * dt);
      }
      s.vy += GRAVITY * dt;
      if (s.vy > MAX_FALL_SPEED) s.vy = MAX_FALL_SPEED;
    }

    const speedBeforeClamp = Math.hypot(s.vx, s.vy);
    if (speedBeforeClamp > MAX_PLAYER_SPEED) {
      const k = MAX_PLAYER_SPEED / speedBeforeClamp;
      s.vx *= k;
      s.vy *= k;
    }

    // --- integrate with rope constraint, then collide with tiles ---------------
    const nextX = s.x + s.vx * dt;
    const nextY = s.y + s.vy * dt;
    let vxAfter = s.vx;
    let vyAfter = s.vy;
    let ropeTaut = false;
    let constrainedX = nextX;
    let constrainedY = nextY;

    if (s.rope.attached && !this.dashActive) {
      const constrained = applyRopeConstraint({
        x: nextX,
        y: nextY,
        vx: vxAfter,
        vy: vyAfter,
        anchorX: s.rope.anchorX,
        anchorY: s.rope.anchorY,
        length: s.rope.length,
      });
      constrainedX = constrained.x;
      constrainedY = constrained.y;
      vxAfter = constrained.vx;
      vyAfter = constrained.vy;
      ropeTaut = constrained.taut;
    }

    const preCollisionVy = vyAfter;
    const moved = moveAndCollide(this.grid, {
      x: s.x,
      y: s.y,
      halfW: PLAYER_HALF_W,
      halfH: PLAYER_HALF_H,
      dx: constrainedX - s.x,
      dy: constrainedY - s.y,
      vx: vxAfter,
      vy: vyAfter,
    });
    s.x = moved.x;
    s.y = moved.y;
    s.vx = moved.vx;
    s.vy = moved.vy;
    s.rope.taut = ropeTaut;

    if (this.dashActive && (moved.hitLeft || moved.hitRight)) {
      this.dashActive = false;
      s.dashTimeLeft = 0;
    }

    // --- ground contact ----------------------------------------------------------
    s.grounded = moved.hitBottom;
    if (moved.hitBottom) {
      s.coyote = COYOTE_TIME;
      s.airDashAvailable = true;
      if (!wasGrounded) {
        if (!dead) this.emit({ type: 'land', speed: preCollisionVy });
        this.jumpCutAvailable = false;
      }
    }
    if (moved.hitTop) this.jumpCutAvailable = false;

    // --- hook pickup, lore signs, player attack hits ---------------------------------
    if (!dead) {
      this.updateHookPickup();
      this.updateLoreTriggers();
      this.updateManagerDoor();
    }
    this.resolvePlayerAttackHits();

    // --- enemies, boss, projectiles -------------------------------------------------
    if (!dead) {
      this.updateEnemies(dt);
      this.updateBossEncounter(dt);
      this.updateProjectiles(dt);
    }

    // Dead players skip checkpoints/hazards/goal (respawn happens via deadTimer).
    if (dead || this.snap.deadTimer > 0) {
      this.syncView();
      return;
    }

    // --- checkpoints -----------------------------------------------------------------
    if (s.grounded) {
      for (let i = s.checkpointIndex + 1; i < this.level.checkpoints.length; i += 1) {
        const cp = this.level.checkpoints[i]!;
        if (Math.abs(s.x - cp.x) <= 10 && Math.abs(s.y - cp.y) <= 3) {
          s.checkpointIndex = i;
          s.hp = s.maxHp;
          this.emit({ type: 'checkpoint', index: i });
        }
      }
    }

    // --- hazards, falling out, goal ----------------------------------------------------
    const fellOut = s.y - PLAYER_HALF_H > this.grid.heightPx + 24;
    if (this.overlapsTile(TileKind.Hazard) || fellOut) {
      this.respawnAtCheckpoint(fellOut ? 'fall' : 'hazard');
      return;
    }
    // Boss stages keep the goal beacon inactive until the boss is defeated.
    const bossBlocksGoal = this.boss !== null && this.boss.alive;
    if (!bossBlocksGoal && this.overlapsTile(TileKind.Goal)) {
      s.finished = true;
      s.finishTime = s.elapsed;
      s.target = null;
      this.emit({ type: 'goal', time: s.elapsed });
    }

    this.syncView();
  }
}
