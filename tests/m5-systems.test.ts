import { describe, expect, it } from 'vitest';
import {
  BOSS_DISPLAY_NAMES,
  bossKindOf,
  createBoss,
  getBossDisplayName,
  resetBoss,
} from '../src/gameplay/combat/boss';
import {
  ENEMY_CONFIGS,
  createEnemyEntities,
  findEnemyGrappleTarget,
  getEnemyGrapplePoint,
  updateEnemyAi,
  type EnemyEntity,
  type EnemyPlayerView,
} from '../src/gameplay/combat/enemies';
import { TileGrid, TileKind } from '../src/gameplay/collision/TileGrid';
import { FIXED_DT, PLAYER_HALF_H, TILE_SIZE } from '../src/gameplay/constants';
import {
  CH203_BOSS_SPAWN,
  CH203_LEVEL_ANCHORS,
  CH203_LEVEL_LORE,
  createCh203Level,
} from '../src/gameplay/level/ch203Level';
import type { LevelCheckpoint, LevelData, LoreTrigger } from '../src/gameplay/level/types';
import {
  LORE_TRIGGER_HALF_H,
  LORE_TRIGGER_HALF_W,
  makeFrameInput,
  Simulation,
  type SimEvent,
} from '../src/gameplay/Simulation';

function openGrid(cols = 40, rows = 16): TileGrid {
  return new TileGrid(cols, rows, new Array<number>(cols * rows).fill(TileKind.Empty), TILE_SIZE);
}

function wallGrid(cols = 40, rows = 16, wallCol = 10): TileGrid {
  const tiles = new Array<number>(cols * rows).fill(TileKind.Empty);
  for (let ty = 0; ty < rows; ty += 1) {
    for (let tx = wallCol; tx <= wallCol + 1; tx += 1) {
      tiles[ty * cols + tx] = TileKind.Solid;
    }
  }
  return new TileGrid(cols, rows, tiles, TILE_SIZE);
}

function spawnDrone(x: number, y: number): EnemyEntity {
  return createEnemyEntities([{ type: 'drone', x, y, homeX: x, homeY: y }])[0]!;
}

function stepEnemy(
  enemy: EnemyEntity,
  player: EnemyPlayerView,
  grid: TileGrid,
  frames: number,
): { frame: number; projectiles: ReturnType<typeof updateEnemyAi>['projectiles'] }[] {
  const shots: { frame: number; projectiles: ReturnType<typeof updateEnemyAi>['projectiles'] }[] =
    [];
  for (let frame = 0; frame < frames; frame += 1) {
    const out = updateEnemyAi(enemy, player, grid, FIXED_DT);
    if (out.projectiles.length > 0) shots.push({ frame, projectiles: out.projectiles });
  }
  return shots;
}

