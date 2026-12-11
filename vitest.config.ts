import { defineConfig } from 'vitest/config'
import path from 'node:path'
import { chunkImportMapPlugin } from './scripts/lib/chunkImportMapPlugin.ts'
import { stubServerAppPlugin } from './scripts/lib/stubServerAppPlugin.ts'

const clientTests = ['src/client/**/*.test.{ts,tsx}', 'src/routes/**/*.test.{ts,tsx}']
// Saved-pick archive suites read the last BSData snapshot, which CI won't hold: `pnpm test:archive` runs them by hand.
const archiveTests = ['scripts/archive/**']

export default defineConfig({
  plugins: [chunkImportMapPlugin()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  assetsInclude: ['**/*.wasm'],
  test: {
    environment: 'node',
    pool: 'forks',
    // Inline projects extend this file, and Vite concatenates their arrays with its own, so `include` lives only here.
    projects: [
      {
        test: {
          name: 'server',
          include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts', 'mobile/src/**/*.test.ts'],
          exclude: [...clientTests, ...archiveTests],
        },
      },
      { plugins: [stubServerAppPlugin()], test: { name: 'client', include: clientTests } },
    ],
  },
})
