<script lang="ts">
  import { onDestroy, tick, untrack, type Snippet } from 'svelte';
  import BiteSprite from './BiteSprite.svelte';
  import CompactIsland from './CompactIsland.svelte';
  import FullShelf from './FullShelf.svelte';
  import MinimalAmbient from './MinimalAmbient.svelte';
  import type {
    LogicalRect,
    OverlayPlacement,
    TrayStatus,
  } from '../api/gateway';
  import type { PetManifest } from '../assets/manifest';
  import type { DesktopStyle, DisplayAs, TrayExtra } from '../contracts/domain';
  import {
    beginPointer,
    classifyClick,
    DOUBLE_CLICK_MS,
    pointerButtonsReleased,
    updatePointer,
    type PetPointerState,
  } from '../interaction/petPointer';
  import {
    AUTO_OPEN_MS,
    BITE_SIZE,
    IDLE_SLEEP_MS,
    ONE_SHOT_CLIPS,
    WALK_SPEED_PX_PER_MS,
    autoOpenCrossed,
    homeZone,
    nextPickDelay,
    pickNextClip,
    walkTarget,
    type Clip,
    type WalkClip,
  } from '../motion/biteMotion';
  import { trayExtraText, type HostItem } from '../state/hostModel';
  import {
    ambientCopy,
    biteMood,
    capsuleCopy,
    cardCopy,
    providerDots,
    shelfCopy,
    tightest,
    trayStatus,
    type ResetMoment,
    type SurfaceState,
    type UsageRow,
  } from '../state/usageModel';

  /**
   * The overlay window: Bite and whichever Desktop style surrounds it.
   *
   * Owns Bite's behaviour (States & motion): the clip rules, walking inside the
   * home zone, click / double-click / drag, the Compact card's hover and alert
   * opening, and keeping the native window sized to the content so it grows
   * toward the screen centre (Placement). Every rule it applies is a pure
   * function in `biteMotion` / `usageModel`; this component only times them.
   */
  let {
    rows,
    displayAs,
    desktopStyle,
    wander,
    host,
    manifest,
    assetBaseUrl,
    refreshing,
    reset,
    nowMs,
    bubble,
    onOpenPanel,
    onTogglePanel,
    onShowMenu,
    onStartDrag,
    onDraggingChange,
    fit,
    onPlacementChange,
    onTray,
    trayExtra = 'none',
    greet = 0,
  }: {
    rows: readonly UsageRow[];
    displayAs: DisplayAs;
    desktopStyle: DesktopStyle;
    wander: boolean;
    host: readonly HostItem[];
    manifest: PetManifest | null;
    assetBaseUrl: string;
    refreshing: boolean;
    /** The latest reset; `key` changes on every new one. */
    reset: { readonly moment: ResetMoment; readonly key: number } | null;
    nowMs: number;
    bubble?: Snippet;
    onOpenPanel: () => void;
    onTogglePanel: () => void;
    onShowMenu: () => void;
    onStartDrag: () => void;
    onDraggingChange: (dragging: boolean) => void;
    fit: (
      size: { width: number; height: number },
      bite: LogicalRect,
      relayout?: boolean,
    ) => Promise<OverlayPlacement>;
    onPlacementChange?: (placement: OverlayPlacement) => void;
    onTray: (status: TrayStatus) => void;
    /** Minimal's small second tray number (Settings → Tray extra). */
    trayExtra?: TrayExtra;
    /** Bumped when the tray opens the popover: Bite greets it. */
    greet?: number;
  } = $props();

  /** "After a reset the capsule turns green for 4 seconds." */
  const RESET_MOMENT_MS = 4_000;
  // Allow the pointer to cross the gap between Bite and the card; together
  // with `CARD_CLOSE_MS` this keeps the 350 ms total hover collapse timing.
  const HOVER_COLLAPSE_DELAY_MS = 130;
  const CARD_CLOSE_MS = 220;
  const CARD_REVEAL_FALLBACK_MS = 60;
  const IDLE_CHECK_MS = 30_000;
  const SHELF_WIDTH = [220, 240, 360] as const;

  const motionQuery =
    typeof globalThis.matchMedia === 'function'
      ? globalThis.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  let reducedMotion = $state(motionQuery?.matches ?? false);
  motionQuery?.addEventListener?.('change', (event) => {
    reducedMotion = event.matches;
  });

  let root = $state<HTMLElement | null>(null);
  let biteEl = $state<HTMLElement | null>(null);
  let placement = $state<OverlayPlacement>({
    horizontal: 'right',
    vertical: 'up',
  });

  // Starts asleep: before the first usage arrives the mood is `sleep`
  // ("First launch · Bite: sleep").
  let clip = $state<Clip>('sleep');
  /** Bumped to replay the same clip (a refresh that outlasts one nibble). */
  let clipKey = $state(0);
  /** The loop a one-shot clip hands back to. */
  let loopClip: Clip = 'sleep';
  let previousMood: string | null = null;
  let walking = $state<WalkClip | null>(null);
  let walkMs = $state(0);
  let position = $state(0);
  let dragging = $state(false);
  let pointer: PetPointerState | null = null;
  let gestureOpen = $state(false);

  type CardPhase = 'closed' | 'opening' | 'open' | 'closing';
  let hovered = $state(false);
  let pinned = $state(false);
  let autoOpen = $state(false);
  let cardPhase = $state<CardPhase>('closed');
  let resetActive = $state(false);
  let lastInputAt = Date.now();
  let lastClickAt: number | null = null;
  let previousTightest: number | null = null;
  let openGeneration = 0;
  let inFlightFit: { key: string; promise: Promise<void> } | null = null;

  type Timer = ReturnType<typeof setTimeout>;
  /** Plain bookkeeping, not state: every pending timer, cleared on destroy. */
  let timers: Timer[] = [];
  const later = (run: () => void, ms: number): Timer => {
    const timer = setTimeout(() => {
      timers = timers.filter((entry) => entry !== timer);
      run();
    }, ms);
    timers.push(timer);
    return timer;
  };
  const cancel = (timer: Timer | null) => {
    if (timer === null) return;
    clearTimeout(timer);
    timers = timers.filter((entry) => entry !== timer);
  };
  let pickTimer: ReturnType<typeof setTimeout> | null = null;
  let walkTimer: ReturnType<typeof setTimeout> | null = null;
  let singleClickTimer: ReturnType<typeof setTimeout> | null = null;
  let collapseTimer: ReturnType<typeof setTimeout> | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  let revealFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let revealRaf1: number | null = null;
  let revealRaf2: number | null = null;
  let autoOpenTimer: ReturnType<typeof setTimeout> | null = null;

  const mood = $derived(biteMood(rows));
  const severe = $derived(mood === 'warn' || mood === 'critical');
  const widgetWidth = $derived(
    SHELF_WIDTH[Math.min(3, Math.max(1, rows.length)) - 1] ?? 360,
  );
  const zone = $derived(homeZone(desktopStyle, widgetWidth));
  const biteSize = $derived(BITE_SIZE[desktopStyle]);
  /** Compact: Bite stands on the side away from the screen centre. */
  const biteSide = $derived<'left' | 'right'>(
    placement.horizontal === 'right' ? 'left' : 'right',
  );
  /** The resting spot: next to the capsule, the widget's right corner, mid-glow. */
  const homeSpot = $derived(
    desktopStyle === 'compact'
      ? biteSide === 'left'
        ? zone.max
        : zone.min
      : desktopStyle === 'full'
        ? zone.max
        : (zone.min + zone.max) / 2,
  );
  const surface = $derived<SurfaceState>(
    refreshing
      ? 'refreshing'
      : resetActive
        ? 'reset'
        : // Napping copy only once there are limits to call fine; before the
          // first reading the capsule says "Checking…".
          clip === 'sleep' && mood !== 'sleep'
          ? 'resting'
          : 'normal',
  );
  const wantExpanded = $derived(
    desktopStyle === 'compact' && (pinned || hovered || autoOpen),
  );
  const expanded = $derived(
    desktopStyle === 'compact' && cardPhase !== 'closed',
  );
  const top = $derived(tightest(rows));

  function cancelReveal() {
    openGeneration += 1;
    cancel(revealFallbackTimer);
    revealFallbackTimer = null;
    if (revealRaf1 !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(revealRaf1);
    }
    if (revealRaf2 !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(revealRaf2);
    }
    revealRaf1 = null;
    revealRaf2 = null;
  }

  function cancelClose() {
    cancel(closeTimer);
    closeTimer = null;
  }

  function scheduleReveal(generation: number) {
    const commit = () => {
      if (generation !== openGeneration || cardPhase !== 'opening') return;
      cancelReveal();
      cardPhase = 'open';
    };
    revealFallbackTimer = later(commit, CARD_REVEAL_FALLBACK_MS);
    if (typeof requestAnimationFrame !== 'function') {
      commit();
      return;
    }
    // Wait two frames after `fit_overlay` resolves so WebView2 / WKWebView
    // commits the resized surface with the card painted at `opacity: 0` before
    // the reveal transition begins.
    revealRaf1 = requestAnimationFrame(() => {
      revealRaf1 = null;
      if (generation !== openGeneration) return;
      revealRaf2 = requestAnimationFrame(() => {
        revealRaf2 = null;
        commit();
      });
    });
  }

  function stopWalk() {
    cancel(walkTimer);
    walkTimer = null;
    walking = null;
  }

  /** Plays a clip now. Walks move Bite; loops become the hand-back target. */
  function play(next: Clip) {
    if (next === 'walk_left' || next === 'walk_right') {
      const target = walkTarget(position, next, zone, Math.random);
      walkMs = Math.abs(target - position) / WALK_SPEED_PX_PER_MS;
      walking = next;
      clip = next;
      position = target;
      walkTimer = later(() => {
        walking = null;
        clip = 'idle';
        loopClip = 'idle';
        reportFit();
      }, walkMs);
      return;
    }
    stopWalk();
    if (next === clip) clipKey += 1;
    clip = next;
    if (!ONE_SHOT_CLIPS.has(next) && next !== 'drag') loopClip = next;
  }

  function schedulePick() {
    cancel(pickTimer);
    pickTimer = later(pick, nextPickDelay(Math.random));
  }

  function pick() {
    if (!dragging && !walking) {
      play(
        pickNextClip(
          {
            mood,
            refreshing,
            justReset: false,
            interacting: null,
            idleMs: Date.now() - lastInputAt,
            // The Compact card has no walking room: Bite stays by it.
            wander: wander && !expanded,
            reducedMotion,
            position,
            zone,
          },
          Math.random,
        ),
      );
    }
    schedulePick();
  }

  function clipEnded(ended: Clip) {
    if (ended !== clip) return;
    if (ended === 'nibble' && refreshing && !severe) {
      clipKey += 1;
      return;
    }
    clip = loopClip;
  }

  // Severity overrides everything but your own gesture. Each effect tracks
  // only its trigger; `play` reads the clip and position, which must not
  // re-run the effect that just changed them.
  $effect(() => {
    const current = mood;
    if (dragging) return;
    untrack(() => {
      const wasAsleep = previousMood === null || previousMood === 'sleep';
      previousMood = current;
      if (current === 'critical') play('critical');
      else if (current === 'warn') play('warn');
      else if (current === 'sleep') play('sleep');
      else if (wasAsleep || loopClip === 'critical' || loopClip === 'warn')
        play('idle');
    });
  });

  $effect(() => {
    if (refreshing && !severe && !dragging) untrack(() => play('nibble'));
  });

  /** The tray greeting's 14 px hop (Main artboard), alongside `happy`. */
  let hopping = $state(false);
  const HOP_MS = 670;
  $effect(() => {
    if (greet === 0) return;
    let timer: ReturnType<typeof later> | undefined;
    untrack(() => {
      if (severe || dragging) return;
      play('happy');
      hopping = true;
      timer = later(() => (hopping = false), HOP_MS);
    });
    return () => {
      if (timer !== undefined) cancel(timer);
    };
  });

  $effect(() => {
    const key = reset?.key;
    if (key === undefined) return;
    untrack(() => {
      resetActive = true;
      if (!severe && !dragging) play('happy');
    });
    const timer = later(() => (resetActive = false), RESET_MOMENT_MS);
    return () => cancel(timer);
  });

  // D1: the Compact card opens for 6 s each time the tightest limit passes
  // 80 % and again at 90 %.
  $effect(() => {
    const used = top?.meter.usedPercent ?? null;
    untrack(() => {
      if (autoOpenCrossed(previousTightest, used)) {
        autoOpen = true;
        cancel(autoOpenTimer);
        autoOpenTimer = later(
          () => (autoOpen = false),
          Math.max(0, AUTO_OPEN_MS - CARD_CLOSE_MS),
        );
      }
      previousTightest = used;
    });
  });

  // Keep Bite inside its zone when the style or provider count changes it.
  $effect(() => {
    const spot = homeSpot;
    untrack(() => {
      stopWalk();
      position = spot;
    });
  });

  $effect(() => {
    untrack(schedulePick);
    const idleCheck = setInterval(() => {
      if (
        Date.now() - lastInputAt >= IDLE_SLEEP_MS &&
        !severe &&
        !dragging &&
        clip !== 'sleep'
      )
        play('sleep');
    }, IDLE_CHECK_MS);
    return () => clearInterval(idleCheck);
  });

  function noteInput() {
    lastInputAt = Date.now();
    // Wakes from the five-minute nap, not from "no data yet".
    if (clip === 'sleep' && mood !== 'sleep' && !dragging) play('idle');
  }

  function reportFit(relayout = false): Promise<void> {
    if (!root || !biteEl || dragging) return Promise.resolve();
    const box = root.getBoundingClientRect();
    const biteBox = biteEl.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return Promise.resolve();
    const size = { width: Math.ceil(box.width), height: Math.ceil(box.height) };
    const biteRect = {
      x: Math.max(0, biteBox.left - box.left),
      y: Math.max(0, biteBox.top - box.top),
      width: Math.max(1, biteBox.width),
      height: Math.max(1, biteBox.height),
    };
    const key = `${size.width}:${size.height}:${Math.round(biteRect.x)}:${Math.round(biteRect.y)}:${relayout ? 1 : 0}`;
    if (inFlightFit?.key === key) return inFlightFit.promise;
    const promise = fit(size, biteRect, relayout)
      .then(async (next) => {
        if (
          next.horizontal === placement.horizontal &&
          next.vertical === placement.vertical
        )
          return;
        placement = next;
        onPlacementChange?.(next);
        if (relayout) return;
        // The flipped layout moves Bite inside a window that may keep its
        // size, so no resize fires: measure again and let the native side
        // keep Bite (and the popover anchor) where it was dropped.
        await tick();
        await reportFit(true);
      })
      .catch(() => undefined)
      .finally(() => {
        if (inFlightFit?.promise === promise) inFlightFit = null;
      });
    inFlightFit = { key, promise };
    return promise;
  }

  $effect(() => {
    const style = desktopStyle;
    const want = wantExpanded;
    untrack(() => {
      if (style !== 'compact') {
        cancelReveal();
        cancelClose();
        cardPhase = 'closed';
        return;
      }
      if (want) {
        cancelClose();
        if (cardPhase === 'closing') {
          cardPhase = 'open';
          return;
        }
        if (cardPhase === 'closed') {
          cancelReveal();
          const generation = openGeneration;
          cardPhase = 'opening';
          // Two microtask flushes let `CompactIsland` measure the card body
          // and lock `.card-stage` to its full height before `reportFit()`.
          void tick()
            .then(() => tick())
            .then(() => {
              if (generation !== openGeneration) return;
              return reportFit();
            })
            .then(() => {
              if (generation !== openGeneration || cardPhase !== 'opening')
                return;
              scheduleReveal(generation);
            });
        }
        return;
      }
      cancelReveal();
      if (cardPhase === 'opening') {
        cardPhase = 'closed';
        return;
      }
      if (cardPhase === 'open') {
        cardPhase = 'closing';
        cancelClose();
        closeTimer = later(() => {
          closeTimer = null;
          if (cardPhase === 'closing') cardPhase = 'closed';
        }, CARD_CLOSE_MS);
      }
    });
  });

  $effect(() => {
    if (!root || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => reportFit());
    observer.observe(root);
    return () => observer.disconnect();
  });

  // Minimal mirrors the main limit into the tray (decision D2).
  let lastTray = '';
  $effect(() => {
    if (desktopStyle !== 'minimal') {
      lastTray = '';
      return;
    }
    const status = trayStatus(
      rows,
      displayAs,
      refreshing,
      trayExtraText(host, trayExtra),
    );
    const signature = JSON.stringify(status);
    if (signature === lastTray) return;
    lastTray = signature;
    onTray(status);
  });

  function setDragging(next: boolean) {
    if (dragging === next) return;
    dragging = next;
    onDraggingChange(next);
    if (next) {
      stopWalk();
      clip = 'drag';
    } else {
      clip = loopClip;
      reportFit();
    }
  }

  function endGesture() {
    pointer = null;
    gestureOpen = false;
    setDragging(false);
  }

  function handleClick() {
    play('click');
    const now = Date.now();
    if (classifyClick(lastClickAt, now) === 'double') {
      lastClickAt = null;
      cancel(singleClickTimer);
      singleClickTimer = null;
      onTogglePanel();
      return;
    }
    lastClickAt = now;
    cancel(singleClickTimer);
    singleClickTimer = later(() => {
      singleClickTimer = null;
      if (desktopStyle === 'compact') pinned = !pinned;
      else onOpenPanel();
    }, DOUBLE_CLICK_MS);
  }

  function pointerDown(event: PointerEvent) {
    noteInput();
    endGesture();
    // Only the primary button opens a gesture; a right-click is the menu, and
    // a latch opened here would outlive the native popup.
    if (event.button !== 0) return;
    pointer = beginPointer({ x: event.clientX, y: event.clientY });
    gestureOpen = true;
  }

  function pointerMove(event: PointerEvent) {
    if (!pointer) return;
    if (pointerButtonsReleased(event.buttons)) {
      endGesture();
      return;
    }
    const wasDragging = pointer.dragging;
    pointer = updatePointer(pointer, { x: event.clientX, y: event.clientY });
    if (!wasDragging && pointer.dragging) {
      setDragging(true);
      onStartDrag();
    }
  }

  function pointerUp() {
    const clicked = pointer !== null && !pointer.dragging;
    endGesture();
    if (clicked) handleClick();
  }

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

  function hoverStart() {
    hovered = true;
    cancel(collapseTimer);
    collapseTimer = null;
  }

  function hoverEnd() {
    cancel(collapseTimer);
    collapseTimer = later(() => (hovered = false), HOVER_COLLAPSE_DELAY_MS);
  }

  onDestroy(() => {
    cancelReveal();
    timers.forEach(clearTimeout);
    timers = [];
  });

  const compactOffset = $derived(
    expanded
      ? 0
      : biteSide === 'left'
        ? zone.max - position
        : position - zone.min,
  );

  // Opening the card cancels a walk and brings Bite back beside it.
  $effect(() => {
    if (!expanded) return;
    untrack(() => {
      if (walking) {
        stopWalk();
        clip = loopClip;
      }
      position = homeSpot;
    });
  });
  const ambient = $derived(ambientCopy(rows, clip === 'sleep', surface));
