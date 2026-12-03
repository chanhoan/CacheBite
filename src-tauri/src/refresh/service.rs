use serde::{Deserialize, Serialize};
use tokio::sync::watch;

use super::{ProviderState, RefreshHandle, RefreshReason};
use crate::domain::Provider;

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
