import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import type { InputService } from '../core/input/InputService';
import type { SaveService } from '../core/save/SaveService';
import type { SaveSlotData, SettingsData } from '../core/save/types';
import { getServices } from '../core/services';
import type { SimEvent } from '../gameplay/combat/state';
import { FIXED_DT } from '../gameplay/constants';
import { createCombatLevel } from '../gameplay/level/combatLevel';
import type { LevelData } from '../gameplay/level/types';
import { clamp, normalize } from '../gameplay/math';
import { makeFrameInput, Simulation } from '../gameplay/Simulation';
import { StageRenderer } from '../render/StageRenderer';

const PRIMARY_SLOT = 1;
const AUTOSAVE_INTERVAL_MS = 3000;

/**
 * M2 playable stage: combat test room (enemies, projectiles, attacks). Owns the
 * Phaser side of the stage: input sampling, fixed-step simulation, camera,
 * events/HUD feedback, debug toggle and play-time autosave. Simulation itself
 * is pure (see Simulation.ts).
 */
export class StageScene extends Phaser.Scene {
  private controls!: InputService;
  private save!: SaveService;
  private settings!: SettingsData;
  private level!: LevelData;
  private sim!: Simulation;
  private view!: StageRenderer;
  private saveData!: SaveSlotData;

  private pendingPlayMs = 0;
  private saveTimer = 0;
  private saveFailed = false;
  private exiting = false;
  private debugVisible = false;

  private usingGamepadAim = false;
  private hasPointerAim = false;
  private stickAim = { x: 1, y: 0 };

  private cameraX = 0;
  private cameraY = 0;
  private snapCameraNextFrame = false;
  private fps = 60;

  constructor() {
    super('Stage');
  }

  create(): void {
    const services = getServices(this);
    this.controls = services.input;
    this.save = services.save;
    this.settings = this.save.loadSettings();
    this.saveData = this.save.loadSlot(PRIMARY_SLOT) ?? this.save.createNewGame(PRIMARY_SLOT);

    this.pendingPlayMs = 0;
    this.saveTimer = 0;
    this.saveFailed = false;
    this.exiting = false;
    this.debugVisible = false;
    this.usingGamepadAim = false;
    this.hasPointerAim = false;
    this.stickAim = { x: 1, y: 0 };
    this.snapCameraNextFrame = false;
    this.fps = 60;

    this.level = createCombatLevel();
    this.sim = new Simulation(this.level, FIXED_DT, { maxHp: this.saveData.progress.maxHp });
    this.view = new StageRenderer(this, this.level);

    const cam = this.cameras.main;
    cam.setBounds(0, 0, this.level.widthPx, this.level.heightPx);
    cam.setBackgroundColor('#0b1418');
    const spawn = this.level.spawn;
    this.cameraX = clamp(spawn.x - GAME_WIDTH / 2, 0, Math.max(0, this.level.widthPx - GAME_WIDTH));
    this.cameraY = clamp(
      spawn.y - 12 - GAME_HEIGHT / 2,
      0,
      Math.max(0, this.level.heightPx - GAME_HEIGHT),
    );
    cam.setScroll(Math.round(this.cameraX), Math.round(this.cameraY));

    // Mouse aiming uses a crosshair; the scene's InputPlugin is also used for
    // pointer world coordinates. (Our InputService is `this.controls`.)
    this.game.canvas.style.cursor = 'crosshair';
    this.input.on(Phaser.Input.Events.POINTER_MOVE, this.handlePointerActivity);
    this.input.on(Phaser.Input.Events.POINTER_DOWN, this.handlePointerActivity);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown);

