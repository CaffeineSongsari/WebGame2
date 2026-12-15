import { describe, expect, it } from 'vitest';
import { InputService, type GamepadLike } from '../src/core/input/InputService';

function keyEvent(type: 'keydown' | 'keyup', code: string, repeat = false): Event {
  const event = new Event(type, { cancelable: true });
  Object.defineProperty(event, 'code', { value: code });
  Object.defineProperty(event, 'repeat', { value: repeat });
  return event;
}

function mouseEvent(type: 'mousedown' | 'mouseup', button: number): Event {
  const event = new Event(type, { cancelable: true });
  Object.defineProperty(event, 'button', { value: button });
  return event;
}

function makePad(): {
  pad: GamepadLike;
  buttons: Array<{ pressed: boolean; value: number }>;
  axes: number[];
} {
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
  const axes = [0, 0, 0, 0];
  return { pad: { buttons, axes }, buttons, axes };
}

function setup(): {
  target: EventTarget;
  input: InputService;
  padState: ReturnType<typeof makePad>;
} {
  const target = new EventTarget();
  const padState = makePad();
  const input = new InputService(target, { getGamepads: () => [null, padState.pad] });
  input.attach();
  return { target, input, padState };
}

describe('InputService keyboard', () => {
  it('tracks pressed, held and released edges across frames', () => {
    const { target, input } = setup();

    target.dispatchEvent(keyEvent('keydown', 'KeyA'));
    input.beginFrame();
    expect(input.isDown('moveLeft')).toBe(true);
    expect(input.wasPressed('moveLeft')).toBe(true);
    expect(input.wasReleased('moveLeft')).toBe(false);
    input.endFrame();

    expect(input.wasPressed('moveLeft')).toBe(false);
    input.beginFrame();
    expect(input.isDown('moveLeft')).toBe(true);
    expect(input.wasPressed('moveLeft')).toBe(false);
    input.endFrame();

    target.dispatchEvent(keyEvent('keyup', 'KeyA'));
    input.beginFrame();
    expect(input.isDown('moveLeft')).toBe(false);
    expect(input.wasReleased('moveLeft')).toBe(true);
    expect(input.wasPressed('moveLeft')).toBe(false);
    input.endFrame();

    input.beginFrame();
    expect(input.wasReleased('moveLeft')).toBe(false);
  });

  it('latches a quick tap that starts and ends between two frames', () => {
    const { target, input } = setup();
    target.dispatchEvent(keyEvent('keydown', 'Enter'));
    target.dispatchEvent(keyEvent('keyup', 'Enter'));

    input.beginFrame();
    expect(input.isDown('confirm')).toBe(true);
    expect(input.wasPressed('confirm')).toBe(true);
    input.endFrame();

    input.beginFrame();
    expect(input.isDown('confirm')).toBe(false);
    expect(input.wasPressed('confirm')).toBe(false);
    expect(input.wasReleased('confirm')).toBe(true);
    input.endFrame();
  });

  it('latches a quick mouse click between frames', () => {
    const { target, input } = setup();
    target.dispatchEvent(mouseEvent('mousedown', 2));
    target.dispatchEvent(mouseEvent('mouseup', 2));

    input.beginFrame();
    expect(input.wasPressed('grapple')).toBe(true);
    expect(input.isDown('grapple')).toBe(true);
    input.endFrame();

    input.beginFrame();
    expect(input.isDown('grapple')).toBe(false);
    expect(input.wasReleased('grapple')).toBe(true);
  });

  it('ignores auto-repeat keydown events', () => {
    const { target, input } = setup();
    target.dispatchEvent(keyEvent('keydown', 'Space'));
    input.beginFrame();
    expect(input.wasPressed('confirm')).toBe(true);
    expect(input.wasPressed('jump')).toBe(true);
    input.endFrame();

    target.dispatchEvent(keyEvent('keydown', 'Space', true));
    input.beginFrame();
    expect(input.isDown('confirm')).toBe(true);
    expect(input.wasPressed('confirm')).toBe(false);
    input.endFrame();
  });

  it('prevents default scrolling for bound keys only', () => {
    const { target } = setup();
    const space = keyEvent('keydown', 'Space');
    target.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(true);

    const letter = keyEvent('keydown', 'KeyQ');
    target.dispatchEvent(letter);
    expect(letter.defaultPrevented).toBe(false);
  });

  it('maps stage system keys (pause, respawn, debug) without letting W trigger jump', () => {
    const { target, input } = setup();

    target.dispatchEvent(keyEvent('keydown', 'Escape'));
    input.beginFrame();
    expect(input.wasPressed('pause')).toBe(true);
    expect(input.wasPressed('back')).toBe(true);
    input.endFrame();
    target.dispatchEvent(keyEvent('keyup', 'Escape'));

    target.dispatchEvent(keyEvent('keydown', 'KeyR'));
    target.dispatchEvent(keyEvent('keydown', 'F1'));
    input.beginFrame();
    expect(input.wasPressed('respawn')).toBe(true);
    expect(input.wasPressed('debugToggle')).toBe(true);
    input.endFrame();
    target.dispatchEvent(keyEvent('keyup', 'KeyR'));
    target.dispatchEvent(keyEvent('keyup', 'F1'));
    input.beginFrame(); // release frame so the next debug key starts a fresh press
    input.endFrame();

    target.dispatchEvent(keyEvent('keydown', 'Backquote'));
    input.beginFrame();
    expect(input.wasPressed('debugToggle')).toBe(true);
    input.endFrame();
    target.dispatchEvent(keyEvent('keyup', 'Backquote'));

    // W is reel-in/move-up only; it must not also fire jump while swinging.
    target.dispatchEvent(keyEvent('keydown', 'KeyW'));
    input.beginFrame();
    expect(input.isDown('moveUp')).toBe(true);
    expect(input.isDown('jump')).toBe(false);
    expect(input.wasPressed('jump')).toBe(false);
  });

  it('supports consume() and clears keys on window blur', () => {
    const { target, input } = setup();
    target.dispatchEvent(keyEvent('keydown', 'Escape'));
    input.beginFrame();
    expect(input.wasPressed('back')).toBe(true);
    input.consume('back');
    expect(input.wasPressed('back')).toBe(false);
    input.endFrame();

    target.dispatchEvent(keyEvent('keydown', 'KeyD'));
    input.beginFrame();
    expect(input.isDown('moveRight')).toBe(true);
    target.dispatchEvent(new Event('blur'));
    input.beginFrame();
    expect(input.isDown('moveRight')).toBe(false);
    expect(input.wasReleased('moveRight')).toBe(true);
  });
});