describe('security drone (M5 enemy)', () => {
  it('is configured as a light-grapple hovering sentry with 3 HP', () => {
    expect(ENEMY_CONFIGS.drone).toEqual({
      type: 'drone',
      halfW: 7,
      halfH: 6,
      maxHp: 3,
      grapple: 'light',
      guarded: false,
      contactDamage: 0,
      moveSpeed: 36,
      aggroRange: 190,
    });
    const drone = spawnDrone(200, 100);
    expect(drone).toMatchObject({
      id: 1,
      type: 'drone',
      hp: 3,
      maxHp: 3,
      alive: true,
      grapple: 'light',
      guarded: false,
      homeX: 200,
      homeY: 100,
    });
  });

  it('hovers around its home while idle and does not fire outside its aggro range', () => {
    const grid = openGrid();
    const drone = spawnDrone(200, 100);
    const farPlayer: EnemyPlayerView = { x: 560, y: 120, alive: true };
    const shots = stepEnemy(drone, farPlayer, grid, 180);
    expect(shots).toEqual([]);
    expect(drone.state).toBe('idle');
    expect(Math.hypot(drone.x - 200, drone.y - 100)).toBeLessThan(24);
    // A dead player never draws aggro either.
    const deadPlayer: EnemyPlayerView = { x: 140, y: 120, alive: false };
    expect(stepEnemy(drone, deadPlayer, grid, 90)).toEqual([]);
  });

  it('aggros within 190px, telegraphs and fires an aimed bolt, then reloads', () => {
    const grid = openGrid();
    const drone = spawnDrone(240, 100);
    const player: EnemyPlayerView = { x: 140, y: 120, alive: true };
    const shots = stepEnemy(drone, player, grid, 190);

    expect(shots.length).toBe(2);
    const first = shots[0]!;
    expect(first.frame).toBeGreaterThanOrEqual(36);
    expect(first.frame).toBeLessThanOrEqual(48);
    expect(first.projectiles).toHaveLength(1);
    const bolt = first.projectiles[0]!;
    expect(bolt).toMatchObject({
      kind: 'bolt',
      radius: 2,
      damage: 1,
      ttl: 2.6,
    });
    expect(Math.hypot(bolt.vx, bolt.vy)).toBeCloseTo(126, 6);
    const aimX = player.x - bolt.x;
    const aimY = player.y - bolt.y;
    const aimLen = Math.hypot(aimX, aimY);
    const dot = (bolt.vx * aimX + bolt.vy * aimY) / (126 * aimLen);
    expect(dot).toBeGreaterThan(0.999);

    // About two seconds between shots (remaining recover + 1.8s reload).
    const gapFrames = shots[1]!.frame - shots[0]!.frame;
    expect(gapFrames).toBeGreaterThanOrEqual(115);
    expect(gapFrames).toBeLessThanOrEqual(126);
    // After firing it enters recover/windup/chase, never stays dead or staggered.
    expect(['recover', 'chase', 'windup']).toContain(drone.state);
    expect(drone.alive).toBe(true);
  });

  it('needs line of sight to fire and holds fire while a wall blocks the shot', () => {
    const wall = wallGrid(40, 16, 10); // solid wall cols 10-11 (x 160..192)
    const drone = spawnDrone(230, 100);
    const player: EnemyPlayerView = { x: 130, y: 120, alive: true };
    const shots = stepEnemy(drone, player, wall, 200);
    expect(shots).toEqual([]);
    expect(drone.fireTimer).toBeGreaterThanOrEqual(0.28);
    expect(['chase', 'recover']).toContain(drone.state);
    expect(drone.alive).toBe(true);
  });

  it('can be hooked as a light enemy to zip the player toward it', () => {
    const drone = spawnDrone(250, 100);
    const grid = openGrid();
    const player = { x: 120, y: 140 };
    const point = getEnemyGrapplePoint(drone);
    const target = findEnemyGrappleTarget({
      originX: player.x,
      originY: player.y,
      dirX: point.x - player.x,
      dirY: point.y - player.y,
      range: 180,
      cone: 0.36,
      grid,
      enemies: [drone],
    });
    expect(target).toMatchObject({
      kind: 'enemy',
      enemyId: drone.id,
      x: point.x,
      y: point.y,
    });
  });
});

describe('drone bolts in Simulation', () => {
  const ROWS = [
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '########################',
    '########################',
  ];
  const COLS = 24;

  function makeDroneRoom(): LevelData {
    const tiles: TileKind[] = [];
    for (const row of ROWS) {
      for (const ch of row) tiles.push(ch === '#' ? TileKind.Solid : TileKind.Empty);
    }
    const grid = new TileGrid(COLS, ROWS.length, tiles, TILE_SIZE);
    const spawn = { x: 2 * TILE_SIZE + 8, y: 10 * TILE_SIZE - PLAYER_HALF_H };
    const checkpoints: LevelCheckpoint[] = [{ id: 'start', x: spawn.x, y: spawn.y }];
    return {
      id: 'drone-room',
      name: 'drone room',
      grid,
      spawn,
      checkpoints,
      goalTile: { tx: 0, ty: 0, x: 8, y: 8 },
      widthPx: grid.widthPx,
      heightPx: grid.heightPx,
      enemies: [{ type: 'drone', x: 160, y: 105, homeX: 160, homeY: 105 }],
    };
  }

  it('fires a real bolt that damages the idle player and emits a projectile burst', () => {
    const level = makeDroneRoom();
    const sim = new Simulation(level, FIXED_DT, { maxHp: 5 });
    const events: SimEvent[] = [];
    let sawBolt = false;
    let hurtSeen = false;
    for (let frame = 0; frame < 180 && !hurtSeen; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput());
      if (sim.getProjectiles().some((p) => p.kind === 'bolt')) sawBolt = true;
      for (const event of sim.drainEvents()) {
        events.push(event);
        if (event.type === 'playerHurt') hurtSeen = true;
      }
    }
    expect(sawBolt).toBe(true);
    const hurt = events.find(
      (e): e is Extract<SimEvent, { type: 'playerHurt' }> => e.type === 'playerHurt',
    );
    expect(hurt).toMatchObject({ type: 'playerHurt', damage: 1, hp: 4, source: 'projectile' });
    expect(sim.getState().hp).toBe(4);
    expect(
      events.some((e) => e.type === 'projectileBurst' && e.hitPlayer),
    ).toBe(true);
  });

  it('lets the player hook the drone and zips toward it while staggering it', () => {
    const level = makeDroneRoom();
    const sim = new Simulation(level, FIXED_DT, { maxHp: 5 });
    const startX = sim.getState().x;
    for (let frame = 0; frame < 36; frame += 1) {
      const state = sim.getState();
      const enemy = sim.getEnemies()[0]!;
      sim.advance(
        FIXED_DT,
        makeFrameInput({
          aimX: enemy.x - state.x,
          aimY: enemy.y - state.y,
          grapplePressed: frame === 0,
          grappleHeld: true,
        }),
      );
    }
    const state = sim.getState();
    const enemy = sim.getEnemies()[0]!;
    expect(state.rope.attached).toBe(true);
    expect(state.rope.targetKind).toBe('enemy');
    expect(state.rope.enemyId).toBe(enemy.id);
    expect(state.x).toBeGreaterThan(startX + 12);
    expect(state.hp).toBe(5);
    expect(enemy.state).toBe('staggered');
  });
});

