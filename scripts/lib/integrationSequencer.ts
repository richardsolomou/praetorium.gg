import path from 'node:path'
import { BaseSequencer, type TestSpecification } from 'vitest/node'
import durations from '../integrationDurations.json' with { type: 'json' }
import { longestFirst, packShards } from './integrationShards.ts'

/** Orders and splits (`--shard`) the integration suites by recorded time, where Vitest splits them by count. */
export class RecordedTimeSequencer extends BaseSequencer {
  readonly #durations: Record<string, number> = durations

  #suites(specs: readonly TestSpecification[]) {
    return specs.map((spec) => ({
      spec,
      file: path.relative(this.ctx.config.root, spec.moduleId),
      project: spec.project.name,
      isolated: spec.project.config.isolate,
    }))
  }

  override async sort(specs: TestSpecification[]) {
    return longestFirst(this.#suites(specs), this.#durations).map(({ spec }) => spec)
  }

  override async shard(specs: TestSpecification[]) {
    const { index, count } = this.ctx.config.shard!
    return packShards(this.#suites(specs), this.#durations, count)[index - 1]!.map(({ spec }) => spec)
  }
}