describe('InputService mouse', () => {
  it('maps left click to attack and right click to grapple, suppressing the context menu', () => {
    const { target, input } = setup();

    target.dispatchEvent(mouseEvent('mousedown', 0));
    target.dispatchEvent(mouseEvent('mousedown', 2));
    input.beginFrame();
    expect(input.isDown('attack')).toBe(true);
    expect(input.isDown('grapple')).toBe(true);
    expect(input.wasPressed('grapple')).toBe(true);
    input.endFrame();

    const contextMenu = new Event('contextmenu', { cancelable: true });
    target.dispatchEvent(contextMenu);
    expect(contextMenu.defaultPrevented).toBe(true);

    target.dispatchEvent(mouseEvent('mouseup', 2));
    input.beginFrame();
    expect(input.isDown('grapple')).toBe(false);
    expect(input.wasReleased('grapple')).toBe(true);
    expect(input.isDown('attack')).toBe(true);
  });
});

describe('InputService gamepad', () => {
  it('reads the first connected pad and fires press/release edges', () => {
    const { input, padState } = setup();
    input.beginFrame();
    expect(input.isDown('confirm')).toBe(false);
    input.endFrame();

    padState.buttons[0]!.pressed = true;
    input.beginFrame();
    expect(input.wasPressed('confirm')).toBe(true);
    expect(input.wasPressed('jump')).toBe(true);
    input.endFrame();

    input.beginFrame();
    expect(input.isDown('confirm')).toBe(true);
    expect(input.wasPressed('confirm')).toBe(false);
    input.endFrame();

    padState.buttons[0]!.pressed = false;
    input.beginFrame();
    expect(input.isDown('confirm')).toBe(false);
    expect(input.wasReleased('confirm')).toBe(true);
  });

  it('applies the analog deadzone and maps stick directions to movement', () => {
    const { input, padState } = setup();

    padState.axes[0] = 0.39;
    input.beginFrame();
    expect(input.isDown('moveRight')).toBe(false);
    expect(input.isDown('moveLeft')).toBe(false);
    input.endFrame();

    padState.axes[0] = 0.8;
    input.beginFrame();
    expect(input.isDown('moveRight')).toBe(true);
    expect(input.wasPressed('moveRight')).toBe(true);
    expect(input.isDown('moveLeft')).toBe(false);
    input.endFrame();

    padState.axes[0] = -0.8;
    input.beginFrame();
    expect(input.isDown('moveLeft')).toBe(true);
    expect(input.wasPressed('moveLeft')).toBe(true);
    expect(input.isDown('moveRight')).toBe(false);
    expect(input.wasReleased('moveRight')).toBe(true);
  });

  it('maps gamepad Start to pause and exposes deadzoned analog sticks', () => {
    const { input, padState } = setup();
    input.beginFrame();
    expect(input.getStick('left')).toEqual({ x: 0, y: 0 });
    expect(input.getStick('right')).toEqual({ x: 0, y: 0 });
    input.endFrame();

    padState.buttons[9]!.pressed = true; // Start
    padState.axes[0] = 0.2; // inside deadzone
    padState.axes[1] = -1;
    padState.axes[2] = 0.6;
    padState.axes[3] = 0.8;
    input.beginFrame();
    expect(input.wasPressed('pause')).toBe(true);
    expect(input.wasPressed('back')).toBe(false);
    const left = input.getStick('left');
    expect(left.y).toBeLessThan(-0.9);
    expect(Math.hypot(left.x, left.y)).toBeCloseTo(1, 4);
    const right = input.getStick('right');
    const rightLength = Math.hypot(right.x, right.y);
    expect(rightLength).toBeCloseTo(1, 5);
    expect(right.x / right.y).toBeCloseTo(0.6 / 0.8, 5);
  });

  it('returns zero sticks when no gamepad is connected', () => {
    const target = new EventTarget();
    const input = new InputService(target, { getGamepads: () => [] });
    input.attach();
    input.beginFrame();
    expect(input.getStick('left')).toEqual({ x: 0, y: 0 });
    expect(input.getStick('right')).toEqual({ x: 0, y: 0 });
  });

  it('maps D-pad buttons and action buttons', () => {
    const { input, padState } = setup();
    padState.buttons[15]!.pressed = true; // D-pad right
    padState.buttons[2]!.pressed = true; // X attack
    padState.buttons[7]!.pressed = true; // RT grapple
    padState.buttons[1]!.pressed = true; // B back/dash
    input.beginFrame();
    expect(input.isDown('moveRight')).toBe(true);
    expect(input.isDown('attack')).toBe(true);
    expect(input.isDown('grapple')).toBe(true);
    expect(input.isDown('dash')).toBe(true);
    expect(input.isDown('back')).toBe(true);
  });
});
