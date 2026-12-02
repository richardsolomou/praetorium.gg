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

type Roster = { id: string; catalogueId: string; detachmentIds: string[]; picks: unknown[] }
type Row = { list: string; pick: number; outcome: string; reason?: string; key?: string; selections?: unknown }

/** The translator's rows, frozen translations and live keys for a production copy holding only `rosters`. */
function translated(rosters: Roster[]) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-picks-'))
  const copy = path.join(work, 'copy.ndjson.gz')
  const records = rosters.map((roster) => ({
    id: roster.id,
    catalogueId: roster.catalogueId,
    detachmentId: JSON.stringify(roster.detachmentIds),
    disposition: null,
    limit: 2000,
    picks: JSON.stringify(roster.picks),
    waivedRules: '[]',
    optionalRules: '[]',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }))
  const lines = [
    { product: 'rosters', rows: records },
    { end: true, capturedAt: new Date().toISOString() },
  ]
  fs.writeFileSync(copy, gzipSync(lines.map((line) => JSON.stringify(line)).join('\n')))
  const script = path.resolve('scripts/translateSavedPicks.ts')
  execFileSync(path.resolve('node_modules/.bin/tsx'), [script, directory, copy], { cwd: work, stdio: 'ignore' })
  const rows = fs
    .readFileSync(path.join(work, 'data-dev/saved-pick-translations.ndjson'), 'utf8')
    .split('\n')
    .map((line) => JSON.parse(line) as Row)
  const run = JSON.parse(fs.readFileSync(path.join(work, SAVED_PICKS_RUN), 'utf8')) as {
    live: string[]
    translations: { picks: Record<string, unknown> }
  }
  fs.rmSync(work, { recursive: true })
  return { rows, frozen: run.translations.picks, live: run.live }
}

const loaded = fs.existsSync(path.join(directory, 'definitions'))

describe.skipIf(!loaded)('translating saved picks the builder saved as VS Data', () => {
  let rows: Row[]
  let frozen: Record<string, unknown>
  let live: string[]

  beforeAll(() => {
    ;({ rows, frozen, live } = translated([{ id: 'list', catalogueId: spaceMarines, detachmentIds, picks }]))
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

describe.skipIf(!loaded)('translating saved picks whose VS Data unit carries a default its options only swap', () => {
  const rhino = 'a0fc-8a48-f51e-f81b'
  let rows: Row[]
  const row = (list: string, pick: number) => rows.find((each) => each.list === list && each.pick === pick)

  beforeAll(() => {
    ;({ rows } = translated([
      {
        id: 'world-eaters',
        catalogueId: 'df9a-59b2-f464-59ad',
        detachmentIds: ['3490-ec82-70b3-c5cf'],
        picks: [{ entryId: '891d-f175-70de-994e' }],
      },
      {
        id: 'death-guard',
        catalogueId: '5108-f98-63c2-53cb',
        detachmentIds: ['df4a-2ead-43d5-ea61'],
        picks: [
          { entryId: rhino, choices: { 'aa0f-1516-e726-9125/8465-a1cd-311a-37db': '9bd7-b429-88ba-66d1' } },
          { entryId: rhino, spreads: { 'aa0f-1516-e726-9125': { '1ce4-d60-fe4b-564a': 1 } } },
        ],
      },
    ]))
  }, 600_000)

  it('keeps the combi-bolter of a World Eaters Rhino the list leaves without one', () => {
    expect(row('world-eaters', 0)?.reason).toBe('fewest, defaults kept')
  })

  it('keeps the combi-bolter of a Death Guard Rhino whose pintle carries a combi-weapon', () => {
    expect(row('death-guard', 0)?.reason).toBe('fewest, defaults kept')
  })

  it('still swaps the combi-bolter of a Death Guard Rhino the list arms with a havoc launcher', () => {
    expect(row('death-guard', 1)?.selections).toEqual({
      'death-guard.chaos-rhino.chaos-rhino-combi-bolter': { 'death-guard.chaos-rhino.havoc-launcher': 1 },
    })
  })
})

describe.skipIf(!loaded)('translating saved picks whose wargear VS Data names otherwise', () => {
  let rows: Row[]
  const row = (list: string) => rows.find((each) => each.list === list)

  beforeAll(() => {
    ;({ rows } = translated([
      {
        id: 'intercessors',
        catalogueId: `legacy-profiles~${spaceMarines}`,
        detachmentIds,
        picks: [{ entryId: 'profile-unit-e0af-67df-9d63-8fb8-34c7-75dd-fcff-ec94' }],
      },
      {
        id: 'praetorians',
        catalogueId: 'b654-a18a-ea1-3bf2',
        detachmentIds: [],
        picks: [
          {
            entryId: 'bfbd-40ed-e9db-b4ac',
            spreads: { '51e3-dc14-b91a-ae13/3d09-9d0d-e98d-cf3d/b531-e9e2-c8c6-9e90': { '4e70-6836-48d-8233': 10 } },
          },
        ],
      },
    ]))
  }, 600_000)

  it('reads an Intercessor Squad of the earlier profiles with focused-fire bolt rifles', () => {
    expect(row('intercessors')?.outcome).toBe('translated')
  })

  it('reads Triarch Praetorians armed with particle casters and voidblades as the one item VS Data holds them as', () => {
    expect(row('praetorians')?.selections).toEqual({
      'necrons.triarch-praetorians.triarch-praetorian-rod-of-covenant': { 'necrons.triarch-praetorians.particle-caster-and-voidblade': 10 },
    })
  })
})
