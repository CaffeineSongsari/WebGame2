import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';
import type { AudioService, SfxName } from '../core/audio/AudioService';
import type { InputService } from '../core/input/InputService';
import type { SaveService } from '../core/save/SaveService';
import { MAX_SLOTS, type SaveSlotData, type SettingsData } from '../core/save/types';
import { getServices } from '../core/services';
import {
  enterStage,
  recordCheckpoint,
  recordStageClear,
  resolveStageId,
} from '../gameplay/campaign/progress';
import {
  formatStageCode,
  getChapterDef,
  getNextChapterId,
  getStageDef,
  type StageDef,
  type StageId,
} from '../gameplay/campaign/stages';
import { getBossDisplayName } from '../gameplay/combat/boss';
import type { SimEvent } from '../gameplay/combat/state';
import { FIXED_DT } from '../gameplay/constants';
import type { LevelData } from '../gameplay/level/types';
import { clamp, normalize } from '../gameplay/math';
import { makeFrameInput, Simulation } from '../gameplay/Simulation';
import { StageRenderer } from '../render/StageRenderer';
import { themeBackgroundCss } from '../render/themes';
import { Menu, type MenuItemSpec } from '../ui/Menu';
import { palette } from '../ui/palette';
import { drawPanel } from '../ui/panel';
import { pixelTextStyle } from '../ui/text';

const AUTOSAVE_INTERVAL_MS = 3000;

export interface StageSceneData {
  /** Save slot to play (1..3). Defaults to 1. */
  slotId?: number;
  /** Requested stage id (e.g. 'ch1-02'); falls back to saved progress when absent/locked. */
  stageId?: string;
}

/**
 * M3 playable stage. Owns the Phaser side of the selected campaign stage:
 * input sampling, fixed-step simulation, camera, events/HUD feedback, audio,
 * checkpoint/stage-clear persistence, pause menu and play-time autosave.
 * Simulation itself is pure (see Simulation.ts).
 */
export class StageScene extends Phaser.Scene {
  private initData: StageSceneData = {};

  private controls!: InputService;
  private save!: SaveService;
  private audio!: AudioService;
  private settings!: SettingsData;
  private level!: LevelData;
  private sim!: Simulation;
  private view!: StageRenderer;
  private saveData!: SaveSlotData;

  private slotId = 1;
  private stageId: StageId = 'ch1-01';
  private stageDef!: StageDef;
  private entryCheckpointId: string | null = null;
  private nextStageId: StageId | null = null;

  private pendingPlayMs = 0;
  private saveTimer = 0;
  private saveFailed = false;
  private exiting = false;
  private debugVisible = false;

  private paused = false;
  private pauseOverlay!: Phaser.GameObjects.Container;
  private pauseMenu!: Menu;
  private pauseStageText!: Phaser.GameObjects.Text;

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

  init(data: StageSceneData): void {
    this.initData = data ?? {};
  }

