import { defineConfig, mergeConfig } from 'vitest/config'
import base from './vitest.config'

export default mergeConfig(
  base,
  defineConfig({
    test: {
      exclude: ['**/*.integration.test.ts'],
      // Vitest keeps one CPU for itself, which it hardly uses once the tests run; a CI machine runs nothing else.
      ...(process.env.CI ? { maxWorkers: '100%' } : {}),
    },
  }),
)
