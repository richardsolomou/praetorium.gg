import { describe, expect, it } from 'vitest'
import { type FrozenPick, frozenPickKey } from '../core/frozenPicks'
import type { RosterPick } from '../core/roster'
import { NO_IMPORT_NAMES } from '../shared/importNames'
import { calculateRosterPrice, calculateRosterTotals } from '../shared/pricing'
import { RETIRED_DATASHEET_NAME, SAVED_DATASHEET_UNAVAILABLE } from '../shared/retiredDatasheet'
import type { LoadedRules } from '../shared/rules'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { inBook } from '../shared/vsDataPoints'
import { gladiusList, intercessorSquad, pricedUnit, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded, withEarlier } from './vsOnly.fixtures'
import { record } from '../core/vsRecord.fixtures'

const loaded = vsOnlyCatalogue()
const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null }
const priced = (units: RosterPick[]) => calculateRosterPrice({ ...list, units }, loaded, null)!

const translated: RosterPick = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, gladiusList, intercessorSquad.entryId)! }
// Saved before VS Data, and never translated, so nothing builds it: its catalogue choices are all it holds.
const untranslated: RosterPick = { entryId: intercessorSquad.entryId, models: 10, choices: { 'saved-group': 'saved-option' } }

/** A kept record of `pick` as last built, named `name`, at `points`, holding `enhancements`. */
const keptAs = (pick: RosterPick, name: string, points: number, enhancements: string[] = []): FrozenPick => ({
  key: frozenPickKey(pick),
  rulesVersion: 'mfm-1-7',
  capturedAt: 1,
  name,
  points,
  models: 1,
  wargear: [],
  enhancements,
  upgrades: [],
  errors: [],
  combat: null,
})

