import path from 'node:path'
import { defineConfig } from 'vitest/config'
import { chunkImportMapPlugin } from './scripts/lib/chunkImportMapPlugin.ts'

// The saved-pick archive suites: they read the last BSData snapshot through the translator and the comparison tools, so
// CI never runs them. Run them on a catalogue directory holding that snapshot before a saved-pick run is published.
export default defineConfig({
  plugins: [chunkImportMapPlugin()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  assetsInclude: ['**/*.wasm'],
  test: {
    environment: 'node',
    pool: 'forks',
    include: ['scripts/archive/**/*.test.ts'],
    // As the integration suites they came from: a whole catalogue snapshot loads before the tests.
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
})
