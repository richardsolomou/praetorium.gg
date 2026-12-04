import { describe, expect, it } from 'vitest'
import type { BuiltUnit, VsPick } from '../core/roster'
import type { CheckedUnit } from '../shared/vsDataLegality'
import { vsDataCheck } from '../shared/vsDataLegality'
import { buildPick, vsPickPrices } from '../shared/vsDataBuild'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { unitIdsIn } from '../shared/cataloguePicker'
import { vsCurrentOf } from '../shared/vsCurrent'
import { gladiusList, intercessorSquad, spaceMarines, VS_ONLY_RULES_VERSION, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const loaded = vsOnlyCatalogue()
const { entryId } = intercessorSquad

/** The pick built, priced and checked the way its list does, with nothing but VS Data to read. */
function fielded(vs: VsPick) {
  const built = buildPick(loaded, { entryId, vs }, gladiusList, {}, 'priced') as BuiltUnit & { vs: NonNullable<BuiltUnit['vs']> }
  const points = vsPickPrices(loaded, gladiusList, [{ entryId, vs: built.vs }]).get(0)
  const checked: CheckedUnit = {
    key: 0,
    entryId,
    name: 'Intercessor Squad',
    size: built.size,
    toggles: built.toggles,
    choices: built.choices,
    vs: built.vs.unit,
    ...(points === undefined ? {} : { points }),
  }
  const errors = vsDataCheck(loaded.vsRoster, gladiusList, [checked])?.errors
  return { built, points, errors }
}

describe('a native VS pick with no BSData definitions', () => {
  it('is added, priced and checked from VS Data alone', () => {
    expect(loaded.index.definitions.size).toBe(0)
    const pick = vsFirstPickOf(loaded, gladiusList, entryId)!
    expect(pick.models).toEqual({ [intercessorSquad.sergeant]: 1, [intercessorSquad.intercessor]: 4 })
    const { built, points, errors } = fielded(pick)
    expect(built.size.models).toBe(5)
    expect(points).toBe(85)
    expect(errors).toEqual([])
  })

  const launchers = (count: number): VsPick => ({
    models: { [intercessorSquad.sergeant]: 1, [intercessorSquad.intercessor]: 9 },
    options: { [intercessorSquad.wargearOption]: { [intercessorSquad.grenadeLauncher]: count } },
  })

  it('is refused an edit past its records’ cap, and allowed one at it', () => {
    const { built, points, errors } = fielded(launchers(3))
    expect(built.size.models).toBe(10)
    expect(points).toBe(170)
    expect(errors).toEqual([{ entryId, entryName: 'Intercessor Squad', message: 'takes at most 2 Grenade Launcher, has 3' }])
    expect(fielded(launchers(2)).errors).toEqual([])
  })

  it('is priced by a cost row a test supplies in place of the seed’s', () => {
    const priced = vsOnlyCatalogue(
      vsOnlyLoaded({
        factions: [
          {
            id: spaceMarines.faction,
            detachments: [],
            units: [
              {
                id: intercessorSquad.unit,
                name: 'Intercessor Squad',
                tiers: [{ copies: { from: 1 }, costs: [{ models: 5, points: 90 }] }],
              },
            ],
          },
        ],
      }),
    )
    const vs = vsFirstPickOf(priced, gladiusList, entryId)!
    const built = buildPick(priced, { entryId, vs }, gladiusList, {}, 'priced')!
    expect(vsPickPrices(priced, gladiusList, [{ entryId, vs: built.vs }]).get(0)).toBe(90)
  })
})

describe('the picker of a catalogue with no BSData definitions', () => {
  it('offers each unit by the entry ID saved lists hold, and one only VS Data defines by its unit', () => {
    const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
    // A squad VS Data adds that no catalogue datasheet stood for, so no frozen ID names it.
    const added = 'space-marines.test-reivers'
    const withAdded = vsOnlyCatalogue(
      vsOnlyLoaded({
        definitions: {
          unit: {
            [added]: record('Test Reivers', { faction: spaceMarines.faction, keywords: ['INFANTRY', 'ADEPTUS ASTARTES'], sizes: [5] }),
          },
          model: { [`${added}.reiver`]: record('Reiver', { unit: added, min: 5, max: 5, wargear: {} }) },
        },
        factions: [
          {
            id: spaceMarines.faction,
            detachments: [],
            units: [{ id: added, name: 'Test Reivers', tiers: [{ copies: { from: 1 }, costs: [{ models: 5, points: 80 }] }] }],
          },
        ],
      }),
    )
    const offered = unitIdsIn(withAdded, spaceMarines.catalogueId)
    expect(offered).toEqual([intercessorSquad.entryId, `vs:${added}`])
    // Each comes in as the builder adds it, a VS pick built from VS Data alone.
    const built = offered.map((id) => {
      const vs = vsFirstPickOf(withAdded, gladiusList, id)
      return vs && buildPick(withAdded, { entryId: id, vs }, gladiusList, {}, 'priced')?.vs?.size.models
    })
    expect(built).toEqual([5, 5])
  })

  it('offers an ally its frozen datasheet stands for once, by that datasheet', () => {
    const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
    // The Space Marines book offered the Exaction Squad as an ally under its own datasheet, which the frozen maps keep.
    const ally = 'imperial-agents.exaction-squad'
    const allied = vsOnlyLoaded({
      definitions: {
        faction: {
          [spaceMarines.faction]: record('Adeptus Astartes', { allies: [{ units: [ally] }] }),
          'imperial-agents': record('Imperial Agents'),
        },
        unit: { [ally]: record('Exaction Squad', { faction: 'imperial-agents', keywords: ['INFANTRY'], sizes: [10] }) },
        model: { [`${ally}.arbitrator`]: record('Arbitrator', { unit: ally, min: 10, max: 10, wargear: {} }) },
      },
      factions: [
        {
          id: 'imperial-agents',
          detachments: [],
          units: [{ id: ally, name: 'Exaction Squad', tiers: [{ copies: { from: 1 }, costs: [{ models: 10, points: 90 }] }] }],
        },
      ],
    })
    // On the current rules version, where an ally no datasheet of the book stands for is offered as `vs:<unit>`.
    const current = { ...vsOnlyCatalogue(allied), vs: vsCurrentOf(allied.vsRoster!, VS_ONLY_RULES_VERSION) }
    expect(unitIdsIn(current, spaceMarines.catalogueId)).toEqual([intercessorSquad.entryId, '12bb-705b-ca74-329a'])
  })
})
