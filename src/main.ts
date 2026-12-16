import Phaser from 'phaser';
import './style.css';
import { GAME_HEIGHT, GAME_SUBTITLE, GAME_TITLE, GAME_VERSION, GAME_WIDTH } from './config';
import { AudioService } from './core/audio/AudioService';
import { InputService } from './core/input/InputService';
import { SaveService } from './core/save/SaveService';
import { createBrowserStorage } from './core/save/storage';
import { SERVICES_REGISTRY_KEY, type GameServices } from './core/services';
import { CreditsScene } from './scenes/CreditsScene';
import { EndingScene } from './scenes/EndingScene';
import { SettingsScene } from './scenes/SettingsScene';
import { SlotSelectScene } from './scenes/SlotSelectScene';
import { StageScene } from './scenes/StageScene';
import { StageSelectScene } from './scenes/StageSelectScene';
import { TitleScene } from './scenes/TitleScene';

function waitForDocumentReady(): Promise<void> {
  if (document.readyState !== 'loading') return Promise.resolve();
  return new Promise((resolve) => {
    document.addEventListener('DOMContentLoaded', () => resolve(), { once: true });
  });
}

async function waitForFonts(): Promise<void> {
  if (!('fonts' in document)) return;
  const load = Promise.all([
    document.fonts.load('11px "Galmuri11"', '가나다 ABC'),
    document.fonts.load('700 11px "Galmuri11"', '가나다 ABC'),
  ]);
  const timeout = new Promise<void>((resolve) => {
    window.setTimeout(resolve, 2500);
  });
  await Promise.race([load.then(() => undefined, () => undefined), timeout]);
}

/**
 * Integer-scale the 480x270 canvas to the largest size that fits the viewport,
 * so every game pixel maps to an exact NxN block of screen pixels. Falls back
 * to fractional scaling only when the window is smaller than 480x270.
 */
function fitCanvasToViewport(game: Phaser.Game): void {
  const canvas = game.canvas;
  const apply = (): void => {
    const fit = Math.min(window.innerWidth / GAME_WIDTH, window.innerHeight / GAME_HEIGHT);
    const integerScale = Math.floor(fit);
    const scale = integerScale >= 1 ? integerScale : Math.max(fit, 0.1);
    canvas.style.width = `${Math.floor(GAME_WIDTH * scale)}px`;
    canvas.style.height = `${Math.floor(GAME_HEIGHT * scale)}px`;
  };
  apply();
  window.addEventListener('resize', apply);
  document.addEventListener('fullscreenchange', apply);
}

async function boot(): Promise<void> {
  await waitForDocumentReady();
  await waitForFonts();

  const { storage, persistent } = createBrowserStorage();
  const save = new SaveService(storage, { persistent });
  const input = new InputService(window);
  const audio = new AudioService({ settings: save.loadSettings() });
  const services: GameServices = { save, input, audio, version: GAME_VERSION };

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
    parent: 'game-root',
    backgroundColor: '#081316',
    pixelArt: true,
    roundPixels: true,
    antialias: false,
    scale: {
      mode: Phaser.Scale.NONE,
      width: GAME_WIDTH,
      height: GAME_HEIGHT,
    },
    render: {
      pixelArt: true,
      antialias: false,
      antialiasGL: false,
      roundPixels: true,
      powerPreference: 'high-performance',
    },
    input: {
      gamepad: false,
    },
    callbacks: {
      preBoot: (gameInstance: Phaser.Game) => {
        gameInstance.registry.set(SERVICES_REGISTRY_KEY, services);
      },
    },
    scene: [
      TitleScene,
      SlotSelectScene,
      StageSelectScene,
      StageScene,
      EndingScene,
      SettingsScene,
      CreditsScene,
    ],
  });

  input.attach();

  // Audio: unlock/resume on the first real user gesture, then keep the ambient
  // loop alive. Gamepad-only players get a fallback attempt from polled input.
  const activateAudio = (): void => {
    audio.unlock();
    audio.setVolumes(save.loadSettings());
    if (audio.isUnlocked()) audio.startMusic();
  };
  window.addEventListener('pointerdown', activateAudio, { capture: true, passive: true });
  window.addEventListener('keydown', activateAudio, { capture: true, passive: true });

  game.events.on(Phaser.Core.Events.PRE_STEP, () => {
    input.beginFrame();
    if (
      !audio.isUnlocked() &&
      (input.isDown('confirm') ||
        input.isDown('jump') ||
        input.isDown('attack') ||
        input.isDown('dash') ||
        input.isDown('grapple'))
    ) {
      activateAudio();
    }
  });
  game.events.on(Phaser.Core.Events.POST_STEP, () => input.endFrame());

  // Dev-only hook for browser automation and manual debugging (stripped from production builds).
  if (import.meta.env.DEV) {
    (window as typeof window & { __webgame?: { game: Phaser.Game } }).__webgame = { game };
  }

  fitCanvasToViewport(game);
  document.getElementById('boot-note')?.remove();
  document.title = `${GAME_TITLE} — ${GAME_SUBTITLE}`;
}

void boot().catch((error: unknown) => {
  console.error(error);
  const note = document.getElementById('boot-note');
  if (note) note.textContent = '게임을 불러오지 못했습니다. 페이지를 새로고침해 주세요.';
});
