import { describe, expect, it } from 'vitest';
import {
  HOOK_SURFACE_OFFSET,
  HOOK_SURFACE_RANGE,
  PLAYER_HALF_H,
  PLAYER_HALF_W,
  TILE_SIZE,
} from '../src/gameplay/constants';
import { moveAndCollide, type MoveBodyResult } from '../src/gameplay/collision/moveBody';
import { TileGrid, TileKind, raycastSolid, type RaycastHit } from '../src/gameplay/collision/TileGrid';

const CHAR_TO_KIND: Record<string, TileKind> = {
  '.': TileKind.Empty,
  '#': TileKind.Solid,
  A: TileKind.Anchor,
  '^': TileKind.Hazard,
  G: TileKind.Goal,
};

function makeGrid(rows: readonly string[]): TileGrid {
  const cols = rows[0]!.length;
  const tiles: number[] = [];
  for (const row of rows) {
    if (row.length !== cols) throw new Error('Fixture rows must all have the same length');
    for (const ch of row) {
      const kind = CHAR_TO_KIND[ch];
      if (kind === undefined) throw new Error(`Unknown fixture tile character: ${ch}`);
      tiles.push(kind);
    }
  }
  return new TileGrid(cols, rows.length, tiles, TILE_SIZE);
}

// ---------------------------------------------------------------------------
// Movement fixtures (12 columns x 10 rows, tile size 16 => 192px x 160px).
// Row 8 top edge is y = 128; a player-sized body (halfW 5, halfH 11) resting
// flush on it has center y = 117.
// ---------------------------------------------------------------------------

const OPEN_ROOM = [
  '............',
  '............',
  '............',
  '............',
  '............',
  '............',
  '............',
  '............',
  '############',
  '############',
];

const WALLS = [
  '............',
  '..#......#..',
  '..#......#..',
  '..#......#..',
  '..#......#..',
  '..#......#..',
  '..#......#..',
  '..#......#..',
  '############',
  '############',
];

const CEILING = [
  '############',
  '............',
  '............',
  '............',
  '............',
  '............',
  '............',
  '............',
  '############',
  '############',
];

const LEDGE = [
  '............',
  '............',
  '............',
  '............',
  '............',
  '............',
  '............',
  '............',
  '######......',
  '######......',
];

const PILLAR = [
  '............',
  '......#.....',
  '......#.....',
  '......#.....',
  '......#.....',
  '......#.....',
  '......#.....',
  '......#.....',
  '############',
  '############',
];

const PLATFORM = [
  '............',
  '............',
  '............',
  '............',
  '............',
  '############',
  '............',
  '............',
  '............',
  '............',
];

const ANCHOR_WALL = [
  '............',
  '............',
  '............',
  '.....A......',
  '.....A......',
  '.....A......',
  '.....A......',
  '.....A......',
  '############',
  '############',
];

const NON_SOLID = [
  '............',
  '............',
  '............',
  '.....^......',
  '.....^......',
  '.....G......',
  '.....G......',
  '.....^......',
  '............',
  '............',
];

const STEP_FLOOR = [
  '............',
  '............',
  '............',
  '............',
  '............',
  '............',
  '............',
  '.....#......',
  '############',
  '############',
];

const CORNER = [
  '............',
  '..........#.',
  '..........#.',
  '..........#.',
  '..........#.',
  '..........#.',
  '..........#.',
  '..........#.',
  '############',
  '############',
];

const HALF_W = PLAYER_HALF_W;
const HALF_H = PLAYER_HALF_H;
const FLOOR_TOP = 8 * TILE_SIZE;
const STAND_Y = FLOOR_TOP - HALF_H;
/** Allowed slack for the tiny contact skin gap left by the solver. */
const CONTACT_TOL = 1e-4;
const CONTACT_SKIN = 1e-6;

interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

function step(grid: TileGrid, body: Body, dx: number, dy: number): MoveBodyResult {
  return moveAndCollide(grid, {
    x: body.x,
    y: body.y,
    halfW: HALF_W,
    halfH: HALF_H,
    dx,
    dy,
    vx: body.vx,
    vy: body.vy,
  });
}

function aabbOverlapsSolid(
  grid: TileGrid,
  x: number,
  y: number,
  halfW: number,
  halfH: number,
): boolean {
  const ts = grid.tileSize;
  const left = x - halfW;
  const right = x + halfW;
  const top = y - halfH;
  const bottom = y + halfH;
  for (let ty = Math.floor(top / ts); ty <= Math.floor(bottom / ts); ty += 1) {
    for (let tx = Math.floor(left / ts); tx <= Math.floor(right / ts); tx += 1) {
      if (!grid.isSolid(tx, ty)) continue;
      if (left < (tx + 1) * ts && right > tx * ts && top < (ty + 1) * ts && bottom > ty * ts) {
        return true;
      }
    }
  }
  return false;
}

