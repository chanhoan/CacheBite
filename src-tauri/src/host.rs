use std::{
    future::Future,
    time::{Duration, Instant as StdInstant},
};

use serde::Serialize;
use sysinfo::{DiskRefreshKind, Disks, MemoryRefreshKind, System};
use tauri::{State, WebviewWindow};
use tokio::{sync::watch, time};

use crate::{
    refresh::ipc::{authorize, IpcError},
    window::NativeCommand,
};

const SYSTEM_PERIOD: Duration = Duration::from_secs(2);
const DISK_PERIOD: Duration = Duration::from_secs(30);

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
enum Level {
    Normal,
    Warning,
    Danger,
}

#[derive(Clone, Copy, Serialize)]
struct HostReading {
    used_percent: f64,
    level: Level,
}

impl HostReading {
    fn new(used_percent: f64) -> Option<Self> {
        if !(0.0..=100.0).contains(&used_percent) {
            return None;
        }
        let level = if used_percent > 90.0 {
            Level::Danger
        } else if used_percent > 70.0 {
            Level::Warning
        } else {
            Level::Normal
        };
        Some(Self {
            used_percent,
            level,
        })
    }

    fn from_capacity(total: u64, available: u64) -> Option<Self> {
        if total == 0 {
            return None;
        }
        let used = total.checked_sub(available)?;
        Self::new(100.0 * (used as f64 / total as f64))
    }
}

#[derive(Clone, Serialize)]
struct HostVolume {
    volume_number: usize,
    total_bytes: u64,
    available_bytes: u64,
    #[serde(flatten)]
    reading: HostReading,
}

#[derive(Serialize)]
pub(crate) struct HostMetrics {
    cpu: Option<HostReading>,
    ram: Option<HostReading>,
    disk: Option<HostReading>,
    volumes: Option<Vec<HostVolume>>,
}

struct SystemReadings {
    cpu: Option<HostReading>,
    ram: Option<HostReading>,
}

#[derive(Default)]
struct SystemSampler {
    // Lazily built: sysinfo 0.40 returns `Err` on unsupported platforms.
    system: Option<System>,
    last_cpu_refresh: Option<StdInstant>,
    cpu: Option<HostReading>,
}

fn cpu_sample_ready(previous: Option<StdInstant>, now: StdInstant) -> bool {
    previous.is_some_and(|previous| {
        now.duration_since(previous) >= sysinfo::MINIMUM_CPU_UPDATE_INTERVAL
    })
}

impl SystemSampler {
    fn sample(&mut self) -> SystemReadings {
        if self.system.is_none() {
            self.system = System::new().ok();
        }
        let Some(system) = self.system.as_mut() else {
            return SystemReadings {
                cpu: None,
                ram: None,
            };
        };
        let now = StdInstant::now();
        let ready = cpu_sample_ready(self.last_cpu_refresh, now);
        if self.last_cpu_refresh.is_none() || ready {
            system.refresh_cpu_usage();
            self.last_cpu_refresh = Some(now);
            self.cpu = if ready && !system.cpus().is_empty() {
                HostReading::new(f64::from(system.global_cpu_usage()))
            } else {
                None
            };
        }

        system.refresh_memory_specifics(MemoryRefreshKind::nothing().with_ram());
        SystemReadings {
            cpu: self.cpu,
            ram: HostReading::from_capacity(system.total_memory(), system.available_memory()),
        }
    }
}

fn disk_volumes(capacities: impl IntoIterator<Item = (u64, u64)>) -> Vec<HostVolume> {
    capacities
        .into_iter()
        .filter_map(|(total, available)| {
            Some((
                total,
                available,
                HostReading::from_capacity(total, available)?,
            ))
        })
        .enumerate()
        .map(
            |(index, (total_bytes, available_bytes, reading))| HostVolume {
                volume_number: index + 1,
                total_bytes,
                available_bytes,
                reading,
            },
        )
        .collect()
}

fn sample_disks(_: &mut ()) -> Vec<HostVolume> {
    let Ok(disks) =
        Disks::new_with_refreshed_list_specifics(DiskRefreshKind::nothing().with_storage())
    else {
        return Vec::new();
    };
    let mut writable: Vec<_> = disks.iter().filter(|disk| !disk.is_read_only()).collect();
    writable.sort_unstable_by(|left, right| left.mount_point().cmp(right.mount_point()));
    disk_volumes(
        writable
            .into_iter()
            .map(|disk| (disk.total_space(), disk.available_space())),
    )
}

type Latest<T> = Option<(time::Instant, T)>;

