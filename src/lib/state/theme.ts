import type { Appearance } from '../contracts/domain';

type ThemeRoot =
  | Pick<HTMLElement, 'setAttribute' | 'removeAttribute'>
  | null
  | undefined;

/**
 * Applies Settings → Appearance to the document root. `auto` removes the
 * attribute so `prefers-color-scheme` drives the palette; `light`/`dark` pin
 * it through the higher-specificity `:root[data-theme=…]` blocks in
 * `tokens.css`. Both windows apply it from the shared settings, so the overlay
 * and the popover always agree.
 */
export function applyAppearance(root: ThemeRoot, appearance: Appearance): void {
  if (!root) return;
  if (appearance === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', appearance);
}