  create(): void {
    const services = getServices(this);
    this.controls = services.input;
    this.save = services.save;
    this.audio = services.audio;
    this.settings = this.save.loadSettings();

    const requestedSlot = this.initData.slotId;
    this.slotId =
      typeof requestedSlot === 'number' &&
      Number.isInteger(requestedSlot) &&
      requestedSlot >= 1 &&
      requestedSlot <= MAX_SLOTS
        ? requestedSlot
        : 1;

    let slotData = this.save.loadSlot(this.slotId);
    if (!slotData) {
      slotData = this.save.createNewGame(this.slotId);
      this.save.persistSlot(slotData);
    }
    this.saveData = slotData;

    // Campaign: resolve stage, normalize saved progress and start from its saved checkpoint.
    this.stageId = resolveStageId(this.initData.stageId, this.saveData);
    const stageDef = getStageDef(this.stageId);
    if (!stageDef) throw new Error(`Unknown stage: ${this.stageId}`);
    this.stageDef = stageDef;
    this.level = stageDef.createLevel();
    const entry = enterStage(this.saveData, this.stageId, this.level);
    this.entryCheckpointId = entry.checkpointId;

    this.sim = new Simulation(this.level, FIXED_DT, {
      maxHp: this.saveData.progress.maxHp,
      startCheckpointIndex: entry.checkpointIndex,
    });
    this.view = new StageRenderer(
      this,
      this.level,
      formatStageCode(this.stageDef.id),
      this.stageDef.theme,
    );

    this.pendingPlayMs = 0;
    this.saveTimer = 0;
    this.saveFailed = false;
    this.exiting = false;
    this.debugVisible = false;
    this.nextStageId = null;
    this.paused = false;
    this.usingGamepadAim = false;
    this.hasPointerAim = false;
    this.stickAim = { x: 1, y: 0 };
    this.snapCameraNextFrame = false;
    this.fps = 60;

    const cam = this.cameras.main;
    cam.setBounds(0, 0, this.level.widthPx, this.level.heightPx);
    cam.setBackgroundColor(themeBackgroundCss(this.stageDef.theme));
    const start = this.sim.getState();
    this.cameraX = clamp(start.x - GAME_WIDTH / 2, 0, Math.max(0, this.level.widthPx - GAME_WIDTH));
    this.cameraY = clamp(
      start.y - 12 - GAME_HEIGHT / 2,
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

    this.buildPauseOverlay();
    this.persistPlayTime();
    this.updateStorageNotice();
    cam.fadeIn(180, 5, 9, 11);
  }

  update(_time: number, deltaMs: number): void {
    if (!this.sys.isActive() || this.exiting) return;

    const dt = clamp(Math.max(0, deltaMs) / 1000, 0, 0.1);
    if (deltaMs > 0) this.fps += (1000 / deltaMs - this.fps) * 0.1;

    if (this.paused) {
      if (this.controls.wasPressed('pause') || this.controls.wasPressed('back')) {
        this.closePause();
        return;
      }
      this.pauseMenu.update();
      return;
    }

    if (this.controls.wasPressed('debugToggle')) this.debugVisible = !this.debugVisible;

    const finished = this.sim.getState().finished;
    if (finished) {
      // Stage-clear overlay: confirm moves on, pause returns to stage select,
      // R (handled through Simulation) restarts the stage.
      if (this.controls.wasPressed('confirm')) {
        this.advanceAfterClear();
        return;
      }
      if (this.controls.wasPressed('pause')) {
        this.goStageSelect();
        return;
      }
    } else if (this.controls.wasPressed('pause')) {
      this.openPause();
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
    this.renderFrame(dt);

    // Keep play time accruing into the shared save slot.
    this.pendingPlayMs += Math.max(0, deltaMs);
    this.saveTimer += Math.max(0, deltaMs);
    if (this.saveTimer >= AUTOSAVE_INTERVAL_MS) {
      this.saveTimer = 0;
      this.persistPlayTime();
    }
  }

  // --- pause overlay ---------------------------------------------------------

  private buildPauseOverlay(): void {
    const dim = this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, palette.ink, 0.72).setOrigin(0, 0);
    const panel = drawPanel(this, 100, 58, 280, 160);
    const title = this.add
      .text(GAME_WIDTH / 2, 68, '일시정지', pixelTextStyle(22, palette.paper, { fontStyle: 'bold' }))
      .setOrigin(0.5, 0);
    this.pauseStageText = this.add
      .text(GAME_WIDTH / 2, 98, '', pixelTextStyle(11, palette.cyan))
      .setOrigin(0.5, 0);
    const hint = this.add
      .text(GAME_WIDTH / 2, 199, '↑↓ 선택 · Enter/A 확인 · Esc 계속', pixelTextStyle(11, palette.paperMuted))
      .setOrigin(0.5, 0);

    this.pauseOverlay = this.add
      .container(0, 0, [dim, panel, title, this.pauseStageText, hint])
      .setScrollFactor(0)
      .setDepth(120)
      .setVisible(false);

    const items: MenuItemSpec[] = [
      { id: 'resume', label: '계속하기', activate: () => this.closePause() },
      { id: 'restart', label: '처음부터 다시', activate: () => this.restartRun() },
      { id: 'stages', label: '스테이지 선택', activate: () => this.goStageSelect() },
      { id: 'title', label: '타이틀', activate: () => this.goTitle() },
    ];
    this.pauseMenu = new Menu(this, this.controls, { x: 148, y: 122, width: 184, rowHeight: 19 });
    this.pauseMenu.setDepth(121);
    this.pauseMenu.setItems(items);
    this.pauseMenu.setVisible(false);
  }

  private openPause(): void {
    if (this.paused || this.exiting) return;
    this.paused = true;
    this.pauseStageText.setText(this.stageDef.name);
    this.pauseOverlay.setVisible(true);
    this.pauseMenu.setVisible(true);
    this.pauseMenu.setInteractive(true);
    this.pauseMenu.focus('resume');
    this.audio.play('uiConfirm');
  }

  private closePause(): void {
    if (!this.paused) return;
    this.paused = false;
    this.pauseOverlay.setVisible(false);
    this.pauseMenu.setVisible(false);
    this.audio.play('uiBack');
  }

  /** "Restart from the beginning" from the pause menu (keeps the saved checkpoint). */
  private restartRun(): void {
    this.closePause();
    this.nextStageId = null;
    this.sim.resetRun();
    // "Restart from the beginning" rewinds the saved checkpoint to the stage entry too.
    this.saveData.progress.checkpointId = this.entryCheckpointId;
    this.persistPlayTime();
    this.view.hideGoal();
    this.snapCameraNextFrame = true;
    this.view.showToast('처음부터 다시');
    this.audio.play('respawn');
  }

  private advanceAfterClear(): void {
    if (this.exiting) return;
    if (this.nextStageId) {
      this.audio.play('uiConfirm');
      this.exiting = true;
      this.persistPlayTime();
      this.scene.start('Stage', { slotId: this.slotId, stageId: this.nextStageId });
    } else {
      this.goStageSelect();
    }
  }

  private goStageSelect(): void {
    if (this.exiting) return;
    this.exiting = true;
    this.persistPlayTime();
    this.audio.play('uiConfirm');
    this.scene.start('StageSelect', { slotId: this.slotId });
  }

  private goTitle(): void {
    if (this.exiting) return;
    this.exiting = true;
    this.persistPlayTime();
    this.audio.play('uiBack');
    this.scene.start('Title');
  }

  // --- per-frame rendering ---------------------------------------------------

  private renderFrame(dt: number): void {
    const state = this.sim.getState();
    const enemies = this.sim.getEnemies();
    const projectiles = this.sim.getProjectiles();
    const boss = this.sim.getBoss();
    const renderPos = this.sim.getRenderPosition(this.sim.getAlpha());
    this.view.drawWorld(state, enemies, projectiles, boss, renderPos, state.elapsed);
    this.view.drawDebug(
      this.debugVisible,
      state,
      enemies,
      boss,
      renderPos,
      this.fps,
      this.sim.getLastStepCount(),
    );
    this.updateCamera(renderPos, state.vx, state.vy, dt);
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
          this.audio.play(event.targetKind === 'enemy' ? 'hookEnemy' : 'hookAttach');
          break;
        case 'release':
          this.audio.play('hookRelease');
          break;
        case 'jump':
          this.audio.play('jump');
          break;
        case 'land':
          if (event.speed > 140) {
            this.audio.play('land', { volume: Math.min(1, event.speed / 520) });
          }
          // Normal jumps land at ~252 px/s; only heavier falls should rumble.
          if (event.speed > 300 && this.settings.screenShake) {
            this.cameras.main.shake(60, 0.004);
          }
          break;
        case 'dash':
          this.audio.play('dash');
          if (this.settings.screenShake) this.cameras.main.shake(40, 0.003);
          break;
        case 'attack': {
          const sfx: SfxName = event.momentum
            ? 'attackMomentum'
            : event.step === 1
              ? 'attack1'
              : event.step === 2
                ? 'attack2'
                : 'attack3';
          this.audio.play(sfx);
          // Tiny kick for momentum slashes; the hit itself shakes harder.
          if (event.momentum && this.settings.screenShake) {
            this.cameras.main.shake(40, 0.002);
          }
          break;
        }
        case 'hit': {
          this.view.spawnHitEffect(event);
          if (event.blocked) this.audio.play('hitBlocked');
          else if (event.guardBroken) this.audio.play('guardBreak');
          else if (event.momentum) this.audio.play('hitMomentum');
          else this.audio.play('hit');
          if (event.killed && event.enemyType !== 'boss') this.audio.play('enemyDied');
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
        case 'bossImpact':
          this.view.spawnBossImpact(event.kind, event.x, event.y);
          this.audio.play('land', { volume: 1, pitch: 0.6 });
          if (this.settings.screenShake) {
            this.cameras.main.shake(
              event.kind === 'slamLand' ? 100 : 130,
              event.kind === 'slamLand' ? 0.006 : 0.008,
            );
          }
          break;
        case 'bossDefeated': {
          this.view.spawnBossDefeated(event.x, event.y);
          this.audio.play('enemyDied');
          const bossKind = this.sim.getBoss()?.kind ?? 'mossGuardian';
          this.view.showToast(`${getBossDisplayName(bossKind)} 격파! 골이 열렸습니다`);
          if (this.settings.screenShake) this.cameras.main.shake(160, 0.008);
          this.cameras.main.flash(220, 220, 240, 210);
          break;
        }
        case 'playerHurt':
          this.audio.play('playerHurt');
          this.cameras.main.flash(140, 190, 60, 48);
          if (this.settings.screenShake) this.cameras.main.shake(80, 0.007);
          break;
        case 'playerDied':
          this.audio.play('playerDied');
          this.view.showToast('쓰러졌습니다');
          break;
        case 'projectileBurst':
          this.view.spawnProjectileBurst(event.x, event.y, event.hitPlayer);
          break;
        case 'hookPickup':
          this.audio.play('hookPickup');
          this.cameras.main.flash(140, 220, 235, 200);
          this.view.showToast('관리 로봇의 팔 부품을 얻었다');
          break;
        case 'lore':
          this.audio.play('lore');
          this.view.showLore(event.text, event.kind);
          break;
        case 'authDoor':
          this.audio.play('auth');
          this.view.showAuth(event.message);
          this.cameras.main.flash(180, 160, 230, 235);
          if (this.settings.screenShake) this.cameras.main.shake(60, 0.003);
          break;
        case 'breakableBroken':
          this.view.spawnObstacleBreak(event.x, event.y);
          this.audio.play('obstacleBreak');
          if (this.settings.screenShake) this.cameras.main.shake(70, 0.004);
          break;
        case 'respawn':
          this.snapCameraNextFrame = true;
          this.cameras.main.flash(140, 6, 10, 12);
          this.audio.play('respawn');
          if (event.reason === 'manual') {
            this.nextStageId = null;
            this.saveData.progress.checkpointId = this.entryCheckpointId;
            this.persistPlayTime();
            this.view.hideGoal();
            this.view.showToast('처음부터 다시');
          } else {
            this.view.showToast('체크포인트로 복귀');
          }
          break;
        case 'checkpoint': {
          const cp = this.level.checkpoints[event.index];
          if (cp) {
            recordCheckpoint(this.saveData, this.stageId, cp.id);
            this.persistPlayTime();
          }
          this.audio.play('checkpoint');
          this.view.showToast('체크포인트 저장');
          break;
        }
        case 'goal':
          this.handleStageCleared(event.time);
          break;
        default: {
          const unreachable: never = event;
          void unreachable;
        }
      }
    }
  }

