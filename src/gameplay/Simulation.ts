import { moveAndCollide } from './collision/moveBody';
import { TileKind, type TileGrid } from './collision/TileGrid';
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
import { findGrappleTarget, type GrappleTarget } from './grapple/targeting';
import type { LevelData } from './level/testLevel';
import { approach, clamp, lerp, signOr } from './math';

export type PlayerState = 'grounded' | 'airborne' | 'dashing' | 'swinging';
export type RopeTargetKind = 'surface' | 'anchor';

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
    respawnPressed: false,
    aimX: 0,
    aimY: 0,
    ...overrides,
  };
}

export interface RopeSnapshot {
  attached: boolean;
  anchorX: number;
  anchorY: number;
  length: number;
  taut: boolean;
  targetKind: RopeTargetKind | null;
  anchorTileX: number;
  anchorTileY: number;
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
  /** Current aim preview target (null while attached or when nothing is aimable). */
  target: GrappleTarget | null;
  coyote: number;
  jumpBuffer: number;
  dashCooldown: number;
  dashTimeLeft: number;
  airDashAvailable: boolean;
  checkpointIndex: number;
  elapsed: number;
  finished: boolean;
  finishTime: number | null;
}

export type SimEvent =
  | { type: 'attach'; targetKind: RopeTargetKind }
  | { type: 'release' }
  | { type: 'jump' }
  | { type: 'dash' }
  | { type: 'land'; speed: number }
  | { type: 'respawn'; reason: 'hazard' | 'fall' | 'manual' }
  | { type: 'checkpoint'; index: number }
  | { type: 'goal'; time: number };

const TILE_EPSILON = 1e-4;

/**
 * Pure fixed-timestep simulation of the player, grapple and test level.
 * No Phaser dependencies: StageScene feeds FrameInput and renders snapshots.
 *
 * Frame lifecycle:
 *   advance(frameDtSeconds, input) accumulates time and runs 0..N fixed steps.
 *   Press edges are latched until the next fixed step consumes them, so fast
 *   taps are never lost on high-refresh displays. Held/axis values apply to
 *   every step of the frame.
 */
export class Simulation {
  private readonly level: LevelData;
  private readonly grid: TileGrid;
  private readonly dt: number;
  private readonly snap: PlayerSnapshot;

  private prevX: number;
  private prevY: number;
  private accumulator = 0;
  private lastSteps = 0;

  private pendingJump = false;
  private pendingDash = false;
  private pendingGrapple = false;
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

  private events: SimEvent[] = [];

  constructor(level: LevelData, fixedDt = FIXED_DT) {
    this.level = level;
    this.grid = level.grid;
    this.dt = fixedDt;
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
      },
      target: null,
      coyote: 0,
      jumpBuffer: 0,
      dashCooldown: 0,
      dashTimeLeft: 0,
      airDashAvailable: true,
      checkpointIndex: 0,
      elapsed: 0,
      finished: false,
      finishTime: null,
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

  private emit(event: SimEvent): void {
    this.events.push(event);
  }

  private clearPendingPresses(): void {
    this.pendingJump = false;
    this.pendingDash = false;
    this.pendingGrapple = false;
    this.pendingRespawn = false;
  }

  private resetRunInternal(): void {
    const s = this.snap;
    const spawn = this.level.spawn;
    s.x = spawn.x;
    s.y = spawn.y;
    s.vx = 0;
    s.vy = 0;
    s.facing = 1;
    s.state = 'grounded';
    s.grounded = true;
    s.rope.attached = false;
    s.rope.taut = false;
    s.rope.targetKind = null;
    s.rope.anchorTileX = -1;
    s.rope.anchorTileY = -1;
    s.rope.length = 0;
    s.target = null;
    s.coyote = COYOTE_TIME;
    s.jumpBuffer = 0;
    s.dashCooldown = 0;
    s.dashTimeLeft = 0;
    s.airDashAvailable = true;
    s.checkpointIndex = 0;
    s.elapsed = 0;
    s.finished = false;
    s.finishTime = null;

    this.prevX = spawn.x;
    this.prevY = spawn.y;
    this.accumulator = 0;
    this.lastSteps = 0;
    this.dashActive = false;
    this.jumpCutAvailable = false;
    this.clearPendingPresses();
    this.heldMoveX = 0;
    this.heldReel = 0;
    this.heldJump = false;
    this.heldGrapple = false;
    this.lastSteps = 0;
  }

