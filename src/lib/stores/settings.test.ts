import { get } from 'svelte/store';
import { describe, expect, it } from 'vitest';
import { createSettingsStore } from './settings';
import { createInteractionStore } from './interaction';

describe('settings and interaction stores', () => {
  it('updates settings with immutable snapshots', () => {
    const store = createSettingsStore();
    const initial = get(store);
    expect(initial.notificationsEnabled).toBe(false);
    expect(initial.secondaryNotificationsEnabled).toBe(false);
    // Must match the Rust default (`store/settings.rs`): a mismatch would show
    // the wrong overlay for the split second before getSettings() resolves.
    expect(initial.selectedProviders).toEqual(['claude']);
    expect(initial.displayAs).toBe('used');
    store.setBubbles(false);
    store.setStartAtLogin(true);
    store.setNotifications(true);
    store.setSecondaryNotifications(true);
    expect(get(store)).toEqual({
      selectedProviders: ['claude'],
      selectedPetId: 'tabby',
      bubblesEnabled: false,
      startAtLogin: true,
      notificationsEnabled: true,
      secondaryNotificationsEnabled: true,
      // No setter touches these: they ride through `replace`, so the other
      // setters must leave them alone.
      antigravityGroup: null,
      displayAs: 'used',
    });
    expect(get(store)).not.toBe(initial);
    store.replace(initial);
    expect(get(store)).toEqual(initial);
  });
  it('tracks drag, fullscreen, and bubble dismissal independently', () => {
    const store = createInteractionStore();
    store.setDragging(true);
    store.setFullscreen(true);
    store.dismissBubble();
    expect(get(store)).toMatchObject({
      dragging: true,
      fullscreen: true,
      bubblePolicy: { bubble: null },
    });
  });
});
