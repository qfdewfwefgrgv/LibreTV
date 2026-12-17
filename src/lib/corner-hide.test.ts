import { describe, expect, it } from 'vitest';
import { cornerVisibility } from './corner-hide';

describe('cornerVisibility', () => {
  it('keeps the buttons on the plain home page', () => {
    expect(cornerVisibility('/', '', '', 0, false, false)).toBe('show');
  });

  it('hides them on other pages, including comic and game', () => {
    for (const path of ['/live', '/space', '/about', '/watch', '/game', '/comic', '/admin']) {
      expect(cornerVisibility(path, '', '', 0, false, false)).toBe('hide-all');
    }
  });

  it('hides them when a category, search, or library module is open', () => {
    expect(cornerVisibility('/', '?cat=movie&tag=热门', '', 0, false, false)).toBe('hide-all');
    expect(cornerVisibility('/', 'cat=tv&tag=日本动画', '', 0, false, false)).toBe('hide-all');
    expect(cornerVisibility('/', '?s=海贼王', '', 0, false, false)).toBe('hide-all');
    expect(cornerVisibility('/', '', '#library', 0, false, false)).toBe('hide-all');
  });

  it('hides them when a feature panel is open on the home page', () => {
    expect(cornerVisibility('/', '', '', 1, false, false)).toBe('hide-all');
    expect(cornerVisibility('/', '', '', 0, true, false)).toBe('hide-all');
  });

  it('hides only the three buttons while the download client panel is open', () => {
    expect(cornerVisibility('/', '', '', 0, false, true)).toBe('hide-buttons');
    expect(cornerVisibility('/comic', '', '', 0, false, true)).toBe('hide-all');
  });
});
