use serde::{Deserialize, Serialize};
use tokio::sync::watch;

use super::{ProviderState, RefreshHandle, RefreshReason};
use crate::{domain::Provider, store::Settings};

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct ProviderStates {
    pub claude: ProviderState,
    pub codex: ProviderState,
    pub antigravity: ProviderState,
}

#[derive(Clone)]
pub struct RefreshService {
    claude: RefreshHandle,
    codex: RefreshHandle,
    antigravity: RefreshHandle,
}

pub(crate) fn antigravity_schedule(previous: &Settings, next: &Settings) -> (bool, bool) {
    let selected =
        |settings: &Settings| settings.selected_providers.contains(&Provider::Antigravity);
    let auto = selected(next);
    let refresh_now =
        auto && selected(previous) && previous.antigravity_group != next.antigravity_group;
    (auto, refresh_now)
}

impl RefreshService {
    pub fn new(claude: RefreshHandle, codex: RefreshHandle, antigravity: RefreshHandle) -> Self {
        debug_assert_eq!(claude.provider(), Provider::Claude);
        debug_assert_eq!(codex.provider(), Provider::Codex);
        debug_assert_eq!(antigravity.provider(), Provider::Antigravity);
        Self {
            claude,
            codex,
            antigravity,
        }
    }

    pub fn get_provider_states(&self) -> ProviderStates {
        ProviderStates {
            claude: self.claude.current(),
            codex: self.codex.current(),
            antigravity: self.antigravity.current(),
        }
    }

    pub async fn refresh_provider(&self, provider: Provider) -> Result<(), &'static str> {
        match provider {
            Provider::Claude => &self.claude,
            Provider::Codex => &self.codex,
            Provider::Antigravity => &self.antigravity,
        }
        .trigger(RefreshReason::Manual)
        .await
    }

    pub(crate) fn apply_antigravity_schedule(&self, previous: &Settings, next: &Settings) {
        let (auto, refresh_now) = antigravity_schedule(previous, next);
        self.antigravity.set_auto_refresh(auto, refresh_now);
    }

    pub async fn focus_or_resume(&self, reason: RefreshReason) -> Result<(), &'static str> {
        let (claude, codex, antigravity) = tokio::join!(
            self.claude.trigger(reason),
            self.codex.trigger(reason),
            self.antigravity.trigger(reason)
        );
        claude.and(codex).and(antigravity)
    }

    pub fn subscribe(&self, provider: Provider) -> watch::Receiver<ProviderState> {
        match provider {
            Provider::Claude => &self.claude,
            Provider::Codex => &self.codex,
            Provider::Antigravity => &self.antigravity,
        }
        .subscribe()
    }
}
