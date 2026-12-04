<script lang="ts">
  /** The Settings artboard's 42×26 switch (`.sw`). */
  let {
    checked,
    label,
    disabled = false,
    onchange,
  }: {
    checked: boolean;
    label: string;
    disabled?: boolean;
    onchange: (next: boolean) => void;
  } = $props();
</script>

<button
  type="button"
  role="switch"
  class="sw"
  class:on={checked}
  aria-checked={checked}
  aria-label={label}
  aria-disabled={disabled}
  onclick={() => {
    if (!disabled) onchange(!checked);
  }}
></button>

<style>
  .sw {
    position: relative;
    flex-shrink: 0;
    width: 42px;
    height: 26px;
    margin-left: auto;
    padding: 0;
    border: 0;
    border-radius: 13px;
    background: var(--cb-switch-off);
    cursor: pointer;
  }
  .sw.on {
    background: #34c759;
  }
  .sw::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 1px 3px rgb(0 0 0 / 25%);
    transition: left 150ms ease;
  }
  .sw.on::after {
    left: 18px;
  }
  .sw[aria-disabled='true'] {
    opacity: 0.45;
    cursor: default;
  }
  .sw:focus-visible {
    outline: 2px solid var(--cb-accent);
    outline-offset: 2px;
  }
  @media (prefers-reduced-motion: reduce) {
    .sw::after {
      transition: none;
    }
  }
</style>