function expectNoOverlap(grid: TileGrid, body: { x: number; y: number }): void {
  expect(aabbOverlapsSolid(grid, body.x, body.y, HALF_W, HALF_H)).toBe(false);
}

describe('moveAndCollide', () => {
  it('moves freely when no solid tile is in the way', () => {
    const grid = makeGrid(OPEN_ROOM);
    const result = step(grid, { x: 80, y: 60, vx: 50, vy: -30 }, 20, -15);
    expect(result).toEqual({
      x: 100,
      y: 45,
      vx: 50,
      vy: -30,
      hitLeft: false,
      hitRight: false,
      hitTop: false,
      hitBottom: false,
    });
    expectNoOverlap(grid, result);
  });

  it('stops at a right wall, zeroes positive vx and does not penetrate', () => {
    const grid = makeGrid(WALLS);
    const wallLeft = 9 * TILE_SIZE; // 144
    const result = step(grid, { x: 100, y: STAND_Y, vx: 120, vy: 0 }, 100, 0);
    expect(result.hitRight).toBe(true);
    expect(result.hitLeft).toBe(false);
    expect(result.hitTop).toBe(false);
    expect(result.hitBottom).toBe(false);
    expect(result.vx).toBe(0);
    expect(result.vy).toBe(0);
    expect(result.x).toBeLessThanOrEqual(wallLeft - HALF_W);
    expect(result.x).toBeGreaterThan(wallLeft - HALF_W - CONTACT_TOL);
    expect(result.x + HALF_W).toBeLessThanOrEqual(wallLeft);
    expect(result.y).toBe(STAND_Y);
    expectNoOverlap(grid, result);
  });

  it('stops at a left wall, zeroes negative vx and does not penetrate', () => {
    const grid = makeGrid(WALLS);
    const wallRight = 3 * TILE_SIZE; // 48
    const result = step(grid, { x: 100, y: STAND_Y, vx: -120, vy: 0 }, -100, 0);
    expect(result.hitLeft).toBe(true);
    expect(result.hitRight).toBe(false);
    expect(result.hitTop).toBe(false);
    expect(result.hitBottom).toBe(false);
    expect(result.vx).toBe(0);
    expect(result.vy).toBe(0);
    expect(result.x).toBeGreaterThanOrEqual(wallRight + HALF_W);
    expect(result.x).toBeLessThan(wallRight + HALF_W + CONTACT_TOL);
    expect(result.x - HALF_W).toBeGreaterThanOrEqual(wallRight);
    expect(result.y).toBe(STAND_Y);
    expectNoOverlap(grid, result);
  });

  it('only zeroes velocity that points into the blocking surface', () => {
    const walls = makeGrid(WALLS);

    const rightWall = step(walls, { x: 100, y: 60, vx: -50, vy: 0 }, 60, 0);
    expect(rightWall.hitRight).toBe(true);
    expect(rightWall.vx).toBe(-50);

    const leftWall = step(walls, { x: 100, y: 60, vx: 50, vy: 0 }, -60, 0);
    expect(leftWall.hitLeft).toBe(true);
    expect(leftWall.vx).toBe(50);

    const floor = step(walls, { x: 80, y: 80, vx: 0, vy: -20 }, 0, 100);
    expect(floor.hitBottom).toBe(true);
    expect(floor.vy).toBe(-20);

    const ceiling = step(makeGrid(CEILING), { x: 80, y: 80, vx: 0, vy: 20 }, 0, -100);
    expect(ceiling.hitTop).toBe(true);
    expect(ceiling.vy).toBe(20);
  });

  it('lands on the floor from a fall: hitBottom, vy zeroed, vx untouched', () => {
    const grid = makeGrid(OPEN_ROOM);
    const result = step(grid, { x: 80, y: 60, vx: 30, vy: 200 }, 0, 100);
    expect(result.hitBottom).toBe(true);
    expect(result.hitTop).toBe(false);
    expect(result.hitLeft).toBe(false);
    expect(result.hitRight).toBe(false);
    expect(result.vy).toBe(0);
    expect(result.vx).toBe(30);
    expect(result.x).toBe(80);
    expect(result.y + HALF_H).toBeLessThanOrEqual(FLOOR_TOP);
    expect(result.y + HALF_H).toBeGreaterThan(FLOOR_TOP - CONTACT_TOL);
    expect(result.y).toBeCloseTo(STAND_Y, 3);
    expectNoOverlap(grid, result);
  });

  it('bonks the ceiling: hitTop and negative vy zeroed', () => {
    const grid = makeGrid(CEILING);
    const ceilingBottom = TILE_SIZE; // 16
    const result = step(grid, { x: 80, y: 90, vx: 40, vy: -200 }, 0, -100);
    expect(result.hitTop).toBe(true);
    expect(result.hitBottom).toBe(false);
    expect(result.hitLeft).toBe(false);
    expect(result.hitRight).toBe(false);
    expect(result.vy).toBe(0);
    expect(result.vx).toBe(40);
    expect(result.x).toBe(80);
    expect(result.y - HALF_H).toBeGreaterThanOrEqual(ceilingBottom);
    expect(result.y - HALF_H).toBeLessThan(ceilingBottom + CONTACT_TOL);
    expect(result.y).toBeCloseTo(ceilingBottom + HALF_H, 3);
    expectNoOverlap(grid, result);
  });

  it('slides diagonally along a wall while continuing to fall', () => {
    const grid = makeGrid(WALLS);
    const result = step(grid, { x: 136, y: 40, vx: 100, vy: 100 }, 20, 30);
    expect(result.hitRight).toBe(true);
    expect(result.hitLeft).toBe(false);
    expect(result.hitTop).toBe(false);
    expect(result.hitBottom).toBe(false);
    expect(result.vx).toBe(0);
    expect(result.vy).toBe(100);
    expect(result.x).toBeCloseTo(9 * TILE_SIZE - HALF_W, 3);
    expect(result.y).toBeCloseTo(70, 9);
    expectNoOverlap(grid, result);
  });

  it('reports hitRight and hitBottom together when sliding down a wall into the floor', () => {
    const grid = makeGrid(WALLS);
    const result = step(grid, { x: 136, y: 70, vx: 100, vy: 100 }, 20, 100);
    expect(result.hitRight).toBe(true);
    expect(result.hitBottom).toBe(true);
    expect(result.hitLeft).toBe(false);
    expect(result.hitTop).toBe(false);
    expect(result.vx).toBe(0);
    expect(result.vy).toBe(0);
    expect(result.x).toBeCloseTo(9 * TILE_SIZE - HALF_W, 3);
    expect(result.x + HALF_W).toBeLessThanOrEqual(9 * TILE_SIZE);
    expect(result.y).toBeCloseTo(STAND_Y, 3);
    expect(result.y + HALF_H).toBeLessThanOrEqual(FLOOR_TOP);
    expectNoOverlap(grid, result);
  });

  it('treats exact boundary contact as non-overlapping, then collides on the next push', () => {
    const grid = makeGrid(OPEN_ROOM);
    // One substep of 4px ends with the body bottom exactly on y = 128.
    const touching = step(grid, { x: 80, y: FLOOR_TOP - HALF_H - 4, vx: 0, vy: 60 }, 0, 4);
    expect(touching.y + HALF_H).toBe(FLOOR_TOP);
    expect(touching.hitBottom).toBe(false);
    expect(touching.vy).toBe(60);

    const pushing = step(grid, touching, 0, 0.5);
    expect(pushing.hitBottom).toBe(true);
    expect(pushing.vy).toBe(0);
    expect(pushing.y + HALF_H).toBeLessThanOrEqual(FLOOR_TOP);
    expect(pushing.y + HALF_H).toBeGreaterThan(FLOOR_TOP - CONTACT_TOL);
    expect(pushing.y).toBeCloseTo(STAND_Y, 3);
    expectNoOverlap(grid, pushing);
  });

  it('stays grounded while resting on the floor under repeated small gravity steps', () => {
    const grid = makeGrid(OPEN_ROOM);
    const ys: number[] = [];
    let body: Body = { x: 80, y: STAND_Y, vx: 0, vy: 0 };

    for (let i = 0; i < 20; i += 1) {
      // Simulate gravity being applied again every frame before the move.
      const result = step(grid, { ...body, vy: 13 }, 0, 13 / 60);
      expect(result.hitBottom).toBe(true);
      expect(result.hitTop).toBe(false);
      expect(result.vy).toBe(0);
      expect(result.x).toBe(80);
      expect(result.y).toBeLessThanOrEqual(STAND_Y);
      expect(result.y).toBeGreaterThan(STAND_Y - CONTACT_TOL);
      expect(result.y + HALF_H).toBeLessThanOrEqual(FLOOR_TOP);
      expectNoOverlap(grid, result);
      ys.push(result.y);
      body = { x: result.x, y: result.y, vx: result.vx, vy: result.vy };
    }

    // Resting position must not oscillate or creep downward across frames.
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(1e-9);
  });

  it('stays grounded while walking along the floor', () => {
    const grid = makeGrid(OPEN_ROOM);
    let body: Body = { x: 20, y: STAND_Y, vx: 108, vy: 0 };

    for (let i = 0; i < 10; i += 1) {
      const result = step(grid, { ...body, vy: 13 }, 108 / 60, 13 / 60);
      expect(result.hitBottom).toBe(true);
      expect(result.vy).toBe(0);
      expect(result.y).toBeCloseTo(STAND_Y, 3);
      expectNoOverlap(grid, result);
      body = { x: result.x, y: result.y, vx: result.vx, vy: result.vy };
    }

    expect(body.x).toBeCloseTo(20 + 10 * (108 / 60), 6);
  });

  it('walks off a ledge: partial support still collides, then hitBottom turns false', () => {
    const grid = makeGrid(LEDGE);
    const ledgeEdge = 6 * TILE_SIZE; // 96

    // Ends with left edge at 95, still barely overlapping the last floor tile.
    const onEdge = step(grid, { x: 90, y: STAND_Y, vx: 108, vy: 13 }, 10, 13 / 60);
    expect(onEdge.x).toBeCloseTo(100, 9);
    expect(onEdge.x - HALF_W).toBeLessThan(ledgeEdge);
    expect(onEdge.hitBottom).toBe(true);
    expect(onEdge.vy).toBe(0);
    expect(onEdge.y).toBeGreaterThanOrEqual(STAND_Y - CONTACT_TOL);
    expect(onEdge.y).toBeLessThanOrEqual(STAND_Y);
    expectNoOverlap(grid, onEdge);

    // Now the left edge is past the ledge edge, so gravity is not stopped.
    const falling = step(
      grid,
      { x: onEdge.x, y: onEdge.y, vx: onEdge.vx, vy: 13 },
      1.5,
      13 / 60,
    );
    expect(falling.x).toBeCloseTo(101.5, 9);
    expect(falling.x - HALF_W).toBeGreaterThan(ledgeEdge);
    expect(falling.hitBottom).toBe(false);
    expect(falling.hitLeft).toBe(false);
    expect(falling.hitRight).toBe(false);
    expect(falling.vy).toBe(13);
    expect(falling.y).toBeCloseTo(onEdge.y + 13 / 60, 9);
    expectNoOverlap(grid, falling);
  });

  it('rests on two adjacent floor tiles without horizontal drift', () => {
    const grid = makeGrid(OPEN_ROOM);
    // Centered exactly on the seam between columns 4 and 5 (x = 80).
    const result = step(grid, { x: 80, y: 80, vx: 0, vy: 200 }, 0, 80);
    expect(result.hitBottom).toBe(true);
    expect(result.hitLeft).toBe(false);
    expect(result.hitRight).toBe(false);
    expect(result.x).toBe(80);
    expect(result.vx).toBe(0);
    expect(result.vy).toBe(0);
    expect(result.y).toBeCloseTo(STAND_Y, 3);
    expect(result.y + HALF_H).toBeLessThanOrEqual(FLOOR_TOP);
    expectNoOverlap(grid, result);
  });

  it('lands on the higher tile when straddling a step between two floor heights', () => {
    const grid = makeGrid(STEP_FLOOR);
    const raisedTop = 7 * TILE_SIZE; // 112
    // Span [75, 85] overlaps column 4 (floor top 128) and column 5 (top 112).
    const result = step(grid, { x: 80, y: 80, vx: 0, vy: 200 }, 0, 40);
    expect(result.hitBottom).toBe(true);
    expect(result.hitLeft).toBe(false);
    expect(result.hitRight).toBe(false);
    expect(result.x).toBe(80);
    expect(result.vy).toBe(0);
    expect(result.y + HALF_H).toBeLessThanOrEqual(raisedTop);
    expect(result.y + HALF_H).toBeGreaterThan(raisedTop - CONTACT_TOL);
    expect(result.y).toBeCloseTo(raisedTop - HALF_H, 3);
    expectNoOverlap(grid, result);
  });

  it('blocks on Anchor tiles exactly like Solid tiles', () => {
    const grid = makeGrid(ANCHOR_WALL);

    const wallResult = step(grid, { x: 60, y: 90, vx: 100, vy: 0 }, 60, 0);
    expect(wallResult.hitRight).toBe(true);
    expect(wallResult.vx).toBe(0);
    expect(wallResult.x).toBeLessThanOrEqual(5 * TILE_SIZE - HALF_W);
    expect(wallResult.x).toBeGreaterThan(5 * TILE_SIZE - HALF_W - CONTACT_TOL);
    expect(wallResult.y).toBe(90);
    expectNoOverlap(grid, wallResult);

    const topResult = step(grid, { x: 88, y: 10, vx: 0, vy: 150 }, 0, 80);
    expect(topResult.hitBottom).toBe(true);
    expect(topResult.hitTop).toBe(false);
    expect(topResult.vy).toBe(0);
    expect(topResult.y + HALF_H).toBeLessThanOrEqual(3 * TILE_SIZE);
    expect(topResult.y + HALF_H).toBeGreaterThan(3 * TILE_SIZE - CONTACT_TOL);
    expect(topResult.y).toBeCloseTo(3 * TILE_SIZE - HALF_H, 3);
    expectNoOverlap(grid, topResult);
  });

  it('does not block on Hazard or Goal tiles and treats out-of-bounds as empty', () => {
    const grid = makeGrid(NON_SOLID);
    const through = step(grid, { x: 60, y: 40, vx: 100, vy: 50 }, 80, 40);
    expect(through).toEqual({
      x: 140,
      y: 80,
      vx: 100,
      vy: 50,
      hitLeft: false,
      hitRight: false,
      hitTop: false,
      hitBottom: false,
    });

    const outside = step(grid, { x: 180, y: 150, vx: 60, vy: 60 }, 80, 80);
    expect(outside.x).toBe(260);
    expect(outside.y).toBe(230);
    expect(outside.vx).toBe(60);
    expect(outside.vy).toBe(60);
    expect(outside.hitLeft || outside.hitRight || outside.hitTop || outside.hitBottom).toBe(
      false,
    );
  });

  it('prevents horizontal tunneling through a one-tile wall at high speed', () => {
    const grid = makeGrid(PILLAR);
    const pillarLeft = 6 * TILE_SIZE; // 96
    const pillarRight = 7 * TILE_SIZE; // 112

    // 400px in a single call is 25 tiles, far past the 16px pillar.
    const fromLeft = step(grid, { x: 20, y: STAND_Y, vx: 400, vy: 0 }, 400, 0);
    expect(fromLeft.hitRight).toBe(true);
    expect(fromLeft.hitLeft).toBe(false);
    expect(fromLeft.vx).toBe(0);
    expect(fromLeft.x).toBeLessThanOrEqual(pillarLeft - HALF_W);
    expect(fromLeft.x).toBeGreaterThan(pillarLeft - HALF_W - CONTACT_TOL);
    expect(fromLeft.y).toBe(STAND_Y);
    expectNoOverlap(grid, fromLeft);

    const perFrame = step(grid, { x: 86, y: STAND_Y, vx: 600, vy: 0 }, 10, 0);
    expect(perFrame.hitRight).toBe(true);
    expect(perFrame.vx).toBe(0);
    expect(perFrame.x).toBeLessThanOrEqual(pillarLeft - HALF_W);
    expect(perFrame.x).toBeGreaterThan(pillarLeft - HALF_W - CONTACT_TOL);
    expectNoOverlap(grid, perFrame);

    const fromRight = step(grid, { x: 170, y: STAND_Y, vx: -400, vy: 0 }, -400, 0);
    expect(fromRight.hitLeft).toBe(true);
    expect(fromRight.hitRight).toBe(false);
    expect(fromRight.vx).toBe(0);
    expect(fromRight.x).toBeGreaterThanOrEqual(pillarRight + HALF_W);
    expect(fromRight.x).toBeLessThan(pillarRight + HALF_W + CONTACT_TOL);
    expectNoOverlap(grid, fromRight);
  });

  it('prevents vertical tunneling through a one-tile platform at high speed', () => {
    const grid = makeGrid(PLATFORM);
    const platformTop = 5 * TILE_SIZE; // 80
    const result = step(grid, { x: 80, y: 30, vx: 0, vy: 500 }, 0, 400);
    expect(result.hitBottom).toBe(true);
    expect(result.hitTop).toBe(false);
    expect(result.vy).toBe(0);
    expect(result.y + HALF_H).toBeLessThanOrEqual(platformTop);
    expect(result.y + HALF_H).toBeGreaterThan(platformTop - CONTACT_TOL);
    expect(result.y).toBeCloseTo(platformTop - HALF_H, 3);
    expectNoOverlap(grid, result);
  });

  it('resolves a high-speed diagonal into an inner corner', () => {
    const grid = makeGrid(CORNER);
    const wallLeft = 10 * TILE_SIZE; // 160
    const result = step(grid, { x: 130, y: 40, vx: 250, vy: 280 }, 150, 200);
    expect(result.hitRight).toBe(true);
    expect(result.hitBottom).toBe(true);
    expect(result.hitLeft).toBe(false);
    expect(result.hitTop).toBe(false);
    expect(result.vx).toBe(0);
    expect(result.vy).toBe(0);
    expect(result.x).toBeLessThanOrEqual(wallLeft - HALF_W);
    expect(result.x).toBeGreaterThan(wallLeft - HALF_W - CONTACT_TOL);
    expect(result.y).toBeLessThanOrEqual(FLOOR_TOP - HALF_H);
    expect(result.y).toBeGreaterThan(FLOOR_TOP - HALF_H - CONTACT_TOL);
    expectNoOverlap(grid, result);
  });

  it('handles zero displacement, skipped axes and non-finite displacement gracefully', () => {
    const walls = makeGrid(WALLS);

    const still = step(walls, { x: 100, y: STAND_Y, vx: 12, vy: -34 }, 0, 0);
    expect(still).toEqual({
      x: 100,
      y: STAND_Y,
      vx: 12,
      vy: -34,
      hitLeft: false,
      hitRight: false,
      hitTop: false,
      hitBottom: false,
    });

    // dx = 0 while flush against a wall: X is skipped, so no horizontal hit.
    const atWall = step(walls, { x: 100, y: 60, vx: 0, vy: 0 }, 60, 0);
    expect(atWall.hitRight).toBe(true);
    const downAlongWall = step(walls, { x: atWall.x, y: atWall.y, vx: 0, vy: 50 }, 0, 10);
    expect(downAlongWall.hitRight).toBe(false);
    expect(downAlongWall.hitLeft).toBe(false);
    expect(downAlongWall.hitTop).toBe(false);
    expect(downAlongWall.hitBottom).toBe(false);
    expect(downAlongWall.x).toBe(atWall.x);
    expect(downAlongWall.y).toBeCloseTo(atWall.y + 10, 9);
    expect(downAlongWall.vy).toBe(50);

    // dy = 0 while flush on the floor: Y is skipped, so no hitBottom.
    const onFloor = step(
      makeGrid(OPEN_ROOM),
      { x: 80, y: STAND_Y - CONTACT_SKIN, vx: 30, vy: 0 },
      10,
      0,
    );
    expect(onFloor.hitBottom).toBe(false);
    expect(onFloor.hitTop).toBe(false);
    expect(onFloor.x).toBeCloseTo(90, 9);
    expect(onFloor.y).toBe(STAND_Y - CONTACT_SKIN);
    expect(onFloor.vx).toBe(30);

    const nonFinite = step(walls, { x: 80, y: 60, vx: 7, vy: 8 }, Number.NaN, Infinity);
    expect(nonFinite).toEqual({
      x: 80,
      y: 60,
      vx: 7,
      vy: 8,
      hitLeft: false,
      hitRight: false,
      hitTop: false,
      hitBottom: false,
    });
  });

  it('never penetrates during a multi-frame fall and slide into a corner', () => {
    const grid = makeGrid(WALLS);
    let body: Body = { x: 100, y: 40, vx: 110, vy: 0 };
    let last = step(grid, body, 0, 0);

    for (let frame = 0; frame < 180; frame += 1) {
      body.vy = Math.min(body.vy + 13, 380);
      last = step(grid, body, body.vx / 60, body.vy / 60);
      expectNoOverlap(grid, last);
      body = { x: last.x, y: last.y, vx: last.vx, vy: last.vy };
    }

    expect(last.hitBottom).toBe(true);
    expect(body.vx).toBe(0);
    expect(body.vy).toBe(0);
    expect(body.x).toBeCloseTo(9 * TILE_SIZE - HALF_W, 3);
    expect(body.y + HALF_H).toBeLessThanOrEqual(FLOOR_TOP);
    expect(body.y + HALF_H).toBeGreaterThan(FLOOR_TOP - CONTACT_TOL);
  });
});

