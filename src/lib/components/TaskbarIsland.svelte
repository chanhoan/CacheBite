<script lang="ts">
  import icon from '../../../src-tauri/icons/tray-bite-16.png';
  import type { AppGateway, TrayStatus } from '../api/gateway';

  /**
   * The Windows taskbar island (`island.rs`): Minimal's tray mirror drawn
   * inside the taskbar the way macOS shows it in the menu bar — Bite's icon,
   * the main number, and the chosen Tray extra smaller beside it. Its hover
   * text is the tray tooltip; a click toggles the popover.
   */
  let { gateway }: { gateway: AppGateway } = $props();

  let status = $state<TrayStatus>({
    title: '',
    extra: '',
    tooltip: 'CacheBite',
    busy: false,
  });

  /** The popover is open: stay pressed, like a menu-bar extra. */
  let open = $state(false);

  $effect(() => {
    const stops: (() => void)[] = [];
    let cancelled = false;
    const keep = (unlisten: () => void) => {
      if (cancelled) unlisten();
      else stops.push(unlisten);
    };
    void gateway
      .listenTrayStatus((next) => (status = next))
      .then(keep)
      .catch(() => undefined);
    void gateway
      .listenPanelVisibility((next) => (open = next))
      .then(keep)
      .catch(() => undefined);
    void gateway
      .getTrayStatus()
      .then((first) => (status = first))
      .catch(() => undefined);
    return () => {
      cancelled = true;
      stops.forEach((stop) => stop());
    };
  });
</script>

<button
  type="button"
  class="island"
  class:open
  title={status.tooltip}
  aria-label={status.tooltip}
  onclick={() => void gateway.clickIsland().catch(() => undefined)}
>
  <img src={icon} alt="" width="16" height="16" class:busy={status.busy} />
  {#if status.title}<span class="num">{status.title}</span>{/if}
  {#if status.extra}<span class="num extra">{status.extra}</span>{/if}
</button>

<style>
  :global(html),
  :global(body) {
    margin: 0;
    background: transparent;
    overflow: hidden;
    user-select: none;
  }
  .island {
    /* The tray artboards' Windows item: 32 px tall, 10 px padding, 6 px gap,
       sized to its text and hugging the right edge of a transparent window. */
    all: unset;
    box-sizing: border-box;
    position: absolute;
    top: 0;
    right: 0;
    height: 32px;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    border-radius: 6px;
    font:
      500 13px/1 Inter,
      system-ui,
      sans-serif;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
    color: rgb(255 255 255 / 92%);
    white-space: nowrap;
    cursor: default;
    transition: background-color 120ms ease;
  }
  .island:hover {
    background: rgb(255 255 255 / 10%);
  }
  .island:active,
  .island.open {
    background: rgb(255 255 255 / 18%);
  }
  .island:focus-visible {
    outline: 2px solid #0a84ff;
    outline-offset: -2px;
  }
  img {
    filter: brightness(0) invert(1);
    opacity: 0.92;
  }
  img.busy {
    animation: spin 1s linear infinite;
  }
  .extra {
    margin-left: 2px;
    font-size: 11px;
    opacity: 0.65;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    img.busy {
      animation: none;
    }
  }
  @media (prefers-color-scheme: light) {
    .island {
      color: rgb(0 0 0 / 85%);
    }
    .island:hover {
      background: rgb(0 0 0 / 6%);
    }
    .island:active,
    .island.open {
      background: rgb(0 0 0 / 12%);
    }
    img {
      filter: brightness(0);
      opacity: 0.85;
    }
  }
</style>
