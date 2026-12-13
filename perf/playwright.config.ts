// SPIKE harness config (tmp/keep-alive-tabs-spike): runs against a stack you started yourself.
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: '*.measure.ts',
  timeout: 1_800_000,
  workers: 1,
  reporter: 'list',
  use: { baseURL: `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT}` },
})
