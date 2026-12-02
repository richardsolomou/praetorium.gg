import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import { SAVED_PICKS_RUN } from './lib/savedPicksRun'

const directory = path.resolve(process.env.CATALOGUE_DIR ?? 'catalogue-data')
const spaceMarines = 'e0af-67df-9d63-8fb7'
const detachmentIds = ['3bb2-fd56-d456-de75']
const ancient = 'cd69-af58-774-d387'
const apothecary = 'a74c-27a6-a054-e13c'
const picks = [
  {
    entryId: ancient,
    vs: {
      models: { 'space-marines.ancient.ancient': 1 },
      options: {},
      enhancement: 'space-marines.devastator-brethren.honour-of-vigilance',
    },
  },
  { entryId: ancient },
  { entryId: apothecary, vs: { models: { 'space-marines.apothecary.apothecary': 1 }, options: {} } },
]

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('translating saved picks the builder saved as VS Data', () => {
  let rows: { pick: number; outcome: string; key?: string }[]
  let frozen: Record<string, unknown>
  let live: string[]

  beforeAll(() => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-picks-'))
    const copy = path.join(work, 'copy.ndjson.gz')
    const row = {
      id: 'list',
      catalogueId: spaceMarines,
      detachmentId: JSON.stringify(detachmentIds),
      disposition: null,
      limit: 2000,
      picks: JSON.stringify(picks),
      waivedRules: '[]',
      optionalRules: '[]',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    const lines = [
      { product: 'rosters', rows: [row] },
      { end: true, capturedAt: new Date().toISOString() },
    ]
    fs.writeFileSync(copy, gzipSync(lines.map((line) => JSON.stringify(line)).join('\n')))
    const script = path.resolve('scripts/translateSavedPicks.ts')
    execFileSync(path.resolve('node_modules/.bin/tsx'), [script, directory, copy], { cwd: work, stdio: 'ignore' })
    rows = fs
      .readFileSync(path.join(work, 'data-dev/saved-pick-translations.ndjson'), 'utf8')
      .split('\n')
      .map((line) => JSON.parse(line) as { pick: number; outcome: string; key?: string })
    const run = JSON.parse(fs.readFileSync(path.join(work, SAVED_PICKS_RUN), 'utf8')) as {
      live: string[]
      translations: { picks: Record<string, unknown> }
    }
    frozen = run.translations.picks
    live = run.live
    fs.rmSync(work, { recursive: true })
  }, 600_000)

  it('reads one as native', () => {
    expect(rows.find((row) => row.pick === 0)?.outcome).toBe('native')
  })

  it('freezes only the translation of the catalogue pick it shares a key with', () => {
    expect(Object.keys(frozen)).toEqual([rows.find((row) => row.pick === 1)?.key])
  })

  it('keeps a key live only for a catalogue pick', () => {
    expect(live).toEqual([rows.find((row) => row.pick === 1)?.key])
  })
})
