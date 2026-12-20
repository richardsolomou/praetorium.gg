import { describe, expect, it } from 'vitest'
import { unitsIn } from '../shared/cataloguePicker'
import { combatUnitsFor } from '../shared/combatUnits'
import { pickerUnitsFor } from '../shared/pickerUnits'
import { vsCurrentOf } from '../shared/vsCurrent'
import { referenceFactionDatasheets } from './referenceCatalogue'
import { gladiusTaskForce, intercessorSquad, spaceMarines, VS_ONLY_RULES_VERSION, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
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
          { id: reivers, name: 'Test Reivers', tiers: [{ copies: { from: 1 }, costs: [{ models: 5, points: 80 }] }] },
          { id: hero, name: 'Test Hero', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 100 }] }] },
        ],
      },
      {
        id: 'imperial-agents',
        detachments: [],
        units: [{ id: exaction.unit, name: 'Exaction Squad', tiers: [{ copies: { from: 1 }, costs: [{ models: 10, points: 90 }] }] }],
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

  it('prices each later copy of a datasheet its points table charges more for, with no Detachment chosen yet', () => {
    const squad = pickerUnitsFor(loaded, null, catalogueId, 'intercessor', 2000).find((unit) => unit.id === intercessorSquad.entryId)
    expect(squad).toMatchObject({ points: 85, laterCopyPoints: [95, 95, 95, 95, 95] })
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