    this.updateStorageNotice();
    cam.fadeIn(180, 5, 9, 11);
  }

  update(_time: number, deltaMs: number): void {
    if (!this.sys.isActive() || this.exiting) return;

    const dt = clamp(Math.max(0, deltaMs) / 1000, 0, 0.1);
    if (deltaMs > 0) this.fps += (1000 / deltaMs - this.fps) * 0.1;

    if (this.controls.wasPressed('debugToggle')) this.debugVisible = !this.debugVisible;
    if (this.controls.wasPressed('pause')) {
      this.exitToTitle();
      return;
    }

    const current = this.sim.getState();
    const aim = this.computeAim(current.x, current.y);
    const frameInput = makeFrameInput({
      moveX: (this.controls.isDown('moveRight') ? 1 : 0) - (this.controls.isDown('moveLeft') ? 1 : 0),
      reel: (this.controls.isDown('moveDown') ? 1 : 0) - (this.controls.isDown('moveUp') ? 1 : 0),
      jumpPressed: this.controls.wasPressed('jump'),
      jumpHeld: this.controls.isDown('jump'),
      dashPressed: this.controls.wasPressed('dash'),
      grapplePressed: this.controls.wasPressed('grapple'),
      grappleHeld: this.controls.isDown('grapple'),
      attackPressed: this.controls.wasPressed('attack'),
      respawnPressed: this.controls.wasPressed('respawn'),
      aimX: aim.x,
      aimY: aim.y,
    });

    this.sim.advance(dt, frameInput);
    this.handleSimEvents(this.sim.drainEvents());

    const state = this.sim.getState();
    const enemies = this.sim.getEnemies();
    const projectiles = this.sim.getProjectiles();
    const renderPos = this.sim.getRenderPosition(this.sim.getAlpha());
    this.view.drawWorld(state, enemies, projectiles, renderPos, state.elapsed);
    this.view.drawDebug(
      this.debugVisible,
      state,
      enemies,
      renderPos,
      this.fps,
      this.sim.getLastStepCount(),
    );
    this.updateCamera(renderPos, state.vx, state.vy, dt);

    // Keep play time accruing into the shared save slot (M0 behavior).
    this.pendingPlayMs += Math.max(0, deltaMs);
    this.saveTimer += Math.max(0, deltaMs);
    if (this.saveTimer >= AUTOSAVE_INTERVAL_MS) {
      this.saveTimer = 0;
      this.persistPlayTime();
    }
  }

  private computeAim(playerX: number, playerY: number): { x: number; y: number } {
    const stick = this.controls.getStick('right');
    const stickMagnitude = Math.hypot(stick.x, stick.y);
    if (stickMagnitude > 0.25) {
      this.stickAim = normalize(stick.x, stick.y);
      this.usingGamepadAim = true;
    }
    if (this.usingGamepadAim) return { x: this.stickAim.x, y: this.stickAim.y };

    const facing = this.sim.getState().facing;
    if (!this.hasPointerAim) return { x: facing, y: 0 };

    const pointer = this.input.activePointer;
    const worldPoint = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const ax = worldPoint.x - playerX;
    const ay = worldPoint.y - playerY;
    if (Math.hypot(ax, ay) < 1e-3) return { x: facing, y: 0 };
    return { x: ax, y: ay };
  }

  private handleSimEvents(events: readonly SimEvent[]): void {
    for (const event of events) {
      switch (event.type) {
        case 'attach':
        case 'release':
        case 'jump':
          break;
        case 'land':
          // Normal jumps land at ~252 px/s; only heavier falls should rumble.
          if (event.speed > 300 && this.settings.screenShake) {
            this.cameras.main.shake(60, 0.004);
          }
          break;
        case 'dash':
          if (this.settings.screenShake) this.cameras.main.shake(40, 0.003);
          break;
        case 'attack':
          // Tiny kick for momentum slashes; the hit itself shakes harder.
          if (event.momentum && this.settings.screenShake) {
            this.cameras.main.shake(40, 0.002);
          }
          break;
        case 'hit': {
          this.view.spawnHitEffect(event);
          if (this.settings.screenShake && !event.blocked) {
            if (event.killed || event.momentum) {
              this.cameras.main.shake(90, 0.006);
            } else {
              this.cameras.main.shake(50, 0.003);
            }
          }
          break;
        }
        case 'enemyDied':
          // Kill feedback is covered by the hit popup/sparks; no extra shake.
          break;
        case 'playerHurt':
          this.cameras.main.flash(140, 190, 60, 48);
          if (this.settings.screenShake) this.cameras.main.shake(80, 0.007);
          break;
        case 'playerDied':
          this.view.showToast('쓰러졌습니다');
          break;
        case 'projectileBurst':
          this.view.spawnProjectileBurst(event.x, event.y, event.hitPlayer);
          break;
        case 'respawn':
          this.snapCameraNextFrame = true;
          this.cameras.main.flash(140, 6, 10, 12);
          if (event.reason === 'manual') {
            this.view.hideGoal();
            this.view.showToast('처음부터 다시');
          } else {
            this.view.showToast('체크포인트로 복귀');
          }
          break;
        case 'checkpoint':
          this.view.showToast('체크포인트 활성화');
          break;
        case 'goal':
          if (this.settings.screenShake) this.cameras.main.shake(120, 0.005);
          this.cameras.main.flash(160, 180, 240, 220);
          this.view.showGoal(event.time);
          this.persistPlayTime();
          break;
        default: {
          const unreachable: never = event;
          void unreachable;
        }
      }
    }
  }

  private updateCamera(pos: { x: number; y: number }, vx: number, vy: number, dt: number): void {
    const lookX = clamp(vx * 0.22, -48, 48);
    const lookY = clamp(vy * 0.1, -20, 24);
    const maxX = Math.max(0, this.level.widthPx - GAME_WIDTH);
    const maxY = Math.max(0, this.level.heightPx - GAME_HEIGHT);
    const targetX = clamp(pos.x + lookX - GAME_WIDTH / 2, 0, maxX);
    const targetY = clamp(pos.y - 12 + lookY - GAME_HEIGHT / 2, 0, maxY);

    if (this.snapCameraNextFrame) {
      this.snapCameraNextFrame = false;
      this.cameraX = targetX;
      this.cameraY = targetY;
    } else {
      const kx = 1 - Math.exp(-7 * Math.max(dt, 0.0001));
      const ky = 1 - Math.exp(-5.5 * Math.max(dt, 0.0001));
      this.cameraX += (targetX - this.cameraX) * kx;
      this.cameraY += (targetY - this.cameraY) * ky;
    }
    this.cameras.main.setScroll(Math.round(this.cameraX), Math.round(this.cameraY));
  }

  private persistPlayTime(): void {
    if (this.pendingPlayMs >= 1) {
      const whole = Math.round(this.pendingPlayMs);
      this.saveData.playTimeMs += whole;
      this.pendingPlayMs -= whole;
    }
    const ok = this.save.persistSlot(this.saveData);
    this.saveFailed = !ok;
    this.updateStorageNotice();
  }

  private updateStorageNotice(): void {
    if (!this.save.isPersistent) {
      this.view.setNotice('저장소를 사용할 수 없어 이번 세션에만 기록됩니다');
    } else if (this.saveFailed) {
      this.view.setNotice('저장에 실패했습니다. 저장 공간을 확인해 주세요');
    } else {
      this.view.setNotice(null);
    }
  }

  private exitToTitle(): void {
    if (this.exiting) return;
    this.exiting = true;
    this.persistPlayTime();
    this.scene.start('Title');
  }

  private readonly handlePointerActivity = (): void => {
    this.usingGamepadAim = false;
    this.hasPointerAim = true;
  };

  private readonly handleShutdown = (): void => {
    this.input.off(Phaser.Input.Events.POINTER_MOVE, this.handlePointerActivity);
    this.input.off(Phaser.Input.Events.POINTER_DOWN, this.handlePointerActivity);
    this.game.canvas.style.cursor = '';
  };
}