  private handleStageCleared(time: number): void {
    if (this.settings.screenShake) this.cameras.main.shake(120, 0.005);
    this.cameras.main.flash(160, 180, 240, 220);
    const result = recordStageClear(this.saveData, this.stageId);
    this.nextStageId = result.nextStageId;
    this.persistPlayTime();

    // The manager-zone finale hands off to the dedicated ending scene after
    // recording the clear/save. (No regular stage-clear overlay.)
    if (this.stageDef.kind === 'finale') {
      this.nextStageId = null;
      this.audio.play('stageClear');
      this.exiting = true;
      const slotId = this.slotId;
      this.cameras.main.flash(320, 200, 240, 230);
      this.cameras.main.fadeOut(600, 5, 9, 11);
      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
        this.scene.start('Ending', { slotId });
      });
      return;
    }

    const justCompletedChapter = result.firstClear && result.chapterComplete;
    if (justCompletedChapter) {
      const chapter = getChapterDef(this.stageDef.chapterId);
      const nextChapter = getChapterDef(getNextChapterId(this.stageDef.chapterId));
      this.audio.play('stageClear');
      this.view.showGoal(time, {
        title: chapter?.clearTitle ?? '챕터 클리어!',
        timeLabel: '클리어 기록',
        hint: nextChapter
          ? `Enter/A 스테이지 선택 · 챕터 ${nextChapter.index + 1} 해금`
          : 'Enter/A 스테이지 선택',
      });
      return;
    }
    this.audio.play('goal');
    const nextDef = result.nextStageId ? getStageDef(result.nextStageId) : undefined;
    this.view.showGoal(time, {
      title: '스테이지 클리어!',
      timeLabel: '클리어 기록',
      hint: nextDef ? `Enter/A 다음 스테이지 (${formatStageCode(nextDef.id)})` : 'Enter/A 스테이지 선택',
    });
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
