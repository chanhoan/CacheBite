import { describe, expect, it, vi } from 'vitest';
import { applyAppearance } from './theme';

describe('appearance', () => {
  it('pins light and dark and lets auto follow the system', () => {
    const root = { setAttribute: vi.fn(), removeAttribute: vi.fn() };
    applyAppearance(root, 'dark');
    expect(root.setAttribute).toHaveBeenCalledWith('data-theme', 'dark');
    applyAppearance(root, 'light');
    expect(root.setAttribute).toHaveBeenCalledWith('data-theme', 'light');
    applyAppearance(root, 'auto');
    expect(root.removeAttribute).toHaveBeenCalledWith('data-theme');
  });

  it('tolerates a missing root', () => {
    expect(() => applyAppearance(null, 'dark')).not.toThrow();
  });
});
