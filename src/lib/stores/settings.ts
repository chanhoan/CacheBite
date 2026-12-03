import { writable } from 'svelte/store';
import type { DisplayAs, ProviderSelection } from '../contracts/domain';

export interface SettingsState {
  readonly selectedProviders: ProviderSelection;
  readonly selectedPetId: string;
  readonly bubblesEnabled: boolean;
  readonly startAtLogin: boolean;
  readonly notificationsEnabled: boolean;
  readonly secondaryNotificationsEnabled: boolean;
  readonly antigravityGroup: string | null;
  readonly displayAs: DisplayAs;
}
export const defaultSettings: SettingsState = Object.freeze({
  // Must match the Rust default (`store/settings.rs`).
  selectedProviders: ['claude'] as const,
  // Must match the Rust default (`store/settings.rs`).
  selectedPetId: 'tabby',
  bubblesEnabled: true,
  startAtLogin: false,
  notificationsEnabled: false,
  secondaryNotificationsEnabled: false,
  antigravityGroup: null,
  displayAs: 'used',
});
export function createSettingsStore(initial: SettingsState = defaultSettings) {
  const { subscribe, update, set } = writable(Object.freeze({ ...initial }));
  return {
    subscribe,
    replace(value: SettingsState) {
      set(Object.freeze({ ...value }));
    },
    setBubbles(bubblesEnabled: boolean) {
      update((state) => Object.freeze({ ...state, bubblesEnabled }));
    },
    setStartAtLogin(startAtLogin: boolean) {
      update((state) => Object.freeze({ ...state, startAtLogin }));
    },
    setNotifications(notificationsEnabled: boolean) {
      update((state) => Object.freeze({ ...state, notificationsEnabled }));
    },
    setSecondaryNotifications(secondaryNotificationsEnabled: boolean) {
      update((state) =>
        Object.freeze({ ...state, secondaryNotificationsEnabled }),
      );
    },
  };
}
