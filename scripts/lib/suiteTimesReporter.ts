import fs from 'node:fs'
import type { Reporter, TestModule } from 'vitest/node'

/**
 * Writes the seconds each passing suite kept a worker busy to `SUITE_TIMES_FILE`, for `scripts/integrationDurations.ts`.
 * Vitest's own JSON report leaves out imports and `beforeAll`, where the suites that load a snapshot spend most of their time.
 */
export default class SuiteTimesReporter implements Reporter {
  onTestRunEnd(modules: readonly TestModule[]) {
    const file = process.env.SUITE_TIMES_FILE
    if (!file) throw new Error('SUITE_TIMES_FILE is required')
    const seconds = modules
      .filter((module) => module.state() === 'passed')
      .map((module) => {
        const { environmentSetupDuration, prepareDuration, setupDuration, collectDuration, duration } = module.diagnostic()
        return [module.relativeModuleId, (environmentSetupDuration + prepareDuration + setupDuration + collectDuration + duration) / 1000]
      })
    fs.writeFileSync(file, JSON.stringify(Object.fromEntries(seconds)))
  }
}
