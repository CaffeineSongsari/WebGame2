import type { TileGrid } from '../collision/TileGrid';

export type EnemyType = 'crawler' | 'turret' | 'moth';

/**
 * Enemy placement data stored in a level. Coordinates are the enemy BODY CENTER
 * in world pixels. Half extents come from `ENEMY_CONFIGS[type]` in combat/enemies.ts:
 * crawler 7x7, turret 8x10, moth 7x6.
 */
export interface EnemySpawn {
  type: EnemyType;
  x: number;
  y: number;
  /** Ground crawler patrol bounds (px, body center). Defaults to x +/- 24. */
  patrolMinX?: number;
  patrolMaxX?: number;
  /** Flying moth hover home (px). Defaults to x, y. */
  homeX?: number;
  homeY?: number;
}

/**
 * Boss encounter definition stored in a level. Coordinates are the boss body
 * center; the boss stays on the arena floor at `floorY` and within
 * [minX, maxX] for its center x.
 */
export interface BossSpawn {
  x: number;
  y: number;
  halfW: number;
  halfH: number;
  maxHp: number;
  /** Arena floor top y (boss center stands at floorY - halfH). */
  floorY: number;
  /** Center-x movement bounds (boss half-width already accounted for). */
  minX: number;
  maxX: number;
}

export interface LevelCheckpoint {
  id: string;
  /** Player-center x while standing at this checkpoint (px). */
  x: number;
  /** Player-center y while standing (px) = groundTopY - PLAYER_HALF_H. */
  y: number;
  /**
   * For levels with a hookPickup: true when entering/resuming from this
   * checkpoint starts with the hook already collected. Defaults to
   * `index > 0` (spawn starts hook-less; later checkpoints are after pickup).
   */
  hookCollected?: boolean;
}

/**
 * Fallen maintenance-robot hook part waiting on the ground. A level that
 * defines this starts the player WITHOUT the hook: anchors stay dark and
 * grapple input is ignored until the player walks over the part.
 */
export interface HookPickup {
  /** Player-center trigger position (px); renderer draws the device here. */
  x: number;
  y: number;
  /** Short HUD objective line shown once the hook is collected (optional). */
  objective?: string;
}

export interface LevelData {
  id: string;
  name: string;
  grid: TileGrid;
  spawn: { x: number; y: number };
  checkpoints: readonly LevelCheckpoint[];
  goalTile: { tx: number; ty: number; x: number; y: number };
  widthPx: number;
  heightPx: number;
  /** Enemy spawns. Omitted/empty for pure movement test levels. */
  enemies?: readonly EnemySpawn[];
  /** Boss encounter (M3 boss stage). When present, the Goal stays inactive until the boss is defeated. */
  boss?: BossSpawn;
  /** Hook pickup for the hook-less opening; absence means the player starts with the hook. */
  hookPickup?: HookPickup;
}
