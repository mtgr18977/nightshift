import { afterEach, describe, expect, it, vi } from 'vitest';
import { InputManager } from '../src/game/input/InputManager';

describe('InputManager e Pointer Lock', () => {
  afterEach(() => vi.restoreAllMocks());

  it('avisa quando o navegador recusa travar o cursor', async () => {
    const el = document.createElement('canvas');
    el.requestPointerLock = () => Promise.reject(new DOMException('cooldown', 'SecurityError')) as never;
    const input = new InputManager(el);
    const onError = vi.fn();
    input.onLockError(onError);
    input.requestLock();
    await new Promise((r) => setTimeout(r, 0));
    expect(onError).toHaveBeenCalledTimes(1);
    input.dispose();
  });

  it('também avisa pelo evento pointerlockerror (navegadores antigos)', () => {
    const el = document.createElement('canvas');
    el.requestPointerLock = (() => undefined) as never;
    const input = new InputManager(el);
    const onError = vi.fn();
    input.onLockError(onError);
    input.requestLock();
    document.dispatchEvent(new Event('pointerlockerror'));
    expect(onError).toHaveBeenCalledTimes(1);
    input.dispose();
  });

  it('teclas apertadas valem só até o fim do quadro', () => {
    const input = new InputManager(document.createElement('canvas'));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
    expect(input.wasPressed('KeyR')).toBe(true);
    expect(input.isDown('KeyR')).toBe(true);
    input.endFrame();
    expect(input.wasPressed('KeyR')).toBe(false);
    expect(input.isDown('KeyR')).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(input.isDown('KeyR')).toBe(false);
    input.dispose();
  });
});
