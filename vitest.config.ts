import { defineConfig } from 'vitest/config'
import path from 'node:path'
import { chunkImportMapPlugin } from './scripts/lib/chunkImportMapPlugin.ts'
import { unitProjects } from './scripts/lib/unitTests/projects.ts'

export default defineConfig({
  plugins: [chunkImportMapPlugin()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  assetsInclude: ['**/*.wasm'],
  test: {
    environment: 'node',
    pool: 'forks',
    // Projects extend this file, and Vite concatenates their arrays with its own, so `include` lives only on them.
    projects: [
      ...unitProjects(import.meta.dirname),
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['src/**/*.integration.test.ts', 'scripts/**/*.integration.test.ts', 'mobile/src/**/*.integration.test.ts'],
        },
      },
    ],
  },
})