// ---------------------------------------------------------------------------
// Raycast fixture (10 columns x 10 rows, tile size 16 => 160px x 160px).
//   Solid tile at (5, 2):  x in [80, 96),  y in [32, 48)
//   Anchor tile at (4, 6): x in [64, 80), y in [96, 112)
// ---------------------------------------------------------------------------

const RAY_ROWS = [
  '..........',
  '..........',
  '.....#....',
  '..........',
  '..........',
  '..........',
  '....A.....',
  '..........',
  '..........',
  '..........',
];

function castHit(
  grid: TileGrid,
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  maxDistance: number,
): RaycastHit {
  const hit = raycastSolid(grid, ox, oy, dx, dy, maxDistance);
  if (hit === null) throw new Error('Expected raycastSolid to return a hit');
  return hit;
}

describe('raycastSolid', () => {
  const grid = makeGrid(RAY_ROWS);

  it('hits a Solid tile horizontally with entry point, tile, normal and distance', () => {
    const hit = castHit(grid, 0, 40, 1, 0, 200);
    expect(hit).toEqual({
      x: 80,
      y: 40,
      distance: 80,
      tx: 5,
      ty: 2,
      nx: -1,
      ny: 0,
      kind: TileKind.Solid,
    });
  });

  it('normalizes non-unit directions and keeps distance in pixels', () => {
    const hit = castHit(grid, 160, 40, -2, 0, 200);
    expect(hit).toEqual({
      x: 96,
      y: 40,
      distance: 64,
      tx: 5,
      ty: 2,
      nx: 1,
      ny: 0,
      kind: TileKind.Solid,
    });
  });

  it('hits vertically from below with the normal pointing back toward the origin', () => {
    const hit = castHit(grid, 88, 160, 0, -3, 200);
    expect(hit).toEqual({
      x: 88,
      y: 48,
      distance: 112,
      tx: 5,
      ty: 2,
      nx: 0,
      ny: 1,
      kind: TileKind.Solid,
    });
  });

  it('hits an Anchor tile vertically from above and reports Anchor kind', () => {
    const hit = castHit(grid, 72, 0, 0, 1, 200);
    expect(hit).toEqual({
      x: 72,
      y: 96,
      distance: 96,
      tx: 4,
      ty: 6,
      nx: 0,
      ny: -1,
      kind: TileKind.Anchor,
    });
  });

  it('hits a Solid tile diagonally with a non-normalized direction', () => {
    const hit = castHit(grid, 0, 16, 4, 1, 200);
    expect(hit.tx).toBe(5);
    expect(hit.ty).toBe(2);
    expect(hit.kind).toBe(TileKind.Solid);
    expect(hit.nx).toBe(-1);
    expect(hit.ny).toBe(0);
    expect(hit.x).toBe(80);
    expect(hit.y).toBeCloseTo(36, 9);
    expect(hit.distance).toBeCloseTo(20 * Math.sqrt(17), 9);
  });

  it('hits an Anchor tile diagonally from the left', () => {
    const hit = castHit(grid, 0, 88, 4, 1, 200);
    expect(hit.tx).toBe(4);
    expect(hit.ty).toBe(6);
    expect(hit.kind).toBe(TileKind.Anchor);
    expect(hit.nx).toBe(-1);
    expect(hit.ny).toBe(0);
    expect(hit.x).toBe(64);
    expect(hit.y).toBeCloseTo(104, 9);
    expect(hit.distance).toBeCloseTo(16 * Math.sqrt(17), 9);
  });

  it('hits the top face of a Solid tile diagonally', () => {
    const hit = castHit(grid, 100, 0, -1, 2, 200);
    expect(hit.tx).toBe(5);
    expect(hit.ty).toBe(2);
    expect(hit.kind).toBe(TileKind.Solid);
    expect(hit.nx).toBe(0);
    expect(hit.ny).toBe(-1);
    expect(hit.y).toBe(32);
    expect(hit.x).toBeCloseTo(84, 9);
    expect(hit.distance).toBeCloseTo(16 * Math.sqrt(5), 9);
  });

  it('returns exact boundary entry points for hook-style rays from open space', () => {
    const side = castHit(grid, 40, 24, 1, 0.5, HOOK_SURFACE_RANGE);
    expect(side.x).toBe(5 * TILE_SIZE);
    expect(side.x).toBe(80);
    expect(side.y).toBeCloseTo(44, 9);
    expect(side.distance).toBeCloseTo(Math.hypot(40, 20), 9);
    expect(side.tx).toBe(5);
    expect(side.ty).toBe(2);
    expect(side.nx).toBe(-1);
    expect(side.ny).toBe(0);
    expect(side.kind).toBe(TileKind.Solid);

    const hookX = side.x + side.nx * HOOK_SURFACE_OFFSET;
    const hookY = side.y + side.ny * HOOK_SURFACE_OFFSET;
    expect(hookX).toBe(78);
    expect(grid.isSolid(grid.worldToTileX(hookX), grid.worldToTileY(hookY))).toBe(false);

    const top = castHit(grid, 88, 120, 0, -1, HOOK_SURFACE_RANGE);
    expect(top.x).toBe(88);
    expect(top.y).toBe(48);
    expect(top.distance).toBe(72);
    expect(top.tx).toBe(5);
    expect(top.ty).toBe(2);
    expect(top.nx).toBe(0);
    expect(top.ny).toBe(1);
    expect(top.kind).toBe(TileKind.Solid);

    const topHookY = top.y + top.ny * HOOK_SURFACE_OFFSET;
    expect(topHookY).toBe(50);
    expect(grid.isSolid(grid.worldToTileX(top.x), grid.worldToTileY(topHookY))).toBe(false);
  });

  it('respects maxDistance: misses when too short and hits at exactly the hit distance', () => {
    expect(raycastSolid(grid, 0, 40, 1, 0, 79.999)).toBeNull();
    expect(raycastSolid(grid, 0, 40, 1, 0, 80)).not.toBeNull();
    expect(castHit(grid, 0, 40, 1, 0, 200).distance).toBe(80);

    // Even with a scaled direction vector, maxDistance is measured in pixels.
    const scaled = castHit(grid, 0, 40, 10, 0, 80);
    expect(scaled.distance).toBe(80);

    const diagonalDistance = 20 * Math.sqrt(17);
    expect(raycastSolid(grid, 0, 16, 4, 1, diagonalDistance - 0.01)).toBeNull();
    const exactDiagonal = castHit(grid, 0, 16, 4, 1, diagonalDistance);
    expect(exactDiagonal.distance).toBeCloseTo(diagonalDistance, 9);

    expect(raycastSolid(grid, 72, 0, 0, 1, 95.999)).toBeNull();
    const exactVertical = castHit(grid, 72, 0, 0, 1, 96);
    expect(exactVertical.distance).toBe(96);
  });

  it('returns null when nothing blocks the ray or the ray leaves the grid', () => {
    // Row 7 is empty all the way across; the ray exits the right edge.
    expect(raycastSolid(grid, 0, 120, 1, 0, 500)).toBeNull();
    // Row 0 is empty; the ray exits the right edge.
    expect(raycastSolid(grid, 0, 8, 1, 0, 1000)).toBeNull();
    // Column 5 below the Solid tile is empty; the ray exits the bottom edge.
    expect(raycastSolid(grid, 88, 130, 0, 1, 1000)).toBeNull();
    // Immediately leaving the grid.
    expect(raycastSolid(grid, 72, 0, 0, -1, 100)).toBeNull();
    expect(raycastSolid(grid, 10, 10, -1, 0, 100)).toBeNull();
    // Starting just right of the Solid tile and aiming away from it.
    expect(raycastSolid(grid, 96, 40, 1, 0, 500)).toBeNull();
  });

  it('returns null for zero direction, near-zero direction, or non-positive maxDistance', () => {
    expect(raycastSolid(grid, 0, 40, 0, 0, 100)).toBeNull();
    expect(raycastSolid(grid, 0, 40, 0, 0, 0)).toBeNull();
    expect(raycastSolid(grid, 0, 40, 1, 0, 0)).toBeNull();
    expect(raycastSolid(grid, 0, 40, 1, 0, -10)).toBeNull();
    expect(raycastSolid(grid, 0, 40, 1e-12, 0, 100)).toBeNull();
    expect(raycastSolid(grid, 72, 0, 0, 1e-12, 100)).toBeNull();
  });

  it('returns an immediate hit at distance 0 when the origin is inside a Solid tile', () => {
    expect(castHit(grid, 88, 40, 1, 0, 100)).toEqual({
      x: 88,
      y: 40,
      distance: 0,
      tx: 5,
      ty: 2,
      nx: -1,
      ny: 0,
      kind: TileKind.Solid,
    });

    const upward = castHit(grid, 88, 40, 0, -5, 100);
    expect(upward.distance).toBe(0);
    expect(upward.x).toBe(88);
    expect(upward.y).toBe(40);
    expect(upward.tx).toBe(5);
    expect(upward.ty).toBe(2);
    expect(upward.nx).toBe(0);
    expect(upward.ny).toBe(1);
    expect(upward.kind).toBe(TileKind.Solid);
  });

  it('returns an immediate hit at distance 0 with Anchor kind inside an Anchor tile', () => {
    expect(castHit(grid, 70, 100, 0, 1, 100)).toEqual({
      x: 70,
      y: 100,
      distance: 0,
      tx: 4,
      ty: 6,
      nx: 0,
      ny: -1,
      kind: TileKind.Anchor,
    });
  });
});
