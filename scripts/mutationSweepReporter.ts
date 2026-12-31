import { writeFileSync } from 'node:fs'
import type { Reporter, TestModule } from 'vitest/node'

export type SweepReport = {
  interrupted: boolean
  modules: { file: string; error: boolean; tests: { id: string; name: string; state: string; assertion: boolean }[] }[]
}

export default class MutationSweepReporter implements Reporter {
  onTestRunEnd(modules: readonly TestModule[], unhandled: readonly unknown[], reason: string) {
    const output = process.env.MUTATION_SWEEP_REPORT
    if (!output) throw new Error('MUTATION_SWEEP_REPORT is required')
    const report: SweepReport = {
      interrupted: reason === 'interrupted' || unhandled.length > 0,
      modules: modules.map((module) => ({
        file: module.relativeModuleId,
        error:
          module.errors().length > 0 ||
          [...module.children.allSuites()].some((suite) => suite.errors().length > 0) ||
          ['queued', 'pending'].includes(module.state()),
        tests: [...module.children.allTests()].map((test) => {
          const result = test.result()
          const assertion = result.errors?.every((error) => {
            const origin = error.stacks?.find(({ file }) => !file.includes('/node_modules/'))
            return error.name === 'AssertionError' && origin?.file === module.moduleId
          })
          return { id: test.id, name: test.fullName, state: result.state, assertion: Boolean(result.errors?.length && assertion) }
        }),
      })),
    }
    writeFileSync(output, JSON.stringify(report))
  }
}
