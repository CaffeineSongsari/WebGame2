import { describe, expect, it } from 'vitest';
import { TileGrid, TileKind } from '../src/gameplay/collision/TileGrid';
import {
  createEnemyEntities,
  ENEMY_GRAPPLE_CONE,
  ENEMY_GRAPPLE_RANGE,
  findEnemyGrappleTarget,
  getEnemyGrapplePoint,
  type EnemyAimQuery,
  type EnemyEntity,
  type EnemyGrappleCandidate,
} from '../src/gameplay/combat/enemies';
import type { EnemyType } from '../src/gameplay/level/types';

const TS = 16;

function makeGrid(
  solids: ReadonlyArray<readonly [number, number]> = [],
  cols = 40,
  rows = 24,
): TileGrid {
  const tiles = new Array<number>(cols * rows).fill(TileKind.Empty);
  for (const [tx, ty] of solids) {
    if (tx < 0 || ty < 0 || tx >= cols || ty >= rows) {
      throw new Error(`Solid tile out of range: (${tx}, ${ty})`);
    }
    tiles[ty * cols + tx] = TileKind.Solid;
  }
  return new TileGrid(cols, rows, tiles, TS);
}

/** Moth spawn positioned so its grapple point (y - halfH/2 = y - 3) is at (px, py). */
function mothWithPoint(px: number, py: number): EnemyEntity {
  return createEnemyEntities([{ type: 'moth', x: px, y: py + 3 }])[0]!;
}

/** Crawler spawn positioned so its grapple point (y - 3.5) is at (px, py). */
function crawlerWithPoint(px: number, py: number): EnemyEntity {
  return createEnemyEntities([{ type: 'crawler', x: px, y: py + 3.5 }])[0]!;
}

function pointAt(originX: number, originY: number, angle: number, dist: number): { x: number; y: number } {
  return { x: originX + Math.cos(angle) * dist, y: originY + Math.sin(angle) * dist };
}

function enemyWithId(enemy: EnemyEntity, id: number): EnemyEntity {
  return { ...enemy, id };
}

function buildQuery(
  grid: TileGrid,
  originX: number,
  originY: number,
  dirX: number,
  dirY: number,
  enemies: readonly EnemyEntity[],
  overrides: Partial<Pick<EnemyAimQuery, 'range' | 'cone'>> = {},
): EnemyAimQuery {
  return {
    originX,
    originY,
    dirX,
    dirY,
    range: overrides.range ?? ENEMY_GRAPPLE_RANGE,
    cone: overrides.cone ?? ENEMY_GRAPPLE_CONE,
    grid,
    enemies,
  };
}

function makeQuery(
  grid: TileGrid,
  originX: number,
  originY: number,
  dirX: number,
  dirY: number,
  enemies: readonly EnemyEntity[],
  overrides: Partial<Pick<EnemyAimQuery, 'range' | 'cone'>> = {},
): EnemyGrappleCandidate | null {
  return findEnemyGrappleTarget(buildQuery(grid, originX, originY, dirX, dirY, enemies, overrides));
}

function expectCandidate(result: EnemyGrappleCandidate | null): EnemyGrappleCandidate {
  expect(result).not.toBeNull();
  if (!result) throw new Error('Expected an enemy grapple candidate');
  expect(result.kind).toBe('enemy');
  return result;
}

