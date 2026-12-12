import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import { SAVED_PICKS_RUN } from '../lib/savedPicksRun'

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
const rhino = 'a0fc-8a48-f51e-f81b'
const tyranids = 'b984-7317-81cc-20f'
const harpy = '2a52-f6b1-586a-a4b6'
const harpyCannon = 'bbc1-efe0-f225-d36f/54ce-bcd7-5b5b-7a78'

// One translator run over every list below, as each run reads the whole snapshot.
describe.skipIf(!loaded)('translating saved picks', () => {
  let rows: Row[]
  let frozen: Record<string, unknown>
  let live: string[]
  const row = (list: string, pick = 0) => rows.find((each) => each.list === list && each.pick === pick)
  const modelsOf = (list: string) => (frozen[row(list)?.key ?? ''] as { models?: unknown } | undefined)?.models

  beforeAll(() => {
    ;({ rows, frozen, live } = translated([
      { id: 'list', catalogueId: spaceMarines, detachmentIds, picks },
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
      {
        id: 'berzerkers',
        catalogueId: 'df9a-59b2-f464-59ad',
        detachmentIds: ['3490-ec82-70b3-c5cf'],
        picks: [{ entryId: 'b250-a2f9-7098-353d', choices: { '9586-5e8f-645b-973d': '9586-5e8f-645b-973d' } }],
      },
      {
        id: 'bikers',
        catalogueId: 'c8da-e875-58f7-f6d6',
        detachmentIds: ['1c30-e099-1aca-8708'],
        picks: [{ entryId: '90c7-ee07-eb33-7df4', choices: { '69bf-4fb8-f1a5-ceae': '69bf-4fb8-f1a5-ceae' } }],
      },
      {
        id: 'wulfen',
        catalogueId: '94bb-3284-ee14-57a1',
        detachmentIds: ['98ed-f58a-3e6e-63a6'],
        picks: [{ entryId: 'b55a-14dc-71ca-8e55' }],
      },
      {
        id: 'praetorians',
        catalogueId: 'b654-a18a-ea1-3bf2',
        detachmentIds: [],
        picks: [
          {
            entryId: 'bfbd-40ed-e9db-b4ac',
            models: 10,
            spreads: { '51e3-dc14-b91a-ae13/3d09-9d0d-e98d-cf3d/b531-e9e2-c8c6-9e90': { '4e70-6836-48d-8233': 10 } },
          },
        ],
      },
      {
        id: 'harpy',
        catalogueId: tyranids,
        detachmentIds: [],
        picks: [{ entryId: harpy }, { entryId: harpy, choices: { [harpyCannon]: '1b79-a02e-5101-25f9' } }],
      },
      {
        id: 'possessed',
        catalogueId: 'c8da-e875-58f7-f6d6',
        detachmentIds: ['1c30-e099-1aca-8708'],
        picks: [{ entryId: 'e472-f78e-1f6-b4f' }],
      },
      {
        id: 'iron-master',
        catalogueId: 'f616-3f08-ee8e-3349',
        detachmentIds: ['01b8-fa17-620e-8e79'],
        picks: [{ entryId: '4e9a-b459-0e51-a548' }],
      },
      {
        id: 'aquilons',
        catalogueId: 'b0ae-12a5-c84-ea45',
        detachmentIds: ['05ed-772d-bd3a-a790'],
        picks: [{ entryId: '8c31-ea58-28e3-d4dd' }],
      },
    ]))
  }, 600_000)

  describe('the builder saved as VS Data', () => {
    // Native rows carry no key, so this drops only other lists' keys and keeps the native Apothecary's.
    const ofList = (keys: readonly string[]) => {
      const others = new Set(rows.filter((each) => each.list !== 'list').map((each) => each.key))
      return keys.filter((key) => !others.has(key))
    }

    it('reads one as native', () => {
      expect(row('list', 0)?.outcome).toBe('native')
    })

    it('freezes only the translation of the catalogue pick it shares a key with', () => {
      expect(ofList(Object.keys(frozen))).toEqual([row('list', 1)?.key])
    })

    it('keeps a key live only for a catalogue pick', () => {
      expect(ofList(live)).toEqual([row('list', 1)?.key])
    })
  })

  describe('whose VS Data unit carries a default its options only swap', () => {
    it('keeps the combi-bolter of a World Eaters Rhino the list leaves without one', () => {
      expect(row('world-eaters')?.reason).toBe('fewest, defaults kept')
    })

    it('keeps the combi-bolter of a Death Guard Rhino whose pintle carries a combi-weapon', () => {
      expect(row('death-guard', 0)?.reason).toBe('fewest, defaults kept')
    })

    it('still swaps the combi-bolter of a Death Guard Rhino the list arms with a havoc launcher', () => {
      expect(row('death-guard', 1)?.selections).toEqual({
        'death-guard.chaos-rhino.chaos-rhino-combi-bolter': { 'death-guard.chaos-rhino.havoc-launcher': 1 },
      })
    })

    it('leaves a Wulfen pack without the death totem its options only swap untranslated', () => {
      expect(row('wulfen')?.reason).toBe('no-equal-wargear')
    })
  })

  describe('whose one unit-level item BSData records on no model', () => {
    const unit = 'world-eaters.khorne-berzerkers'

    it('translates Khorne Berzerkers holding an icon of Khorne', () => {
      expect(row('berzerkers')?.outcome).toBe('translated')
    })

    it('gives the icon to a Khorne Berzerker rather than the Champion', () => {
      expect(row('berzerkers')?.selections).toEqual({ [`${unit}.khorne-berzerker-wargear`]: { [`${unit}.icon-of-khorne`]: 1 } })
    })

    it('records which model it placed the icon on', () => {
      expect((frozen[row('berzerkers')?.key ?? ''] as { carrierGuessed?: unknown } | undefined)?.carrierGuessed).toEqual({
        item: `${unit}.icon-of-khorne`,
        kind: `${unit}.khorne-berzerker`,
      })
    })

    const bikers = 'chaos-space-marines.chaos-bikers'

    it("gives Chaos Bikers' Chaos Icon to the Biker Champion", () => {
      expect(row('bikers')?.selections).toEqual({ [`${bikers}.biker-champion-wargear`]: { [`${bikers}.chaos-icon`]: 1 } })
    })

    it('records the Biker Champion as the guessed carrier', () => {
      expect((frozen[row('bikers')?.key ?? ''] as { carrierGuessed?: unknown } | undefined)?.carrierGuessed).toEqual({
        item: `${bikers}.chaos-icon`,
        kind: `${bikers}.biker-champion`,
      })
    })
  })

  describe('whose wargear VS Data names otherwise', () => {
    it('reads Triarch Praetorians armed with particle casters and voidblades as the one item VS Data holds them as', () => {
      expect(row('praetorians')?.selections).toEqual({
        'necrons.triarch-praetorians.triarch-praetorian-rod-of-covenant': {
          'necrons.triarch-praetorians.particle-caster-and-voidblade': 10,
        },
      })
    })

    // BSData and the printed card keep "Twin" in the Harpy's cannons; VS Data (rules-mfm-1-7-v0.1.3) names them without it.
    it('translates a Harpy with its twin stranglethorn cannon as VS Data’s default', () => {
      expect([row('harpy')?.outcome, row('harpy')?.selections]).toEqual(['translated', {}])
    })

    it('translates a Harpy armed with a twin heavy venom cannon as the swap VS Data offers', () => {
      expect([row('harpy', 1)?.outcome, row('harpy', 1)?.selections]).toEqual([
        'translated',
        { 'tyranids.harpy.harpy-twin-stranglethorn-cannon': { 'tyranids.harpy.twin-heavy-venom-cannon': 1 } },
      ])
    })
  })

  describe('whose BSData unit folds a model VS Data fixes at one into a larger kind', () => {
    it('fields a Possessed Champion from the Possessed BSData counts', () => {
      expect(modelsOf('possessed')).toEqual({
        'chaos-space-marines.possessed.possessed': 4,
        'chaos-space-marines.possessed.possessed-champion': 1,
      })
    })

    it('fields each of a Brôkhyr Iron-master’s E-COGs as the one its wargear makes it', () => {
      const unit = 'leagues-of-votann.brokhyr-iron-master'
      expect(modelsOf('iron-master')).toEqual({
        [`${unit}.brokhyr-iron-master`]: 1,
        [`${unit}.e-cog`]: 1,
        [`${unit}.e-cog-2`]: 1,
        [`${unit}.e-cog-3`]: 1,
        [`${unit}.ironkin-assistant`]: 1,
      })
    })

    it('fields a Gunfighter from the Tempestus Aquilons BSData counts', () => {
      const unit = 'astra-militarum.tempestus-aquilons'
      expect(modelsOf('aquilons')).toEqual({
        [`${unit}.gunfighter`]: 1,
        [`${unit}.tempestor-aquilon`]: 1,
        [`${unit}.tempestus-aquilon`]: 8,
      })
    })
  })
})
