import { beforeEach, describe, expect, it } from 'vitest';
import { gameSfx, isSfxMuted, setSfxMuted, subscribeSfxMuted, toggleSfxMuted } from './game-sfx';

describe('gameSfx', () => {
  beforeEach(() => {
    setSfxMuted(false);
  });

  it('toggles and notifies mute listeners cleanly', () => {
    let calls = 0;
    const unsub = subscribeSfxMuted(() => { calls++; });
    expect(isSfxMuted()).toBe(false);
    expect(toggleSfxMuted()).toBe(true);
    expect(isSfxMuted()).toBe(true);
    expect(calls).toBe(1);
    setSfxMuted(false);
    expect(isSfxMuted()).toBe(false);
    expect(calls).toBe(2);
    unsub();
    toggleSfxMuted();
    expect(calls).toBe(2);
  });

  it('safe no-op in Node/headless environment without AudioContext', () => {
    expect(() => {
      gameSfx.woodClack();
      gameSfx.checkAlert();
      gameSfx.combo(3);
      gameSfx.swap();
      gameSfx.bounce();
      gameSfx.blast();
      gameSfx.shoot('bottle');
      gameSfx.coin();
      gameSfx.jump();
      gameSfx.slide();
      gameSfx.powerup();
      gameSfx.click();
      gameSfx.flag();
      gameSfx.win();
      gameSfx.lose();
    }).not.toThrow();
  });
});
