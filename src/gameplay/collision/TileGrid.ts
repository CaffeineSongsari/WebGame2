export enum TileKind {
  Empty = 0,
  Solid = 1,
  /** Solid tile that is also a guaranteed, longer-range grapple anchor. */
  Anchor = 2,
  /** Non-solid trigger that respawns the player at the last checkpoint. */
  Hazard = 3,
  /** Non-solid trigger that completes the M1 test course. */
  Goal = 4,
  /** Solid obstacle destroyed by a player attack (mossy roots / corroded gate). */
  Breakable = 5,
}

/** Solid tile kinds that block bodies, rays and hooks. */
export function isSolidKind(kind: TileKind): boolean {
  return kind === TileKind.Solid || kind === TileKind.Anchor || kind === TileKind.Breakable;
}

export interface AnchorPoint {
  tx: number;
  ty: number;
  /** Center of the anchor tile in world pixels. */
  x: number;
  y: number;
}

export interface RaycastHit {
  /** Entry point on the solid tile boundary, in world pixels. */
  x: number;
  y: number;
  /** Distance from the ray origin to the entry point, in pixels. */
  distance: number;
  tx: number;
  ty: number;
  /** Axis-aligned surface normal pointing back toward the ray origin. */
  nx: number;
  ny: number;
  kind: TileKind;
}

/**
 * Row-major tile grid. Out-of-bounds tiles read as Empty; the level layout
 * itself closes the playable area with solid tiles or hazards. Breakable tiles
 * are the only mutable cells: attacks destroy them and a full run reset
 * restores them to their initial layout.
 */
export class TileGrid {
  readonly cols: number;
  readonly rows: number;
  readonly tileSize: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly anchors: readonly AnchorPoint[];

  private readonly tiles: Uint8Array;
  /** Indices of cells that were Breakable in the initial layout. */
  private readonly initialBreakableIndices: number[] = [];

  constructor(cols: number, rows: number, tiles: readonly number[], tileSize = 16) {
    if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols <= 0 || rows <= 0) {
      throw new RangeError('TileGrid dimensions must be positive integers');
    }
    if (tiles.length !== cols * rows) {
      throw new RangeError(`TileGrid expected ${cols * rows} tiles, got ${tiles.length}`);
    }
    if (!Number.isFinite(tileSize) || tileSize <= 0) {
      throw new RangeError('TileGrid tileSize must be positive');
    }
    for (let i = 0; i < tiles.length; i += 1) {
      const value = tiles[i]!;
      if (!Number.isInteger(value) || value < TileKind.Empty || value > TileKind.Breakable) {
        throw new RangeError(`Unknown tile kind: ${String(value)}`);
      }
      if (value === TileKind.Breakable) this.initialBreakableIndices.push(i);
    }

    this.cols = cols;
    this.rows = rows;
    this.tileSize = tileSize;
    this.widthPx = cols * tileSize;
    this.heightPx = rows * tileSize;
    this.tiles = Uint8Array.from(tiles);

    const anchors: AnchorPoint[] = [];
    for (let ty = 0; ty < rows; ty += 1) {
      for (let tx = 0; tx < cols; tx += 1) {
        if (this.tiles[ty * cols + tx] === TileKind.Anchor) {
          anchors.push({
            tx,
            ty,
            x: tx * tileSize + tileSize / 2,
            y: ty * tileSize + tileSize / 2,
          });
        }
      }
    }
    this.anchors = anchors;
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.cols && ty < this.rows;
  }

  tileAt(tx: number, ty: number): TileKind {
    if (!this.inBounds(tx, ty)) return TileKind.Empty;
    return this.tiles[ty * this.cols + tx] as TileKind;
  }

  /** Solid tiles block movement; Anchor and Breakable tiles are solid too. */
  isSolid(tx: number, ty: number): boolean {
    return isSolidKind(this.tileAt(tx, ty));
  }

  isAnchor(tx: number, ty: number): boolean {
    return this.tileAt(tx, ty) === TileKind.Anchor;
  }

  isHazard(tx: number, ty: number): boolean {
    return this.tileAt(tx, ty) === TileKind.Hazard;
  }

  isBreakable(tx: number, ty: number): boolean {
    return this.tileAt(tx, ty) === TileKind.Breakable;
  }

  /** Destroy a Breakable tile, turning it into Empty. Returns true when it broke. */
  breakTile(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return false;
    const index = ty * this.cols + tx;
    if (this.tiles[index] !== TileKind.Breakable) return false;
    this.tiles[index] = TileKind.Empty;
    return true;
  }

  /** Restore every initially Breakable cell (full stage/run reset). */
  restoreBreakables(): void {
    for (const index of this.initialBreakableIndices) {
      this.tiles[index] = TileKind.Breakable;
    }
  }

  worldToTileX(worldX: number): number {
    return Math.floor(worldX / this.tileSize);
  }

  worldToTileY(worldY: number): number {
    return Math.floor(worldY / this.tileSize);
  }
}

