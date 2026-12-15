<script lang="ts" generics="T extends string">
  /** The Settings artboard's segmented control (`.seg`). */
  let {
    options,
    value,
    label,
    width,
    onchange,
  }: {
    options: readonly { readonly value: T; readonly label: string }[];
    value: T;
    label: string;
    width: number;
    onchange: (next: T) => void;
  } = $props();
</script>

<div class="seg" role="radiogroup" aria-label={label} style:width="{width}px">
  {#each options as option (option.value)}
    <button
      type="button"
      role="radio"
      class:on={option.value === value}
      aria-checked={option.value === value}
      onclick={() => onchange(option.value)}
    >
      {option.label}
    </button>
  {/each}
</div>

<style>
  .seg {
    display: flex;
    margin-left: auto;
    padding: 2px;
    border-radius: 9px;
    background: var(--cb-seg-bg);
  }
  button {
    flex: 1;
    padding: 5px 0;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--cb-label);
    font: inherit;
    font-size: 12px;
    white-space: nowrap;
    cursor: pointer;
  }
  button.on {
    background: var(--cb-seg-on);
    box-shadow: 0 1px 3px rgb(0 0 0 / 12%);
    font-weight: 600;
  }
  button:focus-visible {
    outline: 2px solid var(--cb-accent);
    outline-offset: 1px;
  }
</style>
