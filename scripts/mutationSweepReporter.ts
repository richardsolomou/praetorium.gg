import { writeFileSync } from 'node:fs'
import type { Reporter, TestModule } from 'vitest/node'

export type SweepReport = {
  interrupted: boolean
  modules: { file: string; error: boolean; tests: { id: string; name: string; state: string; assertion: boolean }[] }[]
}

type Hook = Parameters<NonNullable<Reporter['onHookStart']>>[0]

export default class MutationSweepReporter implements Reporter {
  private readonly unfinishedHooks = new Set<string>()

  onHookStart({ name, entity }: Hook) {
    if (entity.type === 'test') this.unfinishedHooks.add(`${entity.id}:${name}`)
  }

  onHookEnd({ name, entity }: Hook) {
    if (entity.type === 'test') this.unfinishedHooks.delete(`${entity.id}:${name}`)
  }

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
          // A failing beforeEach or afterEach leaves its start event without an end event.
          const hookFailed = this.unfinishedHooks.has(`${test.id}:beforeEach`) || this.unfinishedHooks.has(`${test.id}:afterEach`)
          const assertion =
            !hookFailed &&
            test.attempts().length === 1 &&
            Boolean(
              result.errors?.length &&
              result.errors.every((error) => {
                const origin = error.stacks?.find(({ file }) => !file.includes('/node_modules/'))
                return error.name === 'AssertionError' && origin?.file === module.moduleId
              }),
            )
          return { id: test.id, name: test.fullName, state: result.state, assertion }
        }),
      })),
    }
    writeFileSync(output, JSON.stringify(report))
  }
}
