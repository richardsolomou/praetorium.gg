import { describe, expect, it } from 'vitest'
import { unitsIn } from '../shared/cataloguePicker'
import { combatUnitsFor } from '../shared/combatUnits'
import { factionIndexFor } from '../shared/factionReferences'
import { pickerUnitsFor } from '../shared/pickerUnits'
import { importRosterFile } from '../shared/rosterFiles'
import { calculateRosterPrice } from '../shared/pricing'
import { vsCurrentOf } from '../shared/vsCurrent'
import { isReferenceDatasheet } from '../shared/catalogueIndex'
import { unitAddressing } from '../client/features/rosters/unitAddress'
import { compiledGlobalSearchIndex } from './globalSearch'
import { referenceFactionDatasheets } from './referenceCatalogue'
import { vsReferenceSlugsIn } from './vsReferencePages'
import {
  gladiusTaskForce,
  intercessorSquad,
  pricedUnit,
  spaceMarines,
  VS_ONLY_RULES_VERSION,
  vsOnlyCatalogue,
  vsOnlyLoaded,
} from './vsOnly.fixtures'
import { currentEntryId } from '../core/retiredCatalogueIds'
import { record } from '../core/vsRecord.fixtures'

/** A second Space Marines Detachment, by the option ID saved lists hold it by and its VS Data record. */
const phobos = { detachmentId: '395a-ed00-a55f-49da', id: 'space-marines.phobos-shadow-force' } as const
/** The Exaction Squad, an ally the Space Marines book offered under its own datasheet, which the frozen maps keep. */
const exaction = { entryId: '12bb-705b-ca74-329a', unit: 'imperial-agents.exaction-squad' } as const
/** A squad and an Epic Hero VS Data adds that no catalogue datasheet stood for, offered as `vs:<unit>`. */
const reivers = 'space-marines.test-reivers'
const hero = 'space-marines.test-hero'
const unitOf = (id: string, name: string, keywords: string[], size: number, extra: Record<string, unknown> = {}) => ({
  unit: { [id]: record(name, { faction: spaceMarines.faction, keywords: [...keywords, 'ADEPTUS ASTARTES'], sizes: [size], ...extra }) },
  model: { [`${id}.model`]: record(name, { unit: id, min: size, max: size, wargear: {}, keywords }) },
})

/**
 * A rules version of VS Data alone: the seed's Intercessor Squad, whose second copy costs more, Reivers, BATTLELINE in the
 * Phobos Shadow Force, an Epic Hero, and the Exaction Squad, which only the Phobos Shadow Force allies, all in the current
 * rules version as the server reads it.
 */
function catalogue() {
  const squad = unitOf(reivers, 'Test Reivers', ['INFANTRY'], 5, {
    conditionalKeywords: [{ keywords: ['BATTLELINE'], when: { detachment: phobos.id } }],
  })
  const epic = unitOf(hero, 'Test Hero', ['INFANTRY', 'CHARACTER', 'EPIC HERO'], 1)
  const vs = vsOnlyLoaded({
    definitions: {
      faction: {
        [spaceMarines.faction]: record('Adeptus Astartes', { allies: [{ units: [exaction.unit], detachments: [phobos.id] }] }),
        'imperial-agents': record('Imperial Agents'),
      },
      detachment: { [phobos.id]: record('Phobos Shadow Force', { faction: spaceMarines.faction }) },
      unit: {
        ...squad.unit,
        ...epic.unit,
        [exaction.unit]: record('Exaction Squad', { faction: 'imperial-agents', keywords: ['INFANTRY'], sizes: [10] }),
      },
      model: {
        ...squad.model,
        ...epic.model,
        [`${exaction.unit}.arbitrator`]: record('Arbitrator', { unit: exaction.unit, min: 10, max: 10, wargear: {} }),
      },
    },
    factions: [
      {
        id: spaceMarines.faction,
        detachments: [{ id: phobos.id, dp: 2, enhancements: [] }],
        units: [
          {
            id: intercessorSquad.unit,
            name: 'Intercessor Squad',
            tiers: [
              { copies: { from: 1, to: 1 }, costs: [{ models: 5, points: 85 }] },
              { copies: { from: 2 }, costs: [{ models: 5, points: 95 }] },
            ],
          },
          pricedUnit(reivers, 'Test Reivers', 5, 80),
          pricedUnit(hero, 'Test Hero', 1, 100),
        ],
      },
      {
        id: 'imperial-agents',
        detachments: [],
        units: [pricedUnit(exaction.unit, 'Exaction Squad', 10, 90)],
      },
    ],
  })
  return { ...vsOnlyCatalogue(vs), vs: vsCurrentOf(vs.vsRoster!, VS_ONLY_RULES_VERSION) }
}

