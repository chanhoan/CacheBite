<script lang="ts" generics="T extends string">
  /** The Settings artboard's segmented control (`.seg`). */
  let {
    options,
    value,
    label,
    width,
    onchange,
    large = false,
  }: {
    options: readonly { readonly value: T; readonly label: string }[];
    value: T;
    label: string;
    width: number;
    onchange: (next: T) => void;
    /**
     * The Settings page switcher: 13 px labels, 6 px padding, announced as
     * tabs (`tablist` / `tab`, ← → to move) rather than a radio group.
     */
    large?: boolean;
  } = $props();

  let buttons = $state<HTMLButtonElement[]>([]);
  /** ← / → move between tabs and select, as a tab strip does. */
  function moveTab(event: KeyboardEvent, index: number) {
    if (!large || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight'))
      return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = (index + step + options.length) % options.length;
    onchange(options[next]!.value);
    buttons[next]?.focus();
  }
</script>

<div
  class="seg"
  class:large
  role={large ? 'tablist' : 'radiogroup'}
  aria-label={label}
  style:width="{width}px"
>
  {#each options as option, index (option.value)}
    <button
      bind:this={buttons[index]}
      type="button"
      role={large ? 'tab' : 'radio'}
      id={large ? `tab-${option.value}` : undefined}
      class:on={option.value === value}
      aria-checked={large ? undefined : option.value === value}
      aria-selected={large ? option.value === value : undefined}
      tabindex={large && option.value !== value ? -1 : 0}
      onclick={() => onchange(option.value)}
      onkeydown={(event) => moveTab(event, index)}
    >
      {option.label}
    </button>
  {/each}
</div>

<style>
  .seg {
    display: flex;
    max-width: 100%;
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
  .large button {
    padding: 6px 0;
    font-size: 13px;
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
