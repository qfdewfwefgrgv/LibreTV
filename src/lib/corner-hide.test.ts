import { describe, expect, it } from 'vitest';
import { cornerShouldHide } from './corner-hide';

describe('cornerShouldHide', () => {
  it('keeps the buttons on the home page', () => {
    expect(cornerShouldHide('/', 0, false)).toBe(false);
  });

  it('hides them on any other page', () => {
    for (const path of ['/live', '/space', '/about', '/watch', '/game', '/admin']) {
      expect(cornerShouldHide(path, 0, false)).toBe(true);
    }
  });

  it('hides them when a feature panel is open on the home page', () => {
    expect(cornerShouldHide('/', 1, false)).toBe(true);
    expect(cornerShouldHide('/', 0, true)).toBe(true);
  });
});
