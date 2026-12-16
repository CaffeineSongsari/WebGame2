import type { TileGrid } from '../collision/TileGrid';

export type EnemyType = 'crawler' | 'turret' | 'moth' | 'drone';

/** Boss archetypes: chapter 1's overgrown guardian and chapter 2's steel supervisor. */
export type BossKind = 'mossGuardian' | 'steelSupervisor';

/** Environmental story trigger: a physical signpost or maintenance terminal. */
export interface LoreTrigger {
  id: string;
  /** Trigger center / prop anchor (world px, usually player standing height). */
  x: number;
  y: number;
  kind: 'sign' | 'log';
  /** Short line shown once per run when the player walks past. */
  text: string;
}

/**
 * Manager-only authentication door (chapter 3 finale). Walking up to the
 * doorway opens it with an administrator-authentication announcement.
 */
export interface ManagerDoorSpec {
  /** Trigger center at the doorway (world px, standing player height). */
  x: number;
  y: number;
  /** Sign above the door. Defaults to '관리자 전용'. */
  label?: string;
  /** Announcement when authentication opens the door. Defaults to '관리자 인증 — 접근 허용'. */
  message?: string;
}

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
  /** Boss archetype (display name / palette). Defaults to 'mossGuardian'. */
  kind?: BossKind;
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
  /** Optional environmental story signs/terminals, triggered once per run. */
  lore?: readonly LoreTrigger[];
  /** Optional manager-only door that opens for the player (chapter 3 finale). */
  managerDoor?: ManagerDoorSpec;
}