  private respawnAtCheckpoint(reason: 'hazard' | 'fall'): void {
    const s = this.snap;
    const checkpoint = this.level.checkpoints[s.checkpointIndex] ?? this.level.spawn;
    this.detachRope(false);
    this.dashActive = false;
    this.jumpCutAvailable = false;
    s.x = checkpoint.x;
    s.y = checkpoint.y;
    s.vx = 0;
    s.vy = 0;
    s.grounded = true;
    s.state = 'grounded';
    s.coyote = COYOTE_TIME;
    s.jumpBuffer = 0;
    s.dashTimeLeft = 0;
    s.airDashAvailable = true;
    s.target = null;
    this.prevX = s.x;
    this.prevY = s.y;
    this.emit({ type: 'respawn', reason });
  }

  private attachRope(target: GrappleTarget): void {
    const s = this.snap;
    const distance = Math.hypot(target.x - s.x, target.y - s.y);
    s.rope.attached = true;
    s.rope.anchorX = target.x;
    s.rope.anchorY = target.y;
    s.rope.length = clamp(distance, ROPE_MIN_LENGTH, ROPE_MAX_LENGTH);
    s.rope.taut = false;
    s.rope.targetKind = target.kind;
    s.rope.anchorTileX = target.tx;
    s.rope.anchorTileY = target.ty;
    s.target = null;
    this.jumpCutAvailable = false;
    this.emit({ type: 'attach', targetKind: target.kind });
  }