describe('a saved pick VS Data cannot build, with no BSData definitions', () => {
  it('is unavailable, named by the VS Data unit its datasheet is, and still counts at VS Data’s price for its saved size', () => {
    const { points, units, errors } = priced([translated, untranslated])
    expect(units.map((unit) => [unit.key, unit.name, unit.points])).toEqual([[0, 'Intercessor Squad', 85]])
    // The squad of five the list fields, and the saved squad of ten VS Data prices at 170.
    expect(points).toBe(85 + 170)
    expect(errors).toEqual([
      { entryId: intercessorSquad.entryId, entryName: 'Intercessor Squad', message: SAVED_DATASHEET_UNAVAILABLE, picks: [1] },
    ])
  })

  it('counts at the nearest size VS Data prices where VS Data no longer fields its saved size', () => {
    expect([priced([{ ...untranslated, models: 4 }]).points, priced([{ ...untranslated, models: 12 }]).points]).toEqual([85, 170])
  })

  it('counts one kept as last built at its kept points alone, even where VS Data still prices its datasheet', () => {
    const frozen = keptAs(untranslated, 'Intercessor Squad', 160)
    // Beside it, a squad of five saved with no record counts at VS Data's price, 85.
    expect(priced([translated, { ...untranslated, frozen }, { ...untranslated, models: 5 }]).points).toBe(85 + 160 + 85)
  })

  it('counts a VS pick nothing builds at the size its models add up to', () => {
    // A VS pick saves no count of its own: its models are its size, here ten of a model this release no longer defines.
    const retired: RosterPick = {
      entryId: intercessorSquad.entryId,
      vs: { models: { 'space-marines.intercessor-squad.retired-marine': 10 }, options: {} },
    }
    expect(priced([retired]).points).toBe(170)
    // A translated pick keeps the count it was saved with before VS Data, which its models replace.
    expect(priced([{ ...retired, models: 5 }]).points).toBe(170)
  })

  it('counts each unbuilt copy as VS Data numbers it, by the unit its saved IDs stand for', () => {
    // A second copy costs more, and a second saved ID names the same unit, as an older catalogue file wrote it.
    const tiered = vsOnlyLoaded({
      factions: [
        {
          id: spaceMarines.faction,
          detachments: [],
          units: [
            {
              id: intercessorSquad.unit,
              name: 'Intercessor Squad',
              tiers: [
                { copies: { from: 1, to: 1 }, costs: [{ models: 10, points: 170 }] },
                { copies: { from: 2 }, costs: [{ models: 10, points: 200 }] },
              ],
            },
          ],
        },
      ],
    })
    const alias = 'legacy-intercessor-squad'
    const { vsRoster, vsPoints } = tiered
    const aliased = vsOnlyCatalogue({
      ...tiered,
      vsRoster: {
        ...vsRoster!,
        units: { ...vsRoster!.units, [alias]: inBook(vsRoster!.units, list.catalogueId, intercessorSquad.entryId)! },
      },
      vsPoints: {
        ...vsPoints!,
        units: { ...vsPoints!.units, [alias]: inBook(vsPoints!.units, list.catalogueId, intercessorSquad.entryId)! },
      },
    })
    const units = [untranslated, { ...untranslated, entryId: alias }]
    expect(calculateRosterPrice({ ...list, units }, aliased, null)!.points).toBe(170 + 200)
  })

  it('gives an unbuilt pick and a VS copy that builds their own copy numbers, whichever comes first', () => {
    const tiered = vsOnlyCatalogue(
      vsOnlyLoaded({
        factions: [
          {
            id: spaceMarines.faction,
            detachments: [],
            units: [
              {
                id: intercessorSquad.unit,
                name: 'Intercessor Squad',
                tiers: [
                  {
                    copies: { from: 1, to: 1 },
                    costs: [
                      { models: 5, points: 85 },
                      { models: 10, points: 170 },
                    ],
                  },
                  {
                    copies: { from: 2 },
                    costs: [
                      { models: 5, points: 100 },
                      { models: 10, points: 200 },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
    )
    const built: RosterPick = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(tiered, list, intercessorSquad.entryId)! }
    const price = (units: RosterPick[]) => calculateRosterPrice({ ...list, units }, tiered, null)!.points
    // The squad of ten saved first is the first copy at 170, so the five that build are the second at 100; and the reverse.
    expect([price([untranslated, built]), price([built, untranslated])]).toEqual([170 + 100, 85 + 200])
  })

  it('names a datasheet VS Data does not know as a retired unit', () => {
    expect(priced([{ entryId: 'retired-entry', models: 5 }]).errors.map((error) => error.entryName)).toEqual([RETIRED_DATASHEET_NAME])
  })

  /** The seed's Intercessor Squad as a release records it under `name`, Legends where `legends`. */
  const squadAs = (name: string, legends = false) =>
    vsOnlyLoaded({
      definitions: {
        unit: {
          [intercessorSquad.unit]: {
            name,
            data: {
              formatVersion: 2,
              faction: spaceMarines.faction,
              keywords: ['INFANTRY', 'IMPERIUM', 'ADEPTUS ASTARTES', 'INTERCESSOR SQUAD'],
              sizes: [5, 10],
              ...(legends ? { legends: true } : {}),
            },
          },
        },
      },
    })

  it('is named by the release it was saved in, as pricing reads it there', () => {
    const earlier = squadAs('Intercessor Squad of Old')
    const kept = withEarlier(loaded, earlier)
    const { errors } = calculateRosterPrice({ ...list, units: [{ ...untranslated, rulesVersion: 'earlier' }] }, kept, null)!
    expect(errors.map((error) => error.entryName)).toEqual(['Intercessor Squad of Old'])
  })

  it('marks a Legends unit as Legends', () => {
    const legends = vsOnlyCatalogue(squadAs('Intercessor Squad', true))
    const { errors } = calculateRosterPrice({ ...list, units: [untranslated] }, legends, null)!
    expect(errors.map((error) => error.entryName)).toEqual(['Intercessor Squad [Legends]'])
  })
})

describe('a saved pick nothing builds, beside the picks it joins', () => {
  it('is named in the list’s attachment checks as its saved change names it, never by its ID', () => {
    const { errors } = priced([
      translated,
      { ...untranslated, attachedTo: 0 },
      { ...untranslated, frozen: keptAs(untranslated, 'Tomb Crawlers', 50), attachedTo: 0 },
    ])
    const named = errors.filter((error) => !error.message.startsWith('this saved') && !error.message.startsWith('a saved'))
    expect(named.length).toBeGreaterThan(0)
    expect(named.map((error) => error.entryName)).not.toContain(intercessorSquad.entryId)
    expect(new Set(named.map((error) => error.entryName))).toEqual(new Set(['Intercessor Squad', 'Tomb Crawlers']))
  })

  // A host nothing builds is named as its saved change names it.
  it.each([
    ['a host VS Data builds', translated],
    ['a host nothing builds', untranslated],
  ])('counts the Enhancements kept joiners’ records hold towards the one of %s', (_, joined) => {
    const joiner = (enhancement: string) => ({ ...untranslated, frozen: keptAs(untranslated, 'Captain', 80, [enhancement]), attachedTo: 0 })
    const { errors } = priced([joined, joiner('Artificer Armour'), joiner('The Honour Vehement')])
    expect(errors).toContainEqual({
      entryId: intercessorSquad.entryId,
      entryName: 'Intercessor Squad',
      message: 'has 2 enhancements, but a unit, attached or not, can have only one',
      waivable: true,
    })
  })

  it('names a retired joiner in the attachment checks as the rules version it was saved in named it', () => {
    // BSData's name for a stored ID VS Data does not know, which the list's checks would otherwise call a retired unit.
    const datasheetNames = new Map([['retired-entry', ['Sagittarum Custodians']]])
    const rules = {
      factionKeys: new Map(),
      detachmentReferences: new Map(),
      detachmentDetails: new Map(),
      importNames: { ...NO_IMPORT_NAMES, datasheetNames },
    } as Partial<LoadedRules> as LoadedRules
    const units = [translated, { entryId: 'retired-entry', attachedTo: 0 }]
    const { errors } = calculateRosterPrice({ ...list, units }, loaded, rules)!
    const named = errors.filter((error) => !error.message.startsWith('this saved') && !error.message.startsWith('a saved'))
    expect(named.map((error) => error.entryName)).toContain('Sagittarum Custodians')
  })
})

describe('a pick VS Data builds but prices at none of its sizes', () => {
  const culexus = 'imperial-agents.culexus-assassin'
  const grenadiers = 'astra-militarum.death-korps-grenadier-squad'
  // Each fields one size and is priced only at another, so VS Data has no price for the pick as built.
  const unpriced = vsOnlyCatalogue(
    vsOnlyLoaded({
      definitions: {
        faction: {
          [spaceMarines.faction]: record('Adeptus Astartes', { allies: [{ units: [culexus] }] }),
          'imperial-agents': record('Imperial Agents'),
          'astra-militarum': record('Astra Militarum'),
        },
        unit: {
          [culexus]: record('Culexus Assassin', { faction: 'imperial-agents', keywords: ['INFANTRY'], sizes: [1] }),
          [grenadiers]: record('Death Korps Grenadier Squad', {
            faction: 'astra-militarum',
            keywords: ['INFANTRY'],
            sizes: [10],
            legends: true,
          }),
        },
        model: {
          [`${culexus}.assassin`]: record('Culexus Assassin', { unit: culexus, min: 1, max: 1, wargear: {} }),
          [`${grenadiers}.grenadier`]: record('Grenadier', { unit: grenadiers, min: 10, max: 10, wargear: {} }),
        },
      },
      factions: [
        {
          id: 'imperial-agents',
          detachments: [],
          units: [pricedUnit(culexus, 'Culexus Assassin', 2, 170)],
        },
        {
          id: 'astra-militarum',
          detachments: [],
          units: [pricedUnit(grenadiers, 'Death Korps Grenadier Squad', 5, 55)],
        },
      ],
    }),
  )
  const cases: { shape: string; list: Omit<typeof list, 'catalogueId'> & { catalogueId: string }; pick: RosterPick }[] = [
    {
      shape: 'an allied unit',
      list,
      pick: { entryId: '7d1f-8b11-13e0-1216', vs: { models: { [`${culexus}.assassin`]: 1 }, options: {} } },
    },
    {
      shape: 'a Legends unit',
      list: { ...list, catalogueId: 'b0ae-12a5-c84-ea45', detachmentIds: [] },
      pick: { entryId: 'f798-9d17-25ab-65af', vs: { models: { [`${grenadiers}.grenadier`]: 10 }, options: {} } },
    },
  ]

  it.each(cases)('is never free in a legal list, as $shape', ({ list: own, pick }) => {
    const price = calculateRosterPrice({ ...own, units: [pick] }, unpriced, null)!
    expect(price.errors.map((error) => error.message)).toContainEqual(expect.stringMatching(/no points cost/))
    // Nor does it carry a printed cost for a customisation's points to total against (`UnitPoints`).
    expect(price.units[0]).not.toHaveProperty('printedPoints')
    expect(calculateRosterTotals({ ...own, units: [pick] }, unpriced, null)).toBeNull()
  })

  it.each(cases)('counts at nothing beside a kept record, which never says its VS size, as $shape', ({ list: own, pick }) => {
    // The record's key reads the pick's datasheet and saved count, never its VS models, so it matches a resized pick too.
    const kept = { ...pick, frozen: keptAs(pick, 'Kept', 85) }
    const price = calculateRosterPrice({ ...own, units: [kept] }, unpriced, null)!
    expect([price.points, price.units.map((unit) => unit.points)]).toEqual([0, [0]])
    expect(price.errors.map((error) => error.message)).toContainEqual(expect.stringMatching(/no points cost/))
    expect(calculateRosterTotals({ ...own, units: [kept] }, unpriced, null)).toBeNull()
  })
})