const loaded = catalogue()
const { catalogueId } = spaceMarines
/** What the picker of a Space Marines list at `battleSize` with `detachmentIds` offers, by entry ID. */
const offered = (battleSize: number, detachmentIds: string[]) =>
  pickerUnitsFor(loaded, null, catalogueId, '', battleSize, [], detachmentIds).map((unit) => unit.id)

describe('the picker of a rules version read from VS Data alone', () => {
  it('offers an ally only with a Detachment that allies it', () => {
    expect(offered(2000, [gladiusTaskForce.detachmentId])).not.toContain(exaction.entryId)
    expect(offered(2000, [phobos.detachmentId])).toContain(exaction.entryId)
  })

  it('leaves Epic Heroes out of a King of the Colosseum list, and allows one copy of a datasheet that is not Battleline', () => {
    expect(offered(2000, [])).toContain(`vs:${hero}`)
    const kotc = pickerUnitsFor(loaded, null, catalogueId, '', 600, [], [gladiusTaskForce.detachmentId])
    expect(kotc.map((unit) => [unit.id, unit.limit])).toEqual([
      [intercessorSquad.entryId, 2],
      [`vs:${reivers}`, 1],
    ])
  })

  it('allows a King of the Colosseum list the Battleline count of a unit its Detachment makes Battleline', () => {
    const limitIn = (detachmentId: string) =>
      pickerUnitsFor(loaded, null, catalogueId, 'reivers', 600, [], [detachmentId]).find((unit) => unit.id === `vs:${reivers}`)?.limit
    expect(limitIn(phobos.detachmentId)).toBe(2)
    expect(limitIn(gladiusTaskForce.detachmentId)).toBe(1)
  })

  it('finds a datasheet by a keyword its VS Data unit grants under a Detachment only where the list buys that Detachment', () => {
    const found = (detachmentId: string) =>
      pickerUnitsFor(loaded, null, catalogueId, 'battleline', 2000, [], [detachmentId]).find((unit) => unit.id === `vs:${reivers}`)
    expect(found(phobos.detachmentId)?.matchReasons?.map((reason) => reason.kind)).toEqual(['keyword'])
    expect(found(gladiusTaskForce.detachmentId)).toBeUndefined()
  })

  it('names each datasheet by the slug the tree gave it, so a roster filter saved by that slug still reads as it', () => {
    const units = unitsIn(loaded, catalogueId, '', { nonMatchedPlay: true })
    expect(units.find((unit) => unit.id === intercessorSquad.entryId)?.slug).toBe('intercessor-squad')
    expect(unitAddressing(units).read({ unit: 'intercessor-squad' }).unit).toBe(intercessorSquad.entryId)
    // The tree held no datasheet for a unit only VS Data defines, so it slugged the unit's entry ID.
    expect(decodeURIComponent(unitAddressing(units).read({ unit: 'vs-space-marines-test-reivers' }).unit)).toBe(`vs:${reivers}`)
  })

  it('prices each later copy of a datasheet its points table charges more for, with no Detachment chosen yet', () => {
    const squad = pickerUnitsFor(loaded, null, catalogueId, 'intercessor', 2000).find((unit) => unit.id === intercessorSquad.entryId)
    expect(squad).toMatchObject({ points: 85, laterCopyPoints: [95, 95, 95, 95, 95] })
  })
})

