import { describe, expect, it } from 'vitest';
import { TileGrid, TileKind } from '../src/gameplay/collision/TileGrid';
import { FIXED_DT, PLAYER_HALF_H, TILE_SIZE } from '../src/gameplay/constants';
import type { LevelCheckpoint, LevelData, ManagerDoorSpec } from '../src/gameplay/level/types';
import {
  AUTH_DOOR_HALF_H,
  AUTH_DOOR_HALF_W,
  DEFAULT_MANAGER_DOOR_LABEL,
  DEFAULT_MANAGER_DOOR_MESSAGE,
  makeFrameInput,
  Simulation,
  type SimEvent,
} from '../src/gameplay/Simulation';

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
  '###############^########',
  '########################',
];
const COLS = ROWS[0]!.length;

function makeDoorRoom(door: ManagerDoorSpec): LevelData {
  const tiles: TileKind[] = [];
  for (const row of ROWS) {
    for (const ch of row) tiles.push(ch === '#' ? TileKind.Solid : ch === '^' ? TileKind.Hazard : TileKind.Empty);
  }
  const grid = new TileGrid(COLS, ROWS.length, tiles, TILE_SIZE);
  const spawn = { x: 2 * TILE_SIZE + 8, y: 10 * TILE_SIZE - PLAYER_HALF_H };
  const checkpoints: LevelCheckpoint[] = [{ id: 'start', x: spawn.x, y: spawn.y }];
  return {
    id: 'door-room',
    name: 'door room',
    grid,
    spawn,
    checkpoints,
    goalTile: { tx: 0, ty: 0, x: 8, y: 8 },
    widthPx: grid.widthPx,
    heightPx: grid.heightPx,
    managerDoor: door,
  };
}

describe('manager-only authentication door (M6)', () => {
  it('exports the documented trigger extents and default texts', () => {
    expect(AUTH_DOOR_HALF_W).toBe(28);
    expect(AUTH_DOOR_HALF_H).toBe(40);
    expect(DEFAULT_MANAGER_DOOR_LABEL).toBe('관리자 전용');
    expect(DEFAULT_MANAGER_DOOR_MESSAGE).toBe('관리자 인증 — 접근 허용');
  });

  it('opens once when the player walks up to it and reports the authentication event', () => {
    const sim = new Simulation(makeDoorRoom({ x: 120, y: 149 }), FIXED_DT, { maxHp: 5 });
    expect(sim.getState().authDoorOpen).toBe(false);

    const events: SimEvent[] = [];
    let openFrame = -1;
    for (let frame = 0; frame < 100 && openFrame < 0; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      for (const event of sim.drainEvents()) {
        events.push(event);
        if (event.type === 'authDoor') openFrame = frame;
      }
    }
    expect(openFrame).toBeGreaterThan(10);
    expect(events.filter((e) => e.type === 'authDoor')).toEqual([
      {
        type: 'authDoor',
        x: 120,
        y: 149,
        label: '관리자 전용',
        message: '관리자 인증 — 접근 허용',
      },
    ]);
    const s = sim.getState();
    expect(s.authDoorOpen).toBe(true);
    expect(s.x).toBeGreaterThanOrEqual(92); // reached the trigger half-width
    expect(s.x).toBeLessThanOrEqual(148);

    // Continuing to hover around the doorway never re-emits the event.
    for (let frame = 0; frame < 30; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: frame < 12 ? 1 : 0 }));
      expect(sim.drainEvents().some((e) => e.type === 'authDoor')).toBe(false);
    }
    expect(sim.getState().authDoorOpen).toBe(true);
  });

  it('uses custom label/message overrides and ignores a player far above/below the door', () => {
    const sim = new Simulation(
      makeDoorRoom({ x: 72, y: 149, label: '관계자 전용', message: '출입 허용' }),
      FIXED_DT,
    );
    // Player stands within x-range but 41px above the trigger.
    const snap = (sim as unknown as { snap: { x: number; y: number } }).snap;
    snap.x = 72;
    snap.y = 149 - AUTH_DOOR_HALF_H - 1;
    sim.advance(FIXED_DT, makeFrameInput());
    expect(sim.drainEvents().some((e) => e.type === 'authDoor')).toBe(false);
    expect(sim.getState().authDoorOpen).toBe(false);

    // Drop onto the door's standing height: now it authenticates.
    snap.x = 72;
    snap.y = 149;
    sim.advance(FIXED_DT, makeFrameInput());
    expect(sim.drainEvents()).toContainEqual({
      type: 'authDoor',
      x: 72,
      y: 149,
      label: '관계자 전용',
      message: '출입 허용',
    });
    expect(sim.getState().authDoorOpen).toBe(true);
  });

  it('stays open through a hazard respawn and closes only on a full resetRun', () => {
    const sim = new Simulation(makeDoorRoom({ x: 120, y: 149 }), FIXED_DT, { maxHp: 5 });
    const events: SimEvent[] = [];
    let respawned = false;
    for (let frame = 0; frame < 260 && !respawned; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      for (const event of sim.drainEvents()) {
        events.push(event);
        if (event.type === 'respawn') respawned = true;
      }
    }
    const authIndex = events.findIndex((e) => e.type === 'authDoor');
    const respawnIndex = events.findIndex((e) => e.type === 'respawn');
    expect(authIndex).toBeGreaterThanOrEqual(0);
    expect(respawnIndex).toBeGreaterThan(authIndex);
    expect(events[respawnIndex]).toEqual({ type: 'respawn', reason: 'hazard' });
    expect(events.filter((e) => e.type === 'authDoor')).toHaveLength(1);
    // Back at the start checkpoint, but the door remains authenticated/open.
    expect(sim.getState().x).toBe(40);
    expect(sim.getState().authDoorOpen).toBe(true);

    // Walking back through the door does not repeat the event.
    for (let frame = 0; frame < 60; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      expect(sim.drainEvents().some((e) => e.type === 'authDoor')).toBe(false);
    }

    // Full reset re-arms the door.
    sim.resetRun();
    expect(sim.getState().authDoorOpen).toBe(false);
    expect(sim.getState().x).toBe(40);
    const afterReset: SimEvent[] = [];
    for (let frame = 0; frame < 80; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      for (const event of sim.drainEvents()) afterReset.push(event);
    }
    expect(afterReset.filter((e) => e.type === 'authDoor')).toHaveLength(1);
    expect(sim.getState().authDoorOpen).toBe(true);
  });

  it('leaves levels without a managerDoor at authDoorOpen=false with no auth events', () => {
    const level = makeDoorRoom({ x: 120, y: 149 });
    delete (level as { managerDoor?: ManagerDoorSpec }).managerDoor;
    const sim = new Simulation(level, FIXED_DT, { maxHp: 5 });
    const events: SimEvent[] = [];
    for (let frame = 0; frame < 60; frame += 1) {
      sim.advance(FIXED_DT, makeFrameInput({ moveX: 1 }));
      for (const event of sim.drainEvents()) events.push(event);
    }
    expect(sim.getState().authDoorOpen).toBe(false);
    expect(events.some((e) => e.type === 'authDoor')).toBe(false);
  });
});