</script>

{#snippet biteView()}
  <div
    bind:this={biteEl}
    class="bite-hit"
    role="button"
    tabindex="0"
    aria-label="Bite. Click for details, double-click to toggle the panel"
    onpointerdown={pointerDown}
    onpointermove={pointerMove}
    onpointerup={pointerUp}
    onpointercancel={() => endGesture()}
    oncontextmenu={(event) => {
      event.preventDefault();
      onShowMenu();
    }}
    onkeydown={(event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handleClick();
      }
    }}
  >
    <div class="hop-wrap" class:hop={hopping && !reducedMotion}>
      {#key clipKey}
        <BiteSprite
          {clip}
          size={biteSize}
          {manifest}
          {assetBaseUrl}
          {reducedMotion}
          onclipend={clipEnded}
        />
      {/key}
    </div>
  </div>
{/snippet}

<div
  bind:this={root}
  class="stage"
  data-style={desktopStyle}
  data-clip={clip}
  style:--walk-ms="{walking ? walkMs : 0}ms"
  role="presentation"
  onpointermove={noteInput}
  onpointerenter={hoverStart}
  onpointerleave={hoverEnd}
>
  {#if bubble}
    <div class="bubble">{@render bubble()}</div>
  {/if}
  {#if desktopStyle === 'compact'}
    <CompactIsland
      capsule={capsuleCopy(
        rows,
        displayAs,
        surface,
        reset?.moment ?? null,
        nowMs,
      )}
      card={cardCopy(rows)}
      dots={providerDots(rows)}
      {host}
      {expanded}
      {cardPhase}
      state={surface}
      lifted={dragging}
      {biteSide}
      alignEnd={placement.vertical === 'up'}
      walkOffset={compactOffset}
      walking={walking !== null}
      {reducedMotion}
      bite={biteView}
      onCardClick={onOpenPanel}
    />
  {:else if desktopStyle === 'full'}
    <FullShelf
      copy={shelfCopy(rows, displayAs, surface, reset?.moment ?? null)}
      {host}
      state={surface}
      lifted={dragging}
      loading={rows.every((row) => row.status === 'loading')}
      biteLeft={position}
      walking={walking !== null}
      walkingLeft={walking === 'walk_left'}
      {reducedMotion}
      bite={biteView}
    />
  {:else}
    <MinimalAmbient
      copy={ambient}
      lifted={dragging}
      biteLeft={position}
      walking={walking !== null}
      walkingLeft={walking === 'walk_left'}
      {reducedMotion}
      aria="Bite, {clip}{ambient.badge ? `, ${ambient.badge}` : ''}"
      bite={biteView}
    />
  {/if}
</div>

<style>
  .hop-wrap.hop {
    animation: hop 670ms both;
  }
  @keyframes hop {
    0%,
    33% {
      transform: translateY(0);
      animation-timing-function: cubic-bezier(0.34, 1.56, 0.64, 1);
    }
    55%,
    78% {
      transform: translateY(-14px);
      animation-timing-function: cubic-bezier(0.34, 1.56, 0.64, 1);
    }
    100% {
      transform: translateY(0);
    }
  }
  .stage {
    display: inline-flex;
    /* Inline-level boxes sit on the text baseline, leaving descender space
       below. `fit_overlay` sizes the window from this box alone, so that gap
       would overflow the window and show scrollbars in the overlay. */
    vertical-align: top;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }
  .stage[data-style='compact'] {
    pointer-events: none;
  }
  .bite-hit {
    touch-action: none;
    cursor: grab;
    border-radius: 12px;
  }
  .bite-hit:focus-visible {
    outline: 2px solid var(--cb-accent);
    outline-offset: 2px;
  }
  .bubble {
    max-width: 240px;
    pointer-events: auto;
  }
</style>
