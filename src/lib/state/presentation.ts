import type { PlatformCapabilities } from '../api/gateway';

/**
 * The hide/show shortcut as the running platform spells it (Settings →
 * Show / hide). The binding itself is a fixed native constant
 * (`CommandOrControl+Shift+H`); only its rendering differs. The OS comes from
 * the native capability report, never from `navigator` — the renderer does not
 * sniff its own environment.
 */
export function hideShowHotkeyLabel(os: PlatformCapabilities['os']): string {
  return os === 'macos' ? 'Cmd Shift H' : 'Ctrl Shift H';
}