describe('environmental lore triggers', () => {
  const ROWS = [
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
    '############^^##########',
    '########################',
  ];

  function makeLoreRoom(): LevelData {
    const cols = ROWS[0]!.length;
    const tiles: TileKind[] = [];
    for (const row of ROWS) {
      for (const ch of row) tiles.push(ch === '#' ? TileKind.Solid : ch === '^' ? TileKind.Hazard : TileKind.Empty);
    }
    const grid = new TileGrid(cols, ROWS.length, tiles, TILE_SIZE);
    const spawn = { x: 2 * TILE_SIZE + 8, y: 10 * TILE_SIZE - PLAYER_HALF_H };
    const lore: LoreTrigger[] = [
      { id: 'test-log', x: 100, y: spawn.y, kind: 'log', text: '작업 로그 — 테스트' },
    ];
    return {
      id: 'lore-room',
      name: 'lore room',
      grid,
      spawn,
      checkpoints: [{ id: 'start', x: spawn.x, y: spawn.y }],
      goalTile: { tx: 0, ty: 0, x: 8, y: 8 },
      widthPx: grid.widthPx,
      heightPx: grid.heightPx,
      lore,
    };
  }

  it('exports sane lore trigger extents', () => {
    expect(LORE_TRIGGER_HALF_W).toBe(24);
    expect(LORE_TRIGGER_HALF_H).toBe(24);
  });

  it('fires once per run on walk-past, survives hazard respawn, and re-arms only after a full reset', () => {
    const sim = new Simulation(makeLoreRoom(), FIXED_DT, { maxHp: 5 });
    const events: SimEvent[] = [];
    let respawns = 0;
    for (let frame = 0; frame < 240 && respawns === 0; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      for (const event of sim.drainEvents()) {
        events.push(event);
        if (event.type === 'respawn') respawns += 1;
      }
    }
    const loreEvents = events.filter((e) => e.type === 'lore');
    expect(loreEvents).toEqual([
      { type: 'lore', id: 'test-log', kind: 'log', text: '작업 로그 — 테스트', x: 100, y: 149 },
    ]);
    expect(respawns).toBe(1);
    expect(sim.getState().x).toBe(40); // back at start after the hazard

    // Walking over the same sign again after respawn must not re-open it.
    const afterRespawn: SimEvent[] = [];
    for (let frame = 0; frame < 70; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      for (const event of sim.drainEvents()) afterRespawn.push(event);
    }
    expect(afterRespawn.some((e) => e.type === 'lore')).toBe(false);
    expect(sim.getState().x).toBeGreaterThan(100);

    // A full reset re-arms lore triggers.
    sim.resetRun();
    const afterReset: SimEvent[] = [];
    for (let frame = 0; frame < 70; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      for (const event of sim.drainEvents()) afterReset.push(event);
    }
    expect(afterReset.filter((e) => e.type === 'lore')).toHaveLength(1);
  });

  it('fires the CH.2-03 entry sign exactly once on the real arena', () => {
    const level = createCh203Level();
    const sim = new Simulation(level, FIXED_DT, { maxHp: 5 });
    const events: SimEvent[] = [];
    for (let frame = 0; frame < 70; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      for (const event of sim.drainEvents()) events.push(event);
    }
    const loreEvents = events.filter((e) => e.type === 'lore');
    expect(loreEvents).toEqual([
      {
        type: 'lore',
        id: 'ch2-03-sign',
        kind: 'sign',
        text: '관리 시설 확장 — 사용 승인 대기',
        x: 136,
        y: 309,
      },
    ]);
  });
});

