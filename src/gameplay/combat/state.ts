import type { EnemyType } from '../level/types';

/** Shared, renderer-facing combat view types (imported by Simulation and StageRenderer). */

export type AttackStep = 1 | 2 | 3;
export type AttackPhase = 'none' | 'startup' | 'active' | 'recovery';

export interface Hitbox {
  x: number;
  y: number;
  halfW: number;
  halfH: number;
}

export interface AttackSnapshot {
  /** True while an attack (startup/active/recovery) is in progress. */
  active: boolean;
  step: 0 | AttackStep;
  phase: AttackPhase;
  /** Remaining time in the current phase (seconds). */
  timer: number;
  /** Total duration of the current phase (seconds), for progress animation. */
  total: number;
  /** True when this attack is a Momentum Slash (released-hook bonus). */
  momentum: boolean;
  momentumSpeed: number;
  /** Active hitbox in world pixels while phase === 'active', otherwise null. */
  hitbox: Hitbox | null;
}

export interface MomentumSnapshot {
  /** True while a Momentum Slash is available. */
  ready: boolean;
  /** Speed recorded at hook release (px/s). */
  speed: number;
  timeLeft: number;
  /** Bonus damage the next Momentum Slash would add. */
  bonus: number;
}

export type AimTargetKind = 'surface' | 'anchor' | 'enemy';

export interface AimTarget {
  kind: AimTargetKind;
  x: number;
  y: number;
  distance: number;
  nx: number;
  ny: number;
  tx: number;
  ty: number;
  /** Set only when kind === 'enemy'. */
  enemyId?: number;
}

export interface RopeSnapshot {
  attached: boolean;
  anchorX: number;
  anchorY: number;
  length: number;
  taut: boolean;
  targetKind: AimTargetKind | null;
  anchorTileX: number;
  anchorTileY: number;
  /** Enemy id when targetKind === 'enemy', otherwise null. */
  enemyId: number | null;
}

export type PlayerState =
  | 'grounded'
  | 'airborne'
  | 'dashing'
  | 'swinging'
  | 'attacking'
  | 'hurt'
  | 'dead';

export interface ProjectileSnapshot {
  id: number;
  kind: 'spore' | 'shockwave' | 'bolt';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  ttl: number;
}

export type SimEvent =
  | { type: 'attach'; targetKind: AimTargetKind; enemyId?: number }
  | { type: 'release' }
  | { type: 'jump' }
  | { type: 'dash' }
  | { type: 'land'; speed: number }
  | { type: 'respawn'; reason: 'hazard' | 'fall' | 'manual' | 'death' }
  | { type: 'checkpoint'; index: number }
  | { type: 'goal'; time: number }
  | { type: 'attack'; step: AttackStep; momentum: boolean }
  | {
      type: 'hit';
      x: number;
      y: number;
      /** Enemy id, or 0 when the boss was hit. */
      enemyId: number;
      enemyType: EnemyType | 'boss';
      /** Total damage dealt (0 when blocked by armor). */
      damage: number;
      /** Momentum bonus portion of the damage (0 for normal attacks). */
      bonus: number;
      momentum: boolean;
      guardBroken: boolean;
      /** True when a guarded enemy blocked the hit (no damage, no knockback). */
      blocked: boolean;
      killed: boolean;
      dirX: 1 | -1;
    }
  | { type: 'enemyDied'; enemyId: number; enemyType: EnemyType; x: number; y: number }
  | { type: 'bossImpact'; kind: 'chargeWall' | 'slamLand'; x: number; y: number }
  | { type: 'bossDefeated'; x: number; y: number }
  | { type: 'playerHurt'; damage: number; hp: number; source: 'melee' | 'contact' | 'projectile' }
  | { type: 'playerDied' }
  | { type: 'projectileBurst'; x: number; y: number; hitPlayer: boolean }
  | { type: 'hookPickup'; x: number; y: number; objective: string | null }
  | { type: 'lore'; id: string; kind: 'sign' | 'log'; text: string; x: number; y: number }
  | {
      type: 'authDoor';
      x: number;
      y: number;
      label: string;
      message: string;
    }
  | {
      type: 'breakableBroken';
      /** Tile coordinates destroyed by this hit, in scan order. */
      tiles: readonly { tx: number; ty: number }[];
      /** Average tile-center position for effects (world px). */
      x: number;
      y: number;
    };
