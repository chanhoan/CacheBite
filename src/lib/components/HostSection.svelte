<script lang="ts">
  import type { HostItem, VolumeRow } from '../state/hostModel';
  import type { Level } from '../state/usageModel';

  /** The popover's "This PC" block: three tiles and the Disks list. */
  let {
    items,
    volumes,
  }: { items: readonly HostItem[]; volumes: readonly VolumeRow[] } = $props();

  const sev = (value: Level | null) => `var(--cb-sev-${value ?? 'ok'})`;
  const strong = (value: Level | null) => `var(--cb-strong-${value ?? 'ok'})`;
  const missing = $derived(items.some((item) => item.level === null));
</script>

<section class="host" aria-label="This PC">
  <div class="tiles">
    {#each items as item (item.label)}
      <div class="tile">
        <span class="secondary label">{item.label}</span>
        <span class="num value" style:color={strong(item.level)}
          >{item.text}</span
        >
        <div class="meter bar">
          <span
            style:width="{item.widthPercent}%"
            style:background={sev(item.level)}
          ></span>
        </div>
      </div>
    {/each}
  </div>
  {#if missing}
    <span class="secondary missing">Not available on this computer</span>
  {/if}
  {#if volumes.length > 0}
    <div class="tile disks">
      <span class="secondary label">Disks</span>
      {#each volumes as volume (volume.label)}
        <div class="volume">
          <span class="volume-name">{volume.label}</span>
          <div class="meter bar">
            <span
              style:width="{volume.widthPercent}%"
              style:background={sev(volume.level)}
            ></span>
          </div>
          <span class="num secondary volume-text">{volume.text}</span>
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .host {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }
  .tile {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    border-radius: 16px;
    background: var(--cb-tile);
  }
  .disks {
    gap: 8px;
  }
  .secondary {
    color: var(--cb-secondary);
  }
  .label {
    font-size: 11px;
  }
  .value {
    font-size: 18px;
    font-weight: 700;
    white-space: nowrap;
  }
  .bar {
    height: 4px;
    border-radius: 2px;
  }
  .missing {
    font-size: 11px;
  }
  .volume {
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr) 96px;
    align-items: center;
    gap: 8px;
  }
  .volume-name {
    font-size: 12px;
    white-space: nowrap;
  }
  .volume-text {
    font-size: 11px;
    text-align: right;
    white-space: nowrap;
  }
</style>
