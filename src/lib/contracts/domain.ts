export type Provider = 'claude' | 'codex' | 'antigravity';

/**
 * Human-readable provider names, for accessible labels and panel copy.
 *
 * A map rather than the `p === 'claude' ? 'Claude' : 'Codex'` ternary this
 * replaced: the ternary compiles fine when a third provider is added and simply
 * starts labelling it 'Codex', whereas the map fails to typecheck until every
 * member has a name.
 */
export const PROVIDER_NAME: Readonly<Record<Provider, string>> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
};

/**
 * One to three providers in display order, without duplicates (native
 * `store/settings.rs` validates it). Typed non-empty so the first selection —
 * the one that drives the big ring — always exists.
 */
export type ProviderSelection = readonly [Provider, ...Provider[]];

/**
 * Makes `provider` the first selection without changing how many rings show:
 * an already-selected provider swaps to the front, an unselected one takes the
 * first slot's place.
 */
export const withPrimary = (
  selection: ProviderSelection,
  provider: Provider,
): ProviderSelection =>
  selection.includes(provider)
    ? [provider, ...selection.filter((selected) => selected !== provider)]
    : [provider, ...selection.slice(1)];

/** Whether gauges read as the share used or the share left. */
export type DisplayAs = 'used' | 'remaining';

export type FailureClass =
  | 'network'
  | 'provider'
  | 'parse'
  | 'internal'
  | 'cli_incompatible';
export type Source = 'oauth_api' | 'cli_rpc';
export type UnavailableReason = 'not_installed' | 'not_signed_in' | 'no_quota';

export interface UsageWindow {
  readonly usedPercent: number;
  readonly windowMinutes: number;
  readonly resetsAt: string | null;
}

export interface ProviderUiSnapshot {
  readonly provider: Provider;
  readonly planType: string | null;
  readonly session: UsageWindow | null;
  readonly weekly: UsageWindow | null;
  readonly capturedAt: string;
  readonly source: Source;
  readonly isCached: boolean;
  readonly revision: number;
  readonly groups: readonly string[] | null;
  readonly failureClass: FailureClass | null;
  readonly unavailableReason: UnavailableReason | null;
}
