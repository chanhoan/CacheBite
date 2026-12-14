<script lang="ts">
  import Segmented from './Segmented.svelte';
  import Switch from './Switch.svelte';
  import type { AppSettings } from '../api/gateway';
  import {
    PROVIDER_DOT,
    PROVIDER_NAME,
    moveProvider,
    type Appearance,
    type DesktopStyle,
    type DisplayAs,
    type Provider,
    type ProviderSelection,
  } from '../contracts/domain';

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
  } = $props();

  const ORDER: readonly Provider[] = ['claude', 'codex', 'antigravity'];
  const STYLES: readonly { value: DesktopStyle; name: string }[] = [
    { value: 'minimal', name: 'Minimal' },
    { value: 'compact', name: 'Compact' },
    { value: 'full', name: 'Full' },
  ];

  let choosingGroup = $state(false);
  let dragFrom = $state<number | null>(null);

  const selected = $derived(settings.selectedProviders);
  /** Selected providers in their order, then the rest. */
  const rows = $derived([
    ...selected,
    ...ORDER.filter((provider) => !selected.includes(provider)),
  ]);
  const antigravityOn = $derived(selected.includes('antigravity'));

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

  const keyMove = (event: KeyboardEvent, index: number) => {
    if (!event.altKey) return;
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      move(index, index - 1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      move(index, index + 1);
    }
  };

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
      <button type="button" class="back" onclick={() => (choosingGroup = false)}
        >‹ Back</button
      >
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
                aria-hidden="true">✓</span
              >{/if}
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
      <p class="foot">Compact shows the tightest limit and opens on hover.</p>
    </section>

    <section>
      <p class="cap">Providers</p>
      <div class="group">
        {#each rows as provider, index (provider)}
          {@const on = selected.includes(provider)}
          <div
            class="row provider"
            role="listitem"
            draggable={on}
            ondragstart={() => (dragFrom = index)}
            ondragover={(event) => {
              if (on && dragFrom !== null) event.preventDefault();
            }}
            ondrop={() => {
              if (dragFrom !== null && on) move(dragFrom, index);
              dragFrom = null;
            }}
          >
            <button
              type="button"
              class="handle"
              aria-label="Reorder {PROVIDER_NAME[
                provider
              ]} ({reorderKey} + arrow keys)"
              disabled={!on}
              onkeydown={(event) => keyMove(event, index)}>⋮⋮</button
            >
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
            <span class="text indent nowrap">Model group</span>
            <span class="value nowrap"
              >{settings.antigravityGroup ?? groups[0] ?? '—'} ›</span
            >
          </button>
        {/if}
      </div>
      <p class="foot">
        Up to three. Drag to reorder (or {reorderKey} + ↑ ↓). The first one is the
        main limit.
      </p>
    </section>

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
        <div class="row">
          <span class="text nowrap">Version {version}</span>
          {#if updateInstallable}
            <button type="button" class="value update" onclick={onInstallUpdate}
              >{updateLine}</button
            >
          {:else}
            <span class="value">{updateLine}</span>
          {/if}
        </div>
      </div>
    </section>
    <button type="button" class="quit" onclick={onQuit}>Quit CacheBite</button>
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
  .foot {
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
  .indent {
    padding-left: 40px;
  }
  .nowrap {
    white-space: nowrap;
  }
  .two-line {
    display: flex;
    flex-direction: column;
    padding: 7px 0;
    line-height: 1.25;
  }
  .hint {
    font-size: 11px;
    color: var(--cb-secondary);
  }
  .handle {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--cb-handle);
    font: inherit;
    font-size: 16px;
    letter-spacing: -2px;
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
    border: 0;
    background: transparent;
    color: var(--cb-secondary);
    font: inherit;
    font-size: 13px;
  }
  .value.update {
    color: var(--cb-accent);
    cursor: pointer;
  }
  .check {
    margin-left: auto;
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
