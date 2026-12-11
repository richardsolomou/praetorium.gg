import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vitest/config'
import { chunkImportMapPlugin } from './scripts/lib/chunkImportMapPlugin.ts'

// The saved-pick archive suites: they read the last BSData snapshot through the translator and the comparison tools, so
// CI never runs them. Run them on a catalogue directory holding that snapshot before a saved-pick run is published.
// The suites skip without the snapshot, as they did in CI, so a run on a directory that lacks it would pass having tested
// nothing: refuse to start instead.
const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
if (!fs.existsSync(path.join(directory, 'definitions')))
  throw new Error(`${directory} holds no BSData snapshot (no definitions folder); set CATALOGUE_DIR to the archived copy`)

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