  private detachRope(emitEvent: boolean): void {
    const s = this.snap;
    if (!s.rope.attached) return;
    s.rope.attached = false;
    s.rope.taut = false;
    s.rope.targetKind = null;
    s.rope.anchorTileX = -1;
    s.rope.anchorTileY = -1;
    if (emitEvent) this.emit({ type: 'release' });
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

  private syncState(): void {
    const s = this.snap;
    if (this.dashActive) s.state = 'dashing';
    else if (s.rope.attached) s.state = 'swinging';
    else if (s.grounded) s.state = 'grounded';
    else s.state = 'airborne';
  }

  private step(): void {
    const s = this.snap;
    const dt = this.dt;

    const jumpPressed = this.pendingJump;
    const dashPressed = this.pendingDash;
    const grapplePressed = this.pendingGrapple;
    const respawnPressed = this.pendingRespawn;
    this.clearPendingPresses();

    if (respawnPressed) {
      this.resetRunInternal();
      this.emit({ type: 'respawn', reason: 'manual' });
      return;
    }

    s.elapsed += dt;
    this.prevX = s.x;
    this.prevY = s.y;

    const wasGrounded = s.grounded;
    const moveX = this.heldMoveX;
    if (moveX > 0.01) s.facing = 1;
    else if (moveX < -0.01) s.facing = -1;

    // --- timers -----------------------------------------------------------
    if (s.grounded) s.coyote = COYOTE_TIME;
    else s.coyote = Math.max(0, s.coyote - dt);

    if (jumpPressed) s.jumpBuffer = JUMP_BUFFER_TIME;
    else s.jumpBuffer = Math.max(0, s.jumpBuffer - dt);

    if (s.dashCooldown > 0) s.dashCooldown = Math.max(0, s.dashCooldown - dt);

    if (this.dashActive) {
      s.dashTimeLeft -= dt;
      if (s.dashTimeLeft <= 0) {
        this.dashActive = false;
        s.dashTimeLeft = 0;
        s.vx = this.dashDir * DASH_END_SPEED;
        s.vy = 0;
      }
    }

    // --- aim preview target (only while not attached) ----------------------
    if (!s.rope.attached) {
      let aimX = this.heldAimX;
      let aimY = this.heldAimY;
      if (Math.hypot(aimX, aimY) < 1e-6) {
        aimX = s.facing;
        aimY = 0;
      }
      s.target = findGrappleTarget({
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
    } else {
      s.target = null;
    }

    // --- dash start (breaks the rope) -------------------------------------
    if (
      dashPressed &&
      !this.dashActive &&
      s.dashCooldown <= 0 &&
      (s.grounded || s.airDashAvailable)
    ) {
      this.dashActive = true;
      this.dashDir = (signOr(moveX, s.facing) > 0 ? 1 : -1) as 1 | -1;
      s.dashTimeLeft = DASH_DURATION;
      s.dashCooldown = DASH_COOLDOWN;
      if (s.rope.attached) this.detachRope(false);
      if (!s.grounded) s.airDashAvailable = false;
      s.vx = this.dashDir * DASH_SPEED;
      s.vy = 0;
      this.jumpCutAvailable = false;
      this.emit({ type: 'dash' });
    }

    // --- grapple attach / release -----------------------------------------
    if (grapplePressed && !s.rope.attached && s.target) {
      const target = s.target;
      this.attachRope(target);
      if (this.dashActive) {
        this.dashActive = false;
        s.dashTimeLeft = 0;
      }
    }
    if (s.rope.attached && !this.heldGrapple) {
      this.detachRope(true);
    }
    if (s.rope.attached) {
      s.rope.length = adjustRopeLength(
        s.rope.length,
        this.heldReel,
        dt,
        REEL_SPEED,
        ROPE_MIN_LENGTH,
        ROPE_MAX_LENGTH,
      );
    }

    // --- jump (variable height, coyote time, input buffer) ----------------
    if (this.jumpCutAvailable) {
      if (s.vy >= 0) this.jumpCutAvailable = false;
      else if (!this.heldJump) {
        s.vy *= JUMP_CUT_MULTIPLIER;
        this.jumpCutAvailable = false;
      }
    }
    if (
      s.jumpBuffer > 0 &&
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

    // --- movement forces ---------------------------------------------------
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
        if (Math.abs(moveX) > 0.01) s.vx = approach(s.vx, moveX * RUN_SPEED, RUN_ACCEL * dt);
        else s.vx = approach(s.vx, 0, RUN_DECEL * dt);
      } else if (Math.abs(moveX) > 0.01) {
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

    // --- integrate with rope constraint, then collide with tiles -----------
    let nextX = s.x + s.vx * dt;
    let nextY = s.y + s.vy * dt;
    let vxAfter = s.vx;
    let vyAfter = s.vy;
    let ropeTaut = false;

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
      nextX = constrained.x;
      nextY = constrained.y;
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
      dx: nextX - s.x,
      dy: nextY - s.y,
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

    // --- ground contact ----------------------------------------------------
    s.grounded = moved.hitBottom;
    if (moved.hitBottom) {
      s.coyote = COYOTE_TIME;
      s.airDashAvailable = true;
      if (!wasGrounded) {
        this.emit({ type: 'land', speed: preCollisionVy });
        this.jumpCutAvailable = false;
      }
    }
    if (moved.hitTop) this.jumpCutAvailable = false;

    // --- checkpoints -------------------------------------------------------
    if (s.grounded) {
      for (let i = s.checkpointIndex + 1; i < this.level.checkpoints.length; i += 1) {
        const cp = this.level.checkpoints[i]!;
        if (Math.abs(s.x - cp.x) <= 10 && Math.abs(s.y - cp.y) <= 3) {
          s.checkpointIndex = i;
          this.emit({ type: 'checkpoint', index: i });
        }
      }
    }

    // --- hazards, falling out, goal ---------------------------------------
    const fellOut = s.y - PLAYER_HALF_H > this.grid.heightPx + 24;
    if (this.overlapsTile(TileKind.Hazard) || fellOut) {
      this.respawnAtCheckpoint(fellOut ? 'fall' : 'hazard');
      return;
    }
    if (this.overlapsTile(TileKind.Goal)) {
      s.finished = true;
      s.finishTime = s.elapsed;
      s.target = null;
      this.emit({ type: 'goal', time: s.elapsed });
    }

    this.syncState();
  }
}
