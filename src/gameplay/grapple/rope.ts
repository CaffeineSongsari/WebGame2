export interface RopeConstraintInput {
  /** Tentative player center after integration (px). */
  x: number;
  y: number;
  /** Tentative velocity (px/s). */
  vx: number;
  vy: number;
  anchorX: number;
  anchorY: number;
  /** Current max rope length (px). */
  length: number;
}

export interface RopeConstraintResult {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** True when the rope had to constrain this step. */
  taut: boolean;
}

/** Distances within this tolerance of the rope length count as slack (no correction). */
const LENGTH_TOLERANCE = 1e-9;
/** Below this separation the radial direction is undefined, so the rope is ignored. */
const MIN_SEPARATION = 1e-9;

/**
 * Inextensible rope: only pulls when the player is farther than `length`.
 * When taut, the position is projected onto the circle of radius `length`
 * around the anchor and only the outward radial velocity component is removed,
 * leaving tangential (and inward) velocity untouched.
 */
export function applyRopeConstraint(input: RopeConstraintInput): RopeConstraintResult {
  const { x, y, vx, vy, anchorX, anchorY, length } = input;
  const unchanged: RopeConstraintResult = { x, y, vx, vy, taut: false };

  if (!Number.isFinite(length) || length <= 0) return unchanged;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return unchanged;
  if (!Number.isFinite(anchorX) || !Number.isFinite(anchorY)) return unchanged;

  const dx = x - anchorX;
  const dy = y - anchorY;
  const dist = Math.hypot(dx, dy);
  if (!Number.isFinite(dist) || dist < MIN_SEPARATION) return unchanged;
  if (dist <= length + LENGTH_TOLERANCE) return unchanged;

  const ux = dx / dist;
  const uy = dy / dist;

  let nextVx = vx;
  let nextVy = vy;
  if (Number.isFinite(vx) && Number.isFinite(vy)) {
    const radialVelocity = vx * ux + vy * uy;
    if (radialVelocity > 0) {
      nextVx = vx - radialVelocity * ux;
      nextVy = vy - radialVelocity * uy;
    }
  }

  return {
    x: anchorX + ux * length,
    y: anchorY + uy * length,
    vx: nextVx,
    vy: nextVy,
    taut: true,
  };
}

/**
 * Reels the rope in or out. reel < 0 = reel in (shorter), reel > 0 = reel out.
 * The result is clamped to [minLength, maxLength]; non-finite dt is treated as 0.
 */
export function adjustRopeLength(
  length: number,
  reel: number,
  dt: number,
  speed: number,
  minLength: number,
  maxLength: number,
): number {
  const safeDt = Number.isFinite(dt) ? dt : 0;
  const safeReel = Number.isFinite(reel) ? reel : 0;
  const safeSpeed = Number.isFinite(speed) ? speed : 0;
  const next = length + safeReel * safeSpeed * safeDt;
  const lo = Math.min(minLength, maxLength);
  const hi = Math.max(minLength, maxLength);
  return Math.min(hi, Math.max(lo, next));
}
