import type { TileGrid } from './TileGrid';

export interface MoveBodyParams {
  /** Body center X before the move (px). */
  x: number;
  /** Body center Y before the move (px). */
  y: number;
  /** Body half width (px). */
  halfW: number;
  /** Body half height (px). */
  halfH: number;
  /** Desired horizontal displacement for this step (px). */
  dx: number;
  /** Desired vertical displacement for this step (px). */
  dy: number;
  /** Horizontal velocity before the move (px/s). */
  vx: number;
  /** Vertical velocity before the move (px/s). */
  vy: number;
}

export interface MoveBodyResult {
  /** Final body center X (px). */
  x: number;
  /** Final body center Y (px). */
  y: number;
  /** Horizontal velocity after collision response (px/s). */
  vx: number;
  /** Vertical velocity after collision response (px/s). */
  vy: number;
  hitLeft: boolean;
  hitRight: boolean;
  hitTop: boolean;
  hitBottom: boolean;
}

/**
 * Tiny gap left between the body and a blocking tile after resolution. It is
 * invisible in gameplay but keeps floating-point rounding from leaving the AABB
 * microscopically inside a tile the body is sliding along (e.g. falling flush
 * against a wall must not clip the wall tile on the vertical axis).
 */
const CONTACT_SKIN = 1e-6;

/** Hard cap on substeps so absurd displacements still terminate quickly. */
const MAX_SUBSTEPS = 1024;

interface AxisResolution {
  position: number;
  hit: boolean;
}

function resolveX(
  grid: TileGrid,
  x: number,
  y: number,
  halfW: number,
  halfH: number,
  direction: number,
): AxisResolution {
  const ts = grid.tileSize;
  const left = x - halfW;
  const right = x + halfW;
  const top = y - halfH;
  const bottom = y + halfH;
  const txMin = Math.floor(left / ts);
  const txMax = Math.floor(right / ts);
  const tyMin = Math.floor(top / ts);
  const tyMax = Math.floor(bottom / ts);
  const movingRight = direction > 0;
  let edge = movingRight ? Infinity : -Infinity;
  let hit = false;

  for (let ty = tyMin; ty <= tyMax; ty += 1) {
    for (let tx = txMin; tx <= txMax; tx += 1) {
      if (!grid.isSolid(tx, ty)) continue;
      const tileLeft = tx * ts;
      const tileRight = tileLeft + ts;
      const tileTop = ty * ts;
      const tileBottom = tileTop + ts;
      // Strict inequalities: merely touching a tile boundary is not overlap.
      if (left < tileRight && right > tileLeft && top < tileBottom && bottom > tileTop) {
        hit = true;
        if (movingRight) {
          if (tileLeft < edge) edge = tileLeft;
        } else if (tileRight > edge) {
          edge = tileRight;
        }
      }
    }
  }

  if (!hit) return { position: x, hit: false };
  const position = movingRight ? edge - halfW - CONTACT_SKIN : edge + halfW + CONTACT_SKIN;
  return { position, hit: true };
}

function resolveY(
  grid: TileGrid,
  x: number,
  y: number,
  halfW: number,
  halfH: number,
  direction: number,
): AxisResolution {
  const ts = grid.tileSize;
  const left = x - halfW;
  const right = x + halfW;
  const top = y - halfH;
  const bottom = y + halfH;
  const txMin = Math.floor(left / ts);
  const txMax = Math.floor(right / ts);
  const tyMin = Math.floor(top / ts);
  const tyMax = Math.floor(bottom / ts);
  const movingDown = direction > 0;
  let edge = movingDown ? Infinity : -Infinity;
  let hit = false;

  for (let ty = tyMin; ty <= tyMax; ty += 1) {
    for (let tx = txMin; tx <= txMax; tx += 1) {
      if (!grid.isSolid(tx, ty)) continue;
      const tileLeft = tx * ts;
      const tileRight = tileLeft + ts;
      const tileTop = ty * ts;
      const tileBottom = tileTop + ts;
      // Strict inequalities: merely touching a tile boundary is not overlap.
      if (left < tileRight && right > tileLeft && top < tileBottom && bottom > tileTop) {
        hit = true;
        if (movingDown) {
          if (tileTop < edge) edge = tileTop;
        } else if (tileBottom > edge) {
          edge = tileBottom;
        }
      }
    }
  }

  if (!hit) return { position: y, hit: false };
  const position = movingDown ? edge - halfH - CONTACT_SKIN : edge + halfH + CONTACT_SKIN;
  return { position, hit: true };
}

/**
 * Moves an axis-aligned body through a tile grid with sweep-free substeps and
 * axis-separated collision resolution (X first, then Y) against Solid + Anchor
 * tiles. The body slides along surfaces and around corners; velocity pointing
 * into a blocking surface is zeroed while tangential/opposite velocity is kept.
 */
export function moveAndCollide(grid: TileGrid, params: MoveBodyParams): MoveBodyResult {
  let x = params.x;
  let y = params.y;
  let vx = params.vx;
  let vy = params.vy;
  const halfW = Number.isFinite(params.halfW) ? Math.max(0, Math.abs(params.halfW)) : 0;
  const halfH = Number.isFinite(params.halfH) ? Math.max(0, Math.abs(params.halfH)) : 0;
  const dx = Number.isFinite(params.dx) ? params.dx : 0;
  const dy = Number.isFinite(params.dy) ? params.dy : 0;
  let hitLeft = false;
  let hitRight = false;
  let hitTop = false;
  let hitBottom = false;

  // Each substep moves at most a quarter tile per axis, so a 16px tile can never
  // be skipped over regardless of how large the requested displacement is.
  const maxStep = grid.tileSize / 4;
  const maxDisp = Math.max(Math.abs(dx), Math.abs(dy));
  if (maxDisp === 0 || !(maxStep > 0)) {
    return { x, y, vx, vy, hitLeft, hitRight, hitTop, hitBottom };
  }

  const steps = Math.min(Math.ceil(maxDisp / maxStep), MAX_SUBSTEPS);
  const stepDx = dx / steps;
  const stepDy = dy / steps;

  for (let i = 0; i < steps; i += 1) {
    if (stepDx !== 0) {
      x += stepDx;
      const resolved = resolveX(grid, x, y, halfW, halfH, stepDx);
      if (resolved.hit) {
        x = resolved.position;
        if (stepDx > 0) {
          hitRight = true;
          if (vx > 0) vx = 0;
        } else {
          hitLeft = true;
          if (vx < 0) vx = 0;
        }
      }
    }

    if (stepDy !== 0) {
      y += stepDy;
      const resolved = resolveY(grid, x, y, halfW, halfH, stepDy);
      if (resolved.hit) {
        y = resolved.position;
        if (stepDy > 0) {
          hitBottom = true;
          if (vy > 0) vy = 0;
        } else {
          hitTop = true;
          if (vy < 0) vy = 0;
        }
      }
    }
  }

  return { x, y, vx, vy, hitLeft, hitRight, hitTop, hitBottom };
}
