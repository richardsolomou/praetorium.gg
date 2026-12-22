import { beforeAll, describe, expect, it, vi } from 'vitest'
import { compareEnhancements, simulateCombat } from '../src/server/combatTools'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import type { LoadedRules } from '../src/shared/rules'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { calculateRosterPrice } from '../src/shared/pricing'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData } from './lib/vsSnapshotPicks'
import { snapshotCombatSource } from './lib/snapshotCombatSource'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// The combat tools read catalogues, saved rosters and reference units through the app; here the snapshot serves them.
const served = vi.hoisted(() => ({
  source: null as ReturnType<typeof snapshotCombatSource> | null,
  rosters: new Map<string, object>(),
}))
vi.mock('../src/server/app', () => ({
  app: () => ({
    catalogueFor: (id: string) => served.source!.catalogues.catalogueFor(id),
    rulesFor: (id: string) => served.source!.catalogues.rulesFor(id),
    combatUnitsFor: () => served.source!.catalogues.combatUnitsFor(),
    service: {
      rosterService: {
        rosterAccess: async (id: string) => (served.rosters.has(id) ? { roster: served.rosters.get(id), editable: false } : null),
      },
    },
  }),
}))
vi.mock('../src/server/referenceApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/server/referenceApi')>()),
  activeReferenceCorpus: async () => served.source!.corpus,
  currentFactionIds: () => served.source!.catalogues.currentFactionIds(),
}))
vi.mock('../src/server/servedVsData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/server/servedVsData')>()),
  servedVsDataUnits: (id: string) => served.source!.catalogues.vsDataUnits(id),
}))

type Side = Parameters<typeof simulateCombat>[0]['attacker']
type Fielded = { refused?: string[]; attacker?: { rules: { name: string }[]; units: { enhancement?: string; upgrade?: string }[] } }
const defender = { faction: 'Orks', unit: 'Boyz' }
const fielded = async (attacker: Side) => (await simulateCombat({ attacker, defender })).structuredContent as Fielded

describe.skipIf(!holdsVsData(directory))('the enhancements the agent tools offer and take', () => {
  let catalogue: LoadedCatalogue
  let rules: LoadedRules
  const bookOf = (name: string) => bookNamed(catalogue, name)
  const detachmentOf = (book: string, name: string) => catalogue.detachments.get(book)!.options.find((option) => option.name === name)!.id
  const entryOf = (book: string, name: string) => pickerUnitsFor(catalogue, rules, book, '').find((unit) => unit.name === name)!.id

  beforeAll(() => {
    ;({ catalogue, rules } = sharedSnapshot(directory))
    served.source = snapshotCombatSource(directory, catalogue, rules)
  }, 300_000)

  // The catalogue printed Dread Majesty bare and VS Data prints Dread Majesty (Aura); each name finds it, on a unit named
  // at its default loadout and on a VS pick.
  it('takes an enhancement by the name any tool prints for it, on default and VS picks', { timeout: 120_000 }, async () => {
    const necrons = bookOf('Xenos - Necrons')
    const detachment = 'Starshatter Arsenal'
    const vs = vsFirstPickOf(
      catalogue,
      { catalogueId: necrons, detachmentIds: [detachmentOf(necrons, detachment)] },
      entryOf(necrons, 'Overlord'),
    )!
    for (const pick of [{}, { vs }])
      for (const enhancement of ['Dread Majesty', 'Dread Majesty (Aura)']) {
        const answer = await fielded({ faction: 'Necrons', unit: 'Overlord', detachment, enhancement, ...pick })
        expect(answer.refused).toBeUndefined()
        expect(answer.attacker!.units[0]!.enhancement).toMatch(/^Dread Majesty/)
      }
    // The catalogue spells it Autoclavic Denounciation and VS Data Autoclavic Denunciation; a VS pick takes the catalogue's.
    const mechanicus = bookOf('Imperium - Adeptus Mechanicus')
    const radZone = 'Rad-Zone Corps'
    const dominus = vsFirstPickOf(
      catalogue,
      { catalogueId: mechanicus, detachmentIds: [detachmentOf(mechanicus, radZone)] },
      entryOf(mechanicus, 'Tech-Priest Dominus'),
    )!
    const answer = await fielded({
      faction: 'Adeptus Mechanicus',
      unit: 'Tech-Priest Dominus',
      detachment: radZone,
      enhancement: 'Autoclavic Denounciation',
      vs: dominus,
    })
    expect(answer.refused).toBeUndefined()
    expect(answer.attacker!.units[0]!.enhancement).toBe('Autoclavic Denunciation')
  })

  it('never offers an enhancement the rules version retires, as get_unit_options leaves it out', { timeout: 120_000 }, async () => {
    const tyranids = bookOf('Xenos - Tyranids')
    const compared = (
      await compareEnhancements({
        attacker: { faction: 'Tyranids', unit: 'Tervigon', detachment: 'Crusher Stampede' },
        defender,
        mode: 'combined',
      })
    ).structuredContent as { enhancements: { enhancement: string }[] }
    expect(compared.enhancements.map((row) => row.enhancement)).not.toContain('Null Nodules')
    const list = { catalogueId: tyranids, detachmentIds: [detachmentOf(tyranids, 'Crusher Stampede')] }
    const price = calculateRosterPrice(
      { ...list, disposition: null, limit: 2000, units: [firstPick(catalogue, list, entryOf(tyranids, 'Tervigon'))] },
      catalogue,
      rules,
    )!
    const offered = price.units[0]!.choices.filter((choice) => choice.kind === 'enhancement').flatMap((choice) =>
      choice.options.map((option) => option.name),
    )
    expect(offered.length).toBeGreaterThan(0)
    expect(offered).not.toContain('Null Nodules')
  })

  // get_unit_options offers Carnifexes Enhanced Senses by VS Data IDs alone; the unit named at its default loadout takes it.
  it('fields a Detachment upgrade only the VS pick offers on a unit named at its default loadout', { timeout: 120_000 }, async () => {
    const answer = await fielded({
      faction: 'Tyranids',
      unit: 'Carnifexes',
      detachment: 'Crusher Stampede',
      enhancement: 'Enhanced Senses',
    })
    expect(answer.refused).toBeUndefined()
    expect(answer.attacker!.units[0]!.upgrade).toBe('Enhanced Senses')
    expect(answer.attacker!.rules.map((rule) => rule.name)).toContain('Enhanced Senses')
  })
})