describe('findEnemyGrappleTarget', () => {
  it('picks a living light enemy inside the cone, range and line of sight', () => {
    const grid = makeGrid();
    // Turret first (id 1) is skipped because it cannot be grappled.
    const enemies = createEnemyEntities([
      { type: 'turret', x: 140, y: 100 },
      { type: 'crawler', x: 220, y: 100 },
    ]);
    const result = expectCandidate(makeQuery(grid, 100, 100, 1, 0, enemies));

    const point = getEnemyGrapplePoint(enemies[1]!);
    expect(point).toEqual({ x: 220, y: 96.5 });
    const d = Math.hypot(120, -3.5);
    expect(result.enemyId).toBe(2);
    expect(result.x).toBe(220);
    expect(result.y).toBe(96.5);
    expect(result.distance).toBeCloseTo(d, 9);
    expect(result.nx).toBeCloseTo(-120 / d, 9);
    expect(result.ny).toBeCloseTo(3.5 / d, 9);
    expect(result.tx).toBe(13); // floor(220 / 16)
    expect(result.ty).toBe(6); // floor(96.5 / 16)

    // Moths are also light enemies and use (y - halfH * 0.5) as the point.
    const moth = createEnemyEntities([{ type: 'moth', x: 160, y: 103 }]);
    const mothResult = expectCandidate(makeQuery(grid, 100, 100, 1, 0, moth));
    expect(mothResult).toEqual({
      kind: 'enemy',
      enemyId: 1,
      x: 160,
      y: 100,
      distance: 60,
      nx: -1,
      ny: 0,
      tx: 10,
      ty: 6,
    });
  });

  it('ignores turrets (grapple none) and dead enemies', () => {
    const grid = makeGrid();
    const turret = createEnemyEntities([{ type: 'turret', x: 110, y: 105 }])[0]!;
    const deadCrawler = crawlerWithPoint(120, 100);
    deadCrawler.alive = false;
    deadCrawler.state = 'dead';
    deadCrawler.hp = 0;

    const onlyUnhookable = [enemyWithId(turret, 1), enemyWithId(deadCrawler, 2)];
    expect(makeQuery(grid, 100, 100, 1, 0, onlyUnhookable)).toBeNull();

    // A dead-state enemy is skipped even if `alive` was not cleared.
    const deadStateOnly = enemyWithId(mothWithPoint(130, 100), 3);
    deadStateOnly.state = 'dead';
    expect(makeQuery(grid, 100, 100, 1, 0, [deadStateOnly])).toBeNull();

    // alive=false alone is enough to skip.
    const notAlive = enemyWithId(mothWithPoint(130, 100), 4);
    notAlive.alive = false;
    expect(makeQuery(grid, 100, 100, 1, 0, [notAlive])).toBeNull();

    // Mixing in a live light enemy picks the live one.
    const live = enemyWithId(mothWithPoint(160, 100), 5);
    const result = expectCandidate(
      makeQuery(grid, 100, 100, 1, 0, [turret, deadCrawler, deadStateOnly, notAlive, live]),
    );
    expect(result.enemyId).toBe(5);
    expect(result.distance).toBe(60);
  });

  it('returns null when the target is outside the default cone or range', () => {
    const grid = makeGrid();
    const originX = 100;
    const originY = 100;

    // Outside the cone: perpendicular and just past 0.36 rad on either side.
    for (const angle of [Math.PI / 2, -Math.PI / 2, Math.PI, 0.36 + 0.01, -0.36 - 0.01]) {
      const p = pointAt(originX, originY, angle, 100);
      const enemy = enemyWithId(mothWithPoint(p.x, p.y), 1);
      expect(makeQuery(grid, originX, originY, 1, 0, [enemy])).toBeNull();
    }

    // Just inside the cone is accepted.
    const inside = pointAt(originX, originY, 0.35, 100);
    const insideEnemy = enemyWithId(mothWithPoint(inside.x, inside.y), 1);
    const insideResult = expectCandidate(makeQuery(grid, originX, originY, 1, 0, [insideEnemy]));
    expect(insideResult.distance).toBeCloseTo(100, 9);

    // Out of range at 181px; at exactly 180px it is still valid.
    const tooFar = enemyWithId(mothWithPoint(originX + 181, originY), 1);
    expect(makeQuery(grid, originX, originY, 1, 0, [tooFar])).toBeNull();

    const atRange = enemyWithId(mothWithPoint(originX + 180, originY), 2);
    const atRangeResult = expectCandidate(makeQuery(grid, originX, originY, 1, 0, [atRange]));
    expect(atRangeResult.enemyId).toBe(2);
    expect(atRangeResult.distance).toBeCloseTo(180, 9);
    expect(atRangeResult.tx).toBe(Math.floor(280 / TS));
    expect(atRangeResult.ty).toBe(Math.floor(100 / TS));

    // Default constants match the documented contract.
    expect(ENEMY_GRAPPLE_RANGE).toBe(180);
    expect(ENEMY_GRAPPLE_CONE).toBe(0.36);
  });

  it('skips targets closer than 1e-6 to the origin', () => {
    const grid = makeGrid();
    const atOrigin = enemyWithId(mothWithPoint(100, 100), 1);
    expect(makeQuery(grid, 100, 100, 1, 0, [atOrigin])).toBeNull();

    const barelyOff = enemyWithId(mothWithPoint(100 + 1e-7, 100), 2);
    expect(makeQuery(grid, 100, 100, 1, 0, [barelyOff])).toBeNull();

    // Just above the threshold is accepted.
    const justOff = enemyWithId(mothWithPoint(100 + 1e-5, 100), 3);
    const result = expectCandidate(makeQuery(grid, 100, 100, 1, 0, [justOff]));
    expect(result.enemyId).toBe(3);
    expect(result.distance).toBeCloseTo(1e-5, 12);
  });

  it('rejects zero, tiny and non-finite query fields', () => {
    const grid = makeGrid();
    const enemy = enemyWithId(mothWithPoint(160, 100), 1);

    expect(makeQuery(grid, 100, 100, 0, 0, [enemy])).toBeNull();
    expect(makeQuery(grid, 100, 100, 1e-10, 0, [enemy])).toBeNull();
    expect(makeQuery(grid, 100, 100, 0, -1e-10, [enemy])).toBeNull();

    const badDirs: Array<[number, number]> = [
      [Number.NaN, 0],
      [0, Number.NaN],
      [Number.POSITIVE_INFINITY, 0],
      [0, Number.NEGATIVE_INFINITY],
    ];
    for (const [dirX, dirY] of badDirs) {
      expect(makeQuery(grid, 100, 100, dirX, dirY, [enemy])).toBeNull();
    }

    expect(makeQuery(grid, Number.NaN, 100, 1, 0, [enemy])).toBeNull();
    expect(makeQuery(grid, 100, Number.POSITIVE_INFINITY, 1, 0, [enemy])).toBeNull();
    expect(makeQuery(grid, 100, 100, 1, 0, [enemy], { range: Number.NaN })).toBeNull();
    expect(
      makeQuery(grid, 100, 100, 1, 0, [enemy], { range: Number.POSITIVE_INFINITY }),
    ).toBeNull();
    expect(makeQuery(grid, 100, 100, 1, 0, [enemy], { cone: Number.NaN })).toBeNull();
    expect(
      makeQuery(grid, 100, 100, 1, 0, [enemy], { cone: Number.NEGATIVE_INFINITY }),
    ).toBeNull();
    expect(makeQuery(grid, 100, 100, 1, 0, [enemy], { range: 0 })).toBeNull();
    expect(makeQuery(grid, 100, 100, 1, 0, [enemy], { range: -50 })).toBeNull();
    expect(makeQuery(grid, 100, 100, 1, 0, [enemy], { cone: -0.1 })).toBeNull();
  });

  it('blocks targets behind solid tiles and ignores tiles past the 12px inset', () => {
    const originX = 100;
    const originY = 100;
    const enemy = enemyWithId(mothWithPoint(220, 100), 1);

    // Solid tile at column 10, row 6 (x 160..176, y 96..112) sits on the ray.
    const blocked = makeGrid([[10, 6]]);
    expect(makeQuery(blocked, originX, originY, 1, 0, [enemy])).toBeNull();

    // A tile in row 5 (y 80..96) is above the ray at y=100 and does not block.
    const above = makeGrid([[10, 5]]);
    const clearResult = expectCandidate(makeQuery(above, originX, originY, 1, 0, [enemy]));
    expect(clearResult.enemyId).toBe(1);
    expect(clearResult.distance).toBe(120);

    // A tile hugging the target inside the last 12px is not raycast:
    // point at x=212 (d=112), cast length 100 stops at x=200 before column 13.
    const insetEnemy = enemyWithId(mothWithPoint(212, 100), 2);
    const insetGrid = makeGrid([[13, 6]]); // x 208..224
    const insetResult = expectCandidate(makeQuery(insetGrid, originX, originY, 1, 0, [insetEnemy]));
    expect(insetResult.enemyId).toBe(2);
    expect(insetResult.distance).toBe(112);

    // A tile at column 12 (x 192..208) is reached at distance 92 < 100 and blocks.
    const beforeInset = makeGrid([[12, 6]]);
    expect(makeQuery(beforeInset, originX, originY, 1, 0, [insetEnemy])).toBeNull();
  });

  it('skips the line-of-sight ray entirely for targets within 12px', () => {
    // Origin (111,100) is in column 6; target point (120,100) is in column 7.
    // The solid tile at (7, 6) covers the point but d=9 <= 12, so no ray is cast.
    const grid = makeGrid([[7, 6]]);
    const enemy = enemyWithId(mothWithPoint(120, 100), 1);
    const result = expectCandidate(makeQuery(grid, 111, 100, 1, 0, [enemy]));
    expect(result.enemyId).toBe(1);
    expect(result.distance).toBe(9);
    expect(result.tx).toBe(7);
    expect(result.ty).toBe(6);

    // Exactly 12px also skips the ray (strictly d > 12).
    const d12Enemy = enemyWithId(mothWithPoint(112, 100), 2);
    const d12 = expectCandidate(makeQuery(grid, 100, 100, 1, 0, [d12Enemy]));
    expect(d12.distance).toBe(12);

    // 12.0001px still skips the tile 12px away (cast length 0.0001 never reaches it).
    const d120001 = enemyWithId(mothWithPoint(112.0001, 100), 3);
    const nearly = expectCandidate(makeQuery(grid, 100, 100, 1, 0, [d120001]));
    expect(nearly.distance).toBeCloseTo(12.0001, 9);

    // Once d > 12, the cast length d - 12 reaches a tile starting 1px away:
    // origin (111,100), point (124,100) -> d=13, 1px cast hits column 7 at x=112.
    const d13Enemy = enemyWithId(mothWithPoint(124, 100), 4);
    expect(makeQuery(grid, 111, 100, 1, 0, [d13Enemy])).toBeNull();
  });

  it('chooses the smallest angle, not the nearest distance', () => {
    const grid = makeGrid();
    const originX = 100;
    const originY = 100;
    const wide = pointAt(originX, originY, 0.25, 80);
    const narrow = pointAt(originX, originY, 0.05, 150);
    const wideEnemy = enemyWithId(mothWithPoint(wide.x, wide.y), 1);
    const narrowEnemy = enemyWithId(mothWithPoint(narrow.x, narrow.y), 2);

    const result = expectCandidate(makeQuery(grid, originX, originY, 1, 0, [wideEnemy, narrowEnemy]));
    expect(result.enemyId).toBe(2);
    expect(result.distance).toBeCloseTo(150, 9);

    // Order in the input array does not matter.
    const reversed = expectCandidate(
      makeQuery(grid, originX, originY, 1, 0, [narrowEnemy, wideEnemy]),
    );
    expect(reversed.enemyId).toBe(2);

    // Three candidates: the narrowest angle still wins.
    const middle = pointAt(originX, originY, -0.1, 60);
    const middleEnemy = enemyWithId(mothWithPoint(middle.x, middle.y), 3);
    const three = expectCandidate(
      makeQuery(grid, originX, originY, 1, 0, [wideEnemy, middleEnemy, narrowEnemy]),
    );
    expect(three.enemyId).toBe(2);
  });

  it('breaks exact angle ties by nearest distance and then by input order', () => {
    const grid = makeGrid();
    const originX = 100;
    const originY = 100;
    const farPoint = pointAt(originX, originY, 0.1, 150);
    const nearPoint = pointAt(originX, originY, -0.1, 80);
    const far = enemyWithId(mothWithPoint(farPoint.x, farPoint.y), 1);
    const near = enemyWithId(mothWithPoint(nearPoint.x, nearPoint.y), 2);

    const farFirst = expectCandidate(makeQuery(grid, originX, originY, 1, 0, [far, near]));
    expect(farFirst.enemyId).toBe(2);
    expect(farFirst.distance).toBeCloseTo(80, 9);

    const nearFirst = expectCandidate(makeQuery(grid, originX, originY, 1, 0, [near, far]));
    expect(nearFirst.enemyId).toBe(2);

    // Identical angle and distance: the earlier enemy in the list wins deterministically.
    const first = enemyWithId(mothWithPoint(160, 100), 1);
    const second = enemyWithId(mothWithPoint(160, 100), 2);
    const tie = expectCandidate(makeQuery(grid, originX, originY, 1, 0, [first, second]));
    expect(tie.enemyId).toBe(1);
    const tieReversed = expectCandidate(makeQuery(grid, originX, originY, 1, 0, [second, first]));
    expect(tieReversed.enemyId).toBe(2);
  });

  it('returns a normal pointing back toward the origin and the target tile coordinates', () => {
    const grid = makeGrid();
    const originX = 53.5;
    const originY = 61.25;
    const pointX = 133.5;
    const pointY = 85.25;
    const enemy = enemyWithId(mothWithPoint(pointX, pointY), 7);

    // Non-normalized aim direction along the exact vector to the point.
    const result = expectCandidate(
      makeQuery(grid, originX, originY, 80, 24, [enemy]),
    );
    const d = Math.hypot(80, 24);
    expect(result.enemyId).toBe(7);
    expect(result.x).toBe(pointX);
    expect(result.y).toBe(pointY);
    expect(result.distance).toBeCloseTo(d, 9);
    expect(result.nx).toBeCloseTo(-80 / d, 9);
    expect(result.ny).toBeCloseTo(-24 / d, 9);
    expect(Math.hypot(result.nx, result.ny)).toBeCloseTo(1, 12);
    // Normal points from target back toward the origin.
    expect(result.x + result.nx * result.distance).toBeCloseTo(originX, 9);
    expect(result.y + result.ny * result.distance).toBeCloseTo(originY, 9);
    expect(result.tx).toBe(Math.floor(pointX / TS));
    expect(result.ty).toBe(Math.floor(pointY / TS));
    expect(result.tx).toBe(8);
    expect(result.ty).toBe(5);

    // Scaling the aim direction by any positive factor gives the same candidate.
    const scaled = expectCandidate(makeQuery(grid, originX, originY, 800, 240, [enemy]));
    expect(scaled).toEqual(result);
    const scaledDown = expectCandidate(makeQuery(grid, originX, originY, 8, 2.4, [enemy]));
    expect(scaledDown).toEqual(result);
  });

  it('handles horizontal aim without negative zero normals', () => {
    const grid = makeGrid();
    const enemy = enemyWithId(mothWithPoint(210, 100), 3);
    const result = expectCandidate(makeQuery(grid, 100, 100, 1, 0, [enemy]));
    expect(result.nx).toBe(-1);
    expect(Object.is(result.ny, 0)).toBe(true);
    expect(result.tx).toBe(13);
    expect(result.ty).toBe(6);

    const leftEnemy = enemyWithId(mothWithPoint(0, 100), 4);
    const left = expectCandidate(makeQuery(grid, 100, 100, -3, 0, [leftEnemy]));
    expect(left.nx).toBe(1);
    expect(Object.is(left.ny, 0)).toBe(true);
  });

  it('respects custom range and cone values', () => {
    const grid = makeGrid();
    const originX = 100;
    const originY = 100;
    const p = pointAt(originX, originY, 0.2, 100);
    const enemy = enemyWithId(mothWithPoint(p.x, p.y), 1);

    // Defaults (range 180, cone 0.36) accept it.
    expect(makeQuery(grid, originX, originY, 1, 0, [enemy])).not.toBeNull();

    // Custom range.
    expect(makeQuery(grid, originX, originY, 1, 0, [enemy], { range: 99.9 })).toBeNull();
    const atRange = expectCandidate(
      makeQuery(grid, originX, originY, 1, 0, [enemy], { range: 100 }),
    );
    expect(atRange.enemyId).toBe(1);
    expect(makeQuery(grid, originX, originY, 1, 0, [enemy], { range: 150 })).not.toBeNull();

    // Custom cone.
    expect(makeQuery(grid, originX, originY, 1, 0, [enemy], { cone: 0.19 })).toBeNull();
    expect(makeQuery(grid, originX, originY, 1, 0, [enemy], { cone: 0.21 })).not.toBeNull();

    // Cone 0 accepts only an exactly aligned target (within the 1e-9 tolerance).
    const onAxis = enemyWithId(mothWithPoint(160, 100), 2);
    const axis = expectCandidate(makeQuery(grid, originX, originY, 1, 0, [onAxis], { cone: 0 }));
    expect(axis.enemyId).toBe(2);
    expect(makeQuery(grid, originX, originY, 1, 0, [enemy], { cone: 0 })).toBeNull();

    // Point constructed exactly at the cone boundary is accepted thanks to epsilon.
    const boundaryPoint = pointAt(originX, originY, 0.3, 100);
    const boundary = enemyWithId(mothWithPoint(boundaryPoint.x, boundaryPoint.y), 3);
    expect(makeQuery(grid, originX, originY, 1, 0, [boundary], { cone: 0.3 })).not.toBeNull();
    expect(makeQuery(grid, originX, originY, 1, 0, [boundary], { cone: 0.299 })).toBeNull();

    // Large custom cone accepts a target that the default cone rejects.
    const side = enemyWithId(mothWithPoint(originX, originY + 60), 4);
    expect(makeQuery(grid, originX, originY, 1, 0, [side])).toBeNull();
    const wideCone = expectCandidate(
      makeQuery(grid, originX, originY, 1, 0, [side], { cone: Math.PI }),
    );
    expect(wideCone.enemyId).toBe(4);
    expect(wideCone.distance).toBe(60);
  });

  it('is deterministic and does not mutate the query enemies', () => {
    const grid = makeGrid();
    const enemies = createEnemyEntities([
      { type: 'turret', x: 130, y: 103 },
      { type: 'crawler', x: 170, y: 120 },
      { type: 'moth', x: 190, y: 112 },
      { type: 'moth', x: 210, y: 103 },
    ]);
    enemies[1]!.vx = 12;
    enemies[2]!.state = 'staggered';
    enemies[2]!.stateTimer = 0.3;
    const snapshot = enemies.map((e) => ({ ...e }));
    const q = buildQuery(grid, 100, 100, 1, 0, enemies);

    const first = expectCandidate(findEnemyGrappleTarget(q));
    for (let i = 0; i < 10; i += 1) {
      expect(findEnemyGrappleTarget(q)).toEqual(first);
    }
    expect(enemies).toEqual(snapshot);
    expect(first.enemyId).toBeGreaterThanOrEqual(1);
    // Moth at (210, 103) has point (210,100): exact alignment, so it wins.
    expect(first.enemyId).toBe(4);
    expect(first.y).toBe(100);
  });

  it('skips enemies with non-finite coordinates defensively', () => {
    const grid = makeGrid();
    const broken = enemyWithId(mothWithPoint(Number.NaN, 100), 1);
    const ok = enemyWithId(mothWithPoint(160, 100), 2);
    const result = expectCandidate(makeQuery(grid, 100, 100, 1, 0, [broken, ok]));
    expect(result.enemyId).toBe(2);

    const brokenY = enemyWithId(mothWithPoint(150, Number.POSITIVE_INFINITY), 3);
    expect(makeQuery(grid, 100, 100, 1, 0, [brokenY])).toBeNull();
  });
});

describe('getEnemyGrapplePoint', () => {
  it('places the hook point slightly above the center for each enemy type', () => {
    const types: EnemyType[] = ['crawler', 'turret', 'moth'];
    const enemies = createEnemyEntities(types.map((type) => ({ type, x: 80, y: 120 })));
    const [crawler, turret, moth] = enemies;
    expect(getEnemyGrapplePoint(crawler!)).toEqual({ x: 80, y: 116.5 });
    expect(getEnemyGrapplePoint(turret!)).toEqual({ x: 80, y: 115 });
    expect(getEnemyGrapplePoint(moth!)).toEqual({ x: 80, y: 117 });
    // Read-only access: calling it never mutates the entity.
    const before = { ...crawler! };
    getEnemyGrapplePoint(crawler!);
    expect(crawler).toEqual(before);
  });
});
