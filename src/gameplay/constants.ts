/**
 * Gameplay tuning constants for M1 (swing prototype).
 * Units: pixels and seconds. Simulation runs at a fixed 60 Hz step.
 * All numbers are initial guesses to be tuned through playtesting.
 */
export const TILE_SIZE = 16;

export const FIXED_DT = 1 / 60;
/** Larger frame gaps are clamped so a stalled tab cannot explode the simulation. */
export const MAX_FRAME_DELTA = 0.1;
export const MAX_STEPS_PER_FRAME = 6;

// Player body (AABB centered on the player position)
export const PLAYER_HALF_W = 5;
export const PLAYER_HALF_H = 11;

// Running / jumping
export const RUN_SPEED = 108;
export const RUN_ACCEL = 900;
export const RUN_DECEL = 1200;
export const AIR_ACCEL = 620;
export const GRAVITY = 780;
export const MAX_FALL_SPEED = 380;
/** Hard cap for player speed after swing pumping / reeling. */
export const MAX_PLAYER_SPEED = 430;
export const JUMP_SPEED = 252;
/** Upward velocity multiplier applied once when jump is released early. */
export const JUMP_CUT_MULTIPLIER = 0.45;
export const COYOTE_TIME = 0.09;
export const JUMP_BUFFER_TIME = 0.1;

// Dash
export const DASH_SPEED = 265;
export const DASH_DURATION = 0.14;
export const DASH_COOLDOWN = 0.3;
export const DASH_END_SPEED = 150;

// Grapple / rope
export const HOOK_SURFACE_RANGE = 160;
export const HOOK_ANCHOR_RANGE = 220;
/** Half-angle of the anchor magnet cone, in radians. */
export const HOOK_ANCHOR_CONE = 0.5;
/** Hook points sit this many pixels outside the hit surface. */
export const HOOK_SURFACE_OFFSET = 2;
/** 30px keeps the 10x22 player body from clipping the 16px anchor tile while orbiting. */
export const ROPE_MIN_LENGTH = 30;
export const ROPE_MAX_LENGTH = 220;
export const REEL_SPEED = 150;
export const SWING_PUMP_ACCEL = 260;