fn fresh<T>(latest: &Latest<T>, period: Duration) -> Option<&T> {
    latest
        .as_ref()
        .filter(|(completed, _)| completed.elapsed() < period * 2)
        .map(|(_, value)| value)
}

pub(crate) struct HostMetricsService {
    system: watch::Receiver<Latest<SystemReadings>>,
    disks: watch::Receiver<Latest<Vec<HostVolume>>>,
}

impl HostMetricsService {
    pub(crate) fn spawn() -> Self {
        Self {
            system: spawn_sampler(SYSTEM_PERIOD, SystemSampler::sample),
            disks: spawn_sampler(DISK_PERIOD, sample_disks),
        }
    }

    pub(crate) fn snapshot(&self, include_volumes: bool) -> HostMetrics {
        let system = self.system.borrow();
        let system = fresh(&system, SYSTEM_PERIOD);
        let disks = self.disks.borrow();
        let volumes = fresh(&disks, DISK_PERIOD).filter(|volumes| !volumes.is_empty());
        let disk = volumes.and_then(|volumes| {
            volumes
                .iter()
                .map(|volume| volume.reading)
                .max_by(|left, right| left.used_percent.total_cmp(&right.used_percent))
        });
        HostMetrics {
            cpu: system.and_then(|system| system.cpu),
            ram: system.and_then(|system| system.ram),
            disk,
            volumes: if include_volumes {
                volumes.cloned()
            } else {
                None
            },
        }
    }
}

#[tauri::command]
pub(crate) fn get_host_metrics(
    window: WebviewWindow,
    service: State<'_, HostMetricsService>,
) -> Result<HostMetrics, IpcError> {
    authorize(&window, NativeCommand::GetHostMetrics)?;
    Ok(service.snapshot(window.label() == "panel"))
}

fn spawn_sampler<S, T>(period: Duration, sample: fn(&mut S) -> T) -> watch::Receiver<Latest<T>>
where
    S: Default + Send + 'static,
    T: Send + Sync + 'static,
{
    let (sender, receiver) = watch::channel(None);
    tauri::async_runtime::spawn(run_sampler(period, sender, move |mut state| {
        tokio::task::spawn_blocking(move || {
            let reading = sample(&mut state);
            (state, reading)
        })
    }));
    receiver
}

