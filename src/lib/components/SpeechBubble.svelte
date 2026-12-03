<script>
  // Dismissal timing lives with the policy that produced `expiresAt`, not here.
  // A mount-scoped timer fired once per component instance, so a replacement
  // bubble inherited the previous bubble's remaining time instead of a full
  // interval. See the bubble `$effect` in App.svelte.
  /** @type {{ message: string; onDismiss?: () => void }} */
  let { message, onDismiss = () => {} } = $props();
</script>

<button
  class="toast"
  data-testid="overlay-toast"
  aria-label={message}
  onclick={() => onDismiss()}
>
  <span class="toast-message">{message}</span>
</button>

<style>
  .toast {
    display: block;
    inline-size: fit-content;
    max-inline-size: 240px;
    padding: 6px 10px;
    border: 0.5px solid var(--cb-glass-border);
    border-radius: 12px;
    background: var(--cb-glass-bg);
    backdrop-filter: var(--cb-glass-filter);
    -webkit-backdrop-filter: var(--cb-glass-filter);
    color: var(--cb-label);
    box-shadow: var(--cb-glass-shadow);
    font: inherit;
    font-size: 11px;
    line-height: 1.15;
    text-align: center;
    white-space: normal;
    cursor: pointer;
  }
  .toast-message {
    display: block;
    overflow-wrap: anywhere;
    text-wrap: pretty;
    word-break: keep-all;
  }
</style>
