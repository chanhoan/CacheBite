import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rendererFixtureGateway } from '../api/fixtureGateway';
import type { AppGateway, TrayStatus } from '../api/gateway';
import TaskbarIsland from './TaskbarIsland.svelte';

const islandGateway = () => {
  let push: (status: TrayStatus) => void = () => undefined;
  const gateway: AppGateway = {
    ...rendererFixtureGateway,
    getTrayStatus: vi.fn(async () => ({
      title: '42%',
      extra: '23%',
      tooltip: 'Claude 5-hour · 42% used',
      busy: false,
    })),
    listenTrayStatus: vi.fn(async (next) => {
      push = next;
      return () => undefined;
    }),
    clickIsland: vi.fn(async () => undefined),
  };
  return { gateway, push: (status: TrayStatus) => push(status) };
};

describe('TaskbarIsland', () => {
  afterEach(cleanup);

  it('draws the number, the extra smaller beside it, and the tooltip', async () => {
    const { gateway } = islandGateway();
    render(TaskbarIsland, { props: { gateway } });

    const island = await screen.findByRole('button', {
      name: 'Claude 5-hour · 42% used',
    });
    expect(island.getAttribute('title')).toBe('Claude 5-hour · 42% used');
    expect(screen.getByText('42%')).toBeTruthy();
    expect(screen.getByText('23%').classList.contains('extra')).toBe(true);
  });

  it('follows tray updates, drops an empty extra, and toggles the popover on click', async () => {
    const { gateway, push } = islandGateway();
    render(TaskbarIsland, { props: { gateway } });
    await screen.findByText('42%');

    push({
      title: '57%',
      extra: '',
      tooltip: 'Codex weekly · 57% used',
      busy: true,
    });

    expect(await screen.findByText('57%')).toBeTruthy();
    expect(screen.queryByText('23%')).toBeNull();
    await fireEvent.click(screen.getByRole('button'));
    expect(gateway.clickIsland).toHaveBeenCalledTimes(1);
  });
});
