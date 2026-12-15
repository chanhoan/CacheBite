import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './lib/styles/tokens.css';
import './lib/styles/global.css';
import { mount } from 'svelte';

import App from './App.svelte';

const target = document.getElementById('app');

if (!target) {
  throw new Error('CacheBite application root was not found');
}

// The Windows taskbar island is its own tiny surface: it only draws the tray
// status, so it skips the app shell (providers, settings, pet package).
if (new URLSearchParams(window.location.search).get('window') === 'island') {
  void Promise.all([
    import('./lib/components/TaskbarIsland.svelte'),
    import('./lib/api/gateway'),
  ]).then(([{ default: TaskbarIsland }, { tauriGateway }]) =>
    mount(TaskbarIsland, { target, props: { gateway: tauriGateway } }),
  );
} else {
  mount(App, { target });
}
