import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { CATALOGUE_HISTORY_FORMAT } from '../src/core/catalogueHistory'
import { CALIBRATED } from '../src/core/rosterGradeCalibration'

const DAY = 24 * 60 * 60 * 1000
/** Midnight after the calibration window's last day. */
const windowEnd = Date.parse(CALIBRATED.until) + DAY
const directories: string[] = []
afterEach(() => directories.splice(0).forEach((directory) => fs.rmSync(directory, { recursive: true, force: true })))

/** `check` against a snapshot whose history holds one Necron repricing at `recordedAt`, with no age limit to hit. */
function check(recordedAt: number) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'calibration-check-'))
  directories.push(directory)
  fs.mkdirSync(path.join(directory, 'changes'))
  const repriced = { kind: 'datasheet-points', id: 'unit', name: 'Unit', rows: [{ models: null, condition: null, from: '80', to: '90' }] }
  const entry = {
    from: 'before',
    revisions: { points: 'next' },
    recordedAt,
    changes: { factions: [{ catalogueId: 'necrons', faction: 'Necrons', changes: [repriced] }], omitted: 0 },
  }
  fs.writeFileSync(path.join(directory, 'changes', 'history.json'), JSON.stringify({ format: CATALOGUE_HISTORY_FORMAT, entries: [entry] }))
  return spawnSync(process.execPath, ['--import', 'tsx', 'scripts/calibrateRosterGrades.ts', 'check', '--max-age', '100000'], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, CATALOGUE_DIR: directory },
  })
}

it('fails on a repricing at the midnight after the window, and not on one late on its last day', () => {
  const [inside, after] = [check(windowEnd - 1), check(windowEnd)]
  expect([inside.status, after.status, /Necrons/.test(after.stderr)]).toEqual([0, 1, true])
}, 60_000)
