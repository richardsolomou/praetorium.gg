import { defineConfig, devices } from '@playwright/test'
import path from 'node:path'
import { runnerWorkers } from './scripts/e2eShard'
import { baseURL, catalogue, centrifugoPort, internalPort, port, postgresPort, readyPort, root } from './e2e/stackEnv'

delete process.env.NO_COLOR

export default defineConfig({
  testDir: './e2e',
  // Docs screenshot specs overwrite committed images, so they are listed and run only when asked for.
  testIgnore: process.env.DOCS_SCREENSHOTS ? [] : ['docs-screenshots.*.spec.ts'],
  outputDir: process.env.PLAYWRIGHT_OUTPUT_DIR ?? path.join('test-results', path.basename(root)),
  // Each stack, and so each CI shard, owns its Postgres and Centrifugo containers; scripts/e2eShard.ts assigns a shard's tests.
  // Every test signs up its own players, so tests in one file can share a stack. A third worker makes live-update tests time
  // out on a computer that is also running other work.
  fullyParallel: true,
  workers: process.env.CI ? runnerWorkers : 2,
  // One CI retry turns a flake into a minute on one runner instead of a full rerun; the
  // github reporter still reports the test as flaky, and a local run never retries.
  retries: process.env.CI ? 1 : 0,
  // A whole journey can pass 45 seconds on a loaded runner; this only stops a stuck test, and `expect.timeout` is the wait that matters.
  timeout: 120_000,
  // Live updates include a Centrifugo publication and a refetch.
  expect: { timeout: 15_000, toHaveScreenshot: { stylePath: path.join(import.meta.dirname, 'e2e/screenshot.css') } },
  // Screenshot baselines are the Linux CI runner's renders alone (`just e2e-screenshots`), so they carry
  // no project or platform suffix, and other platforms run the journeys without comparing pictures.
  snapshotPathTemplate: '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}{ext}',
  ignoreSnapshots: process.platform !== 'linux',
  reporter: process.env.CI ? 'github' : 'list',
  // Geometry is measured at rest: overlays and pages would otherwise still be moving when a check reads them.
  use: {
    baseURL,
    reducedMotion: 'reduce',
    // Every test records a trace, since a first failure rarely repeats on its retry. The film strip is left out: it slows the
    // suite by about 7%, and the trace's page snapshots show the same moments.
    trace: process.env.PLAYWRIGHT_TRACE ? 'on' : { mode: 'retain-on-failure', screenshots: false },
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  // The runner starts Node with isolated local Postgres, Centrifugo, and object data.
  webServer: {
    command: 'node --import tsx scripts/localDev.ts',
    // Otherwise the folder of the config that borrows this one, as `just capture` does.
    cwd: import.meta.dirname,
    env: {
      LOCAL_APP_PORT: String(port),
      LOCAL_INTERNAL_PORT: String(internalPort),
      LOCAL_POSTGRES_PORT: String(postgresPort),
      LOCAL_CENTRIFUGO_PORT: String(centrifugoPort),
      LOCAL_READY_PORT: String(readyPort),
      LOCAL_PUBLIC_URL: baseURL,
      LOCAL_VITE_ORIGIN: '',
      LOCAL_DATA_DIR: root,
      LOCAL_TEST_MODE: 'true',
      LOCAL_BUILD_CACHE: process.env.PLAYWRIGHT_BUILD_CACHE ?? '',
      ...(process.env.PLAYWRIGHT_STARTUP_REPORT ? { LOCAL_STARTUP_REPORT: process.env.PLAYWRIGHT_STARTUP_REPORT } : {}),
      NO_COLOR: '',
      EXPO_PUSH_ACCESS_TOKEN: 'unused-e2e-token',
      // Other apps' services are never reached from a browser test; a closed port answers in their place.
      NEWRECRUIT_URL: 'http://127.0.0.1:9',
      CATALOGUE_DIR: catalogue,
    },
    url: `http://127.0.0.1:${readyPort}/ready`,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
    // Allow the build and seed before the local runner's ten-minute health deadline.
    timeout: 900_000,
  },
})
