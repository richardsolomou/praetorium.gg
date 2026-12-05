import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const directory = path.resolve(process.env.CATALOGUE_DIR ?? 'catalogue-data')
const temporary: string[] = []
afterEach(() => temporary.splice(0).forEach((made) => fs.rmSync(made, { recursive: true, force: true })))

/** Two invented Necron lists from one event inside the window, as the official app exports a list. */
const LISTS = {
  phalanx: ['Immortals (145 points)', '• 10x Immortal', '• 10x Close combat weapon', '10x Gauss blaster'],
  picket: ['Immortals (70 points)', '• 5x Immortal', '• 5x Close combat weapon', '5x Gauss blaster'],
}
const listFile = (name: string, units: readonly string[]) =>
  [
    `Invented ${name} (2000 points)`,
    '',
    'Necrons',
    'Awakened Dynasty (1 Detachment Point)',
    'Purge the Foe',
    'Strike Force (2000 points)',
    '',
    ...units,
    '',
  ].join('\n')

describe.skipIf(!fs.existsSync(directory))('the calibration build without a database', () => {
  it('fields every reference unit from the snapshot, measures each list and writes the table where it is told', () => {
    const corpus = fs.mkdtempSync(path.join(os.tmpdir(), 'calibration-corpus-'))
    temporary.push(corpus)
    for (const [name, units] of Object.entries(LISTS)) fs.writeFileSync(path.join(corpus, `${name}.txt`), listFile(name, units))
    fs.writeFileSync(path.join(corpus, 'index.json'), JSON.stringify(Object.keys(LISTS).map((list) => ({ list, date: '2026-10-03' }))))
    const out = path.join(corpus, 'calibration.ts')

    const run = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        'scripts/calibrateRosterGrades.ts',
        'build',
        '--since',
        '2026-10-02',
        '--until',
        '2026-10-04',
        '--out',
        out,
        corpus,
      ],
      { encoding: 'utf8', env: { PATH: process.env.PATH, CATALOGUE_DIR: directory } },
    )

    expect([
      run.status,
      run.stdout.includes('Fielded 5 of 5 reference targets and 3 of 3 attackers'),
      run.stdout.includes('2 imported cleanly, 2 measured, 0 failed'),
      fs.existsSync(out) && fs.readFileSync(out, 'utf8').includes('2026-10-04'),
      // The published history reprices every army on the window's first day.
      /Points changed inside the window.*Necrons \(2026-10-02\)/.test(run.stdout),
    ]).toEqual([0, true, true, true, true])
  }, 300_000)
})