/**
 * 2D DDA raycast against solid tiles (Solid + Anchor) using the Amanatides &
 * Woo grid traversal. Direction does not need to be normalized; distance and
 * maxDistance are measured in pixels along the ray.
 *
 * Returns the first entry point on a solid tile's boundary, the tile hit and
 * the surface normal pointing back toward the ray origin. If the origin is
 * already inside a solid tile, returns an immediate hit at distance 0.
 */
export function raycastSolid(
  grid: TileGrid,
  originX: number,
  originY: number,
  dirX: number,
  dirY: number,
  maxDistance: number,
): RaycastHit | null {
  if (!Number.isFinite(originX) || !Number.isFinite(originY)) return null;
  if (!Number.isFinite(dirX) || !Number.isFinite(dirY)) return null;
  if (!(maxDistance > 0)) return null;

  const length = Math.hypot(dirX, dirY);
  if (length < 1e-9) return null;
  const dx = dirX / length;
  const dy = dirY / length;
  const ts = grid.tileSize;

  let tx = Math.floor(originX / ts);
  let ty = Math.floor(originY / ts);

  const startKind = grid.tileAt(tx, ty);
  if (isSolidKind(startKind)) {
    let nx = 0;
    let ny = 0;
    if (Math.abs(dx) >= Math.abs(dy)) nx = dx > 0 ? -1 : 1;
    else ny = dy > 0 ? -1 : 1;
    return { x: originX, y: originY, distance: 0, tx, ty, nx, ny, kind: startKind };
  }

  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const tDeltaX = stepX === 0 ? Infinity : ts / Math.abs(dx);
  const tDeltaY = stepY === 0 ? Infinity : ts / Math.abs(dy);
  let tMaxX =
    stepX === 0
      ? Infinity
      : stepX > 0
        ? ((tx + 1) * ts - originX) / dx
        : (tx * ts - originX) / dx;
  let tMaxY =
    stepY === 0
      ? Infinity
      : stepY > 0
        ? ((ty + 1) * ts - originY) / dy
        : (ty * ts - originY) / dy;

  const maxSteps = grid.cols + grid.rows + 4;
  for (let step = 0; step < maxSteps; step += 1) {
    let distance: number;
    let nx = 0;
    let ny = 0;

    if (tMaxX < tMaxY) {
      distance = tMaxX;
      tx += stepX;
      nx = -stepX;
      tMaxX += tDeltaX;
    } else {
      distance = tMaxY;
      ty += stepY;
      ny = -stepY;
      tMaxY += tDeltaY;
    }

    if (distance > maxDistance + 1e-9) return null;
    if (!grid.inBounds(tx, ty)) return null;

    const kind = grid.tileAt(tx, ty);
    if (isSolidKind(kind)) {
      const hitDistance = Math.max(0, distance);
      let hx = originX + dx * hitDistance;
      let hy = originY + dy * hitDistance;
      const minX = tx * ts;
      const maxX = minX + ts;
      const minY = ty * ts;
      const maxY = minY + ts;
      if (nx !== 0) hx = nx > 0 ? maxX : minX;
      else hx = Math.min(maxX, Math.max(minX, hx));
      if (ny !== 0) hy = ny > 0 ? maxY : minY;
      else hy = Math.min(maxY, Math.max(minY, hy));

      return { x: hx, y: hy, distance: hitDistance, tx, ty, nx, ny, kind };
    }
  }

  return null;
}
