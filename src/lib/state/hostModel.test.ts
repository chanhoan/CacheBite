import { describe, expect, it } from 'vitest';
import { hostItems, trayExtraText, volumeRows } from './hostModel';

describe('host model', () => {
  it('prints CPU, RAM and Disk with the native level', () => {
    expect(
      hostItems({
        cpu: { used_percent: 24, level: 'normal' },
        ram: { used_percent: 77, level: 'warning' },
        disk: { used_percent: 93.75, level: 'danger' },
        volumes: null,
      }),
    ).toEqual([
      { label: 'CPU', text: '24%', widthPercent: 24, level: 'ok' },
      { label: 'RAM', text: '77%', widthPercent: 77, level: 'warn' },
      { label: 'Disk', text: '94%', widthPercent: 94, level: 'critical' },
    ]);
  });

  it('shows a dash for values this computer cannot report', () => {
    expect(hostItems(null).map((entry) => entry.text)).toEqual(['—', '—', '—']);
    expect(
      hostItems({ cpu: null, ram: null, disk: null, volumes: null })[0],
    ).toEqual({ label: 'CPU', text: '—', widthPercent: 0, level: null });
  });

  it('lists volumes as used over total in decimal gigabytes', () => {
    expect(
      volumeRows([
        {
          volume_number: 1,
          used_percent: 93.75,
          level: 'danger',
          total_bytes: 512e9,
          available_bytes: 32e9,
        },
        {
          volume_number: 2,
          used_percent: 38,
          level: 'normal',
          total_bytes: 1000e9,
          available_bytes: 620e9,
        },
      ]),
    ).toEqual([
      {
        label: 'Volume 1',
        text: '480 / 512 GB',
        widthPercent: 94,
        level: 'critical',
      },
      {
        label: 'Volume 2',
        text: '380 / 1000 GB',
        widthPercent: 38,
        level: 'ok',
      },
    ]);
    expect(volumeRows(null)).toEqual([]);
  });
});

describe('tray extra', () => {
  const items = hostItems({
    cpu: { used_percent: 23.4, level: 'normal' },
    ram: { used_percent: 61, level: 'normal' },
    disk: null,
    volumes: null,
  });

  it('shows the chosen reading and nothing for none or a missing one', () => {
    expect(trayExtraText(items, 'cpu')).toBe('23%');
    expect(trayExtraText(items, 'ram')).toBe('61%');
    expect(trayExtraText(items, 'disk')).toBe('');
    expect(trayExtraText(items, 'none')).toBe('');
  });
});
