import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { holdsSummaries, holdsVsData } from './vsSnapshotPicks'

let directory: string
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'snapshot-gate-'))
})
afterEach(() => {
  vi.unstubAllEnvs()
  fs.rmSync(directory, { recursive: true, force: true })
})

const holding = (...sources: string[]) => {
  for (const source of sources) fs.mkdirSync(path.join(directory, source))
}

describe('the gate of the suites that read the catalogue snapshot', () => {
  it('skips a suite with no usable snapshot on a local run', () => {
    vi.stubEnv('CI', undefined)
    expect([holdsSummaries(directory), holdsVsData(directory)]).toEqual([false, false])
    holding('summaries', 'definitions')
    expect([holdsSummaries(directory), holdsVsData(directory)]).toEqual([true, false])
  })

  it('fails the suite in CI instead', () => {
    vi.stubEnv('CI', 'true')
    expect(() => holdsSummaries(directory)).toThrow('holds no catalogue snapshot with VS Data summaries')
    expect(() => holdsVsData(directory)).toThrow('holds no catalogue snapshot with VS Data summaries')
    holding('summaries', 'definitions')
    expect(() => holdsVsData(directory)).toThrow('it has the BSData tree')
  })

  it('runs the suite in CI on a snapshot of VS Data alone', () => {
    vi.stubEnv('CI', 'true')
    holding('summaries')
    expect([holdsSummaries(directory), holdsVsData(directory)]).toEqual([true, true])
  })
})
