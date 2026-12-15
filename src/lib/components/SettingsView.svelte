<script lang="ts">
  import Segmented from './Segmented.svelte';
  import Switch from './Switch.svelte';
  import trayIcon from '../../../src-tauri/icons/tray-bite-16.png';
  import type { AppSettings } from '../api/gateway';
  import {
    PROVIDER_DOT,
    PROVIDER_NAME,
    moveProvider,
    type Appearance,
    type DesktopStyle,
    type DisplayAs,
    type MinimalMode,
    type Provider,
    type ProviderSelection,
    type TrayExtra,
  } from '../contracts/domain';
  import { pointerButtonsReleased } from '../interaction/petPointer';
  import {
    beginProviderDrag,
    isBrowserNavAltArrow,
    providerKeyDelta,
    updateProviderDrag,
    type ProviderDragState,
    type RowBand,
  } from '../interaction/providerReorder';

  /**
   * Settings, opened inside the popover from its gear (Settings artboard):
   * grouped lists, one decision per row.
   */
  let {
    settings,
    hints,
    installed,
    groups,
    hotkeyLabel,
    reorderKey,
    autostartAvailable,
    version,
    updateLine,
    updateInstallable,
    onChange,
    onBack,
    onQuit,
    onInstallUpdate,
    trayTitle = '',
    trayExtra = '',
  }: {
    settings: AppSettings;
    /** "Connected · Max", "Not installed", … per provider. */
    hints: Readonly<Record<Provider, string>>;
    installed: Readonly<Record<Provider, boolean>>;
    /** Antigravity model groups, as agy names them. */
    groups: readonly string[];
    hotkeyLabel: string;
    /** `Option` on macOS, `Alt` elsewhere. */
    reorderKey: string;
    autostartAvailable: boolean;
    version: string;
    updateLine: string;
    updateInstallable: boolean;
    /**
     * Only the fields that changed: the save queue applies each patch to the
     * settings committed before it, so a rapid second change cannot restore a
     * field the first one changed.
     */
    onChange: (patch: Partial<AppSettings>) => void;
    onBack: () => void;
    onQuit: () => void;
    onInstallUpdate: () => void;
    /** The tray's current main number and extra, for the Minimal preview. */
    trayTitle?: string;
    trayExtra?: string;
  } = $props();
  const STYLE_FOOT: Readonly<Record<DesktopStyle, string>> = {
    minimal: 'Minimal keeps the number in the menu bar / taskbar.',
    compact: 'Compact shows the main limit and opens on hover.',
    full: 'Full shows every provider on the desktop.',
  };

  const ORDER: readonly Provider[] = ['claude', 'codex', 'antigravity'];
  const STYLES: readonly { value: DesktopStyle; name: string }[] = [
    { value: 'minimal', name: 'Minimal' },
    { value: 'compact', name: 'Compact' },
    { value: 'full', name: 'Full' },
  ];

  /** Settings is split into three short pages so it fits a 1080p screen. */
  type Tab = 'style' | 'providers' | 'general';
  const TABS: readonly { value: Tab; label: string }[] = [
    { value: 'style', label: 'Style' },
    { value: 'providers', label: 'Providers' },
    { value: 'general', label: 'General' },
  ];
  let tab = $state<Tab>('style');
  let choosingGroup = $state(false);
  let listEl = $state<HTMLElement | null>(null);
  let drag = $state<ProviderDragState | null>(null);
  let pendingFocus: {
    provider: Provider;
    expectedIndex: number;
    control: 'handle' | 'switch';
  } | null = null;

  const selected = $derived(settings.selectedProviders);
  /** Selected providers in their order, then the rest. */
  const rows = $derived([
    ...selected,
    ...ORDER.filter((provider) => !selected.includes(provider)),
  ]);
  const antigravityOn = $derived(selected.includes('antigravity'));
  const dragActive = $derived(drag !== null);

  const update = (patch: Partial<AppSettings>) => onChange(patch);

  const toggleProvider = (provider: Provider, on: boolean) => {
    if (on) {
      if (selected.includes(provider)) return;
      update({
        selectedProviders: [
          ...selected,
          provider,
        ] as unknown as ProviderSelection,
      });
      return;
    }
    const remaining = selected.filter((entry) => entry !== provider);
    if (remaining.length === 0) return;
    update({
      selectedProviders: remaining as unknown as ProviderSelection,
      antigravityGroup: settings.antigravityGroup,
    });
  };

  const move = (from: number, to: number) => {
    const next = moveProvider(selected, from, to);
    if (next !== selected) update({ selectedProviders: next });
  };

  const focusProviderControl = (
    provider: Provider,
    control: 'handle' | 'switch' = 'handle',
  ) => {
    const selector =
      control === 'switch'
        ? `[data-provider="${provider}"] [role="switch"]`
        : `[data-provider="${provider}"] .handle`;
    listEl?.querySelector<HTMLElement>(selector)?.focus();
  };

  const selectedBands = (): RowBand[] => {
    if (!listEl) return [];
    return selected.map((provider) => {
      const rect = listEl!
        .querySelector<HTMLElement>(`[data-provider="${provider}"]`)
        ?.getBoundingClientRect();
      return { top: rect?.top ?? 0, bottom: rect?.bottom ?? 0 };
    });
  };

  const releaseCapture = (pointerId: number) => {
    try {
      listEl?.releasePointerCapture?.(pointerId);
    } catch {
      // Synthetic or already-released pointers reject capture release.
    }
  };

  const cancelDrag = () => {
    if (!drag) return;
    releaseCapture(drag.pointerId);
    drag = null;
  };

  // Chromium/WebView2 blurs focused descendants when Svelte moves a keyed row
  // via `insertBefore`. Restore focus once the async settings save commits.
  $effect(() => {
    const order = selected;
    if (!pendingFocus) return;
    if (order.indexOf(pendingFocus.provider) !== pendingFocus.expectedIndex)
      return;
    const target = pendingFocus;
    pendingFocus = null;
    focusProviderControl(target.provider, target.control);
  });

  // Pointer-event drag reordering bypasses Tauri's native Windows OLE drop
  // target (`dragDropEnabled: true`) without opening WebView2 to file drops.
  $effect(() => {
    if (choosingGroup || !listEl) return;
    const container = listEl;
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || target.closest('[role="switch"], .link')) return;
      const row = target.closest<HTMLElement>('.row.provider');
      const provider = row?.dataset.provider as Provider | undefined;
      if (!row || !provider) return;
      const index = selected.indexOf(provider);
      if (index < 0) return;
      pendingFocus = null;
      if (selected.length < 2) {
        focusProviderControl(provider, 'handle');
        return;
      }
      const pointerId =
        typeof event.pointerId === 'number' ? event.pointerId : 0;
      drag = beginProviderDrag(
        index,
        pointerId,
        event.clientY,
        selectedBands(),
      );
    };
    container.addEventListener('pointerdown', onPointerDown);
    return () => {
      container.removeEventListener('pointerdown', onPointerDown);
      cancelDrag();
    };
  });

  $effect(() => {
    if (!dragActive) return;
    const pointerIdOf = (event: PointerEvent) =>
      typeof event.pointerId === 'number' ? event.pointerId : 0;
    const onPointerMove = (event: PointerEvent) => {
      if (!drag || pointerIdOf(event) !== drag.pointerId) return;
      if (pointerButtonsReleased(event.buttons)) {
        cancelDrag();
        return;
      }
      const wasDragging = drag.dragging;
      const next = updateProviderDrag(drag, event.clientY);
      drag = next;
      if (!wasDragging && next.dragging) {
        try {
          listEl?.setPointerCapture?.(next.pointerId);
        } catch {
          // Synthetic pointers reject capture; window listeners still finish the drag.
        }
      }
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!drag || pointerIdOf(event) !== drag.pointerId) return;
      const finished = drag;
      drag = null;
      releaseCapture(finished.pointerId);
      const provider = selected[finished.from];
      if (finished.dragging) {
        if (finished.to !== finished.from) {
          if (provider) {
            pendingFocus = {
              provider,
              expectedIndex: finished.to,
              control: 'handle',
            };
          }
          move(finished.from, finished.to);
        }
        return;
      }
      if (provider) focusProviderControl(provider, 'handle');
    };
    const onCancel = () => cancelDrag();
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
    };
  });

  $effect(() => {
    if (choosingGroup) return;
    let usedAlt = false;
    const focusedProviderRow = (
      target: EventTarget | null,
    ): {
      provider: Provider;
      index: number;
      control: 'handle' | 'switch';
    } | null => {
      if (!listEl) return null;
      const resolveRow = (node: EventTarget | null) =>
        node instanceof Element
          ? node.closest<HTMLElement>('.row.provider')
          : null;
      const row = resolveRow(target) ?? resolveRow(document.activeElement);
      if (!row || !listEl.contains(row)) return null;
      const provider = row.dataset.provider as Provider | undefined;
      if (!provider) return null;
      const index = selected.indexOf(provider);
      if (index < 0) return null;
      const source =
        target instanceof Element
          ? target
          : document.activeElement instanceof Element
            ? document.activeElement
            : null;
      const control = source?.closest('[role="switch"]') ? 'switch' : 'handle';
      return { provider, index, control };
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (drag && event.key === 'Escape') {
        event.preventDefault();
        cancelDrag();
        return;
      }
      const active = focusedProviderRow(event.target);
      if (!active) return;
      const delta = providerKeyDelta(event);
      if (delta !== 0) {
        event.preventDefault();
        event.stopPropagation();
        usedAlt = true;
        const targetIndex = active.index + delta;
        if (targetIndex >= 0 && targetIndex < selected.length) {
          pendingFocus = {
            provider: active.provider,
            expectedIndex: targetIndex,
            control: active.control,
          };
          move(active.index, targetIndex);
        }
        return;
      }
      if (isBrowserNavAltArrow(event)) {
        // Prevent WebView2's Alt+Left / Alt+Right browser back/forward navigation.
        event.preventDefault();
        event.stopPropagation();
        usedAlt = true;
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== 'Alt') return;
      if (usedAlt || focusedProviderRow(document.activeElement)) {
        // Suppress Windows WebView2's Alt menu-mnemonic focus steal (SC_KEYMENU).
        event.preventDefault();
      }
      usedAlt = false;
    };

    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('keyup', onKeyUp, { capture: true });
      pendingFocus = null;
    };
  });

  const chooseGroup = (group: string) => {
    choosingGroup = false;
    if (group === settings.antigravityGroup) return;
    // The native side re-reads Antigravity once when its group changes.
    update({ antigravityGroup: group });
  };
