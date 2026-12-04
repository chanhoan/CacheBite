import type { Options } from '@wdio/types';
import { resolve } from 'node:path';

const collectorMode = process.env.CACHEBITE_EXPECTED_COLLECTOR_MODE;
if (collectorMode !== 'fixture' && collectorMode !== 'production') {
  throw new Error(
    'Set CACHEBITE_EXPECTED_COLLECTOR_MODE to fixture or production',
  );
}
const application =
  process.env.CACHEBITE_APPLICATION ??
  resolve(
    process.cwd(),
    'src-tauri',
    'target',
    'debug',
    `cachebite${process.platform === 'win32' ? '.exe' : ''}`,
  );
const driverProvider = 'embedded';

export const config: Options.Testrunner = {
  runner: 'local',
  // native-smoke already starts the display itself (`xvfb-run` on X11, Weston on
  // Wayland). WebdriverIO's automatic wrapper breaks the worker's IPC channel on
  // GitHub runners (`write EINVAL`).
  autoXvfb: false,
  // `info` logs every WebDriver command with its full injected script, which
  // made each CI job log hundreds of KB; failures still print via the reporter.
  logLevel: 'warn',
  specs: ['./tests/e2e/native.spec.ts'],
  maxInstances: 1,
  framework: 'mocha',
  reporters: ['spec'],
  services: [
    [
      'tauri',
      {
        application,
        driverProvider,
      },
    ],
  ],
  capabilities: [
    {
      browserName: 'tauri',
      'tauri:options': { application },
    },
  ],
  waitforTimeout: 15_000,
  mochaOpts: {
    timeout: 60_000,
  },
};
