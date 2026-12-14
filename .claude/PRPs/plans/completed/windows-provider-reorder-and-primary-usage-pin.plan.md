# Plan: Windows Provider Reorder Fix & Primary-Provider Usage Pinning

## Summary

Fixes two related issues discovered on Windows when multiple providers are enabled:
1. Reordering providers in Settings via drag-and-drop and `Alt + ↑ / ↓` fails on Windows WebView2 because Tauri v2's default native file-drop handler (`dragDropEnabled: true`) intercepts HTML5 `draggable` events, while keyboard reordering is only bound to the small `⋮⋮` button, loses focus on DOM reorder, and does not suppress Windows `Alt` menu-focus / `Alt + ←/→` navigation traps.
2. Compact (capsule) and Minimal (glow, badge, tray) — along with Bite's mood — currently render the global `tightest` provider across all selections instead of honoring the top-most provider ordered in Settings ("The first one is the main limit").

Replacing HTML5 `draggable` with a pure pointer-event reorder policy (`providerReorder.ts`) and row-wide capture-phase keyboard reordering fixes Windows reordering without opening WebView2 to external file-drop navigation; introducing `primaryLimit(rows)` in `usageModel.ts` pins Compact capsule, Minimal glow/badge/tray, and Bite's mood strictly to the top-most selected provider while keeping Compact's expanded card header, Popover header, and D1 80%/90% auto-open on `tightest(rows)`.

## User Story

As a CacheBite user on Windows (or macOS/Linux) with multiple providers enabled,
I want to reliably reorder my providers in Settings by dragging or pressing `Alt + ↑ / ↓` and have Minimal, Compact's capsule, the tray, and Bite's mood pinned to the top-most provider in my list,
so that I control which provider's limit is always surfaced on my desktop regardless of another provider's higher usage.

## Problem -> Solution

**Current state:**
- `SettingsView.svelte` uses HTML5 `draggable={on}` / `ondragstart` / `ondragover` / `ondrop`, which Tauri v2's default `dragDropEnabled: true` blocks on Windows WebView2 (OLE `IDropTarget` intercepts drags). `ondragstart` also omits `dataTransfer.setData` and has no `ondragend` cleanup.
- `keyMove` (`Alt + ArrowUp/Down`) is only attached to `<button class="handle">⋮⋮</button>`. Toggling a `<Switch>` or clicking a provider row does not focus `.handle`, moving a keyed Svelte row via `insertBefore` blurs focus in Chromium/WebView2 after one step, and Windows WebView2 can steal focus on `Alt` keyup (`SC_KEYMENU`) or navigate on `Alt + ←/→`.
- `capsuleCopy`, `ambientCopy`, `trayStatus`, and `biteMood` all read `tightest(rows)` (highest `usedPercent` across all selected providers), contradicting Settings' own copy ("The first one is the main limit").