</script>

<div class="settings pop">
  {#if choosingGroup}
    <div class="topbar">
      <button
        type="button"
        class="back"
        onclick={() => (choosingGroup = false)}
      >
        ‹ Back
      </button>
      <strong class="title">Model group</strong>
    </div>
    <section>
      <div class="group">
        {#each groups as group (group)}
          <button
            type="button"
            class="row choice"
            aria-pressed={group === settings.antigravityGroup}
            onclick={() => chooseGroup(group)}
          >
            <span class="text">{group}</span>
            {#if group === settings.antigravityGroup}<span
                class="check"
                aria-hidden="true"
              >
                ✓
              </span>{/if}
          </button>
        {/each}
      </div>
      <p class="foot">
        Names come from agy itself. Changing the group re-reads usage once.
      </p>
    </section>
  {:else}
    <div class="topbar">
      <button type="button" class="back" onclick={onBack}>‹ Back</button>
      <strong class="title">Settings</strong>
    </div>
    <div class="tabs">
      <Segmented
        label="Settings section"
        width={312}
        large
        value={tab}
        options={TABS}
        onchange={(next) => (tab = next)}
      />
    </div>

    <div class="tabpanel" role="tabpanel" aria-labelledby="tab-{tab}">
      {#if tab === 'style'}
        <section>
          <p class="cap">Desktop style</p>
          <div class="styles">
            {#each STYLES as style (style.value)}
              {@const on = settings.desktopStyle === style.value}
              <button
                type="button"
                class="style"
                aria-pressed={on}
                style:border-color={on ? 'var(--cb-accent)' : 'transparent'}
                onclick={() => update({ desktopStyle: style.value })}
              >
                <div class="preview" aria-hidden="true">
                  {#if style.value === 'minimal'}
                    <span
                      class="key"
                      style="left: 34px; top: 22px; width: 16px; height: 16px"
                    ></span>
                  {:else if style.value === 'compact'}
                    <span
                      class="key"
                      style="left: 14px; top: 22px; width: 14px; height: 14px"
                    ></span>
                    <span
                      class="slab"
                      style="left: 32px; top: 23px; width: 40px; height: 12px; border-radius: 6px"
                    ></span>
                  {:else}
                    <span
                      class="slab"
                      style="left: 14px; top: 18px; width: 56px; height: 30px; border-radius: 8px"
                    ></span>
                    <span
                      class="key"
                      style="left: 54px; top: 8px; width: 12px; height: 12px; border-radius: 4px"
                    ></span>
                  {/if}
                </div>
                <span class="style-name">{style.name}</span>
              </button>
            {/each}
          </div>
          <p class="foot">{STYLE_FOOT[settings.desktopStyle]}</p>
        </section>

        {#if settings.desktopStyle === 'minimal'}
          <section>
            <p class="cap">Minimal</p>
            <div class="group">
              <div class="row">
                <span class="text">Bite</span>
                <Segmented
                  label="Bite"
                  width={190}
                  value={settings.minimalMode}
                  options={[
                    { value: 'desktop', label: 'On desktop' },
                    { value: 'tray_only', label: 'Tray only' },
                  ] satisfies { value: MinimalMode; label: string }[]}
                  onchange={(minimalMode) => update({ minimalMode })}
                />
              </div>
              <div class="row">
                <span class="text nowrap">Tray extra</span>
                <Segmented
                  label="Tray extra"
                  width={196}
                  value={settings.trayExtra}
                  options={[
                    { value: 'none', label: 'None' },
                    { value: 'cpu', label: 'CPU' },
                    { value: 'ram', label: 'RAM' },
                    { value: 'disk', label: 'Disk' },
                  ] satisfies { value: TrayExtra; label: string }[]}
                  onchange={(trayExtra) => update({ trayExtra })}
                />
              </div>
            </div>
            <div class="tray-preview">
              <span class="secondary preview-label">Tray</span>
              <span class="tray-chip num">
                <img
                  src={trayIcon}
                  alt=""
                  width="14"
                  height="14"
                />{trayTitle || '—'}{#if trayExtra}<span class="tray-extra">
                    {trayExtra}
                  </span>{/if}
              </span>
            </div>
            <p class="foot">
              {settings.minimalMode === 'tray_only'
                ? 'Click the tray to open Bite and your usage.'
                : 'Bite stays on the desktop; the tray shows the number.'}
            </p>
          </section>
        {/if}

        <section>
          <p class="cap">Display</p>
          <div class="group">
            <div class="row">
              <span class="text">Show usage as</span>
              <Segmented
                label="Show usage as"
                width={150}
                value={settings.displayAs}
                options={[
                  { value: 'remaining', label: 'Remaining' },
                  { value: 'used', label: 'Used' },
                ] satisfies { value: DisplayAs; label: string }[]}
                onchange={(displayAs) => update({ displayAs })}
              />
            </div>
            <div class="row">
              <span class="text">Appearance</span>
              <Segmented
                label="Appearance"
                width={170}
                value={settings.appearance}
                options={[
                  { value: 'auto', label: 'Auto' },
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ] satisfies { value: Appearance; label: string }[]}
                onchange={(appearance) => update({ appearance })}
              />
            </div>
          </div>
        </section>
      {:else if tab === 'providers'}
        <section>
          <p class="cap">Providers</p>
          <div
            class="group"
            class:dragging={Boolean(drag?.dragging)}
            bind:this={listEl}
          >
            {#each rows as provider, index (provider)}
              {@const on = selected.includes(provider)}
              <div
                class="row provider"
                role="listitem"
                data-provider={provider}
                class:reorderable={on && selected.length > 1}
                class:dragging={Boolean(drag?.dragging && drag.from === index)}
                class:drop-before={Boolean(
                  drag?.dragging && drag.to < drag.from && drag.to === index,
                )}
                class:drop-after={Boolean(
                  drag?.dragging && drag.to > drag.from && drag.to === index,
                )}
              >
                <button
                  type="button"
                  class="handle"
                  title="Drag or {reorderKey} + ↑ ↓ to reorder"
                  aria-label="Reorder {PROVIDER_NAME[
                    provider
                  ]} ({reorderKey} + arrow keys)"
                  disabled={!on}
                >
                  ⋮⋮
                </button>
                <span
                  class="dot"
                  style:width="8px"
                  style:height="8px"
                  style:background={PROVIDER_DOT[provider]}
                ></span>
                <div class="two-line">
                  <span class="text">{PROVIDER_NAME[provider]}</span>
                  <span class="hint">{hints[provider]}</span>
                </div>
                <Switch
                  checked={on}
                  label="Show {PROVIDER_NAME[provider]}"
                  disabled={(on && selected.length === 1) ||
                    (!on && !installed[provider])}
                  onchange={(next) => toggleProvider(provider, next)}
                />
              </div>
            {/each}
            {#if antigravityOn}
              <button
                type="button"
                class="row link"
                onclick={() => (choosingGroup = true)}
              >
                <span class="two-line indent group-choice">
                  <span class="text">Model group</span>
                  <span class="hint group-value">
                    {settings.antigravityGroup ?? groups[0] ?? '—'}
                  </span>
                </span>
                <span class="chevron" aria-hidden="true">›</span>
              </button>
            {/if}
          </div>
          <div class="foot reorder-foot">
            <p class="shortcut">
              Drag, or <kbd>Click</kbd> then <kbd>{reorderKey}</kbd> +
              <kbd>↑</kbd><kbd>↓</kbd> to reorder
            </p>
            <p>The top one is the main limit.</p>
          </div>
        </section>

        <section>
          <p class="cap">Alerts</p>
          <div class="group">
            <div class="row">
              <span class="text">Notifications</span>
              <Switch
                checked={settings.notificationsEnabled}
                label="Notifications"
                onchange={(notificationsEnabled) =>
                  update({ notificationsEnabled })}
              />
            </div>
            <div class="row">
              <span class="text">Include other providers</span>
              <Switch
                checked={settings.secondaryNotificationsEnabled}
                label="Include other providers"
                onchange={(secondaryNotificationsEnabled) =>
                  update({ secondaryNotificationsEnabled })}
              />
            </div>
          </div>
        </section>
      {:else}
        <section>
          <p class="cap">Bite</p>
          <div class="group">
            <div class="row">
              <span class="text">Let Bite wander</span>
              <Switch
                checked={settings.biteWander}
                label="Let Bite wander"
                onchange={(biteWander) => update({ biteWander })}
              />
            </div>
            <div class="row">
              <span class="text">Speech bubbles</span>
              <Switch
                checked={settings.bubblesEnabled}
                label="Speech bubbles"
                onchange={(bubblesEnabled) => update({ bubblesEnabled })}
              />
            </div>
          </div>
        </section>

        <section>
          <p class="cap">General</p>
          <div class="group">
            <div class="row">
              <span class="text">Open at login</span>
              <Switch
                checked={settings.startAtLogin}
                label="Open at login"
                disabled={!autostartAvailable}
                onchange={(startAtLogin) => update({ startAtLogin })}
              />
            </div>
            <div class="row">
              <span class="text">Show / hide</span>
              <span class="kbd nowrap">{hotkeyLabel}</span>
            </div>
            <div class="row" class:version-update={updateInstallable}>
              <span class="text nowrap">Version {version}</span>
              {#if updateInstallable}
                <button
                  type="button"
                  class="value update nowrap"
                  onclick={onInstallUpdate}
                >
                  {updateLine}
                </button>
              {:else}
                <span class="value nowrap">{updateLine}</span>
              {/if}
            </div>
          </div>
        </section>
        <button type="button" class="quit" onclick={onQuit}>
          Quit CacheBite
        </button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .settings {
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: 340px;
    max-width: 100%;
    padding: 14px;
    border-radius: 24px;
    background: var(--cb-pop-bg);
    font-family: var(--cb-font);
    color: var(--cb-label);
  }
  .topbar {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .back {
    padding: 4px 2px;
    border: 0;
    background: transparent;
    color: var(--cb-accent);
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }
  .title {
    margin: 0 auto 0 52px;
    font-size: 15px;
  }
  section {
    display: block;
  }
  .cap {
    margin: 0 0 6px 14px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--cb-secondary);
    text-transform: uppercase;
  }
  /* Two one-line notes under Providers: the keyboard shortcut, then the
     drag hint, with enough air that they read as two lines, not a wrap. */
  .reorder-foot {
    display: flex;
    flex-direction: column;
    gap: 5px;
    margin-top: 8px;
  }
  .reorder-foot p {
    margin: 0;
  }
  kbd {
    display: inline-block;
    min-width: 14px;
    margin: 0 1px;
    padding: 0 4px;
    border-radius: 4px;
    background: rgb(120 120 128 / 16%);
    font: inherit;
    font-size: 10px;
    line-height: 16px;
    text-align: center;
  }
  .foot {
    text-wrap: balance;
    margin: 6px 14px 0;
    font-size: 11px;
    line-height: 1.4;
    color: var(--cb-secondary);
  }
  .group {
    overflow: hidden;
    border-radius: 14px;
    background: var(--cb-group-bg);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 0 14px;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
  }
  .row + .row {
    border-top: 0.5px solid var(--cb-group-hair);
  }
  .row.choice,
  .row.link {
    cursor: pointer;
  }
  .row.choice {
    padding: 8px 14px;
  }
  .row.choice .text {
    min-width: 0;
  }
  .row.version-update {
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 2px;
    padding: 8px 14px;
  }
  .row.provider.reorderable {
    cursor: grab;
    user-select: none;
    -webkit-user-select: none;
  }
  .row.provider:focus-within {
    background: rgb(120 120 128 / 7%);
  }
  .group.dragging,
  .group.dragging .row.provider,
  .group.dragging .handle {
    cursor: grabbing;
  }
  .row.provider.dragging {
    opacity: 0.55;
    background: rgb(120 120 128 / 12%);
  }
  .row.provider.drop-before {
    box-shadow: inset 0 2px 0 var(--cb-accent);
  }
  .row.provider.drop-after {
    box-shadow: inset 0 -2px 0 var(--cb-accent);
  }
  .provider:focus-visible,
  .row:focus-visible,
  .style:focus-visible,
  .quit:focus-visible {
    outline: 2px solid var(--cb-accent);
    outline-offset: -2px;
  }
  .text {
    font-size: 14px;
  }
  .text.nowrap {
    flex-shrink: 0;
  }
  .indent {
    padding-left: 36px;
  }
  .nowrap {
    white-space: nowrap;
  }
  .two-line {
    display: flex;
    flex-direction: column;
    padding-block: 7px;
    line-height: 1.25;
  }
  .group-choice {
    flex: 1;
    min-width: 0;
    gap: 1px;
  }
  .hint {
    font-size: 11px;
    color: var(--cb-secondary);
  }
  .group-value {
    font-size: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chevron {
    margin-left: auto;
    flex-shrink: 0;
    color: var(--cb-secondary);
    font-size: 15px;
    line-height: 1;
  }
  .handle {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--cb-handle);
    font: inherit;
    font-size: 16px;
    letter-spacing: -2px;
    touch-action: none;
    cursor: grab;
  }
  .handle:disabled {
    cursor: default;
  }
  .handle:focus-visible {
    outline: 2px solid var(--cb-accent);
    outline-offset: 2px;
  }
  .value {
    margin-left: auto;
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--cb-secondary);
    font: inherit;
    font-size: 13px;
    text-align: right;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .value.update {
    margin-left: 0;
    max-width: 100%;
    color: var(--cb-accent);
    text-align: left;
    cursor: pointer;
  }
  .value.update:hover {
    text-decoration: underline;
  }
  .value.update:focus-visible {
    outline: 2px solid var(--cb-accent);
    outline-offset: 2px;
    border-radius: 4px;
  }
  .check {
    margin-left: auto;
    flex-shrink: 0;
    color: var(--cb-accent);
    font-size: 15px;
  }
  .kbd {
    margin-left: auto;
    padding: 3px 8px;
    border-radius: 6px;
    background: rgb(120 120 128 / 16%);
    font-size: 12px;
  }
  .tabpanel {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .tabs {
    margin-top: -4px;
  }
  .tray-preview {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 8px 14px 0;
  }
  .preview-label {
    font-size: 11px;
  }
  .tray-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: 6px;
    background: rgb(120 120 128 / 16%);
    font-size: 13px;
    font-weight: 500;
  }
  .tray-chip img {
    filter: brightness(0);
    opacity: 0.85;
  }
  :global([data-theme='dark']) .tray-chip img {
    filter: brightness(0) invert(1);
  }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme='light'])) .tray-chip img {
      filter: brightness(0) invert(1);
    }
  }
  .tray-extra {
    margin-left: 2px;
    font-size: 11px;
    opacity: 0.65;
  }
  .styles {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .style {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 8px 6px;
    border: 2px solid transparent;
    border-radius: 14px;
    background: var(--cb-group-bg);
    font: inherit;
    cursor: pointer;
  }
  .preview {
    position: relative;
    width: 84px;
    max-width: 100%;
    height: 56px;
    overflow: hidden;
    border-radius: 8px;
    background: linear-gradient(135deg, #dbe6f5, #f1e1d6);
  }
  .key {
    position: absolute;
    border-radius: 5px;
    background: #f2e3d3;
    box-shadow: 0 2px 0 #5b4466;
  }
  .slab {
    position: absolute;
    background: rgb(255 255 255 / 85%);
  }
  .style-name {
    font-size: 12px;
    font-weight: 600;
    color: var(--cb-label);
  }
  .quit {
    height: 40px;
    border: 0;
    border-radius: 12px;
    background: var(--cb-group-bg);
    color: #d70015;
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }
</style>
