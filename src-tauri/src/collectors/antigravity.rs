use super::{
    codex::{classify_spawn_error, validate_executable},
    Collector, CollectorError, MAX_RESPONSE_BYTES,
};
use crate::domain::{
    is_valid_group_name, CollectionOutcome, Provider, ProviderUsageSnapshot, Source, UsageWindow,
    MAX_PROVIDER_GROUPS,
};
use serde::Deserialize;
use std::{
    future::Future,
    path::{Path, PathBuf},
    pin::Pin,
    process::Stdio,
    time::Duration,
};
use time::{format_description::well_known::Rfc3339, OffsetDateTime};
use tokio::{io::AsyncReadExt, process::Command};

const USAGE_ARGV: [&str; 2] = ["usage", "--json"];
const USAGE_TIMEOUT: Duration = Duration::from_secs(18);
const SESSION_MINUTES: u32 = 300;
const WEEKLY_MINUTES: u32 = 10_080;

pub type GroupSource = Box<dyn Fn() -> Option<String> + Send + Sync>;

pub struct AntigravityCollector {
    executable: PathBuf,
    group: GroupSource,
}

impl AntigravityCollector {
    pub fn new(executable: PathBuf, group: GroupSource) -> Result<Self, CollectorError> {
        validate_executable(&executable)?;
        Ok(Self { executable, group })
    }
}

impl Collector for AntigravityCollector {
    fn provider(&self) -> Provider {
        Provider::Antigravity
    }

    fn collect(&self) -> Pin<Box<dyn Future<Output = CollectionOutcome> + Send + '_>> {
        Box::pin(async move {
            let result =
                run_usage(&self.executable, USAGE_TIMEOUT)
                    .await
                    .and_then(|(body, exited_ok)| {
                        parse_usage(
                            &body,
                            exited_ok,
                            (self.group)().as_deref(),
                            OffsetDateTime::now_utc(),
                        )
                    });
            match result {
                Ok(snapshot) => CollectionOutcome::Success { snapshot },
                Err(error) => error.into_outcome(),
            }
        })
    }
}

pub(crate) async fn run_usage(
    executable: &Path,
    timeout: Duration,
) -> Result<(Vec<u8>, bool), CollectorError> {
    validate_executable(executable)?;
    let mut command = Command::new(executable);
    // shortcut: kills the direct child, add process-tree cleanup if agy leaves descendants.
    command
        .args(USAGE_ARGV)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.as_std_mut().creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = command
        .spawn()
        .map_err(|error| classify_spawn_error(error.kind()))?;
    let mut stdout = child
        .stdout
        .take()
        .ok_or(CollectorError::Internal)?
        .take(MAX_RESPONSE_BYTES as u64 + 1);
    tokio::time::timeout(timeout, async {
        let mut body = Vec::new();
        stdout
            .read_to_end(&mut body)
            .await
            .map_err(|_| CollectorError::Internal)?;
        if body.len() > MAX_RESPONSE_BYTES {
            return Err(CollectorError::ResponseTooLarge);
        }
        let status = child.wait().await.map_err(|_| CollectorError::Internal)?;
        #[cfg(debug_assertions)]
        eprintln!(
            "[CacheBite:antigravity] usage output received ({} bytes)",
            body.len()
        );
        Ok((body, status.success()))
    })
    .await
    .map_err(|_| CollectorError::Timeout)?
}

#[derive(Deserialize)]
struct UsageEnvelope {
    status: String,
    error: Option<String>,
    response: Option<String>,
    command: Option<UsageCommand>,
}

#[derive(Deserialize)]
struct UsageCommand {
    data: Option<UsageData>,
}

#[derive(Deserialize)]
struct UsageData {
    groups: Vec<UsageGroup>,
}

#[derive(Deserialize)]
struct UsageGroup {
    name: String,
    buckets: Vec<UsageBucket>,
}

#[derive(Deserialize)]
struct UsageBucket {
    window: String,
    remaining_fraction: Option<f64>,
    reset_time: Option<String>,
    #[serde(default)]
    disabled: bool,
}

