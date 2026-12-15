import type {
  HostMetricsWire,
  HostReadingWire,
  HostVolumeWire,
} from '../api/gateway';
import type { TrayExtra } from '../contracts/domain';
import type { Level } from './usageModel';

/**
 * Host readings as the surfaces print them. The native sampler already
 * classifies each value (> 70 % warning, > 90 % danger — strict, unlike the
 * provider limits), so the renderer maps its level instead of re-deriving it.
 */
export interface HostItem {
  readonly label: 'CPU' | 'RAM' | 'Disk';
  /** `24%`, or `—` when this computer cannot report the value. */
  readonly text: string;
  readonly widthPercent: number;
  /** `null` when the value is missing. */
  readonly level: Level | null;
}

export interface VolumeRow {
  readonly label: string;
  /** `480 / 512 GB` — used over total. */
  readonly text: string;
  readonly widthPercent: number;
  readonly level: Level;
}

const LEVEL: Readonly<Record<HostReadingWire['level'], Level>> = {
  normal: 'ok',
  warning: 'warn',
  danger: 'critical',
};

const GB = 1e9;

const clamp = (value: number): number =>
  Math.round(Math.min(100, Math.max(0, value)));

const item = (
  label: HostItem['label'],
  reading: HostReadingWire | null | undefined,
): HostItem =>
  reading && Number.isFinite(reading.used_percent)
    ? {
        label,
        text: `${clamp(reading.used_percent)}%`,
        widthPercent: clamp(reading.used_percent),
        level: LEVEL[reading.level],
      }
    : { label, text: '—', widthPercent: 0, level: null };

/** CPU, RAM and Disk, in the order every artboard shows them. */
export function hostItems(
  metrics: HostMetricsWire | null,
): readonly HostItem[] {
  return [
    item('CPU', metrics?.cpu),
    item('RAM', metrics?.ram),
    item('Disk', metrics?.disk),
  ];
}

const EXTRA_LABEL: Readonly<
  Record<Exclude<TrayExtra, 'none'>, HostItem['label']>
> = { cpu: 'CPU', ram: 'RAM', disk: 'Disk' };

/**
 * The tray's small second number (Settings → Tray extra): the chosen reading,
 * or nothing — never a `—` placeholder squeezed next to the main number.
 */
export function trayExtraText(
  items: readonly HostItem[],
  choice: TrayExtra,
): string {
  if (choice === 'none') return '';
  const item = items.find((entry) => entry.label === EXTRA_LABEL[choice]);
  return item && item.level !== null ? item.text : '';
}

/** The popover's Disks list: `Volume 1 · 480 / 512 GB`. */
export function volumeRows(
  volumes: readonly HostVolumeWire[] | null | undefined,
): readonly VolumeRow[] {
  return (volumes ?? []).map((volume) => {
    const total = Math.round(volume.total_bytes / GB);
    const used = Math.round(
      Math.max(0, volume.total_bytes - volume.available_bytes) / GB,
    );
    return {
      label: `Volume ${volume.volume_number}`,
      text: `${used} / ${total} GB`,
      widthPercent: clamp(volume.used_percent),
      level: LEVEL[volume.level],
    };
  });
}