describe('CH.2-03 steel supervisor arena', () => {
  it('builds a 64x24 arena with the documented anchors, checkpoints, goal and lore', () => {
    const level = createCh203Level();
    expect(level.id).toBe('ch2-03');
    expect(level.name).toBe('CH.2-03 감독기계의 자리');
    expect(level.grid.cols).toBe(64);
    expect(level.grid.rows).toBe(24);
    expect(level.widthPx).toBe(1024);
    expect(level.heightPx).toBe(384);
    expect(level.hookPickup).toBeUndefined();
    expect(level.enemies).toEqual([]);
    expect(level.spawn).toEqual({ x: 56, y: 309 });
    expect(level.checkpoints).toEqual([
      { id: 'start', x: 56, y: 309 },
      { id: 'cp-boss', x: 280, y: 309 },
    ]);
    expect(level.goalTile).toEqual({ tx: 56, ty: 19, x: 904, y: 312 });
    expect(level.grid.tileAt(56, 19)).toBe(TileKind.Goal);
    expect(level.grid.isSolid(56, 20)).toBe(true);
    expect(level.grid.anchors.map(({ tx, ty }) => ({ tx, ty }))).toEqual(CH203_LEVEL_ANCHORS);
    expect(CH203_LEVEL_ANCHORS).toEqual([
      { tx: 22, ty: 7 },
      { tx: 32, ty: 7 },
      { tx: 42, ty: 7 },
    ]);
    for (let tx = 13; tx <= 14; tx += 1) {
      expect(level.grid.tileAt(tx, 23)).toBe(TileKind.Hazard);
      expect(level.grid.isHazard(tx, 23)).toBe(true);
    }
    expect(level.grid.tileAt(13, 20)).toBe(TileKind.Empty);
    expect(level.lore).toEqual(CH203_LEVEL_LORE);
    expect(level.lore).toEqual([
      {
        id: 'ch2-03-sign',
        x: 136,
        y: 309,
        kind: 'sign',
        text: '관리 시설 확장 — 사용 승인 대기',
      },
    ]);
  });

  it('spawns the steel supervisor archetype with 30 HP and the shared arena bounds', () => {
    const level = createCh203Level();
    expect(level.boss).toEqual({
      x: 648,
      y: 294,
      halfW: 32,
      halfH: 26,
      maxHp: 30,
      floorY: 320,
      minX: 272,
      maxX: 944,
      kind: 'steelSupervisor',
    });
    expect(level.boss).toEqual(CH203_BOSS_SPAWN);
    expect(level.boss?.kind).toBe('steelSupervisor');
    expect(level.boss).not.toBe(CH203_BOSS_SPAWN);

    const boss = createBoss(level.boss!);
    expect(boss.kind).toBe('steelSupervisor');
    expect(boss.hp).toBe(30);
    expect(boss.maxHp).toBe(30);
    expect(getBossDisplayName('steelSupervisor')).toBe('철골 감독기계');
    expect(getBossDisplayName('mossGuardian')).toBe('이끼 수호기계');
    expect(BOSS_DISPLAY_NAMES).toEqual({
      mossGuardian: '이끼 수호기계',
      steelSupervisor: '철골 감독기계',
    });
    expect(bossKindOf({})).toBe('mossGuardian');
    expect(bossKindOf({ kind: 'steelSupervisor' })).toBe('steelSupervisor');

    boss.kind = 'mossGuardian';
    boss.hp = 1;
    boss.alive = false;
    resetBoss(boss, level.boss!);
    expect(boss.kind).toBe('steelSupervisor');
    expect(boss.hp).toBe(30);
    expect(boss.alive).toBe(true);
  });

  it('wires the supervisor into Simulation and keeps the goal gated until it is defeated', () => {
    const sim = new Simulation(createCh203Level(), FIXED_DT, { maxHp: 5 });
    const boss = sim.getBoss();
    expect(boss).not.toBeNull();
    expect(boss?.kind).toBe('steelSupervisor');
    expect(boss?.maxHp).toBe(30);
    expect(boss?.hp).toBe(30);

    // Reaching the goal tile while the boss lives must not finish the stage.
    const s = (sim as unknown as { snap: { x: number; y: number; vx: number; vy: number; grounded: boolean } }).snap;
    s.x = 904;
    s.y = 309;
    s.vx = 0;
    s.vy = 0;
    s.grounded = true;
    sim.advance(FIXED_DT, makeFrameInput());
    expect(sim.getState().finished).toBe(false);
    sim.drainEvents();

    // Gate opens once the boss is dead.
    boss!.alive = false;
    boss!.hp = 0;
    boss!.state = 'dead';
    boss!.stateTimer = 0;
    sim.advance(FIXED_DT, makeFrameInput());
    expect(sim.getState().finished).toBe(true);
    expect(sim.drainEvents().some((e) => e.type === 'goal')).toBe(true);
  });
});
