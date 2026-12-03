import { describe, expect, it } from 'vitest';

import type { AppSettings } from '../api/gateway';
import type { ProviderUiSnapshot } from '../contracts/domain';
import { applyProviderUpdate, createProviderState } from './engine';
import {
  hideShowHotkeyLabel,
  toProviderPresentation,
  toSettingsStoreState,
} from './presentation';

const settings: AppSettings = {
  schemaVersion: 7,
  selectedProviders: ['claude', 'codex'],
  selectedPetId: 'tabby',
  bubblesEnabled: true,
  startAtLogin: false,
  notificationsEnabled: true,
  secondaryNotificationsEnabled: false,
  antigravityGroup: 'Gemini 3 Pro',
  displayAs: 'remaining',
  logicalPosition: { x: 12, y: 34 },
};

const snapshot: ProviderUiSnapshot = {
  provider: 'codex',
  planType: 'Pro',
  session: { usedPercent: 71, windowMinutes: 300, resetsAt: null },
  weekly: { usedPercent: 39, windowMinutes: 10_080, resetsAt: null },
  capturedAt: '2026-07-17T12:00:00Z',
  source: 'cli_rpc',
  isCached: false,
  revision: 1,
  groups: null,
  failureClass: null,
  unavailableReason: null,
};

describe('renderer presentation projections', () => {
  it('selects only the settings-store fields from persisted settings', () => {
    expect(toSettingsStoreState(settings)).toEqual({
      selectedProviders: ['claude', 'codex'],
      selectedPetId: 'tabby',
      bubblesEnabled: true,
      startAtLogin: false,
      notificationsEnabled: true,
      secondaryNotificationsEnabled: false,
      // `schemaVersion` and `logicalPosition` deliberately stay behind.
      antigravityGroup: 'Gemini 3 Pro',
      displayAs: 'remaining',
    });
  });

  it('spells the fixed hide/show shortcut the way each platform does', () => {
    expect(hideShowHotkeyLabel('macos')).toBe('Cmd+Shift+H');
    expect(hideShowHotkeyLabel('windows')).toBe('Ctrl+Shift+H');
    expect(hideShowHotkeyLabel('linux')).toBe('Ctrl+Shift+H');
  });

  it('derives panel and overlay shared fields from one provider state', () => {
    const state = applyProviderUpdate(
      createProviderState('codex'),
      snapshot,
      Date.parse(snapshot.capturedAt),
    ).state;

    expect(
      toProviderPresentation(state, Date.parse(snapshot.capturedAt)),
    ).toMatchObject({
      provider: 'codex',
      system: 'active',
      stale: false,
      planType: 'Pro',
      session: { usedPercent: 71, severity: 'warn', resetsAt: null },
      weekly: { usedPercent: 39, severity: 'ok', resetsAt: null },
      capturedAt: snapshot.capturedAt,
      source: 'cli_rpc',
      isCached: false,
      failureClass: null,
    });
  });

  it('carries the retained failure class so the panel can explain a rejected CLI', () => {
    // Arrange: the collector reports that the Codex CLI refused this build's
    // fixed invocation — a failure that never recovers on retry.
    // Act
    const rejected = applyProviderUpdate(
      createProviderState('codex'),
      { kind: 'fetch_failed', failureClass: 'cli_incompatible', revision: 1 },
      Date.parse(snapshot.capturedAt),
    ).state;

    // Assert
    expect(
      toProviderPresentation(rejected, Date.parse(snapshot.capturedAt)),
    ).toMatchObject({ system: 'error', failureClass: 'cli_incompatible' });
  });
});
