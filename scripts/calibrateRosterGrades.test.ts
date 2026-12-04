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

/** A rules version, the default one or not, that serves the Necron book under `<id>~necrons`. */
const edition = (id: string, isDefault: boolean) => ({
  edition: {
    id,
    name: id,
    status: 'released',
    default: isDefault,
    catalogueIds: ['necrons'],
    releases: [{ at: 1, status: 'released' }],
  },
  sources: {},
  overlays: [],
})

/**
 * `check`, with no age limit to hit, against a snapshot whose history reprices the Necron book under `catalogueId` at
 * `recordedAt`, where the `current` rules version is the default and the `archived` one is not.
 */
function check(recordedAt: number, catalogueId = 'necrons', { omitted = 0, history = true } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'calibration-check-'))
  directories.push(directory)
  fs.mkdirSync(path.join(directory, 'changes'))
  const repriced = { kind: 'datasheet-points', id: 'unit', name: 'Unit', rows: [{ models: null, condition: null, from: '80', to: '90' }] }
  const changes = omitted ? { factions: [], omitted } : { factions: [{ catalogueId, faction: 'Necrons', changes: [repriced] }], omitted: 0 }
  if (history)
    fs.writeFileSync(
      path.join(directory, 'changes', 'history.json'),
      JSON.stringify({
        format: CATALOGUE_HISTORY_FORMAT,
        entries: [{ from: 'before', revisions: { points: 'next' }, recordedAt, changes }],
      }),
    )
  fs.writeFileSync(
    path.join(directory, 'composition.json'),
    JSON.stringify({
      format: 'praetorium.catalogue-composition.v1',
      overlays: [],
      editions: [edition('current', true), edition('archived', false)],
    }),
  )
  return spawnSync(process.execPath, ['--import', 'tsx', 'scripts/calibrateRosterGrades.ts', 'check', '--max-age', '100000'], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, CATALOGUE_DIR: directory },
  })
}

it('fails on a repricing at the midnight after the window, and not on one late on its last day', () => {
  const [inside, after] = [check(windowEnd - 1), check(windowEnd)]
  expect([inside.status, after.status, /Necrons/.test(after.stderr)]).toEqual([0, 1, true])
}, 60_000)

it("fails on a repricing of the default rules version's book, and not on another version's", () => {
  expect([check(windowEnd, 'current~necrons').status, check(windowEnd, 'archived~necrons').status]).toEqual([1, 0])
}, 60_000)

it('fails on an update after the window that left changes out, naming its day', () => {
  const run = check(windowEnd, 'necrons', { omitted: 3 })
  expect([run.status, run.stderr.includes(new Date(windowEnd).toISOString().slice(0, 10))]).toEqual([1, true])
}, 60_000)

it('says how old the table is, then fails for want of a history', () => {
  const run = check(windowEnd, 'necrons', { history: false })
  expect([run.status, /calibrated against events up to/.test(run.stdout), /holds no valid/.test(run.stderr)]).toEqual([1, true, true])
}, 60_000)
