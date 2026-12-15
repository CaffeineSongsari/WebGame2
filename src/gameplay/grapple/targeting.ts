import { raycastSolid } from '../collision/TileGrid';
import type { AnchorPoint, TileGrid } from '../collision/TileGrid';

export type GrappleTargetKind = 'surface' | 'anchor';

export interface GrappleTarget {
  kind: GrappleTargetKind;
  x: number;
  y: number;
  /** Straight-line distance from the query origin to the attach point (px). */
  distance: number;
  /** Unit normal pointing back toward the origin. */
  nx: number;
  ny: number;
  /** Tile coordinates of the hit tile / anchor tile. */
  tx: number;
  ty: number;
}

export interface AimQuery {
  grid: TileGrid;
  originX: number;
  originY: number;
  /** Desired aim direction; need not be normalized. */
  dirX: number;
  dirY: number;
  /** Max range for plain surface hits (px). */
  surfaceRange: number;
  /** Max range for anchor magnet hits (px). */
  anchorRange: number;
  /** Half-angle in radians for anchor snapping. */
  anchorCone: number;
  /** Attach point sits this far outside the hit surface (px). Default 2. */
  surfaceOffset?: number;
}

const DEFAULT_SURFACE_OFFSET = 2;
/** LOS rays stop this far short of the anchor center so the anchor's own tile is never hit (12 > 8 * sqrt(2)). */
const ANCHOR_LOS_MARGIN = 12;
const MIN_DIRECTION_LENGTH = 1e-9;
const MIN_ANCHOR_DISTANCE = 1e-6;
/** Tolerance for comparing an anchor's angle against the cone half-angle (radians). */
const ANGLE_EPSILON = 1e-9;

function findSurfaceTarget(query: AimQuery, dirX: number, dirY: number): GrappleTarget | null {
  const hit = raycastSolid(
    query.grid,
    query.originX,
    query.originY,
    dirX,
    dirY,
    query.surfaceRange,
  );
  if (!hit) return null;

  const rawOffset = query.surfaceOffset ?? DEFAULT_SURFACE_OFFSET;
  const offset = Number.isFinite(rawOffset) ? rawOffset : DEFAULT_SURFACE_OFFSET;
  const x = hit.x + hit.nx * offset;
  const y = hit.y + hit.ny * offset;

  return {
    kind: 'surface',
    x,
    y,
    distance: Math.hypot(x - query.originX, y - query.originY),
    nx: hit.nx,
    ny: hit.ny,
    tx: hit.tx,
    ty: hit.ty,
  };
}

function findAnchorTarget(query: AimQuery, dirX: number, dirY: number): GrappleTarget | null {
  if (!(query.anchorRange > 0)) return null;
  const cone = Number.isFinite(query.anchorCone) ? query.anchorCone : 0;

  let best: AnchorPoint | null = null;
  let bestDistance = 0;
  let bestAngle = Infinity;

  for (const anchor of query.grid.anchors) {
    const dx = anchor.x - query.originX;
    const dy = anchor.y - query.originY;
    const dist = Math.hypot(dx, dy);
    if (!Number.isFinite(dist) || dist < MIN_ANCHOR_DISTANCE || dist > query.anchorRange) continue;

    // Angle between the aim direction and the direction to the anchor.
    const cross = dirX * dy - dirY * dx;
    const dot = dirX * dx + dirY * dy;
    const angle = Math.abs(Math.atan2(cross, dot));
    if (angle > cone + ANGLE_EPSILON) continue;

    // Line of sight: any solid hit before the anchor's own tile blocks snapping.
    if (dist > ANCHOR_LOS_MARGIN) {
      const block = raycastSolid(
        query.grid,
        query.originX,
        query.originY,
        dx / dist,
        dy / dist,
        dist - ANCHOR_LOS_MARGIN,
      );
      if (block) continue;
    }

    // Smallest angle wins; exact ties prefer the nearer anchor.
    if (angle < bestAngle || (angle === bestAngle && dist < bestDistance)) {
      best = anchor;
      bestAngle = angle;
      bestDistance = dist;
    }
  }

  if (!best) return null;

  return {
    kind: 'anchor',
    x: best.x,
    y: best.y,
    distance: bestDistance,
    nx: (query.originX - best.x) / bestDistance,
    ny: (query.originY - best.y) / bestDistance,
    tx: best.tx,
    ty: best.ty,
  };
}

/**
 * Resolves the grapple attach point for an aim direction. Anchor snapping wins
 * over plain surface hits; otherwise the first surface hit within range is used.
 */
export function findGrappleTarget(query: AimQuery): GrappleTarget | null {
  if (!Number.isFinite(query.originX) || !Number.isFinite(query.originY)) return null;
  if (!Number.isFinite(query.dirX) || !Number.isFinite(query.dirY)) return null;

  const dirLength = Math.hypot(query.dirX, query.dirY);
  if (!Number.isFinite(dirLength) || dirLength < MIN_DIRECTION_LENGTH) return null;
  const dirX = query.dirX / dirLength;
  const dirY = query.dirY / dirLength;

  const anchorTarget = findAnchorTarget(query, dirX, dirY);
  if (anchorTarget) return anchorTarget;

  return findSurfaceTarget(query, dirX, dirY);
}