describe('the picker entries for Legends units', () => {
  const vehicle = (id: string, name: string, faction: string, extra: Record<string, unknown> = {}) => ({
    unit: { [id]: record(name, { faction, keywords: ['VEHICLE'], sizes: [1], ...extra }) },
    model: { [`${id}.model`]: record(name, { unit: id, min: 1, max: 1, wargear: {} }) },
  })
  const captain = vehicle('space-marines.captain-on-bike-legends', 'Captain on Bike', spaceMarines.faction, { legends: true })
  const hornet = vehicle('aeldari-2.hornet', 'Hornet', 'aeldari-2', { legends: true })
  const skiff = vehicle('aeldari.test-skiff', 'Test Skiff', 'aeldari')
  const legends = vsOnlyCatalogue(
    vsOnlyLoaded({
      definitions: {
        faction: {
          aeldari: record('Asuryani', { allies: [{ units: ['aeldari-2.hornet'] }] }),
          'aeldari-2': record('Aeldari'),
        },
        detachment: { 'aeldari.warhost': record('Warhost', { faction: 'aeldari' }) },
        unit: { ...captain.unit, ...hornet.unit, ...skiff.unit },
        model: { ...captain.model, ...hornet.model, ...skiff.model },
      },
      factions: [
        {
          id: spaceMarines.faction,
          detachments: [],
          units: [pricedUnit('space-marines.captain-on-bike-legends', 'Captain on Bike', 1, 80)],
        },
        { id: 'aeldari', detachments: [], units: [pricedUnit('aeldari.test-skiff', 'Test Skiff', 1, 60)] },
        { id: 'aeldari-2', detachments: [], units: [pricedUnit('aeldari-2.hornet', 'Hornet', 1, 75)] },
      ],
    }),
  )
  const offeredIn = (book: string) => pickerUnitsFor(legends, null, book, '', 2000)

  it('offers a unit under the ID its saved pick is read back by, so its loadout loads', () => {
    const ids = offeredIn(catalogueId).map(({ id }) => id)
    expect(ids).toContain(currentEntryId('vs:space-marines.captain-on-bike-legends'))
    expect(ids.filter((id) => id !== currentEntryId(id))).toEqual([])
  })

  it("offers Aeldari's Legends units as its own though VS Data files them under a second Aeldari faction", () => {
    expect(offeredIn('34a5-8c7e-f468-82d1').find(({ name }) => name === 'Hornet [Legends]')?.alliedFaction).toBeNull()
  })

  it("imports an Aeldari Legends unit from an older text that names Aeldari's own book as its ally", () => {
    const file = [
      'Skiffs (75 Points)',
      '',
      'Aeldari',
      'Strike Force (2,000 Points)',
      '',
      'ALLIED UNITS',
      '',
      'Hornet [Legends] (75 Points)',
      '  • Allied from: Aeldari',
      '  • 1x Hornet',
      '',
      'Exported with Praetorium.gg v1.0.0',
      '',
    ].join('\n')
    const imported = importRosterFile({ file }, legends, undefined, null)
    expect(imported.units.map(({ entryId }) => entryId)).toEqual(['2f74-b5a1-d291-5623'])
  })
})

describe('the faction page of a rules version read from VS Data alone', () => {
  it('lists the book’s own datasheets at the addresses their pages print at, leaving its allies to the builder', async () => {
    const listed = await referenceFactionDatasheets(loaded, { catalogueId, query: '' })
    expect(listed.map((unit) => [unit.id, unit.slug])).toEqual([
      [intercessorSquad.entryId, 'intercessor-squad'],
      [`vs:${hero}`, 'test-hero'],
      [`vs:${reivers}`, 'test-reivers'],
    ])
    expect(unitsIn(loaded, catalogueId, '', { factionCards: true }).map((unit) => unit.id)).not.toContain(exaction.entryId)
  })
})

