import { clamp } from '../math';
import type { AttackStep, Hitbox } from './state';

// --- Player combat tuning (M2) ---------------------------------------------

/** Seconds after an attack finishes during which the next press continues the combo. */
export const COMBO_WINDOW = 0.4;
/** Seconds after releasing the hook during which an attack becomes a Momentum Slash. */
export const MOMENTUM_WINDOW = 0.55;
/** Minimum retained speed (px/s) at release to qualify for a Momentum Slash. */
export const MOMENTUM_MIN_SPEED = 150;
/** Every additional MOMENTUM_SPEED_STEP px/s adds +1 bonus damage. */
export const MOMENTUM_SPEED_STEP = 70;
export const MOMENTUM_MAX_BONUS = 4;
/** Extra reach for Momentum Slashes (px). */
export const MOMENTUM_REACH_BONUS = 6;
export const MOMENTUM_HEIGHT_BONUS = 5;
/** Upward velocity multiplier when starting an air attack while falling (hang time). */
export const AIR_ATTACK_STALL = 0.45;
/** Speed lost per second on the ground while locked into an attack. */
export const GROUND_ATTACK_FRICTION = 950;

export const PLAYER_IFRAME_TIME = 0.85;
export const PLAYER_HURT_LOCK = 0.22;
export const PLAYER_DEATH_TIME = 0.7;
export const PLAYER_KNOCKBACK_X = 170;
export const PLAYER_KNOCKBACK_Y = 135;
export const PLAYER_HURTSTOP = 0.07;
/** Armor-broken duration after a guard-break hit on a guarded enemy. */
export const GUARD_BREAK_TIME = 2.5;

export interface AttackDefinition {
  step: AttackStep;
  startup: number;
  active: number;
  recovery: number;
  damage: number;
  /** Horizontal speed set on the ground when the attack starts (px/s). */
  lungeSpeed: number;
  hitbox: {
    offsetX: number;
    offsetY: number;
    halfW: number;
    halfH: number;
  };
  knockbackX: number;
  knockbackY: number;
  hitstop: number;
  /** Enemy hurt/stagger duration on hit (seconds). */
  hitstun: number;
  /** Finisher (step 3) and Momentum Slashes break armored guards. */
  guardBreak: boolean;
}

export const ATTACKS: Record<AttackStep, AttackDefinition> = {
  1: {
    step: 1,
    startup: 0.05,
    active: 0.08,
    recovery: 0.12,
    damage: 1,
    lungeSpeed: 120,
    hitbox: { offsetX: 16, offsetY: -2, halfW: 16, halfH: 14 },
    knockbackX: 120,
    knockbackY: 0,
    hitstop: 0.045,
    hitstun: 0.22,
    guardBreak: false,
  },
  2: {
    step: 2,
    startup: 0.05,
    active: 0.08,
    recovery: 0.14,
    damage: 1,
    lungeSpeed: 130,
    hitbox: { offsetX: 17, offsetY: 0, halfW: 17, halfH: 15 },
    knockbackX: 150,
    knockbackY: 0,
    hitstop: 0.05,
    hitstun: 0.24,
    guardBreak: false,
  },
  3: {
    step: 3,
    startup: 0.09,
    active: 0.11,
    recovery: 0.22,
    damage: 2,
    lungeSpeed: 140,
    hitbox: { offsetX: 19, offsetY: -2, halfW: 21, halfH: 18 },
    knockbackX: 250,
    knockbackY: 130,
    hitstop: 0.08,
    hitstun: 0.38,
    guardBreak: true,
  },
};

/** Total duration (startup + active + recovery) of an attack step. */
export function attackDuration(step: AttackStep): number {
  const def = ATTACKS[step];
  return def.startup + def.active + def.recovery;
}

/**
 * Bonus damage for a Momentum Slash released at `speed` px/s.
 * Below MOMENTUM_MIN_SPEED returns 0 (no Momentum Slash qualifies).
 */
export function momentumBonusDamage(speed: number): number {
  if (!Number.isFinite(speed) || speed < MOMENTUM_MIN_SPEED) return 0;
  const steps = Math.floor((speed - MOMENTUM_MIN_SPEED) / MOMENTUM_SPEED_STEP);
  return clamp(1 + steps, 1, MOMENTUM_MAX_BONUS);
}

/** World-space hitbox for the player's attack at position (x, y). */
export function getAttackHitbox(
  step: AttackStep,
  x: number,
  y: number,
  facing: 1 | -1,
  momentum: boolean,
): Hitbox {
  const def = ATTACKS[step];
  const reach = momentum ? MOMENTUM_REACH_BONUS : 0;
  const height = momentum ? MOMENTUM_HEIGHT_BONUS : 0;
  const forward = def.hitbox.offsetX + (momentum ? 4 : 0);
  return {
    x: x + facing * forward,
    y: y + def.hitbox.offsetY,
    halfW: def.hitbox.halfW + reach,
    halfH: def.hitbox.halfH + height,
  };
}

/** Finishers and Momentum Slashes break armored guards. */
export function attackBreaksGuard(step: AttackStep, momentum: boolean): boolean {
  return momentum || ATTACKS[step].guardBreak;
}

/** Axis-aligned overlap test for two centered hitboxes. Touching edges count as overlap. */
export function hitboxesOverlap(a: Hitbox, b: Hitbox): boolean {
  return Math.abs(a.x - b.x) <= a.halfW + b.halfW && Math.abs(a.y - b.y) <= a.halfH + b.halfH;
}
