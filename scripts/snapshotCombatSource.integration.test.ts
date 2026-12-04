import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const directory = path.resolve(process.env.CATALOGUE_DIR ?? 'catalogue-data')
const corpora: string[] = []
afterEach(() => corpora.splice(0).forEach((corpus) => fs.rmSync(corpus, { recursive: true, force: true })))

// The build fields every reference unit before it measures a list, so an empty corpus stops it just after the step that
// once reached the server's database, without writing the table.
describe.skipIf(!fs.existsSync(directory))('the calibration build without a database', () => {
  it('fields the reference units from the snapshot and stops only for want of lists', () => {
    const corpus = fs.mkdtempSync(path.join(os.tmpdir(), 'calibration-corpus-'))
    corpora.push(corpus)
    const run = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'scripts/calibrateRosterGrades.ts', 'build', '--since', '2026-10-02', '--until', '2026-10-02', corpus],
      { encoding: 'utf8', env: { PATH: process.env.PATH, CATALOGUE_DIR: directory } },
    )
    expect([
      run.status,
      run.stdout.includes('Fielded 5 of 5 reference targets and 2 of 2 attackers'),
      /No tournament list in the window could be measured/.test(run.stderr),
      /DATABASE_URL/.test(run.stderr),
    ]).toEqual([1, true, true, false])
  }, 300_000)
})