describe('the simulator of a rules version read from VS Data alone', () => {
  it('leaves out a datasheet its reference page lists but no VS pick fields', () => {
    const shelf = combatUnitsFor(loaded, null).find((book) => book.catalogueId === catalogueId)
    expect(shelf?.units.map((unit) => unit.id) ?? []).not.toContain(intercessorSquad.entryId)
  })
})

describe('the reference pages of a rules version read from VS Data alone', () => {
  // Black Templars' two Emperor's Champion datasheets, which the frozen map reads as one unit, and Chaos Space Marines'
  // own Rubric Marines, which it reads as the unit Thousand Sons prints under its own datasheet: the tree printed a page
  // at each, which saved lists open by those IDs.
  const blackTemplars = { catalogueId: '36d3-36bc-68dd-40ac', faction: 'black-templars' } as const
  const chaos = { catalogueId: 'c8da-e875-58f7-f6d6', faction: 'chaos-space-marines' } as const
  const thousandSons = { catalogueId: '1069-10ff-3ba9-873b', faction: 'thousand-sons' } as const
  const champion = { unit: 'black-templars.emperors-champion', entryId: 'ce18-4cb9-c844-c869', anointed: '6026-02a5-3a68-b768' } as const
  const rubrics = { unit: 'thousand-sons.rubric-marines', chaos: '25d1-b7e6-3f69-f764', own: '4b-186d-15aa-8749' } as const
  const unit = (id: string, name: string, faction: string, keyword: string) => ({
    unit: { [id]: record(name, { faction, factionKeywords: [keyword], keywords: ['INFANTRY', keyword], sizes: [1] }) },
    model: { [`${id}.model`]: record(name, { unit: id, min: 1, max: 1, wargear: {} }) },
  })
  const priced = (faction: string, id: string, name: string) => ({
    id: faction,
    detachments: [],
    units: [pricedUnit(id, name, 1, 100)],
  })
  const championRecords = unit(champion.unit, 'Emperor’s Champion', blackTemplars.faction, 'BLACK TEMPLARS')
  const rubricRecords = unit(rubrics.unit, 'Rubric Marines', thousandSons.faction, 'THOUSAND SONS')
  // A unit of Chaos Space Marines' own, which places its book (`vsDataBook`).
  const cultists = unit('chaos-space-marines.accursed-cultists', 'Accursed Cultists', chaos.faction, 'HERETIC ASTARTES')
  const released = vsOnlyLoaded({
    definitions: {
      faction: {
        [blackTemplars.faction]: record('Black Templars', { parent: spaceMarines.faction }),
        [chaos.faction]: record('Heretic Astartes', { allies: [{ units: [rubrics.unit] }] }),
        [thousandSons.faction]: record('Thousand Sons'),
      },
      detachment: {
        'chaos-space-marines.test-warband': record('Test Warband', { faction: chaos.faction }),
        'thousand-sons.test-cabal': record('Test Cabal', { faction: thousandSons.faction }),
      },
      unit: { ...championRecords.unit, ...rubricRecords.unit, ...cultists.unit },
      model: { ...championRecords.model, ...rubricRecords.model, ...cultists.model },
    },
    factions: [
      priced(blackTemplars.faction, champion.unit, 'Emperor’s Champion'),
      priced(thousandSons.faction, rubrics.unit, 'Rubric Marines'),
    ],
  })
  const read = { ...vsOnlyCatalogue(released), vs: vsCurrentOf(released.vsRoster!, VS_ONLY_RULES_VERSION) }
  /** The address a book prints a datasheet's page at, or null where it prints none. */
  const pageAt = (book: string, entryId: string) =>
    isReferenceDatasheet(read, book, entryId) ? (vsReferenceSlugsIn(read, book).get(entryId) ?? null) : null

  it('prints a page at each datasheet of a unit the book offers under two IDs, at the address the tree printed it', () => {
    // One VS Data unit, which the tree printed under the two names the frozen map keeps for its datasheets.
    expect([pageAt(blackTemplars.catalogueId, champion.entryId), pageAt(blackTemplars.catalogueId, champion.anointed)]).toEqual([
      'emperors-champion',
      'emperors-champion-anointed',
    ])
  })

  it('lists a unit held under two IDs by the one named as it, and says so beside its limit under the other', () => {
    const picker = pickerUnitsFor(read, null, blackTemplars.catalogueId, '')
    const price = calculateRosterPrice(
      { catalogueId: blackTemplars.catalogueId, detachmentIds: [], disposition: null, limit: 2000, units: [], includeUnitLimits: true },
      read,
      null,
    )!
    const both = (rows: readonly { id: string; listedAs?: string }[]) =>
      [champion.entryId, champion.anointed].map((id) => rows.find((row) => row.id === id)?.listedAs ?? null)
    expect([both(picker), both(price.unitLimits!)]).toEqual([
      [null, champion.entryId],
      [null, champion.entryId],
    ])
  })

  it('lists a unit it prints two pages for once in its datasheets, their count and search', async () => {
    const held = (ids: readonly string[]) => ids.filter((id) => id === champion.entryId || id === champion.anointed)
    const [faction] = factionIndexFor(read, null, new Set([blackTemplars.catalogueId])).factions
    const datasheets = await referenceFactionDatasheets(read, { catalogueId: blackTemplars.catalogueId, query: '' })
    const found = compiledGlobalSearchIndex(read, null, null, new Set([blackTemplars.catalogueId])).datasheets
    expect({
      datasheets: held(datasheets.map(({ id }) => id)),
      counted: faction!.references[0]!.datasheets - datasheets.length,
      found: found.filter(({ targetId }) => targetId === champion.unit).map(({ result }) => result.href),
      listedAs: faction!.listedAs,
    }).toEqual({
      datasheets: [champion.entryId],
      counted: 0,
      found: ['/factions/black-templars/datasheets/emperors-champion'],
      listedAs: { [champion.anointed]: champion.entryId },
    })
  })

  it('reads an address naming a unit by its other ID as its row, and leaves one two armies list by different IDs', () => {
    const [listed, other, elsewhere] = ['priest', 'shared-priest', 'guard-priest'].map((id) => ({ id, slug: id }))
    const sororitas = [listed!, { ...other!, listedAs: 'priest' }]
    const guard = [elsewhere!, { ...other!, listedAs: 'guard-priest' }]
    const addressed = (units: Parameters<typeof unitAddressing>[0]) => unitAddressing(units).read({ unit: 'shared-priest' }).unit
    expect([addressed(sororitas), addressed(guard), addressed([...sororitas, ...guard])]).toEqual([
      'priest',
      'guard-priest',
      'shared-priest',
    ])
  })

  it('names a datasheet in the picker by its page’s address, and reads an address its name once took a suffix in as it', () => {
    const units = unitsIn(read, blackTemplars.catalogueId, '', { nonMatchedPlay: true })
    expect(units.flatMap((each) => (each.id === champion.anointed ? [each.slug] : []))).toEqual([
      pageAt(blackTemplars.catalogueId, champion.anointed),
    ])
    expect(unitAddressing(units).read({ unit: 'emperors-champion-ce18-4cb' }).unit).toBe(champion.entryId)
  })

  it('prints a page at a book’s own datasheet of a unit another army’s book prints, and keeps that book’s', () => {
    expect(pageAt(chaos.catalogueId, rubrics.chaos)).toBe('rubric-marines')
    expect(pageAt(thousandSons.catalogueId, rubrics.own)).toBe('rubric-marines')
  })
})