pub fn parse_usage(
    body: &[u8],
    exited_ok: bool,
    selected: Option<&str>,
    now: OffsetDateTime,
) -> Result<ProviderUsageSnapshot, CollectorError> {
    if body.len() > MAX_RESPONSE_BYTES {
        return Err(CollectorError::ResponseTooLarge);
    }
    let envelope: UsageEnvelope = serde_json::from_slice(body).map_err(|_| {
        if exited_ok {
            CollectorError::Parse
        } else {
            CollectorError::Provider
        }
    })?;
    if envelope.status != "SUCCESS" {
        let message = envelope
            .error
            .or(envelope.response)
            .unwrap_or_default()
            .to_ascii_lowercase();
        let api_key = ["api key", "api_key", "api-key", "apikey"]
            .into_iter()
            .any(|pattern| message.contains(pattern));
        return Err(if api_key {
            CollectorError::NoQuota
        } else {
            CollectorError::Provider
        });
    }

    let groups = envelope
        .command
        .and_then(|command| command.data)
        .ok_or(CollectorError::Parse)?
        .groups;
    // The saved group when it still has quota; otherwise the first group that
    // does, so a quota-less or vanished group never hides the usable ones (and
    // their names) behind `NoQuota`. The snapshot names the group it sampled.
    let preferred = selected.and_then(|name| groups.iter().find(|group| group.name == name));
    let mut sampled = None;
    for group in preferred.into_iter().chain(groups.iter()) {
        let (session, weekly) = group_windows(group)?;
        if session.is_some() || weekly.is_some() {
            sampled = Some((group.name.clone(), session, weekly));
            break;
        }
    }
    let (sampled_group, session, weekly) = sampled.ok_or(CollectorError::NoQuota)?;
    let groups = groups
        .into_iter()
        .map(|group| group.name)
        .filter(|name| is_valid_group_name(name))
        .take(MAX_PROVIDER_GROUPS)
        .collect();

    Ok(ProviderUsageSnapshot {
        provider: Provider::Antigravity,
        plan_type: None,
        session,
        weekly,
        captured_at: now,
        source: Source::CliRpc,
        is_cached: false,
        revision: 0,
        groups: Some(groups),
        group: is_valid_group_name(&sampled_group).then_some(sampled_group),
    })
}