**Desired state:**
- `SettingsView.svelte` uses pointer-event drag reordering backed by pure policy helpers in `src/lib/interaction/providerReorder.ts` (immune to Tauri's OLE `dragDropEnabled`, preserves safe default `dragDropEnabled: true` against external file navigation), with clear drag and drop-target visual feedback.
- `Alt + ↑ / ↓` (`Option + ↑ / ↓` on macOS) works from anywhere inside an enabled provider row (`.handle`, row click, or `<Switch>`), preserves focus across consecutive reorders, blocks `Alt + ←/→` browser navigation, and suppresses Windows `Alt` keyup menu-focus steal.
- `primaryLimit(rows)` pins Compact capsule, Minimal glow/badge, Minimal tray, and Bite's mood strictly to the top-most visible provider (`rows[0]`, worst of its own 5-hour/weekly windows). When `rows[0]` has no numbers (`auth`, `no_quota`, `error`, `offline`, `loading`), those surfaces reflect `rows[0]`'s state without falling back to lower providers. Compact's expanded card header, Popover header, and D1 auto-open continue using `tightest(rows)` across all selected providers.

## Metadata
- **Complexity**: Medium
- **Source PRD**: N/A (standalone bugfix + product-owner scope decisions locked during planning)
- **PRD Phase**: N/A
- **Estimated Files**: 11 (2 created, 9 modified; renderer + tests + docs only, no Rust changes required)

---

## Product Decisions Locked During Planning

| # | Question | Decision |
|---|---|---|
| P1 | Scope of pinning to the top-most provider | **Compact capsule, Minimal (glow, badge, tray), and Bite mood** follow the top-most selected provider (`primaryLimit(rows)`). **Compact expanded card header, Popover header, and D1 80%/90% auto-open** remain on `tightest(rows)` across all selected providers. Within the top-most provider itself, the tighter of its 5-hour/weekly windows (weekly wins ties) is shown as before. |
| P2 | Top-most provider has no numbers (`auth`, `loading`, `no_quota`, `error`, `offline`) while a 2nd provider has numbers | **Strict pin (no fallback).** Display the top-most provider's own state (e.g., `Codex · Sign in needed` / `Checking…` in Compact capsule, no badge/glow/tray in Minimal, Bite `sleep`) rather than silently substituting the 2nd provider. |

---

## Root Cause Analysis

### Bug 1 — Drag-to-reorder providers does not work on Windows
1. **Tauri v2 OLE interception (`src-tauri/tauri.conf.json:20-47`, `node_modules/@tauri-apps/cli/config.schema.json:253-257`):**
   - `tauri.conf.json` omits `dragDropEnabled`, which defaults to `true`.
   - Tauri's own schema states: `"Disabling it is required to use HTML5 drag and drop on the frontend on Windows."` On Windows (WebView2 / `wry 0.57.4`), native OLE file-drop registration intercepts drag-and-drop so HTML5 `ondragover`/`ondrop` never fire in the DOM.
2. **HTML5 DnD deficiencies (`src/lib/components/SettingsView.svelte:208-229`):**
   - `ondragstart` never calls `event.dataTransfer?.setData(...)`, `ondrop` does not call `event.preventDefault()`, and there is no `ondragend` handler to clear `dragFrom`.
   - Starting an HTML5 drag from `<button class="handle">` inside a `draggable="true"` `<div>` is inconsistent across engines and renders broken transparent-window drag ghosts on Windows.
3. **Why Pointer Events beat setting `dragDropEnabled: false`:**
   - Setting `dragDropEnabled: false` makes WebView2 fall back to browser file-drop navigation (dropping a desktop file navigates the webview to `file://...` unless globally intercepted).
   - Replacing HTML5 `draggable` with Pointer Events (`pointerdown` → `pointermove` → `pointerup` / `pointercancel`) bypasses OS OLE drag-and-drop entirely, works identically across Windows WebView2, macOS WKWebView, Linux WebKitGTK, Chrome E2E, and jsdom, and preserves Tauri's safe default `dragDropEnabled: true`.

### Bug 2 — `Alt + Arrow` (`Alt + 방향키`) does not work on Windows
1. **Narrow event target (`src/lib/components/SettingsView.svelte:208-247`):**
   - `onkeydown={(event) => keyMove(event, index)}` is attached solely to `<button class="handle">⋮⋮</button>`.
   - Right after enabling a second provider via `<Switch>`, focus is on `<button role="switch">`, not `.handle`. Clicking the provider row body focuses nothing (`.row.provider` is non-focusable, despite `.provider:focus-visible` existing in CSS at line 452).
2. **Focus loss after DOM reorder (`src/lib/components/SettingsView.svelte:206`):**
   - Moving a provider updates `selectedProviders` asynchronously through `App.svelte:544-585` (`settingsQueue`). When Svelte reorders the keyed `{#each rows as provider, index (provider)}` list via `Node.insertBefore`, Chromium/WebView2 blurs the focused element inside the moved row to `document.body`, breaking consecutive `Alt + ↑ / ↓` presses.
3. **Windows WebView2 `Alt` quirks:**
   - Releasing `Alt` without suppressing default behavior triggers Win32 `SC_KEYMENU` menu-mnemonic focus loss on Windows WebView2.
   - Pressing `Alt + ArrowLeft` / `Alt + ArrowRight` triggers WebView2's built-in browser Back/Forward accelerator (`AreBrowserAcceleratorKeysEnabled = true` by default).
   - `AltGr` on international Windows keyboards sets `ctrlKey: true && altKey: true` and must be excluded.

### Bug 3 — Minimal & Compact show most-used provider instead of top-most Settings provider
- `src/lib/state/usageModel.ts` calls `tightest(rows)` in:
  - `biteMood` (`L221-228`)
  - `capsuleCopy` (`L286-362`, including `aria: 'Tightest limit: ...'`)
  - `ambientCopy` (`L497-515`, plus `dimmed` uses `rows.some(...)`)
  - `trayStatus` (`L518-535`)
- Meanwhile `SettingsView.svelte:263-264` already tells users `"The first one is the main limit."`, while `SettingsView.svelte:200` says `"Compact shows the tightest limit and opens on hover."`.

---

## UX Design

### Before
```text
Settings → Providers (Windows):
  [⋮⋮] ● Claude   Connected · Max   (ON)
  [⋮⋮] ● Codex    Connected · Plus  (ON)   ← Dragging does nothing (OLE trap)
                                              Focus on Switch / row + Alt+↑ does nothing
                                              Focus on ⋮⋮ + Alt+↑ works at most once then blurs

Overlay (selectedProviders = ['codex', 'claude']; Codex 58% used, Claude 81% used):
  Compact capsule:  [Bite: warn] ( 19%  Claude · weekly  ● ● )  ← Wrong! Shows 2nd provider
  Minimal:          [Bite: warn]  orange glow + "19%" badge     ← Wrong! Shows 2nd provider
  Tray tooltip:     "Claude weekly · 19% left"                  ← Wrong! Shows 2nd provider
```

### After
```text
Settings → Providers (Windows / macOS / Linux):
  ┌─────────────────────────────────────────┐
  │ ━━━ (2px accent drop line while dragging)
  │ [⋮⋮] ● Codex    Connected · Plus  (ON)  │ ← Pointer drag from ⋮⋮ or row body reorders live
  │ [⋮⋮] ● Claude   Connected · Max   (ON)  │ ← Click row → focuses ⋮⋮ (subtle focus-within tint)
  │ [⋮⋮] ● Antigrav Not installed     (OFF) │ ← Alt+↑/↓ works on ⋮⋮ or Switch & keeps focus!
  └─────────────────────────────────────────┘

Overlay (selectedProviders = ['codex', 'claude']; Codex 58% used, Claude 81% used):
  Compact capsule:  [Bite: idle] ( 42%  Codex · weekly   ● ● )  ← Pinned to top-most provider
  Compact card:     Header: "Claude weekly is getting low"      ← Card still flags tightest overall
                    Rows:   Codex (58%) then Claude (81%)
  Compact D1 alert: Still auto-opens 6s if Claude crosses 80%/90%
  Minimal:          [Bite: idle]  green glow, no badge (<70%)   ← Pinned to top-most provider
  Tray tooltip:     "Codex weekly · 42% left"                   ← Pinned to top-most provider
  Popover:          [Bite: idle]  "Claude weekly is low"        ← Header flags tightest overall
```

### Interaction Changes
| Touchpoint | Before | After | Notes |
|---|---|---|---|
| Settings provider drag (Windows) | Broken (HTML5 `draggable` blocked by Tauri `dragDropEnabled: true`) | Smooth pointer-event drag from `⋮⋮` or row body with dimmed row + 2px accent drop indicator | Clamped to enabled rows; `<Switch>` untouched; `Escape` / blur cancels |
| Settings provider click (row body) | No focus change | Focuses row's `⋮⋮` handle with subtle `:focus-within` tint | Immediately ready for `Alt + ↑ / ↓` |
| Settings `Alt + ↑ / ↓` | Only on `.handle`; blurs after 1 move; Windows `Alt` can steal focus | Capture-phase window handler works from `.handle` or `<Switch>`, preserves focus across async save/DOM move, blocks `Alt + ←/→` nav & `Alt` keyup menu steal | Uses `Option` label on macOS (`event.altKey` on all OSes) |
| Compact desktop style footnote | `"Compact shows the tightest limit and opens on hover."` | `"Compact shows the main limit and opens on hover."` | Aligns with `"The first one is the main limit."` |
| Compact capsule (`capsuleCopy`) | Global `tightest(rows)`, `aria: "Tightest limit: ..."` | Top-most `primaryLimit(rows)`, `aria: "Main limit: ..."`, dimmed only if `rows[0]` is stale/offline; no-data shows `rows[0]` state without fallback | Dots still show all selected providers in order |
| Minimal glow/badge & tray | Global `tightest(rows)`; glow dimmed if any row stale/offline | Top-most `primaryLimit(rows)`; glow dimmed only if `rows[0]` stale/offline; empty/hidden if `rows[0]` has no data | Consistent with Bite's mood |
| Bite mood (`biteMood`) | Global `tightest(rows)` | Top-most `primaryLimit(rows)` (`'sleep'` if `rows[0]` has no data) | Matches Minimal glow/badge and Compact capsule |
| Compact card header, Popover header, D1 auto-open | Global `tightest(rows)` | Unchanged (`tightest(rows)`) | Multi-provider surfaces still surface urgent secondary limits |

---

## Mandatory Reading

| Priority | File | Lines | Why |
|---|---|---|---|
| P0 | `src/lib/components/SettingsView.svelte` | 60-121, 198-266, 427-495 | Current broken HTML5 DnD, `keyMove`, footnotes, and row/handle CSS |
| P0 | `src/lib/state/usageModel.ts` | 162-362, 386-421, 496-535, 616-635 | `buildRows`, `tightest`, `biteMood`, `capsuleCopy`, `cardCopy`, `ambientCopy`, `trayStatus`, `popoverTitle` |
| P0 | `src/lib/interaction/petPointer.ts` | 1-59 | Pure pointer reducer pattern (`DRAG_THRESHOLD_PX`, `pointerButtonsReleased`) to mirror |
| P0 | `src/lib/components/OverlayStage.svelte` | 173-209, 307-320, 389-401, 441-489 | Window-level pointer gesture lifecycle (`$effect`) and `biteMood`/`tightest`/`trayStatus` consumers |
| P1 | `src/App.svelte` | 87-89, 500-513, 544-585, 593-601, 629-647 | `settingsQueue` async save behavior (critical for post-reorder focus restoration) and `SettingsView` props |
| P1 | `src/lib/contracts/domain.ts` | 37-59 | `moveProvider(selection, from, to)` pure helper already used by `SettingsView` |
| P1 | `src/lib/interaction/petPointer.test.ts` | 1-49 | Pure interaction test style to mirror |
| P1 | `src/lib/state/usageModel.test.ts` | 118-536 | Existing `tightest`, `capsuleCopy`, `ambientCopy`, `trayStatus`, `cardCopy`, `popoverCopy` tests |
| P1 | `src/App.test.ts` | 85-104, 224-311, 456-475, 990-1024 | `pointerEvent` jsdom helper, `capsule()` selector, tray test, and provider reorder tests |
| P2 | `src/lib/api/fixtureGateway.ts` | 14-56, 176-197 | Fixture URL query params (`providers`, `scenario`, `style`, `displayAs`) |
| P2 | `tests/e2e/renderer.spec.ts` | 27-153, 233-243 | Real-browser E2E selectors (`Tightest limit` → `Main limit`) and Settings E2E |
| P2 | `docs/ui-contract.md` | 10-45, 132-206, 287-294 | Authoritative UI contract sections referencing `tightest` |
| P2 | `docs/architecture.md` | 157-166 | Architecture v2 presentation summary |

---

## External Documentation

*(Note: Context7 MCP is not configured in this environment; verified directly against local Tauri CLI JSON schema and official Microsoft Learn / Tauri v2 documentation via web search.)*

| Topic | Source | Key Takeaway |
|---|---|---|
| Tauri v2 `dragDropEnabled` on Windows | Local `node_modules/@tauri-apps/cli/config.schema.json:253-257` & Tauri v2 docs | `dragDropEnabled` defaults to `true` and registers a Win32 OLE drop target that blocks HTML5 DnD on Windows. Disabling it re-enables WebView2's default file-navigation drop behavior. Using Pointer Events avoids both problems. |
| WebView2 `AreBrowserAcceleratorKeysEnabled` & `Alt` keys | Microsoft Learn (`CoreWebView2Settings.AreBrowserAcceleratorKeysEnabled`) & Tauri issue #5327 | `Alt + ArrowUp/Down` reach DOM `keydown`, whereas `Alt + ArrowLeft/Right` trigger browser Back/Forward navigation and bare `Alt` keyup triggers Win32 `SC_KEYMENU` menu-mnemonic focus loss. Capture-phase `preventDefault()` handles both cleanly. |
| Chromium `Node.insertBefore` focus loss | WHATWG DOM / Chromium behavior | Moving an element containing `document.activeElement` via `insertBefore` (used by Svelte's keyed `{#each}` reorder) blurs focus back to `document.body`; focus must be explicitly restored after DOM commit. |

- **KEY_INSIGHT**: Switching Settings provider drag from HTML5 `draggable` to Pointer Events completely eliminates Windows WebView2 OLE interception while preserving Tauri's default `dragDropEnabled: true` protection against accidental external file-drop navigation.
- **APPLIES_TO**: `src/lib/interaction/providerReorder.ts`, `src/lib/components/SettingsView.svelte`.
- **GOTCHA**: Calling `Element.setPointerCapture(pointerId)` on a synthetic WebDriver/jsdom pointer event throws `DOMException` (no active OS pointer). Always guard `setPointerCapture`/`releasePointerCapture` in `try/catch` and rely on `window` pointer listeners as the primary drag lifecycle.
- **GOTCHA**: `App.svelte`'s `changeSettings` commits `appSettings` asynchronously after `await gateway.updateSettings(merged)`. Focus restoration after `Alt + ↑ / ↓` must wait until `selected` actually updates to the expected index (not clear `pendingFocus` synchronously before the async commit).

---

## Patterns to Mirror

### NAMING_CONVENTION
```ts
// SOURCE: src/lib/interaction/petPointer.ts:1-31
export const DRAG_THRESHOLD_PX = 4;

export interface PointerPoint {
  readonly x: number;
  readonly y: number;
}

export interface PetPointerState {
  readonly origin: PointerPoint;
  readonly current: PointerPoint;
  readonly dragging: boolean;
}

export function beginPointer(origin: PointerPoint): PetPointerState {
  return { origin: { ...origin }, current: { ...origin }, dragging: false };
}

export function updatePointer(
  state: PetPointerState,
  current: PointerPoint,
): PetPointerState {
  const distance = Math.hypot(
    current.x - state.origin.x,
    current.y - state.origin.y,
  );
  return {
    ...state,
    current: { ...current },
    dragging: state.dragging || distance >= DRAG_THRESHOLD_PX,
  };
}
```
Use `camelCase` functions, `PascalCase` interfaces with `readonly` fields, pure immutable updates, and Svelte components in `PascalCase`.

### ERROR_HANDLING
```ts
// SOURCE: src/lib/contracts/domain.ts:41-59
export const moveProvider = (
  selection: ProviderSelection,
  from: number,
  to: number,
): ProviderSelection => {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= selection.length ||
    to >= selection.length
  )
    return selection;
  const moved = selection[from];
  if (moved === undefined) return selection;
  const next = selection.filter((_, index) => index !== from);
  next.splice(to, 0, moved);
  return next as unknown as ProviderSelection;
};
```
Pure boundary guards return unchanged state or `null` on invalid/non-finite/out-of-range inputs; never throw on stale DOM/pointer states.

### LOGGING_PATTERN
N/A — renderer modules do not log to console (`AGENTS.md` / privacy invariant keeps renderer side-effect- and log-free).

### DATA_ACCESS_PATTERN
```ts
// SOURCE: src/lib/state/usageModel.ts:211-228
/** The tightest limit across every row with numbers; ties keep the earlier row. */
export function tightest(rows: readonly UsageRow[]): Tightest | null {
  return rows.reduce<Tightest | null>((best, row) => {
    if (!row.worst) return best;
    if (best && row.worst.usedPercent <= best.meter.usedPercent) return best;
    return { provider: row.provider, name: row.name, meter: row.worst };
  }, null);
}

/** Bite's mood: the tightest limit with data (PRD), or asleep with none. */
export function biteMood(
  rows: readonly UsageRow[],
): 'sleep' | 'idle' | 'warn' | 'critical' {
  const top = tightest(rows);
  if (!top) return 'sleep';
  const used = top.meter.usedPercent;
  return used >= 90 ? 'critical' : used >= 70 ? 'warn' : 'idle';
}
```
All overlay and panel copy is derived through pure functions in `src/lib/state/usageModel.ts` operating on `readonly UsageRow[]`.

### SERVICE_PATTERN
```ts
// SOURCE: src/lib/components/OverlayStage.svelte:471-489
  // `startDragging()` hands the mouse loop to the OS, so the release may never
  // reach Bite; any of these proves the gesture ended.
  $effect(() => {
    if (!gestureOpen) return;
    const end = () => endGesture();
    const moved = (event: PointerEvent) => {
      if (pointerButtonsReleased(event.buttons)) endGesture();
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('pointermove', moved);
    window.addEventListener('blur', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('pointermove', moved);
      window.removeEventListener('blur', end);
    };
  });
```
Component-scoped `$effect` registers `window` listeners only while needed and returns a deterministic cleanup function.

### TEST_STRUCTURE
```ts
// SOURCE: src/lib/interaction/petPointer.test.ts:1-40
import { describe, expect, it } from 'vitest';
import {
  beginPointer,
  classifyClick,
  pointerButtonsReleased,
  updatePointer,
} from './petPointer';

describe('pet pointer policy', () => {
  it('stays undragged below the four pixel boundary', () => {
    const state = updatePointer(beginPointer({ x: 10, y: 10 }), {
      x: 13.99,
      y: 10,
    });
    expect(state.dragging).toBe(false);
  });
  ...
});
```
And in `src/App.test.ts:88-103`, jsdom pointer events use the `pointerEvent(type, x, y, buttons = 1, button = 0)` helper (extend with optional `pointerId = 1` if needed).

---

## Files to Change

| File | Action | Justification |
|---|---|---|
| `src/lib/interaction/providerReorder.ts` | Create | Pure pointer-drag reorder reducer (`beginProviderDrag`, `updateProviderDrag`, `reorderTargetIndex`) and keyboard helpers (`providerKeyDelta`, `isBrowserNavAltArrow`). |
| `src/lib/interaction/providerReorder.test.ts` | Create | Comprehensive unit tests for pointer drag math, clamping, invalid inputs, and keyboard modifier/key handling. |
| `src/lib/components/SettingsView.svelte` | Modify | Replace HTML5 `draggable` with pointer-event drag reordering + visual drop indicator; add capture-phase row-wide `Alt + ↑ / ↓` handler with focus restoration and Windows `Alt` / `Alt + ←/→` guards; update Compact footnote copy. |
| `src/lib/state/usageModel.ts` | Modify | Add `primaryLimit(rows)` and `primaryNoDataTitle(first)`; switch `capsuleCopy`, `ambientCopy`, `trayStatus`, and `biteMood` to `primaryLimit(rows)`; update capsule `aria` prefix from `Tightest limit:` to `Main limit:`. |
| `src/lib/state/usageModel.test.ts` | Modify | Update `Main limit:` assertion and add unit tests covering primary-pinning vs tightest split and strict no-data non-fallback. |
| `src/App.test.ts` | Modify | Update `capsule()` helper and `Main limit:` assertion; add integration tests for primary-pinned Compact/Minimal/Bite mood + tightest card/D1 auto-open, pointer-drag reorder, and `Alt + ↑ / ↓` from Switch/row with focus preservation. |
| `src/lib/api/fixtureGateway.ts` | Modify | Support optional `?order=codex,claude,antigravity` query parameter for deterministic non-default provider ordering in renderer E2E. |
| `tests/e2e/renderer.spec.ts` | Modify | Update `[aria-label^="Main limit"]` selectors; add Chrome E2E tests for Settings pointer-drag reorder, `Alt + ↑ / ↓` reorder, and Compact/Minimal primary-provider pinning under `?order=codex,claude`. |
| `src/lib/components/CompactIsland.svelte` | Modify | Sync doc comment (`L13`: `tightest limit` → `main limit`). |
| `src/lib/components/OverlayStage.svelte` | Modify | Sync comment (`L389`: `tightest limit` → `main limit`). |
| `docs/ui-contract.md` | Modify | Update §0, §1.1, §3, §4.1, §4.3, §4.5, §10 to document primary-provider pinning vs tightest header/auto-open contract. |
| `docs/architecture.md` | Modify | Update `### v2 selection and presentation` (`L161`) to match `primaryLimit` vs `tightest` split. |

*(Estimated 12 files total: 2 new, 10 modified, including 2 one-line comment syncs and 2 doc updates.)*

---

## NOT Building
- **No `tauri.conf.json` `dragDropEnabled: false` toggle**: Keeping Tauri's default `dragDropEnabled: true` avoids exposing WebView2 to unintended `file://` drop navigation; pointer events bypass OLE drag-and-drop cleanly on all platforms.
- **No Rust / IPC / settings schema changes**: `selected_providers` is already persisted in order (schema v8) and validated in `src-tauri/src/store/settings.rs`. `src-tauri/src/tray.rs` only receives preformatted strings from `trayStatus`.
- **No changes to Compact card header, Popover header, or D1 auto-open semantics**: Per locked decision P1, those stay on `tightest(rows)`.
- **No extra Up/Down arrow icon buttons in the Settings UI**: Preserves the Settings artboard row layout (`⋮⋮`, dot, two-line label, Switch) while making both dragging and `Alt + ↑ / ↓` reliably work.
- **No changes to notification or bubble routing**: `App.svelte:89` (`primaryProvider()`) already routes notifications and bubbles by `selectedProviders[0]`.

---

## Step-by-Step Tasks

### Task 1: Create pure provider reorder policy (`providerReorder.ts` + tests)
- **ACTION**: Create `src/lib/interaction/providerReorder.ts` and `src/lib/interaction/providerReorder.test.ts`.
- **IMPLEMENT**:
  In `src/lib/interaction/providerReorder.ts`:
  ```ts
  import { DRAG_THRESHOLD_PX } from './petPointer';

  export interface RowBand {
    readonly top: number;
    readonly bottom: number;
  }

  export interface ProviderDragState {
    readonly from: number;
    readonly to: number;
    readonly pointerId: number;
    readonly originY: number;
    readonly currentY: number;
    readonly dragging: boolean;
    readonly bands: readonly RowBand[];
  }

  export interface ReorderKeyInput {
    readonly key: string;
    readonly code?: string;
    readonly altKey: boolean;
    readonly ctrlKey?: boolean;
    readonly metaKey?: boolean;
  }

  /**
   * Slot index (`0 .. bands.length - 1`) where the dragged row `from` lands
   * when the pointer is at `pointerY`. Counts how many *other* enabled rows
   * have a vertical midpoint above `pointerY`, which naturally clamps drags
   * past the top or bottom of the enabled rows.
   */
  export function reorderTargetIndex(
    from: number,
    pointerY: number,
    bands: readonly RowBand[],
  ): number {
    if (
      bands.length < 2 ||
      from < 0 ||
      from >= bands.length ||
      !Number.isFinite(pointerY)
    )
      return from;
    let target = 0;
    for (let index = 0; index < bands.length; index += 1) {
      if (index === from) continue;
      const band = bands[index];
      if (!band || !Number.isFinite(band.top) || !Number.isFinite(band.bottom))
        continue;
      if (pointerY > (band.top + band.bottom) / 2) target += 1;
    }
    return target;
  }

  export function beginProviderDrag(
    from: number,
    pointerId: number,
    originY: number,
    bands: readonly RowBand[],
  ): ProviderDragState | null {
    if (
      bands.length < 2 ||
      from < 0 ||
      from >= bands.length ||
      !Number.isFinite(originY)
    )
      return null;
    return {
      from,
      to: from,
      pointerId,
      originY,
      currentY: originY,
      dragging: false,
      bands: bands.map((band) => ({ top: band.top, bottom: band.bottom })),
    };
  }

  export function updateProviderDrag(
    state: ProviderDragState,
    currentY: number,
  ): ProviderDragState {
    if (!Number.isFinite(currentY)) return state;
    const dragging =
      state.dragging || Math.abs(currentY - state.originY) >= DRAG_THRESHOLD_PX;
    const to = dragging
      ? reorderTargetIndex(state.from, currentY, state.bands)
      : state.from;
    return { ...state, currentY, dragging, to };
  }

  const isPureAlt = (event: ReorderKeyInput): boolean =>
    event.altKey && !event.ctrlKey && !event.metaKey;

  /**
   * `-1` for Alt/Option+Up, `+1` for Alt/Option+Down, `0` otherwise.
   * Rejects `ctrlKey` (which Windows sets alongside `altKey` for `AltGr` and
   * `Ctrl+Alt+Arrow`) and `metaKey`.
   */
  export function providerKeyDelta(event: ReorderKeyInput): -1 | 1 | 0 {
    if (!isPureAlt(event)) return 0;
    if (event.key === 'ArrowUp' || event.code === 'ArrowUp') return -1;
    if (event.key === 'ArrowDown' || event.code === 'ArrowDown') return 1;
    return 0;
  }

  /** True for `Alt + Left/Right`, which WebView2 otherwise treats as Back/Forward. */
  export function isBrowserNavAltArrow(event: ReorderKeyInput): boolean {
    if (!isPureAlt(event)) return false;
    return (
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight' ||
      event.code === 'ArrowLeft' ||
      event.code === 'ArrowRight'
    );
  }
  ```
  In `src/lib/interaction/providerReorder.test.ts`, test all functions thoroughly (see Testing Strategy table).
- **MIRROR**: `NAMING_CONVENTION`, `ERROR_HANDLING`, `TEST_STRUCTURE` (`petPointer.ts` + `petPointer.test.ts`).
- **IMPORTS**: `DRAG_THRESHOLD_PX` from `./petPointer`; `describe, expect, it` from `vitest`.
- **GOTCHA**: Keep `bands` defensively copied and guard against `NaN`/`Infinity` coordinates so malformed DOM rects never produce out-of-range indices.
- **VALIDATE**: `pnpm vitest run src/lib/interaction/providerReorder.test.ts`

---

### Task 2: Replace HTML5 DnD and fix `Alt + ↑ / ↓` in `SettingsView.svelte`
- **ACTION**: Refactor provider reordering in `src/lib/components/SettingsView.svelte`.
- **IMPLEMENT**:
  1. **Imports**:
     Import `pointerButtonsReleased` from `../interaction/petPointer` and `{ beginProviderDrag, isBrowserNavAltArrow, providerKeyDelta, updateProviderDrag, type ProviderDragState, type RowBand }` from `../interaction/providerReorder`.
  2. **State & refs** (replacing `let dragFrom = $state<number | null>(null)` and `keyMove`):
     - `let listEl = $state<HTMLElement | null>(null);`
     - `let drag = $state<ProviderDragState | null>(null);`
     - Plain (non-`$state`) variable `let pendingFocus: { provider: Provider; expectedIndex: number; control: 'handle' | 'switch' } | null = null;`
     - Helper `focusProviderControl(provider: Provider, control: 'handle' | 'switch' = 'handle')`:
       queries `listEl?.querySelector<HTMLElement>(control === 'switch' ? \`[data-provider="${provider}"] [role="switch"]\` : \`[data-provider="${provider}"] .handle\`)?.focus()`.
     - Helper `selectedBands(): RowBand[]`: maps `selected` to each `[data-provider="${provider}"]`'s `getBoundingClientRect()` `{ top, bottom }`.
     - Helper `releaseCapture(pointerId: number)`: wraps `listEl?.releasePointerCapture?.(pointerId)` in `try { ... } catch { /* synthetic pointer */ }`.
     - Helper `cancelDrag()`: if `drag` is non-null, calls `releaseCapture(drag.pointerId)` and sets `drag = null`.
  3. **Post-reorder focus restoration `$effect`**:
     ```ts
     $effect(() => {
       const order = selected;
       if (!pendingFocus) return;
       if (order.indexOf(pendingFocus.provider) !== pendingFocus.expectedIndex)
         return;
       const target = pendingFocus;
       pendingFocus = null;
       focusProviderControl(target.provider, target.control);
     });
     ```
     (In Svelte 5, `$effect` runs after DOM updates, so `.focus()` executes immediately after `insertBefore` finishes!)
  4. **Pointer-drag start `$effect`** on `listEl` (active when `!choosingGroup && listEl`):
     Attach `pointerdown` to `listEl`:
     - Ignore `event.button !== 0`.
     - Ignore if `(event.target as Element | null)?.closest('[role="switch"], .link')` (let `<Switch>` and `Model group` behave natively).
     - Find `const row = (event.target as Element | null)?.closest<HTMLElement>('.row.provider');`
     - Resolve `const provider = row?.dataset.provider as Provider | undefined;` and `const index = provider ? selected.indexOf(provider) : -1;`. If `index < 0`, return.
     - Clear `pendingFocus = null`.
     - If `selected.length < 2`: focus `provider`'s `.handle` and return.
     - Otherwise `const pointerId = typeof event.pointerId === 'number' ? event.pointerId : 0;` and `drag = beginProviderDrag(index, pointerId, event.clientY, selectedBands());`.
     - Cleanup removes `pointerdown` listener and calls `cancelDrag()`.
  5. **Active pointer-drag window lifecycle `$effect`** (active while `drag !== null`, mirroring `OverlayStage.svelte:473-489`):
     - `const matchesPointer = (event: PointerEvent) => (typeof event.pointerId === 'number' ? event.pointerId : 0) === drag?.pointerId;`
     - `pointermove`: if `!drag || !matchesPointer(event)` return; if `pointerButtonsReleased(event.buttons)` `{ cancelDrag(); return; }`; `const wasDragging = drag.dragging; const next = updateProviderDrag(drag, event.clientY); drag = next;` if `!wasDragging && next.dragging` wrap `listEl?.setPointerCapture?.(next.pointerId)` in `try/catch`.
     - `pointerup`: if `!drag || !matchesPointer(event)` return; `const finished = drag; drag = null; releaseCapture(finished.pointerId);`
       - If `finished.dragging`: if `finished.to !== finished.from`, set `const movedProvider = selected[finished.from];` and `if (movedProvider) pendingFocus = { provider: movedProvider, expectedIndex: finished.to, control: 'handle' };` then `move(finished.from, finished.to);`.
       - Else (tap `< DRAG_THRESHOLD_PX`): `const tapped = selected[finished.from]; if (tapped) focusProviderControl(tapped, 'handle');`.
     - `pointercancel` and `blur`: `cancelDrag()`.
  6. **Capture-phase keyboard reorder `$effect`** (active when `!choosingGroup`):
     - Resolve `focusedProviderRow(target)`: checks `target instanceof Element ? target.closest('.row.provider') : null` first, falling back to `document.activeElement`, verifies `listEl?.contains(row)`, verifies `provider` is in `selected` (`index >= 0`), and determines `control: 'switch' | 'handle'`.
     - `keydown` (`{ capture: true }`):
       - If `drag && event.key === 'Escape'`: `event.preventDefault(); cancelDrag(); return;`.
       - Check `const active = focusedProviderRow(event.target); if (!active) return;`.
       - `const delta = providerKeyDelta(event);`
       - If `delta !== 0`: `event.preventDefault(); event.stopPropagation(); usedAlt = true;` compute `const targetIndex = active.index + delta;`; if `targetIndex >= 0 && targetIndex < selected.length`, set `pendingFocus = { provider: active.provider, expectedIndex: targetIndex, control: active.control }; move(active.index, targetIndex);`. Return.
       - If `isBrowserNavAltArrow(event)`: `event.preventDefault(); event.stopPropagation(); usedAlt = true;`.
     - `keyup` (`{ capture: true }`):
       - If `event.key === 'Alt'`: if `usedAlt || focusedProviderRow(document.activeElement)` call `event.preventDefault();`; reset `usedAlt = false;`.
     - Clear `pendingFocus = null` in cleanup.
  7. **Template updates (`SettingsView.svelte:200-248`)**:
     - Line 200: change `<p class="foot">Compact shows the tightest limit and opens on hover.</p>` to `<p class="foot">Compact shows the main limit and opens on hover.</p>`.
     - Line 205: `<div class="group" class:dragging={Boolean(drag?.dragging)} bind:this={listEl}>` (do NOT wrap `{#each}` in an extra div, preserving `.row + .row` border styling above `Model group`!).
     - Lines 208-229: Remove `draggable={on}`, `ondragstart`, `ondragover`, `ondrop`, and `onkeydown` from `<div class="row provider">` and `<button class="handle">`. Add:
       - `data-provider={provider}`
       - `class:reorderable={on && selected.length > 1}`
       - `class:dragging={Boolean(drag?.dragging && drag.from === index)}`
       - `class:drop-before={Boolean(drag?.dragging && drag.to < drag.from && drag.to === index)}`
       - `class:drop-after={Boolean(drag?.dragging && drag.to > drag.from && drag.to === index)}`
     - Keep `<button type="button" class="handle" aria-label="Reorder {PROVIDER_NAME[provider]} ({reorderKey} + arrow keys)" disabled={!on}>⋮⋮</button>`.
  8. **CSS updates (`SettingsView.svelte:427-495`)**:
     - `.row.provider.reorderable { cursor: grab; user-select: none; -webkit-user-select: none; }`
     - `.row.provider:focus-within { background: rgb(120 120 128 / 7%); }`
     - `.group.dragging, .group.dragging .row.provider, .group.dragging .handle { cursor: grabbing; }`
     - `.row.provider.dragging { opacity: 0.55; background: rgb(120 120 128 / 12%); }`
     - `.row.provider.drop-before { box-shadow: inset 0 2px 0 var(--cb-accent); }`
     - `.row.provider.drop-after { box-shadow: inset 0 -2px 0 var(--cb-accent); }`
     - Add `touch-action: none;` to `.handle` (NOT to `.row.provider`, preserving vertical touch scrolling inside a clamped panel!).
- **MIRROR**: `SERVICE_PATTERN` (`OverlayStage.svelte:471-489`), `SettingsView.svelte` existing Tailwind-free CSS tokens (`--cb-accent`, `rgb(120 120 128 / ...)`).
- **IMPORTS**: `pointerButtonsReleased` from `../interaction/petPointer`; helpers/types from `../interaction/providerReorder`.
- **GOTCHA**:
  - Do NOT put `onpointerdown` or `onkeydown` directly on `<div class="row provider" role="listitem">` — `svelte-check` flags `a11y_no_noninteractive_element_interactions`. Attaching them inside `$effect` on `listEl` / `window` avoids all a11y warnings while keeping ARIA clean.
  - Do NOT clear `pendingFocus` synchronously when `move()` runs; `App.svelte` updates `appSettings` asynchronously after `await gateway.updateSettings(...)`.
  - When checking `focusedProviderRow`, check `event.target` BEFORE `document.activeElement` so unit tests calling `fireEvent.keyDown(handle, { key: 'ArrowUp', altKey: true })` without calling `.focus()` first continue to pass.
- **VALIDATE**: `pnpm check && pnpm vitest run src/App.test.ts`

---

### Task 3: Pin Compact capsule, Minimal (glow/badge/tray), and Bite mood to `primaryLimit(rows)`
- **ACTION**: Update `src/lib/state/usageModel.ts` (plus one-line comment syncs in `CompactIsland.svelte` and `OverlayStage.svelte`).
- **IMPLEMENT**:
  1. In `src/lib/state/usageModel.ts`:
     - Add `primaryLimit(rows)` right beside `tightest(rows)` (around line 219):
       ```ts
       /**
        * The top-most visible selected provider's worst window, or `null` when it
        * has no numbers yet. Never falls back to a lower-ranked provider.
        */
       export function primaryLimit(rows: readonly UsageRow[]): Tightest | null {
         const first = rows[0];
         if (!first?.worst) return null;
         return { provider: first.provider, name: first.name, meter: first.worst };
       }
       ```
     - Update `biteMood(rows)` (`L221-228`) to call `primaryLimit(rows)` instead of `tightest(rows)`.
     - Add `primaryNoDataTitle(first)` right beside `noDataTitle(rows)` (`L277-284`):
       ```ts
       /** "Claude · Sign in needed" when the main provider has no numbers and is not loading. */
       const primaryNoDataTitle = (first: UsageRow | undefined): string | null => {
         if (!first || first.status === 'loading') return null;
         const word = SHORT_STATE[first.status];
         return word ? `${first.name} · ${word}` : null;
       };
       ```
     - Update `capsuleCopy(rows, displayAs, state, reset, nowMs)` (`L286-362`):
       - `const first = rows[0];`
       - `const top = primaryLimit(rows);`
       - `const dimmed = first?.status === 'stale' || first?.status === 'offline';`
       - `const aria = top ? \`Main limit: ${top.name} ${windowName(top.meter.window)}, ${top.meter.shownPercent} percent ${word}\` : 'Checking your limits';`
       - Inside `if (!top)`: call `primaryNoDataTitle(first)` instead of `noDataTitle(rows)`.
     - Update `ambientCopy(rows, asleep, state)` (`L497-515`):
       - `const first = rows[0];`
       - `const top = primaryLimit(rows);`
       - `const dimmed = first?.status === 'stale' || first?.status === 'offline';`
     - Update `trayStatus(rows, displayAs, busy)` (`L518-535`):
       - `const top = primaryLimit(rows);`
     - Leave `cardCopy(rows)` (`L387-415`), `popoverTitle(...)` (`L616-634`), and `OverlayStage.svelte:208` (`const top = $derived(tightest(rows));`) on `tightest(rows)` per Decision P1!
  2. Sync comments:
     - `src/lib/components/CompactIsland.svelte:13`: `names the tightest limit` → `names the main limit`
     - `src/lib/components/OverlayStage.svelte:389`: `// Minimal mirrors the tightest limit into the tray (decision D2).` → `// Minimal mirrors the main limit into the tray (decision D2).`
- **MIRROR**: `DATA_ACCESS_PATTERN` (`src/lib/state/usageModel.ts:211-228`).
- **IMPORTS**: No new imports needed.
- **GOTCHA**:
  - Do NOT change `cardCopy` to `primaryNoDataTitle` — `cardCopy` keeps `noDataTitle(rows)` so when all rows have no numbers and any row is still loading, `cardCopy` keeps its existing behavior.
  - Check `ambientCopy` `dimmed`: must inspect only `rows[0]` (`first?.status === 'stale' || first?.status === 'offline'`), NOT `rows.some(...)`, so a stale 2nd provider never dims the top-most provider's glow.
- **VALIDATE**: `pnpm vitest run src/lib/state/usageModel.test.ts`

---

### Task 4: Update and expand unit & component tests (`usageModel.test.ts`, `App.test.ts`)
- **ACTION**: Update existing `Tightest limit` aria assertions and add thorough regression tests for primary-provider pinning, strict non-fallback, pointer-drag reordering, and keyboard reordering.
- **IMPLEMENT**:
  1. **`src/lib/state/usageModel.test.ts`**:
     - Import `primaryLimit` alongside `tightest`.
     - Line 232: update `aria` expectation to `'Main limit: Claude weekly, 19 percent left'`.
     - Add tests under `describe('rows')` / `describe('Compact copy')` / `describe('Minimal copy')`:
       - When `selection = ['codex', 'claude']` (`codex` 41/58, `claude` 64/81):
         - `primaryLimit(rows)` returns `{ provider: 'codex', meter: { window: 'weekly', usedPercent: 58, shownPercent: 42 } }` while `tightest(rows)` still returns `claude` 81%.
         - `biteMood(rows)` returns `'idle'` (NOT `'warn'`).
         - `capsuleCopy(rows, 'remaining', 'normal', null, NOW)` returns `{ value: '42%', title: 'Codex · weekly', valueLevel: 'ok', aria: 'Main limit: Codex weekly, 42 percent left', ... }`.
         - `ambientCopy(rows, false, 'normal')` returns `{ glow: 'ok', badge: null, dimmed: false }` (even when `claude` is 81% and stale!).
         - `trayStatus(rows, 'remaining', false)` returns `{ title: '42%', tooltip: 'Codex weekly · 42% left', busy: false }`.
         - `cardCopy(rows).title` is STILL `'Claude weekly is getting low'` and `popoverCopy(rows, 'remaining', NOW).title` is STILL `'Claude weekly is low'`.
       - Strict non-fallback when `rows[0]` has no data (`['codex', 'claude']`, `codex` is `auth_required` or `loading` or `error`, `claude` is active 64/81):
         - When `codex` is `auth_required` (even if `claude` is active OR loading): `primaryLimit` is `null`, `biteMood` is `'sleep'`, `capsuleCopy` is `{ value: null, spinner: false, title: 'Codex · Sign in needed', sub: 'Open for details', aria: 'Codex · Sign in needed' }`, `ambientCopy` is `{ glow: 'none', badge: null, dimmed: false }`, `trayStatus` is `{ title: '', tooltip: 'CacheBite', busy: false }`.
         - When `codex` is `loading` and `claude` is active 64/81: `capsuleCopy` shows `{ value: null, spinner: true, title: 'Checking…' }`, `biteMood` is `'sleep'`.
         - When `codex` is active fresh and `claude` is stale/offline: `capsuleCopy.dimmed` is `false` and `ambientCopy.dimmed` is `false`.
  2. **`src/App.test.ts`**:
     - Update `pointerEvent` helper (`L88-103`) to accept optional `pointerId = 1` and define `pointerId` on the event.
     - Line 225: `const capsule = () => screen.findByRole('group', { name: /Main limit/ });`
     - Line 247: `'Main limit: Claude weekly, 19 percent left'`
     - Add overlay tests:
       - `pins Compact capsule, Minimal glow/tray, and Bite mood to the top-most provider while keeping card header and auto-open on tightest`:
         - `selectedProviders: ['codex', 'claude']` (Codex 41/58, Claude 64/81):
           - Compact capsule reads `'Main limit: Codex weekly, 42 percent left'`, shows `'42%'` & `'Codex · weekly'`, `.stage[data-clip="idle"]`, while hovering opens the card titled `'Claude weekly is getting low'`.
           - In Minimal with `['codex', 'claude']`: renders `role="group"` with `aria-label="Bite, idle"` (no badge) and calls `updateTray({ title: '42%', tooltip: 'Codex weekly · 42% left', busy: false })`.
           - Emitting `settings-updated` swapping to `['claude', 'codex']` immediately switches Compact/Minimal/tray/mood to Claude `19%` / `warn`.
           - With `selectedProviders: ['codex', 'claude']` where Codex stays at 30% and Claude crosses from 30% to 82%, the Compact card still auto-opens for 6 seconds (`'Claude weekly is getting low'`) while the collapsed capsule stays on Codex.
       - `shows the top-most provider state when it has no numbers even if a lower provider is active` (`['codex', 'claude']`, Codex `not_signed_in`, Claude active → capsule shows `'Codex · Sign in needed'`, Bite `'sleep'`).
     - Add Settings tests:
       - `reorders providers by pointer drag on handle or row body and ignores Switch clicks`:
         - Render Settings with `['claude', 'codex', 'antigravity']` (mocking all 3 installed and mocking `getBoundingClientRect()` on the three `[data-provider]` rows as `[0..44]`, `[44..88]`, `[88..132]`).
         - Drag `[data-provider="antigravity"] .handle` from `y = 110` to `y = 10` → calls `updateSettings({ selectedProviders: ['antigravity', 'claude', 'codex'] })`.
         - Drag `[data-provider="claude"] .text` (row body) from `y = 66` to `y = 120` → moves `claude` to bottom.
         - Starting a drag and pressing `Escape` (or firing `pointercancel` / `buttons: 0`) cancels without calling `updateSettings`.
         - Clicking a row (`< 4px` move) focuses that row's `.handle` without calling `updateSettings`.
       - `reorders with Alt + arrows from the Switch or clicked row and keeps focus across consecutive moves`:
         - Enable Codex via `<Switch>`, keep focus on Codex's `<Switch>`, press `Alt + ArrowUp` → moves Codex to index 0 and keeps `document.activeElement` on Codex's `<Switch>`.
         - With 3 selected providers (`['claude', 'codex', 'antigravity']`), click Antigravity's row text (focuses `.handle`), press `Alt + ArrowUp` twice (waiting for each `updateSettings` commit) → moves Antigravity from index 2 → 1 → 0 with `document.activeElement` staying on Antigravity's `.handle` throughout!
         - Verify `Alt + ArrowLeft` on a focused provider row calls `preventDefault()` and does not reorder; verify `Alt` `keyup` calls `preventDefault()`.
- **MIRROR**: `src/lib/state/usageModel.test.ts` and `src/App.test.ts`.
- **IMPORTS**: `primaryLimit` in `usageModel.test.ts`.
- **GOTCHA**: Keep coverage ≥ 80% across all four metrics (`branches`, `functions`, `lines`, `statements`) in `vite.config.ts`. Verify `SettingsView.svelte` branches (drag cancel, `pointerButtonsReleased`, single-provider tap, `Alt + ArrowDown`, `Alt + ArrowLeft`, `Alt` keyup) are covered!
- **VALIDATE**: `pnpm test:coverage`

---

### Task 5: Extend renderer E2E fixture & browser E2E suite (`fixtureGateway.ts`, `renderer.spec.ts`)
- **ACTION**: Add optional `?order=` query support to `src/lib/api/fixtureGateway.ts` and update/expand `tests/e2e/renderer.spec.ts`.
- **IMPLEMENT**:
  1. **`src/lib/api/fixtureGateway.ts`**:
     Add a small pure parser right below `selectionSize()` (`L52-55`):
     ```ts
     const selectedOrder = (): ProviderSelection => {
       const raw = query().get('order');
       if (raw) {
         const parsed = raw
           .split(',')
           .filter((entry): entry is Provider =>
             ORDER.includes(entry as Provider),
           )
           .filter((entry, index, list) => list.indexOf(entry) === index);
         if (parsed.length > 0) return parsed as unknown as ProviderSelection;
       }
       return ORDER.slice(0, selectionSize()) as unknown as ProviderSelection;
     };
     ```
     Use `selectedProviders: selectedOrder()` in `fixtureSettings()` (`L178`).
  2. **`tests/e2e/renderer.spec.ts`**:
     - Update the 4 selectors (`L31, L64, L100, L140`) from `[role="group"][aria-label^="Tightest limit"]` to `[role="group"][aria-label^="Main limit"]`.
     - Add overlay E2E tests:
       - `pins Compact capsule and Minimal surface to the top-most provider while card header still reports tightest`:
         - Open `style=compact&order=codex,claude`: assert `[role="group"][aria-label^="Main limit"]` has text containing `'42%'` and `'Codex · weekly'`, `.stage` has `data-clip="idle"`, and hovering `.stage` opens the card whose heading contains `'Claude weekly is getting low'` with rows `['Codex', 'Claude']`.
         - Open `style=minimal&order=codex,claude`: assert `.ambient` has `aria-label="Bite, idle"` (no `'19%'` badge despite Claude being 81% used).
     - Add Settings E2E tests (in `describe('CacheBite v2 popover')`):
       - `reorders providers in Settings by pointer drag and by Alt + arrow keys`:
         - Open `panel('providers=3')`, click `Settings`, wait for `.settings`.
         - Verify initial order via `texts('.row.provider .text')` is `['Claude', 'Codex', 'Antigravity']`.
         - Perform real mouse pointer drag via `browser.action('pointer', { parameters: { pointerType: 'mouse' } })` from `[data-provider="codex"] .handle` center to top of `[data-provider="claude"]` (with `duration: 120` on move), assert `texts('.row.provider .text')` becomes `['Codex', 'Claude', 'Antigravity']`.
         - Click `[data-provider="antigravity"] .text` (row body), send `Alt + ArrowUp` (`'\uE00A'` + `'\uE013'`) twice in a row via `browser.action('key')`, and assert `texts('.row.provider .text')` becomes `['Antigravity', 'Codex', 'Claude']` (proving row click focuses handle AND focus survives DOM reorder in real Chromium!).
- **MIRROR**: Existing `tests/e2e/renderer.spec.ts` `texts()` helper and `browser.execute` patterns.
- **IMPORTS**: None needed (use W3C WebDriver key codes `'\uE00A'`, `'\uE013'`, `'\uE015'` — do NOT import `webdriverio`, which is not a direct dependency in `package.json`).
- **GOTCHA**: Ensure `panel('providers=3')` viewport height fits the Providers section (or `scrollIntoView()` before getting bounding rects for `browser.action('pointer')`) so pointer coordinates are inside the viewport.
- **VALIDATE**: `pnpm test:e2e:renderer`

---

### Task 6: Sync authoritative product & architecture docs (`docs/ui-contract.md`, `docs/architecture.md`)
- **ACTION**: Update `docs/ui-contract.md` and `docs/architecture.md` so documentation matches the new primary-provider pinning contract.
- **IMPLEMENT**:
  1. **`docs/ui-contract.md`**:
     - §0 (table lines 14-15): note that the top-most selected provider (first in Settings order) is the main limit driving Compact capsule, Minimal glow/badge/tray, Bite's mood, and notifications/bubbles; `tightest` across all selected providers drives Compact card header, Popover header, and D1 auto-open; when the top-most provider has no numbers, those pinned surfaces show its state without falling back.
     - §1.1 (`L41`): update Bite mood description to top-most selected provider's worst window (`sleep` when no numbers).
     - §3 (`L136`): update table row `Compact 캡슐·Minimal 배지·트레이` from global tightest to top-most selected provider's worst window (weekly wins ties).
     - §4.1 (`L147`), §4.3 (`L161`), §4.5 (`L178-179`): update Compact capsule, Minimal glow/badge/tray, and Bite clip severity references accordingly.
     - §10 (`L289, L293`): note `primaryLimit` + strict non-fallback unit tests and Settings reorder / primary-pinning renderer E2E checks.
  2. **`docs/architecture.md`**:
     - `### v2 selection and presentation` (`L161`): split into **Main limit (`primaryLimit`)** (top-most visible selected provider's worst window → Compact capsule, Minimal glow/badge, tray, Bite mood; never falls back to lower rows when missing data) and **Tightest limit (`tightest`)** (most-used window across all rows with numbers → Compact expanded card header, Popover header, D1 auto-open).
- **MIRROR**: Existing Korean prose style in `docs/ui-contract.md` and concise English style in `docs/architecture.md`.
- **IMPORTS**: N/A.
- **GOTCHA**: Keep `docs/ui-contract.md` and `docs/architecture.md` Prettier-clean (`pnpm lint` runs `prettier --check .` over Markdown too!).
- **VALIDATE**: `pnpm lint`

---

## Testing Strategy

### Unit Tests
| Test | Input | Expected Output | Edge Case? |
|---|---|---|---|
| `reorderTargetIndex` moves down across midpoints (3 rows) | `from=0`, `bands=[0..44, 44..88, 88..132]`, `pointerY=65 / 67 / 111` | `0 / 1 / 2` | No |
| `reorderTargetIndex` moves up across midpoints (3 rows) | `from=2`, `bands=[0..44, 44..88, 88..132]`, `pointerY=67 / 65 / 21` | `2 / 1 / 0` | No |
| `reorderTargetIndex` clamps drags outside list bounds | `from=0, pointerY=500`; `from=2, pointerY=-100` | `2`; `0` | Yes |
| `reorderTargetIndex` handles invalid/empty/single bands & `NaN` | `bands=[]`, `len=1`, `from=-1`, `from=5`, `pointerY=NaN` | Returns `from` unchanged | Yes |
| `beginProviderDrag` rejects `< 2` selected providers or bad index/Y | `bands.length=1`, `from=2`, `originY=NaN` | `null` | Yes |
| `updateProviderDrag` respects 4px `DRAG_THRESHOLD_PX` | `originY=50`, `currentY=53.9` then `54` | `dragging: false, to: from` then `dragging: true` | Yes |
| `providerKeyDelta` maps `Alt + ArrowUp/Down` via `key` or `code` | `{ key: 'ArrowUp', altKey: true }`, `{ key: 'Unidentified', code: 'ArrowDown', altKey: true }` | `-1`, `+1` | No |
| `providerKeyDelta` ignores missing `altKey`, `AltGr` (`ctrlKey+altKey`), `metaKey`, other keys | `{ key: 'ArrowUp', altKey: true, ctrlKey: true }`, `{ key: 'ArrowUp', altKey: false }` | `0` | Yes |
| `isBrowserNavAltArrow` detects pure `Alt + Left/Right` only | `Alt+ArrowLeft`, `Alt+ArrowRight`, `Ctrl+Alt+ArrowLeft`, `Alt+ArrowUp` | `true`, `true`, `false`, `false` | Yes |
| `primaryLimit` picks `rows[0].worst` ignoring tighter lower rows | `['codex'(58%), 'claude'(81%)]` | `codex` 58% (`tightest` still returns `claude` 81%) | No |
| `primaryLimit` returns `null` (no fallback) when `rows[0]` has no data | `['codex'(auth), 'claude'(81%)]`, `[]` | `null` | Yes |
| `capsuleCopy` / `ambientCopy` / `trayStatus` / `biteMood` follow `primaryLimit` | `['codex'(58%), 'claude'(81%)]` | Capsule `42% Codex · weekly` (`Main limit: ...`), Minimal `ok` / no badge, tray `42%`, mood `idle` | No |
| `capsuleCopy` / `ambientCopy` dimming ignores stale/offline 2nd provider | `['codex'(active), 'claude'(stale)]` | `dimmed: false` on both | Yes |
| `capsuleCopy` shows `rows[0]` no-data state even while `rows[1]` is active or loading | `['codex'(auth), 'claude'(81%)]` & `['codex'(auth), 'claude'(loading)]` | `'Codex · Sign in needed'`, `spinner: false` | Yes |
| `cardCopy` & `popoverCopy` headers stay on `tightest` | `['codex'(58%), 'claude'(81%)]` | `'Claude weekly is getting low'` / `'Claude weekly is low'` | No |
| `App.test.ts` pointer drag & `Alt + ↑ / ↓` from Switch/row with consecutive focus preservation | 2 and 3 providers in Settings | Correct `selectedProviders` saved in order; focus preserved; `Escape`/cancel makes no write | Yes |

### Edge Cases Checklist
- [x] Empty input (`rows = []`, `bands = []`)
- [x] Maximum size input (3 providers, dragging index 0 ↔ 2 and consecutive `Alt + ↑` twice)
- [x] Invalid types / values (`NaN` / `Infinity` pointer Y or band rect, out-of-range index, mismatched `pointerId`)
- [x] Concurrent / async access (rapid settings writes serialized via `App.svelte`'s `settingsQueue`; `pendingFocus` waits for matching `selected` order)
- [x] Network failure / offline (`rows[0]` offline with retained snapshot → dimmed; `rows[0]` offline expired → `Codex · Offline`, no fallback; `rows[1]` offline does not dim `rows[0]`)
- [x] Permission / disabled states (single selected provider cannot drag; unselected / uninstalled provider rows cannot drag or reorder via keyboard; `<Switch>` clicks never start drag)

---

## Validation Commands

### Static Analysis
```powershell
pnpm check
pnpm lint
```
EXPECT: Zero Svelte/TypeScript errors, zero ESLint errors, Prettier clean.

### Unit Tests
```powershell
pnpm vitest run src/lib/interaction/providerReorder.test.ts src/lib/state/usageModel.test.ts src/App.test.ts
```
EXPECT: All targeted unit & component tests pass.

### Full Test Suite
```powershell
pnpm test:ci
pnpm test:e2e:renderer
```
EXPECT: All Vitest tests pass with ≥80% coverage across branches/functions/lines/statements, Vite production build succeeds, and all headless Chrome renderer E2E specs pass.

### Build (optional native sanity check)
```powershell
cargo test --manifest-path src-tauri/Cargo.toml --all-features
```
EXPECT: All Rust tests pass with no regressions (no Rust source changes, verifies workspace intact).

### Manual Validation (Windows Desktop — `pnpm tauri dev`)
- [ ] Enable 2+ providers in Settings (`Claude` + `Codex`, and `Antigravity` if installed).
- [ ] Drag a provider by its `⋮⋮` handle and by its row label/body vertically: confirm smooth 2px blue insertion line, dimmed dragged row, and persisted reorder on drop (and confirm dragging below the last enabled row clamps cleanly without moving unselected rows).
- [ ] Click a `<Switch>` to enable a provider, then immediately press `Alt + ↑` / `Alt + ↓`: confirm the provider moves, focus stays on that provider, and pressing `Alt + ↑` / `Alt + ↓` repeatedly moves across all 3 positions without losing focus or triggering a Windows menu beep/focus trap.
- [ ] Click a provider row's text body and press `Alt + ↑` / `Alt + ↓`: confirm row highlights, reorders cleanly, and pressing `Alt + ←` / `Alt + →` does NOT navigate away from Settings.
- [ ] Place a lower-usage provider at the top of Settings (e.g., Codex at 30% above Claude at 85%):
  - Compact capsule shows Codex's percentage & name, Bite is calm (`idle`), and hovering still opens the card titled `Claude ... is getting low`.
  - Switch to Minimal: Bite is calm (`idle`) in green glow with no badge, and hovering the Windows tray icon shows Codex's tooltip (not Claude's).
  - Drag Claude back to the top: Compact capsule, Minimal glow/badge, Windows tray tooltip, and Bite's mood all immediately switch to Claude.

---

## Acceptance Criteria
- [ ] All 6 tasks completed
- [ ] `pnpm test:ci` passes with ≥80% coverage on all metrics
- [ ] `pnpm test:e2e:renderer` passes (including new pointer-drag, `Alt + ↑ / ↓`, and primary-pinning specs)
- [ ] Zero type errors (`pnpm check`) and zero lint/format errors (`pnpm lint`)
- [ ] Manual Windows WebView2 checklist passes for pointer drag, `Alt + ↑ / ↓`, Compact, and Minimal
- [ ] `docs/ui-contract.md` and `docs/architecture.md` match implementation

## Completion Checklist
- [ ] Code follows discovered patterns (`petPointer.ts`, `usageModel.ts`, `OverlayStage.svelte`)
- [ ] Error handling matches codebase style (pure defensive guards, no renderer logging)
- [ ] Tests follow test patterns (colocated `*.test.ts`, fixture-driven `renderer.spec.ts`)
- [ ] No hardcoded credentials, paths, or platform-specific CSS hacks (`securityConfig.test.ts` passes)
- [ ] Documentation updated (`docs/ui-contract.md`, `docs/architecture.md`)
- [ ] No unnecessary scope additions (no Rust/IPC/schema churn)
- [ ] Self-contained — implementable without further codebase search

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Synthetic pointer events in WebDriver / jsdom throwing on `setPointerCapture` | Medium | Medium | Wrap `setPointerCapture`/`releasePointerCapture` in `try/catch`; rely on `window` pointer listeners as primary tracking mechanism. |
| `svelte-check` / `eslint-plugin-svelte` a11y warnings on non-interactive `<div role="listitem">` | Medium | Low | Attach `pointerdown` to `listEl` and `keydown`/`keyup` to `window` inside `$effect` rather than placing event attributes on `<div role="listitem">`. |
| Changing `aria-label` from `Tightest limit:` to `Main limit:` breaks tests outside scanned files | Low | Low | Exhaustively grepped entire repo (`src/`, `src-tauri/`, `tests/`, `docs/`); all 6 test/E2E occurrences (`App.test.ts:225,247`, `usageModel.test.ts:232`, `renderer.spec.ts:31,64,100,140`) are explicitly listed in Tasks 4–5. |
| Async `settingsQueue` write delaying DOM reorder causes focus restoration to fire too early | Medium | Medium | `pendingFocus` stores `{ provider, expectedIndex, control }` and only restores focus once `$effect` observes `selected.indexOf(provider) === expectedIndex`. |
| Windows WebView2 `Alt` keyup still activates system menu if focus is outside provider list | Low | Low | Suppress `event.preventDefault()` on `Alt` `keyup` whenever `usedAlt` is true or focus is inside the provider list; never touch `Alt+F4` or `Alt+Tab`. |

## Notes
- `src-tauri/src/tray.rs` (`L1, L126`) and `src-tauri/src/window/mod.rs` (`L100`) have brief doc comments mentioning "tightest limit" for the tray mirror, but zero behavioral coupling — `update_tray` strictly validates and renders whatever `{ title, tooltip, busy }` `trayStatus()` passes. Leaving Rust untouched keeps this PR renderer-scoped and zero-risk for native CI jobs; those Rust doc comments can optionally be synced in a follow-up if desired.
- Because `buildRows()` (`src/lib/state/usageModel.ts:207-208`) filters out `not_installed` providers (unless none are installed), `rows[0]` is always the top-most *installed/visible* provider from `selectedProviders` (and uninstalled providers cannot be enabled in Settings anyway).