async fn run_sampler<S, T, F, E>(
    period: Duration,
    sender: watch::Sender<Latest<T>>,
    sample: impl Fn(S) -> F,
) where
    S: Default,
    F: Future<Output = Result<(S, T), E>>,
{
    let mut state = S::default();
    let mut ticks = time::interval(period);
    ticks.set_missed_tick_behavior(time::MissedTickBehavior::Skip);
    loop {
        tokio::select! {
            _ = sender.closed() => break,
            _ = ticks.tick() => {}
        }
        let result = tokio::select! {
            _ = sender.closed() => break,
            result = sample(state) => result,
        };
        match result {
            Ok((next_state, reading)) => {
                state = next_state;
                sender.send_replace(Some((time::Instant::now(), reading)));
            }
            Err(_) => {
                tracing::warn!(
                    period_seconds = period.as_secs(),
                    "host sampler worker failed"
                );
                state = S::default();
                sender.send_replace(None);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, to_value};
    use std::convert::Infallible;

    #[test]
    fn cpu_requires_a_baseline_and_accepts_real_idle() {
        let started = StdInstant::now();
        assert!(!cpu_sample_ready(None, started));
        assert!(!cpu_sample_ready(Some(started), started));
        assert!(cpu_sample_ready(
            Some(started),
            started + sysinfo::MINIMUM_CPU_UPDATE_INTERVAL,
        ));
        assert_eq!(
            to_value(HostReading::new(0.0)).unwrap(),
            json!({"used_percent": 0.0, "level": "normal"}),
        );
        for percent in [f64::NAN, f64::INFINITY, -1.0, 101.0] {
            assert!(HostReading::new(percent).is_none());
        }
    }

    #[test]
    fn capacity_and_severity_follow_host_usage_semantics() {
        assert!(HostReading::from_capacity(0, 0).is_none());
        assert!(HostReading::from_capacity(10, 11).is_none());
        assert_eq!(
            HostReading::from_capacity(10, 10).unwrap().used_percent,
            0.0
        );
        assert_eq!(
            HostReading::from_capacity(10, 0).unwrap().used_percent,
            100.0
        );

        for (percent, level) in [
            (70.0, "normal"),
            (70.1, "warning"),
            (90.0, "warning"),
            (90.1, "danger"),
        ] {
            assert_eq!(
                to_value(HostReading::new(percent).unwrap()).unwrap()["level"],
                level
            );
        }
    }

    #[tokio::test(start_paused = true)]
    async fn snapshots_project_volumes_and_expire_independently() {
        let now = time::Instant::now();
        let (_system_tx, system) = watch::channel(Some((
            now,
            SystemReadings {
                cpu: HostReading::new(0.0),
                ram: HostReading::from_capacity(100, 20),
            },
        )));
        let (disks_tx, disks) =
            watch::channel(Some((now, disk_volumes([(100, 50), (0, 0), (100, 5)]))));
        let service = HostMetricsService { system, disks };

        let overlay = to_value(service.snapshot(false)).unwrap();
        assert_eq!(overlay["volumes"], json!(null));
        assert_eq!(
            overlay["disk"],
            json!({"used_percent": 95.0, "level": "danger"})
        );
        let panel = to_value(service.snapshot(true)).unwrap();
        assert_eq!(
            panel["volumes"],
            json!([
                {"volume_number": 1, "total_bytes": 100, "available_bytes": 50, "used_percent": 50.0, "level": "normal"},
                {"volume_number": 2, "total_bytes": 100, "available_bytes": 5, "used_percent": 95.0, "level": "danger"},
            ])
        );

        time::advance(SYSTEM_PERIOD * 2).await;
        let panel = to_value(service.snapshot(true)).unwrap();
        assert_eq!(panel["cpu"], json!(null));
        assert_eq!(panel["ram"], json!(null));
        assert_eq!(panel["disk"], overlay["disk"]);

        disks_tx.send_replace(Some((time::Instant::now(), disk_volumes([(100, 50)]))));
        assert_eq!(service.snapshot(true).volumes.unwrap().len(), 1);
        time::advance(DISK_PERIOD * 2).await;
        let expired = to_value(service.snapshot(true)).unwrap();
        assert_eq!(
            expired,
            json!({"cpu": null, "ram": null, "disk": null, "volumes": null})
        );
        disks_tx.send_replace(Some((time::Instant::now(), disk_volumes([(0, 0)]))));
        assert_eq!(to_value(service.snapshot(true)).unwrap(), expired);
    }

    #[tokio::test(start_paused = true)]
    async fn schedulers_sample_independently_and_stop_with_readers() {
        let (system_tx, mut system) = watch::channel(None);
        let (disk_tx, mut disks) = watch::channel(None);
        let system_task = tokio::spawn(run_sampler(SYSTEM_PERIOD, system_tx, count_sample));
        let disk_task = tokio::spawn(run_sampler(DISK_PERIOD, disk_tx, count_sample));

        system.changed().await.unwrap();
        disks.changed().await.unwrap();
        assert_eq!(system.borrow().as_ref().unwrap().1, 1);
        assert_eq!(disks.borrow().as_ref().unwrap().1, 1);

        time::advance(SYSTEM_PERIOD).await;
        system.changed().await.unwrap();
        assert_eq!(system.borrow().as_ref().unwrap().1, 2);
        assert!(!disks.has_changed().unwrap());

        for _ in 0..14 {
            time::advance(SYSTEM_PERIOD).await;
            system.changed().await.unwrap();
        }
        disks.changed().await.unwrap();
        assert_eq!(disks.borrow().as_ref().unwrap().1, 2);

        drop(system);
        drop(disks);
        system_task.await.unwrap();
        disk_task.await.unwrap();
    }

    #[tokio::test(start_paused = true)]
    async fn sampler_clears_failed_readings_and_restarts_from_default_state() {
        let (sender, mut receiver) = watch::channel(None);
        let attempts = std::cell::Cell::new(0);
        let task = tokio::spawn(run_sampler(DISK_PERIOD, sender, move |previous: u32| {
            let attempt = attempts.get();
            attempts.set(attempt + 1);
            std::future::ready(if attempt == 1 {
                Err(())
            } else {
                Ok((previous + 1, previous + 1))
            })
        }));

        receiver.changed().await.unwrap();
        assert_eq!(receiver.borrow().as_ref().unwrap().1, 1);
        time::advance(DISK_PERIOD).await;
        receiver.changed().await.unwrap();
        assert!(receiver.borrow().is_none());
        time::advance(DISK_PERIOD).await;
        receiver.changed().await.unwrap();
        assert_eq!(receiver.borrow().as_ref().unwrap().1, 1);

        drop(receiver);
        task.await.unwrap();
    }

    async fn count_sample(previous: u32) -> Result<(u32, u32), Infallible> {
        Ok((previous + 1, previous + 1))
    }
}