/// The 5-hour and weekly windows of one model group, either possibly absent.
fn group_windows(
    group: &UsageGroup,
) -> Result<(Option<UsageWindow>, Option<UsageWindow>), CollectorError> {
    let (mut session, mut weekly) = (None, None);
    for bucket in group.buckets.iter().filter(|bucket| !bucket.disabled) {
        let Some(remaining) = bucket.remaining_fraction else {
            continue;
        };
        let (slot, minutes) = match bucket.window.trim() {
            window if window.eq_ignore_ascii_case("5h") => (&mut session, SESSION_MINUTES),
            window if window.eq_ignore_ascii_case("weekly") => (&mut weekly, WEEKLY_MINUTES),
            _ => continue,
        };
        if slot.is_some() {
            continue;
        }
        // shortcut: keep valid usage without an unparseable reset, revisit if the CLI adopts another format.
        let reset = bucket
            .reset_time
            .as_deref()
            .and_then(|value| OffsetDateTime::parse(value, &Rfc3339).ok())
            .filter(|time| time.unix_timestamp() > 0);
        *slot = Some(
            UsageWindow::new((1.0 - remaining) * 100.0, minutes, reset)
                .map_err(|_| CollectorError::Parse)?,
        );
    }
    Ok((session, weekly))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::MAX_GROUP_NAME_CHARS;
    use serde_json::{json, Value};

    const FIXTURE: &[u8] = br#"{
        "status": "SUCCESS",
        "response": "ignored message",
        "conversation_id": "not-a-snapshot-field",
        "command": {"data": {"groups": [
            {"name": "Gemini Models", "buckets": [
                {"window": "weekly", "remaining_fraction": 0.7153, "reset_time": "2026-12-08T06:10:54Z"},
                {"window": " 5H ", "remaining_fraction": 0.9473, "reset_time": "2026-12-03T05:04:07Z"},
                {"window": "5h", "remaining_fraction": 0}
            ]},
            {"name": "Claude and GPT models", "buckets": [
                {"window": "weekly", "remaining_fraction": 1, "reset_time": "1970-01-01T00:00:00Z"},
                {"window": "5h", "remaining_fraction": 1, "reset_time": "invalid"}
            ]}
        ]}}
    }"#;

    fn parse_fixture(group: Option<&str>) -> ProviderUsageSnapshot {
        parse_usage(FIXTURE, true, group, OffsetDateTime::UNIX_EPOCH).unwrap()
    }

    #[test]
    fn parses_the_first_group_when_none_is_selected() {
        let snapshot = parse_fixture(None);
        let session = snapshot.session.as_ref().unwrap();
        let weekly = snapshot.weekly.as_ref().unwrap();
        assert_eq!(snapshot.provider, Provider::Antigravity);
        assert_eq!(snapshot.source, Source::CliRpc);
        assert_eq!(snapshot.captured_at, OffsetDateTime::UNIX_EPOCH);
        assert_eq!(session.window_minutes, 300);
        assert_eq!(weekly.window_minutes, 10_080);
        assert!((session.used_percent - 5.27).abs() < 0.001);
        assert!((weekly.used_percent - 28.47).abs() < 0.001);
        assert_eq!(
            session.resets_at,
            Some(OffsetDateTime::parse("2026-12-03T05:04:07Z", &Rfc3339).unwrap())
        );
        assert_eq!(
            snapshot.groups.unwrap(),
            ["Gemini Models", "Claude and GPT models"]
        );
    }

    #[test]
    fn selects_the_named_group() {
        let snapshot = parse_fixture(Some("Claude and GPT models"));
        for window in [snapshot.session.unwrap(), snapshot.weekly.unwrap()] {
            assert_eq!(window.used_percent, 0.0);
            assert_eq!(window.resets_at, None);
        }
    }

    #[test]
    fn falls_back_to_the_first_group_for_an_unknown_name() {
        assert_eq!(parse_fixture(Some("Unknown group")), parse_fixture(None));
    }

    #[test]
    fn names_the_group_it_sampled_not_the_saved_one() {
        // The saved group vanished: the label must follow the numbers.
        assert_eq!(
            parse_fixture(Some("Unknown group")).group.as_deref(),
            Some("Gemini Models")
        );
        assert_eq!(
            parse_fixture(Some("Claude and GPT models"))
                .group
                .as_deref(),
            Some("Claude and GPT models")
        );
    }

    #[test]
    fn skips_a_quota_less_group_and_keeps_every_choice() {
        let output = json!({"status": "SUCCESS", "command": {"data": {"groups": [
            {"name": "Empty", "buckets": [{"window": "5h", "disabled": true, "remaining_fraction": 1}]},
            {"name": "Usable", "buckets": [{"window": "weekly", "remaining_fraction": 0.25}]}
        ]}}})
        .to_string();
        for selected in [None, Some("Empty")] {
            let snapshot = parse_usage(
                output.as_bytes(),
                true,
                selected,
                OffsetDateTime::UNIX_EPOCH,
            )
            .unwrap();
            assert_eq!(snapshot.group.as_deref(), Some("Usable"));
            assert!((snapshot.weekly.unwrap().used_percent - 75.0).abs() < 0.001);
            assert_eq!(snapshot.groups.unwrap(), ["Empty", "Usable"]);
        }
    }

    #[test]
    fn api_key_sign_in_reports_no_quota() {
        for output in [
            br#"{"status":"ERROR","error":"Set GEMINI_API_KEY"}"#.as_slice(),
            br#"{"status":"ERROR","response":"Using API key auth"}"#.as_slice(),
            br#"{"status":"ERROR","response":"Using API-key auth"}"#.as_slice(),
            br#"{"status":"ERROR","response":"Using APIKEY auth"}"#.as_slice(),
        ] {
            assert_eq!(
                parse_usage(output, false, None, OffsetDateTime::UNIX_EPOCH),
                Err(CollectorError::NoQuota),
            );
        }
    }

    #[test]
    fn other_failure_status_is_a_provider_error() {
        assert_eq!(
            parse_usage(
                br#"{"status":"ERROR","error":"service unreachable"}"#,
                true,
                None,
                OffsetDateTime::UNIX_EPOCH,
            ),
            Err(CollectorError::Provider),
        );
    }

    #[test]
    fn empty_groups_or_no_usable_buckets_report_no_quota() {
        let unavailable_groups = [
            json!([]),
            json!([{
                "name": "Gemini Models",
                "buckets": [
                    {"window": "5h", "disabled": true, "remaining_fraction": 0.5},
                    {"window": "weekly", "remaining_fraction": null},
                    {"window": "monthly", "remaining_fraction": 0.5}
                ]
            }]),
        ];
        for groups in unavailable_groups {
            let output = json!({"status": "SUCCESS", "command": {"data": {"groups": groups }}});
            assert_eq!(
                parse_usage(
                    output.to_string().as_bytes(),
                    true,
                    None,
                    OffsetDateTime::UNIX_EPOCH
                ),
                Err(CollectorError::NoQuota),
            );
        }
    }

    #[test]
    fn malformed_output_is_parse_or_provider_by_exit_status() {
        for (exited_ok, expected) in [
            (true, CollectorError::Parse),
            (false, CollectorError::Provider),
        ] {
            assert_eq!(
                parse_usage(b"not json", exited_ok, None, OffsetDateTime::UNIX_EPOCH),
                Err(expected),
            );
        }
        for invalid_success in [
            br#"{"status":"SUCCESS"}"#.as_slice(),
            br#"{"status":"SUCCESS","command":{}}"#.as_slice(),
        ] {
            assert_eq!(
                parse_usage(invalid_success, true, None, OffsetDateTime::UNIX_EPOCH),
                Err(CollectorError::Parse),
            );
        }
    }

    #[test]
    fn oversized_or_invalid_group_names_are_dropped() {
        let mut output: Value = serde_json::from_slice(FIXTURE).unwrap();
        let groups = output["command"]["data"]["groups"].as_array_mut().unwrap();
        groups.truncate(1);
        groups.push(json!({"name": "x".repeat(MAX_GROUP_NAME_CHARS + 1), "buckets": []}));
        groups.push(json!({"name": "Invalid\nname", "buckets": []}));
        groups.extend((1..=MAX_PROVIDER_GROUPS).map(|n| {
            json!({
                "name": format!("Model group {n}"), "buckets": []
            })
        }));
        let snapshot = parse_usage(
            output.to_string().as_bytes(),
            true,
            None,
            OffsetDateTime::UNIX_EPOCH,
        )
        .unwrap();
        let snapshot_json = serde_json::to_string(&snapshot).unwrap();
        assert!(!snapshot_json.contains("not-a-snapshot-field"));
        let names = snapshot.groups.unwrap();
        assert_eq!(names.len(), MAX_PROVIDER_GROUPS);
        assert_eq!(names[0], "Gemini Models");
        assert_eq!(names[1], "Model group 1");
        assert!(names.iter().all(|name| is_valid_group_name(name)));
    }

    #[test]
    fn rejects_output_over_the_parse_limit() {
        assert_eq!(
            parse_usage(
                &vec![b' '; MAX_RESPONSE_BYTES + 1],
                true,
                None,
                OffsetDateTime::UNIX_EPOCH
            ),
            Err(CollectorError::ResponseTooLarge),
        );
    }

    #[tokio::test]
    async fn missing_executable_is_cli_missing() {
        let directory = tempfile::tempdir().unwrap();
        assert_eq!(
            run_usage(&directory.path().join("agy"), Duration::from_secs(1)).await,
            Err(CollectorError::CliMissing),
        );
    }

    #[cfg(unix)]
    fn fake_cli(script: &str) -> (tempfile::TempDir, PathBuf) {
        use std::{fs, os::unix::fs::PermissionsExt};
        let directory = tempfile::tempdir().unwrap();
        let executable = directory.path().join("agy");
        fs::write(&executable, format!("#!/bin/sh\n{script}")).unwrap();
        fs::set_permissions(&executable, fs::Permissions::from_mode(0o755)).unwrap();
        (directory, fs::canonicalize(executable).unwrap())
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn runs_usage_with_the_fixed_argv() {
        let (directory, executable) = fake_cli(
            "dir=$(dirname \"$0\")\nprintf '%s\\n' \"$@\" > \"$dir/argv\"\nexec cat \"$dir/fixture.json\"\n",
        );
        std::fs::write(directory.path().join("fixture.json"), FIXTURE).unwrap();
        let collector = AntigravityCollector::new(executable, Box::new(|| None)).unwrap();
        assert!(matches!(
            collector.collect().await,
            CollectionOutcome::Success { .. }
        ));
        assert_eq!(
            std::fs::read_to_string(directory.path().join("argv")).unwrap(),
            "usage\n--json\n",
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn slow_cli_times_out() {
        let (_directory, executable) = fake_cli("exec sleep 30\n");
        assert_eq!(
            run_usage(&executable, Duration::from_millis(200)).await,
            Err(CollectorError::Timeout),
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn oversized_output_is_rejected_before_child_exit() {
        let (_directory, executable) = fake_cli("head -c 1048577 /dev/zero\nexec sleep 30\n");
        assert_eq!(
            run_usage(&executable, Duration::from_secs(3)).await,
            Err(CollectorError::ResponseTooLarge),
        );
    }
}
