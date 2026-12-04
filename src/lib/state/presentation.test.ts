import { describe, expect, it } from 'vitest';
import { hideShowHotkeyLabel } from './presentation';

describe('renderer presentation', () => {
  it('spells the fixed hide/show shortcut the way each platform does', () => {
    expect(hideShowHotkeyLabel('macos')).toBe('Cmd Shift H');
    expect(hideShowHotkeyLabel('windows')).toBe('Ctrl Shift H');
    expect(hideShowHotkeyLabel('linux')).toBe('Ctrl Shift H');
  });
});
