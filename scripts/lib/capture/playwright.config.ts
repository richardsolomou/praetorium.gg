import { randomInt } from 'node:crypto'
import { availableParallelism, loadavg, tmpdir } from 'node:os'
import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'
import browserTests from '../../../playwright.config'
import { capture, SIZES, sizeName } from './options'

const { directory, production } = capture()

export default defineConfig({
  ...browserTests,
  testDir: import.meta.dirname,
  testMatch: 'walk.ts',
  testIgnore: [],
  // Outside the worktree: a trace holds HTML files, and Vite reloads every open page when one of those appears under its root.
  outputDir: path.join(tmpdir(), 'praetorium-capture', path.basename(directory)),
  reporter: [['list'], [path.join(import.meta.dirname, 'failedAttempts.ts')]],
  // Chromium drops its open requests when the computer's network changes, as it does when another worktree's containers start. Any
  // other failure of a first attempt still fails the run (`failedAttempts.ts`).
  retries: 1,
  // Pages time out hydrating on a computer that is already full of other worktrees' work.
  workers: loadavg()[0]! > availableParallelism() ? 1 : 3,
  // A battle walk plays whole rounds.
  timeout: 300_000,
  use: {
    ...browserTests.use,
    // Sign-ins and sign-ups are limited by address, which a few captures in one minute would use up.
    extraHTTPHeaders: { 'cf-connecting-ip': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` },
  },
  projects: SIZES.map((size) => {
    const [width, height] = size
    return {
      name: sizeName(size),
      use: { ...devices['Desktop Chrome'], viewport: { width, height }, isMobile: width < 1024, hasTouch: width < 1024 },
    }
  }),
  webServer: production ? browserTests.webServer : undefined,
})
