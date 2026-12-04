import { describe, expect, it } from 'vitest';
import { frameAt, stillIndex } from './clipPlayer';

describe('clip player', () => {
  it('wraps a loop', () => {
    expect(frameAt(8, 0, 83, false)).toEqual({ index: 0, done: false });
    expect(frameAt(8, 83 * 9, 83, false)).toEqual({ index: 1, done: false });
  });

  it('holds a one-shot clip on its last frame and reports done', () => {
    expect(frameAt(8, 83 * 7, 83, true)).toEqual({ index: 7, done: false });
    expect(frameAt(8, 83 * 8, 83, true)).toEqual({ index: 7, done: true });
    expect(frameAt(0, 0, 83, true)).toEqual({ index: 0, done: true });
  });

  it('picks the preview’s still frames for reduced motion', () => {
    expect(stillIndex('click', 8)).toBe(2);
    expect(stillIndex('happy', 11)).toBe(5);
    expect(stillIndex('nibble', 26)).toBe(12);
    expect(stillIndex('idle', 27)).toBe(0);
    expect(stillIndex('nibble', 3)).toBe(2);
  });
});
