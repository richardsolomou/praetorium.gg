import { describe, expect, it } from 'vitest'
import { reserveSelectorsIn } from '../shared/textFacts'
import { factsKey } from '../core/textFacts'
import { textToken } from '../core/sourceText'
import type { FormatRuleId, OptionalRuleId } from '../core/battle'
import type { SelectionEntry } from '../core/catalogue'
import {
  calculateRosterAssessment,
  calculateRosterPrice,
  calculateRosterTotals,
  findEnhancementDescription,
  savedRosterPriceInput,
  resolveDisposition,
} from '../shared/pricing'
import { heldWargear } from '../shared/heldWargear'
import { deploymentRules } from '../shared/rosterDeployment'
import { isCatalogueSelfContradiction, kotcViolations } from '../shared/formatRestrictions'
import { descriptionKey } from '../shared/datacards'
import { vsRosterData, vsRosterDefinitions } from '../shared/vsDataLegality'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { rosterUseProblem } from '../core/rosterLegality'
import { loadoutPicks } from '../core/rosterCopies'
import { bookOf, categories, enhancement, points as pointsCost, shelfOf } from './catalogue.fixtures'
import type { LoadedRules } from '../shared/rules'
import { NO_IMPORT_NAMES } from '../shared/importNames'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { RosterPick } from '../core/roster'
import { type VsPointsIndex, vsPointsIndex } from '../shared/vsDataPoints'
import { routeSlug } from '../core/slug'
import { normalisePicks } from '../client/features/rosters/rosterPicks'

const cappedLord = (id: string, name: string) => ({
  id,
  name,
  type: 'unit' as const,
  selectionEntries: [
    {
      id: `${id}-body`,
      name,
      type: 'model' as const,
      costs: pointsCost(100),
      constraints: [
        { id: `${id}-body-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' },
        { id: `${id}-body-max`, type: 'max' as const, value: 1, field: 'selections', scope: 'parent' },
      ],
    },
  ],
  constraints: [{ id: `${id}-max`, type: 'max' as const, value: 3, field: 'selections', scope: 'force', includeChildSelections: true }],
  modifiers: [
    {
      type: 'set' as const,
      field: `${id}-max`,
      value: 2,
      conditions: [{ type: 'atLeast' as const, value: 1, field: 'selections', scope: 'force', childId: 'incursion', shared: true }],
    },
  ],
})

/** VS Data's points for Detachments alone, by BSData option ID: each one's name and Detachment points. */
const vsDetachmentPoints = (dp: Record<string, [string, number]>): VsPointsIndex => ({
  books: {},
  factions: {},
  units: {},
  detachments: Object.fromEntries(
    Object.entries(dp).map(([id, [name, points]]) => [id, { faction: 'host', name, dp: points, enhancements: [] }]),
  ),
})

const rulesWithout = {
  factionKeys: new Map(),
  detachmentReferences: new Map(),
  detachmentDetails: new Map(),
} as Partial<LoadedRules> as LoadedRules

it('prices a saved fixed composition after resizing its equipped models', () => {
  const loaded = bookOf({
    selectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'composition',
            name: 'Unit Composition',
            defaultSelectionEntryId: 'size-2',
            constraints: [
              { id: 'composition-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
              { id: 'composition-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [2, 3].map((count) => ({
              id: `size-${count}`,
              name: `${count} models`,
              type: 'upgrade',
              costs: pointsCost(count * 90),
              selectionEntries: [
                {
                  id: `body-${count}`,
                  name: 'Body',
                  type: 'model',
                  collective: true,
                  constraints: [
                    { id: `body-${count}-min`, type: 'min', value: count, field: 'selections', scope: 'parent' },
                    { id: `body-${count}-max`, type: 'max', value: count, field: 'selections', scope: 'parent' },
                  ],
                  selectionEntryGroups: [
                    {
                      id: `weapons-${count}`,
                      name: 'Weapons',
                      defaultSelectionEntryId: `spear-${count}`,
                      constraints: [
                        { id: `weapons-${count}-min`, type: 'min', value: 1, field: 'selections', scope: 'parent' },
                        { id: `weapons-${count}-max`, type: 'max', value: 1, field: 'selections', scope: 'parent' },
                      ],
                      selectionEntries: ['spear', 'axe'].map((name) => ({
                        id: `${name}-${count}`,
                        name,
                        type: 'upgrade',
                        collective: true,
                      })),
                    },
                  ],
                },
              ],
            })),
          },
        ],
      },
    ],
  })
  const priced = calculateRosterPrice(
    {
      catalogueId: 'cat',
      detachmentIds: [],
      disposition: null,
      waivedRules: ['warlord'],
      limit: 2000,
      units: [
        {
          entryId: 'squad',
          models: 3,
          choices: { composition: 'size-2' },
          spreads: { 'composition/size-2/body-2/weapons-2': { 'spear-2': 0, 'axe-2': 2 } },
        },
      ],
    },
    loaded,
    rulesWithout,
  )
  expect(priced).toMatchObject({ points: 270, errors: [] })
})

it('says which priced units it named only by their entry ID, and not one whose own name matches its ID', () => {
  const loaded = bookOf({
    selectionEntries: [
      { id: 'squad', name: 'squad', type: 'unit', costs: pointsCost(50) },
      // A catalogue entry built without a name of its own, which pricing then names by its ID.
      { id: 'lost', type: 'unit', costs: pointsCost(60) },
    ],
  })
  const priced = calculateRosterPrice(
    { catalogueId: 'cat', detachmentIds: [], disposition: null, limit: 2_000, units: [{ entryId: 'squad' }, { entryId: 'lost' }] },
    loaded,
    rulesWithout,
  )
  expect(priced?.units.map(({ name, unnamed }) => ({ name, unnamed }))).toEqual([
    { name: 'squad', unnamed: undefined },
    { name: 'lost', unnamed: true },
  ])
})

it('marks a saved datasheet missing from the new source as illegal', () => {
  const loaded = bookOf({ selectionEntries: [{ id: 'current', name: 'Current unit', type: 'model', costs: pointsCost(50) }] })
  const priced = calculateRosterPrice(
    { catalogueId: 'cat', detachmentIds: [], disposition: null, limit: 2_000, units: [{ entryId: 'retired' }] },
    loaded,
    rulesWithout,
  )
  expect(priced?.errors).toContainEqual({
    entryId: 'retired',
    entryName: 'A retired unit',
    message: 'this saved datasheet is no longer available; choose a current unit',
    picks: [0],
  })
})

it('names a saved datasheet no rules version defines as the rules version it was saved in named it, never by its ID', () => {
  const loaded = bookOf({ selectionEntries: [{ id: 'current', name: 'Current unit', type: 'model', costs: pointsCost(50) }] })
  // BSData's names for each stored ID, newest last; an earlier rules version keeps its own under its prefix.
  const datasheetNames = new Map([
    ['retired', ['Sagittarum Guard', 'Sagittarum Custodians']],
    ['version-a~older', ['Vexilus Praetor']],
  ])
  const rules = { ...rulesWithout, importNames: { ...NO_IMPORT_NAMES, datasheetNames } } as LoadedRules
  const names = (entryId: string) =>
    calculateRosterPrice(
      { catalogueId: 'cat', detachmentIds: [], disposition: null, limit: 2_000, units: [{ entryId }] },
      loaded,
      rules,
    )?.errors.find((error) => error.entryId === entryId)?.entryName
  expect([names('retired'), names('older'), names('unknown')]).toEqual(['Sagittarum Custodians', 'Vexilus Praetor', 'A retired unit'])
})

it('names a retired datasheet by the rules version its pick was saved in, and by none where other versions disagree', () => {
  const loaded = bookOf({ selectionEntries: [{ id: 'current', name: 'Current unit', type: 'model', costs: pointsCost(50) }] })
  // The same stored ID named differently in the base names and two earlier rules versions, as BSData's names can be.
  const datasheetNames = new Map([
    ['sicaran', ['Sicaran Battle Tank']],
    ['version-a~sicaran', ['Sicaran Venator']],
    ['version-b~sicaran', ['Sicaran Punisher']],
    ['version-a~kept', ['Kept Squad']],
    ['version-b~kept', ['Kept Squad']],
    ['version-a~split', ['Split Squad']],
    ['version-b~split', ['Parted Squad']],
  ])
  const rules = { ...rulesWithout, importNames: { ...NO_IMPORT_NAMES, datasheetNames } } as LoadedRules
  const names = (units: RosterPick[]) =>
    calculateRosterPrice({ catalogueId: 'cat', detachmentIds: [], disposition: null, limit: 2_000, units }, loaded, rules)?.errors.map(
      (error) => error.entryName,
    )
  expect([
    names([{ entryId: 'sicaran', rulesVersion: 'version-a' }]),
    names([{ entryId: 'sicaran', rulesVersion: 'version-b' }]),
    names([{ entryId: 'kept' }]),
    names([{ entryId: 'split' }]),
  ]).toEqual([['Sicaran Venator'], ['Sicaran Punisher'], ['Kept Squad'], ['A retired unit']])
})

it('names a datasheet saved in the base rules version by the base names, over the loaded version’s', () => {
  // The base version's names are stored under bare IDs; the loaded version only where it names an ID differently.
  const datasheetNames = new Map([
    ['basecase', ['Base Name']],
    ['loaded-edition~basecase', ['Loaded Name']],
  ])
  const loaded = {
    ...bookOf({ selectionEntries: [{ id: 'current', name: 'Current unit', type: 'model', costs: pointsCost(50) }] }),
    edition: { id: 'loaded-edition' },
  } as unknown as LoadedCatalogue
  const rules = { ...rulesWithout, importNames: { ...NO_IMPORT_NAMES, datasheetNames } } as LoadedRules
  const priced = calculateRosterPrice(
    { catalogueId: 'cat', detachmentIds: [], disposition: null, limit: 2_000, units: [{ entryId: 'basecase', rulesVersion: 'mfm-1-6' }] },
    loaded,
    rules,
  )
  expect(priced?.errors.map((error) => error.entryName)).toEqual(['Base Name'])
})

it('keeps each unbuilt copy of a datasheet to its own pick and name, and says a shared name once', () => {
  const loaded = bookOf({ selectionEntries: [{ id: 'current', name: 'Current unit', type: 'model', costs: pointsCost(50) }] })
  const datasheetNames = new Map([
    ['version-a~sicaran', ['Sicaran Venator']],
    ['version-b~sicaran', ['Sicaran Punisher']],
    ['kept', ['Kept Squad']],
  ])
  const rules = { ...rulesWithout, importNames: { ...NO_IMPORT_NAMES, datasheetNames } } as LoadedRules
  const units: RosterPick[] = [
    { entryId: 'sicaran', rulesVersion: 'version-b' },
    { entryId: 'sicaran', rulesVersion: 'version-a' },
    { entryId: 'kept' },
    { entryId: 'kept' },
  ]
  const priced = calculateRosterPrice({ catalogueId: 'cat', detachmentIds: [], disposition: null, limit: 2_000, units }, loaded, rules)
  expect(priced?.errors.map((error) => [error.entryName, 'picks' in error ? error.picks : undefined])).toEqual([
    ['Sicaran Punisher', [0]],
    ['Sicaran Venator', [1]],
    ['Kept Squad', [2, 3]],
  ])
})

describe('saved counts a unit no longer allows', () => {
  const loaded = bookOf({
    selectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntryGroups: [
          {
            id: 'troopers',
            name: 'Troopers',
            defaultSelectionEntryId: 'trooper',
            constraints: [
              { id: 'troopers-min', type: 'min', value: 4, field: 'selections', scope: 'parent' },
              { id: 'troopers-max', type: 'max', value: 9, field: 'selections', scope: 'parent' },
            ],
            selectionEntries: [
              { id: 'trooper', name: 'Trooper', type: 'model', costs: pointsCost(10) },
              {
                id: 'gunner',
                name: 'Gunner',
                type: 'model',
                costs: pointsCost(10),
                constraints: [{ id: 'gunner-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              },
            ],
          },
        ],
      },
      {
        id: 'captain',
        name: 'Captain',
        type: 'model',
        costs: pointsCost(80),
        selectionEntryGroups: [
          {
            id: 'relic',
            name: 'Relic',
            constraints: [{ id: 'relic-max', type: 'max', value: 0, field: 'selections', scope: 'parent' }],
            selectionEntries: [{ id: 'blade', name: 'Relic blade', type: 'upgrade' }],
          },
        ],
      },
    ],
  })
  const errorsOf = (pick: RosterPick) =>
    calculateRosterPrice(
      { catalogueId: 'cat', detachmentIds: [], disposition: null, waivedRules: ['warlord'], limit: 2_000, units: [pick] },
      loaded,
      rulesWithout,
    )?.errors.map((error) => error.message)

  it('reports a saved unit size the unit can no longer field', () => {
    expect(errorsOf({ entryId: 'squad', models: 12 })).toEqual(['the saved unit size of 12 models is no longer available; it now has 9'])
  })

  it('reports saved models of one kind beyond what the unit can hold at any size', () => {
    expect(errorsOf({ entryId: 'squad', models: 9, spreads: { troopers: { trooper: 12 } } })).toEqual([
      'the saved 12× Trooper is no longer available; it now has 9',
    ])
  })

  it('keeps quiet about counts remembered from a larger squad that the unit can still hold', () => {
    expect(errorsOf({ entryId: 'squad', models: 5, spreads: { troopers: { trooper: 8 } } })).toEqual([])
  })

  it('keeps quiet about a count other saved models take the places of', () => {
    expect(errorsOf({ entryId: 'squad', models: 9, spreads: { troopers: { trooper: 9, gunner: 1 } } })).toEqual([])
  })

  it('reports a saved choice from a group the data now closes', () => {
    expect(errorsOf({ entryId: 'captain', choices: { relic: 'blade' } })).toEqual([
      'a saved choice is no longer available; reselect this unit’s options',
    ])
  })
})

it('marks an old selected wargear option as illegal instead of silently dropping it', () => {
  const loaded = bookOf({ selectionEntries: [{ id: 'current', name: 'Current unit', type: 'model', costs: pointsCost(50) }] })
  const priced = calculateRosterPrice(
    { catalogueId: 'cat', detachmentIds: [], disposition: null, limit: 2_000, units: [{ entryId: 'current', choices: { old: 'weapon' } }] },
    loaded,
    rulesWithout,
  )
  expect(priced?.errors).toContainEqual({
    entryId: 'current',
    entryName: 'Current unit',
    message: 'a saved choice is no longer available; reselect this unit’s options',
    unavailable: [{ pickIndex: 0, entryId: 'current', kind: 'choice', key: 'old', optionId: 'weapon' }],
  })
})

describe('the enhancements an army may hold', () => {
  const bearer = (id: string, name: string) => ({
    id,
    name,
    type: 'model' as const,
    costs: pointsCost(80),
    selectionEntries: [
      {
        id: `${id}-relic`,
        name: `${name}'s relic`,
        type: 'upgrade' as const,
        costs: enhancement(),
        constraints: [{ id: `${id}-relic-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }],
      },
    ],
  })
  const loaded = bookOf({
    selectionEntries: ['one', 'two', 'three', 'four', 'five'].map((word, at) => bearer(`lord-${at}`, `Lord ${word}`)),
  })
  const errorsFor = (bearers: number, limit: number) =>
    calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        waivedRules: ['warlord'],
        limit,
        units: Array.from({ length: bearers }, (_, at) => ({ entryId: `lord-${at}` })),
      },
      loaded,
      rulesWithout,
    )?.errors
  // The builder shows it as "Enhancements: allow at most …", the army's and no unit's.
  const overCap = (allowed: number, held: number) => ({
    entryId: 'enhancements',
    entryName: 'Enhancements',
    message: `allow at most ${allowed} in an army, has ${held}`,
  })

  it('is two in an Incursion army', () => {
    expect([errorsFor(2, 1_000), errorsFor(3, 1_000)]).toEqual([[], [overCap(2, 3)]])
  })

  it('is four in a Strike Force army', () => {
    expect([errorsFor(4, 2_000), errorsFor(5, 2_000)]).toEqual([[], [overCap(4, 5)]])
  })

  // The army limit's errors and King of the Colosseum's own Enhancement rule, whatever else either raises.
  const enhancementMessages = (errors: readonly { entryId: string; message: string }[] = []) =>
    errors.flatMap((error) =>
      error.entryId === 'enhancements' || (error.entryId === 'kotc' && error.message.includes('Enhancements')) ? [error.message] : [],
    )

  it('is two at King of the Colosseum, said once where VS Data cannot place the list', () => {
    const priced = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        waivedRules: ['warlord'],
        limit: 600,
        units: Array.from({ length: 5 }, (_, at) => ({ entryId: `lord-${at}` })),
      },
      loaded,
      rulesWithout,
    )
    expect(enhancementMessages(priced?.errors)).toEqual(['allows at most 2 Enhancements, has 5'])
  })

  it('is two at King of the Colosseum where VS Data places the list but records no such size', () => {
    const size = (name: string, points: number, enhancements: number) => ({ name, data: { formatVersion: 2, points, enhancements } })
    const vsRoster = vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { host: { name: 'Host', data: { formatVersion: 2 } } },
          detachment: { 'host.guard': { name: 'Guard', data: { formatVersion: 2, faction: 'host' } } },
          unit: { 'host.lord': { name: 'Lord one', data: { formatVersion: 2, faction: 'host', keywords: ['CHARACTER'], sizes: [1] } } },
          'battle-size': { incursion: size('Incursion', 1000, 2), 'strike-force': size('Strike Force', 2000, 4) },
        },
      },
      { books: { cat: 'host' }, detachments: {}, units: { 'lord-0': 'host.lord' }, enhancements: {} },
      null,
      (id) => (id === 'lord-0' ? 'Lord one' : undefined),
    )
    const priced = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        waivedRules: ['warlord'],
        limit: 600,
        units: Array.from({ length: 3 }, (_, at) => ({ entryId: `lord-${at}` })),
      },
      { ...loaded, vsRoster },
      rulesWithout,
    )
    expect(enhancementMessages(priced?.errors)).toEqual(['allows at most 2 Enhancements, has 3'])
  })
})

describe('a custom points budget beside the battle size', () => {
  const lord = (id: string) => ({
    id,
    name: `Lord ${id}`,
    type: 'model' as const,
    costs: pointsCost(300),
    selectionEntries: [
      {
        id: `${id}-relic`,
        name: 'Relic',
        type: 'upgrade' as const,
        costs: enhancement(),
        constraints: [{ id: `${id}-relic-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }],
      },
    ],
  })
  const loaded = bookOf({ selectionEntries: ['a', 'b', 'c', 'd'].map(lord) })
  const roster = { limit: 2_000, pointsBudget: 1_000 }
  const priced = calculateRosterPrice(
    {
      catalogueId: 'cat',
      detachmentIds: [],
      disposition: null,
      waivedRules: ['warlord'],
      limit: roster.limit,
      units: ['a', 'b', 'c', 'd'].map((entryId) => ({ entryId })),
    },
    loaded,
    rulesWithout,
  )!

  it('keeps the battle size’s enhancement limit when the budget is a smaller size’s total', () => {
    expect(priced.errors).toEqual([])
  })

  it('judges the points against the budget rather than the battle size', () => {
    expect([priced.points, rosterUseProblem(priced, roster)?.kind]).toEqual([1_200, 'over-limit'])
  })
})

describe('the army Warlord', () => {
  const loaded = bookOf({
    selectionEntries: [
      {
        id: 'captain',
        name: 'Captain',
        type: 'unit',
        costs: pointsCost(80),
        selectionEntries: [{ id: 'captain-warlord', name: 'Warlord', type: 'upgrade' }],
      },
    ],
  })
  const errorsFor = (warlords: number[], waivedRules: FormatRuleId[] = []) =>
    calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        waivedRules,
        limit: 2_000,
        units: [0, 1].map((at) => ({ entryId: 'captain', toggles: { 'captain-warlord': warlords.includes(at) ? 1 : 0 } })),
      },
      loaded,
      rulesWithout,
    )?.errors.map((error) => `${error.entryName} ${error.message}`)

  it('is required in every battle size', () => {
    expect(errorsFor([])).toEqual(['Army needs a Warlord'])
  })

  it('is one unit, never two', () => {
    expect(errorsFor([0, 1])).toEqual(['Army needs exactly 1 Warlord, has 2'])
  })

  it('is satisfied by one named Warlord', () => {
    expect(errorsFor([1])).toEqual([])
  })

  it('is not asked of a list with nothing that could be one', () => {
    const squads = bookOf({ selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit', costs: pointsCost(80) }] })
    expect(
      calculateRosterPrice(
        { catalogueId: 'cat', detachmentIds: [], disposition: null, waivedRules: [], limit: 2_000, units: [{ entryId: 'squad' }] },
        squads,
        rulesWithout,
      )?.errors,
    ).toEqual([])
  })

  it('can be waived for a table that plays without one', () => {
    expect(errorsFor([], ['warlord'])).toEqual([])
  })
})

describe('a datasheet capped by the battle size', () => {
  const priceCopies = (loaded: ReturnType<typeof bookOf>, limit: number, units: { entryId: string; catalogueId?: string }[]) =>
    calculateRosterPrice(
      { catalogueId: 'cat', detachmentIds: [], disposition: null, waivedRules: ['warlord'], limit, units },
      loaded,
      rulesWithout,
    )?.errors.map((error) => error.message)

  it('allows the smaller game fewer copies than the larger one', () => {
    const loaded = bookOf({ selectionEntries: [cappedLord('lord', 'Warlord')] })
    const three = [{ entryId: 'lord' }, { entryId: 'lord' }, { entryId: 'lord' }]

    expect(priceCopies(loaded, 2_000, three)).toEqual([])
    expect(priceCopies(loaded, 1_000, three)).toEqual(['allows at most 2, has 3'])
  })

  it('reports a cap written on the datasheet category', () => {
    const loaded = bookOf({
      categoryEntries: [
        {
          id: 'lord-category',
          name: 'Warlord',
          constraints: [{ id: 'lord-category-max', type: 'max', value: 3, field: 'selections', scope: 'force' }],
          modifiers: [
            {
              type: 'set',
              field: 'lord-category-max',
              value: 1,
              conditions: [{ type: 'atLeast', value: 1, field: 'selections', scope: 'force', childId: 'incursion' }],
            },
          ],
        },
      ],
      selectionEntries: [{ id: 'lord', name: 'Warlord', type: 'unit', categoryLinks: [{ id: 'lord-link', targetId: 'lord-category' }] }],
    })
    const three = [{ entryId: 'lord' }, { entryId: 'lord' }, { entryId: 'lord' }]

    expect(priceCopies(loaded, 1_000, three)).toEqual(['allows at most 1, has 3'])
  })

  it('says VS Data’s copy limit in place of the catalogue’s where both find it broken, and the catalogue’s where only it does', () => {
    const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
    // The catalogue allows two Lords at Incursion; VS Data allows `perRoster`.
    const withVsLimit = (perRoster: number) => ({
      ...bookOf({ selectionEntries: [cappedLord('lord', 'Lord')] }),
      vsRoster: vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            // VS Data places a book only where its faction files a Detachment.
            detachment: { 'host.guard': record('Guard', { faction: 'host' }) },
            unit: { 'host.lord': record('Lord', { faction: 'host', keywords: ['CHARACTER'], sizes: [1], perRoster }) },
            model: { 'host.lord.lord': record('Lord', { unit: 'host.lord', min: 1, max: 1, wargear: {} }) },
          },
        },
        { books: { cat: 'host' }, detachments: {}, units: { lord: 'host.lord' }, enhancements: {} },
        null,
        (id) => (id === 'lord' ? 'Lord' : undefined),
      ),
    })
    // What is said about the Lords, not the army's Detachments or Warlord.
    const lordErrors = (loaded: ReturnType<typeof withVsLimit>) =>
      calculateRosterPrice(
        {
          catalogueId: 'cat',
          detachmentIds: [],
          disposition: null,
          waivedRules: ['warlord'],
          limit: 1_000,
          units: [{ entryId: 'lord' }, { entryId: 'lord' }, { entryId: 'lord' }],
        },
        loaded,
        rulesWithout,
      )?.errors.flatMap((error) => (error.entryName === 'Lord' ? [error.message] : []))

    expect([lordErrors(withVsLimit(1)), lordErrors(withVsLimit(3))]).toEqual([['is limited to 1 per roster'], ['allows at most 2, has 3']])
  })

  it('keeps cached unit builds scoped to their battle size', () => {
    const loaded = bookOf({ selectionEntries: [cappedLord('lord', 'Warlord')] })
    const units = [{ entryId: 'lord' }, { entryId: 'lord' }, { entryId: 'lord' }]
    const cache: NonNullable<Parameters<typeof calculateRosterAssessment>[3]> = new Map()
    const assess = (limit: number) =>
      calculateRosterAssessment(
        { catalogueId: 'cat', detachmentIds: [], disposition: null, waivedRules: ['warlord'], limit, units },
        loaded,
        rulesWithout,
        cache,
      )

    assess(2_000)
    expect(assess(1_000)?.errors.map((error) => error.message)).toEqual(['allows at most 2, has 3'])
  })

  it('caps an ally in its own force by the same battle size', () => {
    // An allied book is a force of its own, and a force that is not told the battle
    // size reads the largest game's cap.
    const loaded = shelfOf({ selectionEntries: [cappedLord('lord', 'Warlord')] }, { selectionEntries: [cappedLord('ally', 'Ally')] })
    const three = [
      { entryId: 'ally', catalogueId: 'cat-1' },
      { entryId: 'ally', catalogueId: 'cat-1' },
      { entryId: 'ally', catalogueId: 'cat-1' },
    ]

    expect(priceCopies(loaded, 2_000, three)).toEqual([])
    expect(priceCopies(loaded, 1_000, three)).toEqual(['allows at most 2, has 3'])
  })
})

describe('a limit the catalogue breaks inside a unit', () => {
  // A composed unit holding two of something capped at one is the catalogue
  // contradicting itself; four of that unit where the roster may hold three is the
  // player, and the two must not be silenced together.
  const loaded = bookOf({
    selectionEntries: [
      {
        id: 'kill-team',
        name: 'Kill Team',
        type: 'unit',
        costs: pointsCost(100),
        constraints: [{ id: 'team-max', type: 'max', value: 3, field: 'selections', scope: 'force', includeChildSelections: true }],
        selectionEntries: [
          {
            id: 'rifle',
            name: 'Exchange rifle',
            type: 'upgrade',
            constraints: [
              { id: 'rifle-min', type: 'min', value: 2, field: 'selections', scope: 'parent' },
              { id: 'rifle-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
            ],
          },
        ],
      },
    ],
  })
  const errorsFor = (copies: number) =>
    calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        waivedRules: ['warlord'],
        limit: 2_000,
        units: Array.from({ length: copies }, () => ({ entryId: 'kill-team' })),
      },
      loaded,
      rulesWithout,
    )?.errors.map((error) => error.message)

  it('says nothing about the composition the player did not choose', () => {
    expect(errorsFor(1)).toEqual([])
  })

  it('still reports how many of the datasheet the roster may hold', () => {
    expect(errorsFor(4)).toEqual(['allows at most 3, has 4'])
  })
})

describe('force disposition', () => {
  it('does not price a saved roster with a detachment no longer offered by its faction as legal', () => {
    const loaded = bookOf({ selectionEntries: [{ id: 'unit', name: 'Unit', type: 'unit' }] })

    expect(
      calculateRosterPrice(
        { catalogueId: 'cat', detachmentIds: ['retired-detachment'], disposition: null, limit: 2_000, units: [] },
        loaded,
        rulesWithout,
      )?.detachmentError,
    ).toBe('This roster has a detachment that is no longer available. Choose a current detachment.')
  })

  it('does not price a saved roster from a replaced faction as legal', () => {
    const loaded = bookOf({ selectionEntries: [{ id: 'unit', name: 'Unit', type: 'unit' }] })
    loaded.factions = []

    expect(
      calculateRosterPrice({ catalogueId: 'cat', detachmentIds: [], disposition: null, limit: 2_000, units: [] }, loaded, rulesWithout)
        ?.detachmentError,
    ).toBe('This roster uses a replaced faction catalogue. Choose a current faction and detachment.')
  })

  it("prices detachments from VS Data's Detachment points", () => {
    const loaded = bookOf({
      name: 'Space Marines',
      selectionEntries: [{ id: 'intercessors', name: 'Intercessors', type: 'unit' }],
      sharedSelectionEntries: [
        {
          id: 'wrapper',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'choices',
              name: 'Detachment',
              selectionEntries: [
                { id: 'one', name: 'First', type: 'upgrade' },
                { id: 'three', name: 'Second', type: 'upgrade' },
              ],
            },
          ],
        },
      ],
    })
    loaded.vsPoints = vsDetachmentPoints({ one: ['First', 1], three: ['Second', 3] })
    expect(
      calculateRosterPrice(
        { catalogueId: 'cat', detachmentIds: ['one', 'three'], disposition: null, limit: 2_000, units: [] },
        loaded,
        rulesWithout,
      ),
    ).toMatchObject({ detachmentPointsSpent: 4, detachmentPointsOver: true })
  })

  it("prices a borrowed King of the Colosseum Detachment from VS Data's Detachment points", () => {
    const loaded = bookOf({
      name: 'Space Marines',
      selectionEntries: [{ id: 'intercessors', name: 'Intercessors', type: 'unit' }],
      sharedSelectionEntries: [
        {
          id: 'wrapper',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'choices',
              name: 'Detachment',
              selectionEntries: [
                { id: 'one', name: 'First', type: 'upgrade' },
                { id: 'three', name: 'Second', type: 'upgrade' },
              ],
            },
          ],
        },
      ],
    })
    loaded.vsPoints = vsDetachmentPoints({ one: ['First', 1], three: ['Second', 3] })
    expect(
      calculateRosterPrice(
        {
          catalogueId: 'cat',
          detachmentIds: ['one'],
          disposition: null,
          limit: 600,
          units: [],
          optionalRules: ['kotc-borrowed-disposition'],
          borrowedDetachmentId: 'three',
        },
        loaded,
        rulesWithout,
      )?.borrowedError,
    ).toBe('This combination costs 4 DP; the borrowed disposition rule allows 3 DP.')
  })

  it('prices a parent detachment offered to a chapter from VS Data', () => {
    const detachment = (id: string, name: string) => ({
      id,
      name,
      type: 'upgrade' as const,
      categoryLinks: [{ id: `${id}-disposition`, name: 'Take and Hold', targetId: 'take-and-hold' }],
    })
    const wrapper = (id: string, option: ReturnType<typeof detachment>) => ({
      id: `${id}-wrapper`,
      name: 'Detachment',
      type: 'upgrade' as const,
      selectionEntryGroups: [{ id: `${id}-choices`, name: 'Detachment', selectionEntries: [option] }],
    })
    const loaded = shelfOf(
      {
        name: 'Dark Angels',
        selectionEntries: [{ id: 'lion', name: "Lion El'Jonson", type: 'unit' }],
        sharedSelectionEntries: [wrapper('current', detachment('wrath', 'Wrath of the Rock'))],
      },
      {
        name: 'Space Marines',
        selectionEntries: [{ id: 'intercessors', name: 'Intercessors', type: 'unit' }],
        sharedSelectionEntries: [wrapper('parent', detachment('assault', 'Assault Brethren'))],
      },
    )
    loaded.vsPoints = vsDetachmentPoints({ wrath: ['Wrath of the Rock', 2], assault: ['Assault Brethren', 1] })
    const inherited = loaded.detachments.get('cat-1')!.options[0]!
    loaded.detachments.get('cat')!.options.push(inherited)

    expect(
      calculateRosterPrice(
        { catalogueId: 'cat', detachmentIds: ['assault'], disposition: null, limit: 2_000, units: [] },
        loaded,
        rulesWithout,
      ),
    ).toMatchObject({
      detachments: [{ name: 'Assault Brethren', points: 1 }],
      detachmentPointsSpent: 1,
      disposition: 'take-and-hold',
    })
  })

  it('uses the only available disposition', () => {
    expect(resolveDisposition(['reconnaissance'], null)).toBe('reconnaissance')
  })

  it('leaves the choice open when several are available', () => {
    expect(resolveDisposition(['reconnaissance', 'disruption'], null)).toBeNull()
  })

  it('keeps a valid choice', () => {
    expect(resolveDisposition(['reconnaissance', 'disruption'], 'disruption')).toBe('disruption')
  })

  it('does not restore a catalogue disposition when the rules reference is unknown', () => {
    const loaded = bookOf({
      name: 'Death Guard',
      selectionEntries: [{ id: 'plague-marine', name: 'Plague Marine', type: 'unit' }],
      sharedSelectionEntries: [
        {
          id: 'wrapper',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'choices',
              name: 'Detachment',
              selectionEntries: [
                {
                  id: 'flyblown-host',
                  name: 'Flyblown Host',
                  type: 'upgrade',
                  categoryLinks: [{ id: 'disruption', name: 'Disruption', targetId: 'disruption' }],
                },
              ],
            },
          ],
        },
      ],
    })
    const rules = {
      factionKeys: new Map([['death-guard', 'death-guard']]),
      detachmentReferences: new Map([
        ['death-guard', new Map([['flyblown-host', { enhancements: 0, upgrades: 0, stratagems: 0, points: null, dispositions: [] }]])],
      ]),
      detachmentDetails: new Map(),
    } as Partial<LoadedRules> as LoadedRules

    expect(
      calculateRosterPrice(
        { catalogueId: 'cat', detachmentIds: ['flyblown-host'], disposition: null, limit: 2_000, units: [] },
        loaded,
        rules,
      ),
    ).toMatchObject({ disposition: null, dispositions: [] })
  })

  describe('a Detachment VS Data gives its force dispositions', () => {
    const loaded = bookOf({
      name: 'Death Guard',
      sharedSelectionEntries: [
        {
          id: 'wrapper',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'choices',
              name: 'Detachment',
              selectionEntries: [
                {
                  id: 'flyblown-host',
                  name: 'Flyblown Host',
                  type: 'upgrade',
                  categoryLinks: [{ id: 'disruption', name: 'Disruption', targetId: 'disruption' }],
                },
              ],
            },
          ],
        },
      ],
    })
    loaded.vsRoster = vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { dg: { name: 'Death Guard', data: { formatVersion: 2 } } },
          detachment: {
            'dg.flyblown': {
              name: 'Flyblown Host',
              data: { formatVersion: 2, faction: 'dg', dispositions: ['pack.take-and-hold', 'pack.reconnaissance'] },
            },
          },
        },
      },
      { books: { cat: 'dg' }, detachments: { 'flyblown-host': 'dg.flyblown' }, units: {}, enhancements: {} },
      null,
      () => undefined,
    )
    const rules = {
      factionKeys: new Map([['death-guard', 'death-guard']]),
      detachmentReferences: new Map([
        [
          'death-guard',
          new Map([['flyblown-host', { enhancements: 0, upgrades: 0, stratagems: 0, points: null, dispositions: ['purge-the-foe'] }]]),
        ],
      ]),
      detachmentDetails: new Map(),
    } as Partial<LoadedRules> as LoadedRules
    const dispositions = (edition: LoadedCatalogue['edition']) =>
      calculateRosterPrice(
        { catalogueId: 'cat', detachmentIds: ['flyblown-host'], disposition: null, limit: 2_000, units: [] },
        { ...loaded, edition },
        rules,
      )?.dispositions

    it("plays VS Data's on the current rules version", () => {
      expect(dispositions(undefined)).toEqual(['take-and-hold', 'reconnaissance'])
    })

    it("plays its card's on an earlier rules version", () => {
      expect(dispositions({ id: 'legacy', default: false } as LoadedCatalogue['edition'])).toEqual(['purge-the-foe'])
    })
  })

  it('reads compact catalogue detachment names from their rules references, priced by VS Data', () => {
    const loaded = bookOf({
      name: 'Adeptus Mechanicus',
      selectionEntries: [{ id: 'skitarii', name: 'Skitarii', type: 'unit' }],
      sharedSelectionEntries: [
        {
          id: 'wrapper',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'choices',
              name: 'Detachment',
              selectionEntries: [
                {
                  id: 'haloscreed',
                  name: 'Haloscreed Battleclade',
                  type: 'upgrade',
                  categoryLinks: [{ id: 'haloscreed-disruption', name: 'Disruption', targetId: 'disruption' }],
                },
                {
                  id: 'lords',
                  name: 'Lords of the Forge',
                  type: 'upgrade',
                  categoryLinks: [{ id: 'lords-disruption', name: 'Disruption', targetId: 'disruption' }],
                },
              ],
            },
          ],
        },
      ],
    })
    loaded.vsPoints = vsDetachmentPoints({ haloscreed: ['Haloscreed Battleclade', 3], lords: ['Lords of the Forge', 1] })
    const detail = (id: string, name: string, points: number) => ({
      id,
      name,
      points,
      dispositions: ['priority-assets'],
      rules: [],
      enhancements: [],
      upgrades: [],
      stratagems: [],
    })
    const references = new Map([
      ['haloscreed-battle-clade', { enhancements: 0, upgrades: 0, stratagems: 0, points: 3, dispositions: ['priority-assets'] }],
      ['lords-of-the-forge', { enhancements: 0, upgrades: 0, stratagems: 0, points: 1, dispositions: ['priority-assets'] }],
    ])
    const rules = {
      factionKeys: new Map([['adeptus-mechanicus', 'adeptus-mechanicus']]),
      detachmentReferences: new Map([['adeptus-mechanicus', references]]),
      detachmentDetails: new Map([
        [
          'adeptus-mechanicus',
          new Map([
            ['haloscreed-battle-clade', detail('haloscreed-battle-clade', 'Haloscreed Battle Clade', 3)],
            ['lords-of-the-forge', detail('lords-of-the-forge', 'Lords of the Forge', 1)],
          ]),
        ],
      ]),
    } as Partial<LoadedRules> as LoadedRules

    expect(
      calculateRosterPrice(
        { catalogueId: 'cat', detachmentIds: ['haloscreed', 'lords'], disposition: null, limit: 2_000, units: [] },
        loaded,
        rules,
      ),
    ).toMatchObject({
      detachments: [
        { name: 'Haloscreed Battleclade', points: 3 },
        { name: 'Lords of the Forge', points: 1 },
      ],
      detachmentPointsSpent: 4,
      detachmentPointsOver: true,
      detachmentError: 'This combination costs 4 DP. Multiple detachments can cost up to 3 DP total.',
      disposition: 'priority-assets',
      dispositions: ['priority-assets'],
    })
  })
})

describe('enhancement descriptions', () => {
  it.each(['Furious Assault', 'Furious Assault (Upgrade)'])(
    'lists a selected detachment upgrade spelled %s on its unit',
    (catalogueName) => {
      const loaded = bookOf({
        selectionEntries: [
          {
            id: 'detachment',
            name: 'Detachment',
            type: 'upgrade',
            selectionEntryGroups: [
              {
                id: 'detachments',
                name: 'Detachment',
                selectionEntries: [{ id: 'assault', name: 'Assault Brethren', type: 'upgrade' }],
              },
            ],
          },
          {
            id: 'jump-packs',
            name: 'Assault Intercessors with Jump Packs',
            type: 'unit',
            selectionEntryGroups: [
              {
                id: 'upgrades',
                name: 'Assault Brethren Upgrades',
                constraints: [{ id: 'upgrade-max', field: 'selections', scope: 'self', type: 'max', value: 1 }],
                selectionEntries: [{ id: 'furious', name: catalogueName, type: 'upgrade', costs: pointsCost(10) }],
              },
            ],
          },
        ],
      })
      const rules = {
        factionKeys: new Map([['test-catalogue', 'test-catalogue']]),
        detachmentReferences: new Map(),
        detachmentDetails: new Map([
          [
            'test-catalogue',
            new Map([
              [
                'assault-brethren',
                {
                  id: 'assault-brethren',
                  name: 'Assault Brethren',
                  points: 1,
                  dispositions: [],
                  rules: [],
                  enhancements: [],
                  upgrades: [
                    { name: 'Furious Assault', points: 10, description: 'Charge harder.', eligibility: { anyOf: [[]], excluded: [] } },
                  ],
                  stratagems: [],
                },
              ],
            ]),
          ],
        ]),
      } as Partial<LoadedRules> as LoadedRules

      const unit = calculateRosterPrice(
        {
          catalogueId: 'cat',
          detachmentIds: ['assault'],
          disposition: null,
          limit: 2000,
          units: [{ entryId: 'jump-packs', choices: { upgrades: 'furious' } }],
        },
        loaded,
        rules,
      )?.units[0]
      const choice = unit?.choices.find((candidate) => candidate.key === 'upgrades')
      expect({ upgrades: unit?.upgrades, wargear: unit?.wargear, kind: choice?.kind, option: choice?.options[0]?.name }).toEqual({
        upgrades: ['Furious Assault'],
        wargear: [],
        kind: 'upgrade',
        option: 'Furious Assault',
      })
    },
  )

  it('names the detachment BSData files an enhancement under when two of the list’s detachments print one of that name', () => {
    const loaded = bookOf({
      selectionEntries: [
        {
          id: 'detachment',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'detachments',
              name: 'Detachment',
              selectionEntries: [
                { id: 'support', name: 'Deathwatch Support', type: 'upgrade' },
                { id: 'spear', name: 'Black Spear Task Force', type: 'upgrade' },
              ],
            },
          ],
        },
        {
          id: 'captain',
          name: 'Captain',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'enhancements',
              name: 'Enhancements',
              constraints: [{ id: 'enhancement-max', field: 'selections', scope: 'self', type: 'max', value: 1 }],
              selectionEntries: [
                { id: 'beacon', name: 'Beacon Angelis', type: 'upgrade', comment: 'Black Spear Task Force', costs: pointsCost(25) },
              ],
            },
          ],
        },
      ],
    })
    const detail = (id: string, name: string) => ({
      id,
      name,
      points: 1,
      dispositions: [],
      rules: [],
      enhancements: [{ name: 'Beacon Angelis', points: 25, description: `${name}'s beacon.`, eligibility: { anyOf: [[]], excluded: [] } }],
      upgrades: [],
      stratagems: [],
    })
    const rules = {
      factionKeys: new Map([['test-catalogue', 'test-catalogue']]),
      detachmentReferences: new Map(),
      detachmentDetails: new Map([
        [
          'test-catalogue',
          new Map([
            ['deathwatch-support', detail('deathwatch-support', 'Deathwatch Support')],
            ['black-spear-task-force', detail('black-spear-task-force', 'Black Spear Task Force')],
          ]),
        ],
      ]),
    } as Partial<LoadedRules> as LoadedRules

    const unit = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: ['support', 'spear'],
        disposition: null,
        limit: 2000,
        units: [{ entryId: 'captain', choices: { enhancements: 'beacon' } }],
      },
      loaded,
      rules,
    )?.units[0]
    expect(unit?.choices.find((candidate) => candidate.key === 'enhancements')?.options[0]).toMatchObject({ detachment: 'spear' })
  })

  it('matches an aura suffix supplied by the rules source', () => {
    const descriptions = new Map([[descriptionKey('Awakened Dynasty', 'Phasal Subjugator (Aura)'), 'Improve nearby attacks.']])

    expect(findEnhancementDescription(descriptions, [{ name: 'Awakened Dynasty' }], 'Phasal Subjugator')).toBe('Improve nearby attacks.')
  })
})

describe('an Enhancement option the frozen maps file under a VS Data record', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  /** The cards of the book's Detachments, each printing the Enhancements and upgrades named, by Detachment name. */
  const cardsOf = (cards: Record<string, { enhancements?: string[]; upgrades?: string[] }>) => {
    const printed = (name: string) => ({ name, points: 10, description: `${name}.`, eligibility: { anyOf: [[]], excluded: [] } })
    const details = Object.entries(cards).map(([name, card]) => ({
      id: routeSlug(name),
      name,
      points: 1,
      dispositions: [],
      rules: [],
      enhancements: (card.enhancements ?? []).map(printed),
      upgrades: (card.upgrades ?? []).map(printed),
      stratagems: [],
    }))
    return {
      factionKeys: new Map([['test-catalogue', 'test-catalogue']]),
      detachmentReferences: new Map(),
      detachmentDetails: new Map([['test-catalogue', new Map(details.map((detail) => [detail.id, detail]))]]),
    } as Partial<LoadedRules> as LoadedRules
  }
  /**
   * A captain offered one Enhancement option in the Assault Brethren Detachment, which the frozen maps file under the
   * VS Data record `filed` names, of `type`; the card prints `card` as an Enhancement or an upgrade.
   */
  const priced = ({
    option,
    filed,
    card,
    edition,
  }: {
    option: { id: string; name: string }
    filed?: { id: string; type: 'model' | 'unit' | 'upgrade'; indexName: string }
    card: { enhancements?: string[]; upgrades?: string[] }
    edition?: { default: boolean }
  }) => {
    const vsDataId = filed && `host.assault.${filed.id}`
    const loaded = {
      ...bookOf({
        selectionEntries: [
          {
            id: 'detachment',
            name: 'Detachment',
            type: 'upgrade',
            selectionEntryGroups: [
              { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'assault', name: 'Assault Brethren', type: 'upgrade' }] },
            ],
          },
          {
            id: 'captain',
            name: 'Captain',
            type: 'unit',
            selectionEntryGroups: [
              {
                id: 'enhancements',
                name: 'Enhancements',
                constraints: [{ id: 'enhancement-max', field: 'selections', scope: 'self', type: 'max', value: 1 }],
                selectionEntries: [{ ...option, type: 'upgrade', costs: pointsCost(10) }],
              },
            ],
          },
        ],
      }),
      ...(edition
        ? {
            edition: {
              id: 'legacy',
              name: 'Legacy',
              status: 'released' as const,
              default: edition.default,
              catalogueIds: ['cat'],
              releases: [{ at: 1, status: 'released' as const }],
            },
          }
        : {}),
      vsPoints: {
        books: {},
        factions: {},
        units: {},
        detachments: {
          assault: {
            faction: 'host',
            name: 'Assault Brethren',
            dp: 1,
            enhancements: filed && vsDataId ? [{ name: filed.indexName, points: 10, id: vsDataId }] : [],
            enhancementIds: vsDataId ? { [option.id]: vsDataId } : {},
          },
        },
      } satisfies VsPointsIndex,
      vsRoster: vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            detachment: { 'host.assault': record('Assault Brethren', { faction: 'host' }) },
            enhancement:
              filed && vsDataId
                ? { [vsDataId]: record(filed.indexName, { detachment: 'host.assault', type: filed.type, eligibility: { anyOf: [{}] } }) }
                : {},
          },
        },
        { books: {}, detachments: { assault: 'host.assault' }, units: {}, enhancements: {} },
        null,
        () => undefined,
      ),
    }
    const rules = cardsOf({ 'Assault Brethren': card })
    const unit = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: ['assault'],
        disposition: null,
        limit: 2000,
        units: [{ entryId: 'captain', choices: { enhancements: option.id } }],
      },
      loaded,
      rules,
    )?.units[0]
    return unit?.choices.find((candidate) => candidate.key === 'enhancements')
  }
  const cardUpgradeFiledAsEnhancement = {
    option: { id: 'furious', name: 'Furious Assault' },
    filed: { id: 'furious-assault', type: 'unit' as const, indexName: 'Furious Assault' },
    card: { upgrades: ['Furious Assault'] },
  }

  it('is an Enhancement when VS Data says so, though the card prints an upgrade of its name', () => {
    expect(priced(cardUpgradeFiledAsEnhancement)?.kind).toBe('enhancement')
  })

  it('is an upgrade when VS Data says so, though no card or index name matches', () => {
    expect(
      priced({
        option: { id: 'banner', name: 'Rallying Banner' },
        filed: { id: 'rally-banner', type: 'upgrade', indexName: 'Rally Banner (Upgrade)' },
        card: { upgrades: ['Rally Banner'] },
      })?.kind,
    ).toBe('upgrade')
  })

  it('names no Detachment for an option filed under none, though a chosen card prints its name', () => {
    expect(priced({ option: { id: 'will', name: 'Iron Will' }, card: { enhancements: ['Iron Will'] } })?.options[0]).not.toHaveProperty(
      'detachment',
    )
  })

  it('keeps the card’s word in an earlier rules version', () => {
    expect(priced({ ...cardUpgradeFiledAsEnhancement, edition: { default: false } })?.kind).toBe('upgrade')
  })

  it('names the Detachment the entry is filed under where the frozen maps file it under two chosen ones', () => {
    const detachments = { talons: 'Dread Talons', hunt: 'Nightmare Hunt' }
    const loaded = {
      ...bookOf({
        selectionEntries: [
          {
            id: 'detachment',
            name: 'Detachment',
            type: 'upgrade',
            selectionEntryGroups: [
              {
                id: 'detachments',
                name: 'Detachment',
                selectionEntries: Object.entries(detachments).map(([id, name]) => ({ id, name, type: 'upgrade' as const })),
              },
            ],
          },
          {
            id: 'lord',
            name: 'Lord',
            type: 'unit',
            selectionEntryGroups: [
              {
                id: 'enhancements',
                name: 'Enhancements',
                constraints: [{ id: 'enhancement-max', field: 'selections', scope: 'self', type: 'max', value: 1 }],
                selectionEntries: [
                  { id: 'thrusters', name: 'Warp Thrusters', type: 'upgrade', comment: 'Nightmare Hunt', costs: pointsCost(10) },
                ],
              },
            ],
          },
        ],
      }),
      vsPoints: {
        books: {},
        factions: {},
        units: {},
        detachments: Object.fromEntries(
          Object.entries(detachments).map(([id, name]) => [
            id,
            {
              faction: 'host',
              name,
              dp: 1,
              enhancements: [{ name: 'Warp Thrusters', points: 10, id: `host.${id}.thrusters` }],
              enhancementIds: { thrusters: `host.${id}.thrusters` },
            },
          ]),
        ),
      } satisfies VsPointsIndex,
      vsRoster: vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            detachment: Object.fromEntries(
              Object.entries(detachments).map(([id, name]) => [`host.${id}`, record(name, { faction: 'host' })]),
            ),
            enhancement: Object.fromEntries(
              Object.keys(detachments).map((id) => [
                `host.${id}.thrusters`,
                record('Warp Thrusters', { detachment: `host.${id}`, type: 'unit', eligibility: { anyOf: [{}] } }),
              ]),
            ),
          },
        },
        { books: {}, detachments: { talons: 'host.talons', hunt: 'host.hunt' }, units: {}, enhancements: {} },
        null,
        () => undefined,
      ),
    }
    const unit = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: ['talons', 'hunt'],
        disposition: null,
        limit: 2000,
        units: [{ entryId: 'lord', choices: { enhancements: 'thrusters' } }],
      },
      loaded,
      cardsOf({ 'Dread Talons': { enhancements: ['Warp Thrusters'] }, 'Nightmare Hunt': { enhancements: ['Warp Thrusters'] } }),
    )?.units[0]
    expect(unit?.choices.find((candidate) => candidate.key === 'enhancements')?.options[0]).toMatchObject({ detachment: 'hunt' })
  })

  it('leaves a VS pick’s upgrade, whose options are VS Data’s own, an upgrade of its Detachment', () => {
    const construction = {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [
        {
          id: 'test',
          factions: [
            {
              id: 'host',
              detachments: [
                { id: 'host.outcasts', dp: 1, enhancements: [{ id: 'host.outcasts.eye', upgrade: true as const, points: 10 }] },
              ],
              units: [{ id: 'host.rangers', name: 'Rangers', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 75 }] }] }],
            },
          ],
        },
      ],
      definitions: {
        faction: { host: record('Host', {}) },
        detachment: { 'host.outcasts': record('Outcasts', { faction: 'host' }) },
        unit: { 'host.rangers': record('Rangers', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }) },
        model: { 'host.rangers.ranger': record('Ranger', { unit: 'host.rangers', min: 1, max: 1, wargear: {} }) },
        enhancement: {
          'host.outcasts.eye': record('Hunter’s Eye', { detachment: 'host.outcasts', type: 'upgrade', eligibility: { anyOf: [{}] } }),
        },
      },
    }
    const ids = {
      books: { cat: 'host' },
      detachments: { outcasts: 'host.outcasts' },
      units: { rangers: 'host.rangers' },
      enhancements: { 'host.outcasts/eye': 'host.outcasts.eye' },
    }
    const nameOf = (id: string) => (id === 'rangers' ? 'Rangers' : id === 'eye' ? 'Hunter’s Eye' : undefined)
    const vsRoster = vsRosterData(construction, ids, null, nameOf)
    const loaded = {
      ...bookOf({
        selectionEntries: [
          {
            id: 'detachment',
            name: 'Detachment',
            type: 'upgrade',
            selectionEntryGroups: [
              { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'outcasts', name: 'Outcasts', type: 'upgrade' }] },
            ],
          },
          { id: 'rangers', name: 'Rangers', type: 'unit', costs: pointsCost(75) },
        ],
      }),
      vsRoster,
      vsPoints: vsPointsIndex(vsRosterDefinitions(vsRoster), ids, null, nameOf),
    }
    const unit = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: ['outcasts'],
        disposition: null,
        waivedRules: ['warlord'],
        limit: 2000,
        units: [{ entryId: 'rangers', vs: { models: { 'host.rangers.ranger': 1 }, options: {}, enhancement: 'host.outcasts.eye' } }],
      },
      loaded,
      cardsOf({ Outcasts: { upgrades: ['Hunter’s Eye'] } }),
    )?.units[0]
    const choice = unit?.choices.find((candidate) => candidate.name === 'Upgrades')
    expect({ kind: choice?.kind, option: choice?.options[0] }).toMatchObject({
      kind: 'upgrade',
      option: { detachment: 'outcasts', vsDataId: 'host.outcasts.eye' },
    })
  })

  it('offers a catalogue unit no Enhancement VS Data would refuse it, and keeps one already taken to be undone', () => {
    const enhancementOf = (name: string, keyword: string) =>
      record(name, { detachment: 'host.assault', type: 'model', eligibility: { anyOf: [{ keywords: [keyword] }] } })
    const construction = {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        detachment: { 'host.assault': record('Assault Brethren', { faction: 'host' }) },
        unit: { 'host.captain': record('Captain', { faction: 'host', keywords: ['CHARACTER', 'INFANTRY'], sizes: [1] }) },
        model: { 'host.captain.captain': record('Captain', { unit: 'host.captain', min: 1, max: 1, wargear: {} }) },
        // The Captain is a Character but no Psyker, so VS Data's checker admits Iron Will and refuses the Psychic Hood.
        enhancement: {
          'host.assault.iron': enhancementOf('Iron Will', 'CHARACTER'),
          'host.assault.hood': enhancementOf('Psychic Hood', 'PSYKER'),
        },
      },
    }
    const ids = {
      books: { cat: 'host' },
      detachments: { assault: 'host.assault' },
      units: { captain: 'host.captain' },
      enhancements: { 'host.assault/iron': 'host.assault.iron', 'host.assault/hood': 'host.assault.hood' },
    }
    const vsRoster = vsRosterData(construction, ids, null, (id) => (id === 'captain' ? 'Captain' : undefined))
    const loaded = {
      ...bookOf({
        selectionEntries: [
          {
            id: 'detachment',
            name: 'Detachment',
            type: 'upgrade',
            selectionEntryGroups: [
              { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'assault', name: 'Assault Brethren', type: 'upgrade' }] },
            ],
          },
          {
            id: 'captain',
            name: 'Captain',
            type: 'unit',
            selectionEntryGroups: [
              {
                id: 'enhancements',
                name: 'Enhancements',
                constraints: [{ id: 'enhancement-max', field: 'selections', scope: 'self', type: 'max', value: 1 }],
                selectionEntries: [
                  { id: 'iron', name: 'Iron Will', type: 'upgrade', costs: pointsCost(10) },
                  { id: 'hood', name: 'Psychic Hood', type: 'upgrade', costs: pointsCost(10) },
                ],
              },
            ],
          },
        ],
      }),
      vsRoster,
    }
    const offered = (choices: Record<string, string>) =>
      calculateRosterPrice(
        { catalogueId: 'cat', detachmentIds: ['assault'], disposition: null, limit: 2000, units: [{ entryId: 'captain', choices }] },
        loaded,
        cardsOf({ 'Assault Brethren': { enhancements: ['Iron Will', 'Psychic Hood'] } }),
      )
        ?.units[0]?.choices.find((choice) => choice.key === 'enhancements')
        ?.options.map((option) => option.name)
    expect([offered({}), offered({ enhancements: 'hood' })]).toEqual([['Iron Will'], ['Iron Will', 'Psychic Hood']])
  })
})

describe('catalogue-backed deployment rules', () => {
  const detachmentBook = (...units: SelectionEntry[]) =>
    bookOf({
      name: 'Orks',
      categoryEntries: [
        { id: 'orks', name: 'Faction: Orks' },
        { id: 'aircraft', name: 'Aircraft' },
      ],
      sharedSelectionEntries: [
        {
          id: 'detachment',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'detachments',
              name: 'Detachment',
              selectionEntries: [{ id: 'flyboyz', name: 'Flyboyz', type: 'upgrade' }],
            },
          ],
        },
      ],
      selectionEntries: units,
    })
  const flyboyzRules = (
    enhancements: { name: string; points: number; description: string; eligibility: { anyOf: string[][]; excluded: string[] } }[] = [],
    upgrades: typeof enhancements = [],
  ) =>
    ({
      factionKeys: new Map([['orks', 'orks']]),
      detachmentReferences: new Map([
        [
          'orks',
          new Map([
            ['flyboyz', { enhancements: enhancements.length, upgrades: upgrades.length, stratagems: 0, points: 1, dispositions: [] }],
          ]),
        ],
      ]),
      detachmentDetails: new Map([
        [
          'orks',
          new Map([
            [
              'flyboyz',
              {
                id: 'flyboyz',
                name: 'Flyboyz',
                points: 1,
                dispositions: [],
                rules: [
                  {
                    name: 'Air Superiority',
                    description:
                      'Friendly **Orks Aircraft** units do not count towards the combined points value of your **Strategic Reserves** units.',
                  },
                ],
                enhancements,
                upgrades,
                stratagems: [],
              },
            ],
          ]),
        ],
      ]),
    }) as Partial<LoadedRules> as LoadedRules

  it('derives every supported pre-battle option from ability names', () => {
    expect(deploymentRules(['Deep Strike', 'Infiltrators', 'Scouts 6"'])).toEqual({
      formationOptions: ['deep-strike'],
      prebattleRules: ['infiltrators', 'scouts'],
    })
  })

  it('lets an Inquisitor embark wherever its bodyguard can', () => {
    expect(deploymentRules(['Authority of the Inquisition'])).toHaveProperty('embarksWithBodyguard', true)
  })

  it.each([
    ['Loyal Protector', { embarksWithBodyguard: true, embarkedSpace: 3 }],
    ['Attachés', { embarksWithBodyguard: true }],
  ])('lets a unit with %s embark wherever the unit it joined can', (ability, expected) => {
    expect(deploymentRules([ability])).toEqual({ formationOptions: [], prebattleRules: [], ...expected })
  })

  it('does not invent deployment options without matching abilities', () => {
    expect(deploymentRules(['Leader', 'Stealth'])).toEqual({ formationOptions: [], prebattleRules: [] })
  })

  it('reads reserve-limit exemptions from detachment rules', () => {
    expect(
      reserveSelectorsIn([
        '- Friendly **Orks Aircraft** units do not count towards the combined points value of your **strategic reserves** units.',
      ]),
    ).toEqual(['Orks Aircraft'])
  })

  it('offers battle setup the pick a detachment rule gives the units it names as the battle begins', () => {
    const book = detachmentBook(
      {
        id: 'dakkajet',
        name: 'Dakkajet',
        type: 'unit',
        costs: pointsCost(135),
        categoryLinks: [{ id: 'aircraft-link', targetId: 'aircraft' }],
      },
      { id: 'boyz', name: 'Boyz', type: 'unit', costs: pointsCost(80), categoryLinks: [{ id: 'orks-link', targetId: 'orks' }] },
    )
    const rule = textToken({ file: 'rules', transform: 'prose', hash: '0123456789abcdef' })
    const loaded = {
      ...book,
      index: {
        ...book.index,
        textFacts: {
          get: (key: string) =>
            key === factsKey(rule) ? { pickedGrants: [{ ability: 'Deep Strike', recipients: ['AIRCRAFT'], count: 1 }] } : undefined,
        },
      },
    }
    const rules = flyboyzRules()
    rules.detachmentDetails.get('orks')!.get('flyboyz')!.rules[0]!.description = rule
    const priced = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: ['flyboyz'],
        disposition: null,
        limit: 2_000,
        units: [{ entryId: 'dakkajet' }, { entryId: 'boyz' }],
      },
      loaded,
      rules,
    )
    expect(priced?.units.map((unit) => unit.grantPicks)).toEqual([
      [{ rule: 'Air Superiority', ability: 'deep-strike', count: 1 }],
      undefined,
    ])
  })

  describe("a pick a Detachment's VS Data rule gives as the battle begins", () => {
    const rule = 'death-guard.flyblown-host.verminous-haze'
    const book = bookOf({
      name: 'Death Guard',
      categoryEntries: [
        { id: 'death-guard', name: 'Faction: Death Guard' },
        { id: 'plague-marines-keyword', name: 'Plague Marines' },
      ],
      sharedSelectionEntries: [
        {
          id: 'detachment',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'detachments',
              name: 'Detachment',
              selectionEntries: [{ id: 'flyblown-host', name: 'Flyblown Host', type: 'upgrade' }],
            },
          ],
        },
      ],
      selectionEntries: [
        {
          id: 'plague-marines',
          name: 'Plague Marines',
          type: 'unit',
          costs: pointsCost(90),
          categoryLinks: [
            { id: 'dg-link', targetId: 'death-guard' },
            { id: 'plague-marines-link', targetId: 'plague-marines-keyword' },
          ],
        },
        {
          id: 'poxwalkers',
          name: 'Poxwalkers',
          type: 'unit',
          costs: pointsCost(50),
          categoryLinks: [{ id: 'dg-link', targetId: 'death-guard' }],
        },
      ],
    })
    const vsRoster = vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { 'death-guard': { name: 'Death Guard', data: { formatVersion: 2 } } },
          detachment: {
            'death-guard.flyblown-host': { name: 'Flyblown Host', data: { formatVersion: 2, faction: 'death-guard', rules: [rule] } },
          },
        },
      },
      { books: { cat: 'death-guard' }, detachments: { 'flyblown-host': 'death-guard.flyblown-host' }, units: {}, enhancements: {} },
      null,
      () => undefined,
    )
    // The rule's VS Data grant as the effects summary records it, read as a pricing read does.
    const withGrant = (picked: object, names: Record<string, string> = { [rule]: 'Verminous Haze' }) =>
      ({
        ...book,
        vsRoster: {
          ...vsRoster,
          facts: {
            [`ability:${rule}`]: textFactsOfVsData({
              grants: {
                abilities: [{ ability: 'Infiltrators', to: 'unit', conditional: true, picked, recipientKeywords: ['PLAGUE MARINES'] }],
              },
            }),
          },
          abilities: { records: { byId: {}, bySheet: {} }, names },
        },
      }) as typeof book
    const rulesWith = (card: { name: string; description: string; vsDataId?: string }[] | null) =>
      ({
        factionKeys: new Map([['death-guard', 'death-guard']]),
        detachmentReferences: new Map([
          ['death-guard', new Map([['flyblown-host', { enhancements: 0, upgrades: 0, stratagems: 0, points: 1, dispositions: [] }]])],
        ]),
        detachmentDetails: card
          ? new Map([
              [
                'death-guard',
                new Map([
                  [
                    'flyblown-host',
                    {
                      id: 'flyblown-host',
                      name: 'Flyblown Host',
                      points: 1,
                      dispositions: [],
                      rules: card,
                      enhancements: [],
                      upgrades: [],
                      stratagems: [],
                    },
                  ],
                ]),
              ],
            ])
          : new Map(),
      }) as Partial<LoadedRules> as LoadedRules
    const picksOf = (catalogue: LoadedCatalogue, rules: LoadedRules) =>
      calculateRosterPrice(
        {
          catalogueId: 'cat',
          detachmentIds: ['flyblown-host'],
          disposition: null,
          limit: 2_000,
          units: [{ entryId: 'plague-marines' }, { entryId: 'poxwalkers' }],
        },
        catalogue,
        rules,
      )?.units.map((unit) => unit.grantPicks)

    it('reads the pick and its count by rule ID, with no card', () => {
      expect(picksOf(withGrant({ count: 2 }), rulesWith(null))).toEqual([
        [{ rule: 'Verminous Haze', ability: 'infiltrators', count: 2 }],
        undefined,
      ])
    })

    it("names the pick as the card prints its rule, so a pick saved under the card's name still finds it", () => {
      // The card's text states nothing Praetorium reads, and VS Data names the rule by its ID alone.
      const card = [{ name: 'Verminous Haze', description: 'Unread card text.', vsDataId: rule }]
      expect(picksOf(withGrant({ count: 2 }, {}), rulesWith(card))).toEqual([
        [{ rule: 'Verminous Haze', ability: 'infiltrators', count: 2 }],
        undefined,
      ])
    })

    it('names the pick after the card tied to the rule by ID before an earlier card that only shares its name', () => {
      const cards = [
        { name: 'Verminous Haze', description: 'Unread card text.' },
        { name: 'Haze of Flies', description: 'Unread card text.', vsDataId: rule },
      ]
      expect(picksOf(withGrant({ count: 2 }), rulesWith(cards))).toEqual([
        [{ rule: 'Haze of Flies', ability: 'infiltrators', count: 2 }],
        undefined,
      ])
    })

    // As Deceptors' rule, whose cap differs by battle size and which VS Data does not type yet.
    it('caps no count where VS Data gives the pick none', () => {
      expect(picksOf(withGrant({}), rulesWith(null))).toEqual([[{ rule: 'Verminous Haze', ability: 'infiltrators' }], undefined])
    })

    // VS Data holds one of the rules under another Army Faction, as Brood Brothers Auxilia's outside a GENESTEALER CULTS
    // army, and no facts for the other, so the card is read; the card's rule for the one left out still gives no pick.
    it("reads no pick from the card's rule for one VS Data leaves out for its Army Faction", () => {
      const auxilia = 'death-guard.flyblown-host.auxilia'
      // Each a well-formed token, so the two texts keep their own facts (`factsKey`).
      const [auxiliaText, hazeText] = ['0123456789abcdef', 'fedcba9876543210'].map((hash) =>
        textToken({ file: '0123abcd', transform: 'prose', hash }),
      )
      const twoRules = vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { 'death-guard': { name: 'Death Guard', data: { formatVersion: 2 } } },
            unit: {
              'death-guard.poxwalkers': {
                name: 'Poxwalkers',
                data: { formatVersion: 2, faction: 'death-guard', factionKeywords: ['DEATH GUARD'], keywords: [], sizes: [1] },
              },
            },
            detachment: {
              'death-guard.flyblown-host': {
                name: 'Flyblown Host',
                data: { formatVersion: 2, faction: 'death-guard', rules: [auxilia, rule] },
              },
            },
          },
        },
        { books: { cat: 'death-guard' }, detachments: { 'flyblown-host': 'death-guard.flyblown-host' }, units: {}, enhancements: {} },
        null,
        () => undefined,
      )
      const catalogue = {
        ...book,
        index: {
          ...book.index,
          textFacts: {
            get: (key: string) =>
              key === factsKey(auxiliaText!)
                ? { pickedGrants: [{ ability: 'Scouts', recipients: ['PLAGUE MARINES'], count: 1 }] }
                : key === factsKey(hazeText!)
                  ? { pickedGrants: [{ ability: 'Infiltrators', recipients: ['PLAGUE MARINES'], count: 2 }] }
                  : undefined,
          },
        },
        vsRoster: {
          ...twoRules,
          facts: { [`ability:${auxilia}`]: { armyFaction: 'Genestealer Cults' } },
          abilities: { records: { byId: {}, bySheet: {} }, names: { [auxilia]: 'Brood Brothers Auxilia', [rule]: 'Verminous Haze' } },
        },
      } as typeof book
      const cards = [
        { name: 'Brood Brothers Auxilia', description: auxiliaText!, vsDataId: auxilia },
        { name: 'Verminous Haze', description: hazeText! },
      ]
      expect(picksOf(catalogue, rulesWith(cards))).toEqual([[{ rule: 'Verminous Haze', ability: 'infiltrators', count: 2 }], undefined])
      // The card VS Data's aliases tie to the rule left out is the one left out, so an untagged card that only shares
      // that rule's name still gives its pick.
      const renamed = [
        { name: 'Auxilia Pact', description: auxiliaText!, vsDataId: auxilia },
        { name: 'Brood Brothers Auxilia', description: hazeText! },
      ]
      expect(picksOf(catalogue, rulesWith(renamed))).toEqual([
        [{ rule: 'Brood Brothers Auxilia', ability: 'infiltrators', count: 2 }],
        undefined,
      ])
    })
  })

  it('marks a unit matching a compound detachment keyword exemption', () => {
    const loaded = detachmentBook({
      id: 'dakkajet',
      name: 'Dakkajet',
      type: 'unit',
      costs: pointsCost(135),
      categoryLinks: [
        { id: 'orks-link', targetId: 'orks' },
        { id: 'aircraft-link', targetId: 'aircraft' },
      ],
    })

    const priced = calculateRosterPrice(
      { catalogueId: 'cat', detachmentIds: ['flyboyz'], disposition: null, limit: 2_000, units: [{ entryId: 'dakkajet' }] },
      loaded,
      flyboyzRules(),
    )

    expect(priced).toMatchObject({ units: [expect.objectContaining({ name: 'Dakkajet', strategicReserveExempt: true })] })
  })

  describe('a Detachment VS Data names its rules for', () => {
    const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
    // Its one Enhancement, which the frozen maps file the catalogue's option under.
    const master = 'orks.flyboyz.master-of-manoeuvre'
    const vsRosterNaming = (rules: string[]) =>
      vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { orks: record('Orks', {}) },
            detachment: { 'orks.flyboyz': record('Flyboyz', { faction: 'orks', rules, enhancements: [master] }) },
            enhancement: {
              [master]: record('Master of Manoeuvre', { detachment: 'orks.flyboyz', type: 'enhancement', eligibility: { anyOf: [{}] } }),
            },
          },
        },
        { books: { cat: 'orks' }, detachments: { flyboyz: 'orks.flyboyz' }, units: {}, enhancements: {} },
        null,
        () => undefined,
      )
    const vsRoster = vsRosterNaming(['orks.flyboyz.loons'])
    const book = detachmentBook(
      {
        id: 'dakkajet',
        name: 'Dakkajet',
        type: 'unit',
        costs: pointsCost(135),
        categoryLinks: [
          { id: 'orks-link', targetId: 'orks' },
          { id: 'aircraft-link', targetId: 'aircraft' },
        ],
      },
      { id: 'boyz', name: 'Boyz', type: 'unit', costs: pointsCost(80), categoryLinks: [{ id: 'orks-link', targetId: 'orks' }] },
      {
        id: 'warboss',
        name: 'Warboss',
        type: 'unit',
        costs: pointsCost(75),
        selectionEntryGroups: [
          {
            id: 'enhancements',
            name: 'Enhancements',
            constraints: [{ id: 'enhancements-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
            selectionEntries: [{ id: 'master', name: 'Master of Manoeuvre', type: 'upgrade', costs: enhancement() }],
          },
        ],
      },
    )
    const loonsFacts = { 'ability:orks.flyboyz.loons': { reserveSelectors: ['ORKS AIRCRAFT'] } }
    const loaded = {
      ...book,
      vsPoints: {
        books: {},
        factions: {},
        units: {},
        detachments: {
          flyboyz: {
            faction: 'orks',
            name: 'Flyboyz',
            dp: 1,
            enhancements: [{ name: 'Master of Manoeuvre', points: 20, id: master }],
            enhancementIds: { master },
          },
        },
      } satisfies VsPointsIndex,
      vsRoster: {
        ...vsRoster,
        facts: { ...loonsFacts, [`ability:${master}`]: {} },
        abilities: { records: { byId: {}, bySheet: {} }, names: { 'orks.flyboyz.loons': 'Skyborne Loons' } },
      },
    } as typeof book
    const withEnhancement = { entryId: 'warboss', choices: { enhancements: 'master' } }
    const price = (rules: LoadedRules, warboss: RosterPick = withEnhancement, catalogue: LoadedCatalogue = loaded) =>
      calculateRosterPrice(
        {
          catalogueId: 'cat',
          detachmentIds: ['flyboyz'],
          disposition: null,
          limit: 2_000,
          units: [{ entryId: 'dakkajet' }, { entryId: 'boyz' }, warboss],
        },
        catalogue,
        rules,
      )
    const exemptions = (priced: ReturnType<typeof price>) => priced?.units.map((unit) => [unit.name, unit.strategicReserveExempt ?? false])
    const noCard = () => ({ ...flyboyzRules(), detachmentDetails: new Map() })

    it('reads the units its rules exempt from the Strategic Reserves cap by rule ID, with no card', () => {
      const priced = price(noCard(), { entryId: 'warboss' })
      expect(priced?.strategicReserveFactsComplete).toBe(true)
      expect(exemptions(priced)).toEqual([
        ['Dakkajet', true],
        ['Boyz', false],
        ['Warboss', false],
      ])
    })

    it('reads its card, not its rule IDs, where the rules version holds no VS Data facts', () => {
      const withoutFacts = { ...book, vsRoster } as typeof book
      expect(price(noCard(), { entryId: 'warboss' }, withoutFacts)?.strategicReserveFactsComplete).toBe(false)
    })

    const withFacts = (facts: Record<string, object>) => ({ ...loaded, vsRoster: { ...loaded.vsRoster!, facts } }) as typeof book

    // Any Enhancement the record lists may be taken, so one VS Data can't say frees its bearer leaves the cap unchecked
    // though the list holds none.
    it.each([
      ['VS Data has not read an Enhancement its record lists', loonsFacts],
      ["VS Data leaves an Enhancement's reserves unresolved", { ...loonsFacts, [`ability:${master}`]: { reserveUnread: true } }],
    ])('does not count its facts complete where %s', (_, facts) =>
      expect(price(noCard(), { entryId: 'warboss' }, withFacts(facts))?.strategicReserveFactsComplete).toBe(false),
    )

    it('does not count its facts complete where the list holds an Enhancement the frozen maps file under no record', () => {
      // The maps file another entry, so this is the taken option they leave out, not a download saved before them.
      const enhancementIds = { 'another-entry': master }
      const unfiled = {
        ...loaded,
        vsPoints: { ...loaded.vsPoints!, detachments: { flyboyz: { ...loaded.vsPoints!.detachments.flyboyz!, enhancementIds } } },
      }
      expect(price(noCard(), withEnhancement, unfiled)?.strategicReserveFactsComplete).toBe(false)
    })

    it('reads its card where VS Data holds no facts for one of its rules', () => {
      const priced = price(flyboyzRules(), { entryId: 'warboss' }, withFacts({ [`ability:${master}`]: {} }))
      expect(priced?.strategicReserveFactsComplete).toBe(true)
      expect(exemptions(priced)).toEqual([
        ['Dakkajet', true],
        ['Boyz', false],
        ['Warboss', false],
      ])
    })

    it("does not count its facts complete where VS Data leaves a rule's reserves unresolved, card or not", () => {
      const unresolved = withFacts({ 'ability:orks.flyboyz.loons': { reserveUnread: true } })
      expect(price(flyboyzRules(), { entryId: 'warboss' }, unresolved)?.strategicReserveFactsComplete).toBe(false)
    })

    it('does not count its facts complete where one rule is unresolved and VS Data holds no facts for another', () => {
      const twoRules = {
        ...book,
        vsRoster: {
          ...vsRosterNaming(['orks.flyboyz.loons', 'orks.flyboyz.dakka']),
          facts: { 'ability:orks.flyboyz.loons': { reserveUnread: true } },
        },
      } as typeof book
      expect(price(flyboyzRules(), { entryId: 'warboss' }, twoRules)?.strategicReserveFactsComplete).toBe(false)
    })

    it("reads an Enhancement's exemption and picks from its VS Data record, never its card's words", () => {
      const rules = flyboyzRules([
        {
          name: 'Master of Manoeuvre',
          points: 30,
          description:
            "If the bearer's unit starts the battle in Strategic Reserves, its points value does not count towards the combined points limit for units from your army that are in Strategic Reserve.",
          eligibility: { anyOf: [[]], excluded: [] },
        },
      ])
      // The card's rule reads as no exemption, so only the rule's VS Data record can exempt the Dakkajet.
      rules.detachmentDetails.get('orks')!.get('flyboyz')!.rules[0]!.description = ''
      const silent = price(rules)
      expect(silent?.strategicReserveFactsComplete).toBe(true)
      expect(exemptions(silent)).toEqual([
        ['Dakkajet', true],
        ['Boyz', false],
        ['Warboss', false],
      ])
      const stated = price(
        rules,
        withEnhancement,
        withFacts({
          ...loonsFacts,
          [`ability:${master}`]: { reserveExemption: true, pickedGrants: [{ ability: 'Deep Strike', recipients: ['AIRCRAFT'], count: 1 }] },
        }),
      )
      expect(exemptions(stated)).toEqual([
        ['Dakkajet', true],
        ['Boyz', false],
        ['Warboss', true],
      ])
      expect(stated?.units.map((unit) => unit.grantPicks)).toEqual([
        [{ rule: 'Master of Manoeuvre', ability: 'deep-strike', count: 1 }],
        undefined,
        undefined,
      ])
    })
  })

  it('does not treat a selected detachment without joined rules detail as complete', () => {
    const loaded = detachmentBook({ id: 'dakkajet', name: 'Dakkajet', type: 'unit', costs: pointsCost(135) })
    const rules = { ...flyboyzRules(), detachmentDetails: new Map() }

    const priced = calculateRosterPrice(
      { catalogueId: 'cat', detachmentIds: ['flyboyz'], disposition: null, limit: 2_000, units: [{ entryId: 'dakkajet' }] },
      loaded,
      rules,
    )

    expect(priced?.strategicReserveFactsComplete).toBe(false)
  })

  it('names a held Enhancement alike in the price and the assessment', () => {
    const loaded = detachmentBook(
      {
        id: 'warboss',
        name: 'Warboss',
        type: 'unit',
        costs: pointsCost(75),
        selectionEntryGroups: [
          {
            id: 'enhancements',
            name: 'Enhancements',
            constraints: [{ id: 'enhancements-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
            selectionEntries: [{ id: 'master', name: 'Master of Manoeuvre', type: 'upgrade', costs: enhancement() }],
          },
        ],
      },
      { id: 'boyz', name: 'Boyz', type: 'unit', costs: pointsCost(80) },
    )
    const rules = flyboyzRules([
      {
        name: 'Master of Manoeuvre',
        points: 30,
        description:
          "If the bearer's unit starts the battle in Strategic Reserves, its points value does not count towards the combined points limit for units from your army that are in Strategic Reserve.",
        eligibility: { anyOf: [[]], excluded: [] },
      },
    ])

    const input = {
      catalogueId: 'cat',
      detachmentIds: ['flyboyz'],
      disposition: null,
      limit: 2_000,
      units: [{ entryId: 'warboss', choices: { enhancements: 'master' } }, { entryId: 'boyz' }],
    }
    const priced = calculateRosterPrice(input, loaded, rules)
    const assessed = calculateRosterAssessment(input, loaded, rules)

    expect(priced).toMatchObject({
      units: [
        expect.objectContaining({ name: 'Warboss', enhancements: ['Master of Manoeuvre'] }),
        expect.objectContaining({ name: 'Boyz', enhancements: [] }),
      ],
    })
    expect(assessed?.units).toEqual(
      priced?.units.map(({ key, size, enhancements, upgrades, wargear }) => ({
        key,
        size: { models: size.models },
        enhancements,
        upgrades,
        wargear,
      })),
    )
  })

  describe('enhancements in one attached unit', () => {
    const character = (id: string, name: string) => ({
      id,
      name,
      type: 'unit' as const,
      costs: pointsCost(75),
      selectionEntryGroups: [
        {
          id: 'enhancements',
          name: 'Enhancements',
          constraints: [{ id: `${id}-enhancements-max`, type: 'max' as const, value: 1, field: 'selections', scope: 'parent' }],
          selectionEntries: [
            { id: 'master', name: 'Master of Manoeuvre', type: 'upgrade' as const, costs: enhancement() },
            { id: 'skipper', name: 'Skipper', type: 'upgrade' as const, costs: enhancement() },
          ],
        },
      ],
    })
    const loaded = detachmentBook(character('warboss', 'Warboss'), character('mek', 'Mek'), {
      id: 'boyz',
      name: 'Boyz',
      type: 'unit',
      costs: pointsCost(80),
    })
    const rules = flyboyzRules(
      ['Master of Manoeuvre', 'Skipper'].map((name) => ({
        name,
        points: 20,
        description: 'Test',
        eligibility: { anyOf: [[]], excluded: [] },
      })),
    )
    const errorsWith = (mekAttachedTo?: number) =>
      calculateRosterPrice(
        {
          catalogueId: 'cat',
          detachmentIds: ['flyboyz'],
          disposition: null,
          waivedRules: ['warlord'],
          limit: 2_000,
          units: [
            { entryId: 'boyz' },
            { entryId: 'warboss', choices: { enhancements: 'master' }, attachedTo: 0 },
            { entryId: 'mek', choices: { enhancements: 'skipper' }, attachedTo: mekAttachedTo },
          ],
        },
        loaded,
        rules,
      )?.errors.filter((error) => /enhancement/.test(error.message))

    it('refuses a second enhancement in the same attached unit', () => {
      expect(errorsWith(0)).toEqual([
        { entryId: 'boyz', entryName: 'Boyz', message: 'has 2 enhancements, but a unit, attached or not, can have only one' },
      ])
    })

    it('allows one enhancement in each of two units', () => {
      expect(errorsWith(undefined)).toEqual([])
    })

    it('counts an upgrade as an enhancement in the same attached unit', () => {
      const withUpgrade = detachmentBook(character('warboss', 'Warboss'), {
        id: 'nob',
        name: 'Nob',
        type: 'unit',
        costs: pointsCost(40),
        selectionEntryGroups: [
          {
            id: 'upgrades',
            name: 'Flyboyz Upgrades',
            constraints: [{ id: 'nob-upgrades-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
            selectionEntries: [{ id: 'rokkit', name: 'Rokkit Pack', type: 'upgrade', costs: pointsCost(10) }],
          },
        ],
      })
      const [master, rokkit] = ['Master of Manoeuvre', 'Rokkit Pack'].map((name) => ({
        name,
        points: 10,
        description: 'Test',
        eligibility: { anyOf: [[]], excluded: [] },
      }))
      const price = calculateRosterPrice(
        {
          catalogueId: 'cat',
          detachmentIds: ['flyboyz'],
          disposition: null,
          waivedRules: ['warlord'],
          limit: 2_000,
          units: [
            { entryId: 'nob', choices: { upgrades: 'rokkit' } },
            { entryId: 'warboss', choices: { enhancements: 'master' }, attachedTo: 0 },
          ],
        },
        withUpgrade,
        flyboyzRules([master!], [rokkit!]),
      )
      expect([price?.units[0]?.upgrades, price?.errors.filter((error) => /enhancement/.test(error.message))]).toEqual([
        ['Rokkit Pack'],
        [{ entryId: 'nob', entryName: 'Nob', message: 'has 2 enhancements, but a unit, attached or not, can have only one' }],
      ])
    })
  })

  // The Detachment's own Enhancement prices, as VS Data files them, beside a field manual price lists no longer read:
  // an Enhancement VS Data leaves out keeps the catalogue's 20.
  const flyboyzPriced = (vsData: number | null, fieldManual: number | null) => {
    const loaded = detachmentBook({
      id: 'warboss',
      name: 'Warboss',
      type: 'unit',
      costs: pointsCost(75),
      selectionEntryGroups: [
        {
          id: 'enhancements',
          name: 'Enhancements',
          constraints: [{ id: 'enhancements-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
          selectionEntries: [{ id: 'master', name: 'Master of Manoeuvre', type: 'upgrade', costs: pointsCost(20) }],
        },
      ],
    })
    loaded.vsPoints = {
      books: {},
      factions: {},
      units: {},
      detachments: {
        flyboyz: {
          faction: 'orks',
          name: 'Flyboyz',
          dp: 2,
          enhancements: vsData === null ? [] : [{ name: 'Master of Manoeuvre', points: vsData, id: 'orks.flyboyz.master' }],
        },
      },
    }
    if (fieldManual !== null)
      loaded.mfm = new Map([
        [
          'orks',
          {
            slug: 'orks',
            version: '1.6',
            units: [],
            detachments: [{ name: 'Flyboyz', dp: 2, enhancements: [{ name: 'Master of Manoeuvre', points: fieldManual }] }],
          },
        ],
      ])
    const input = savedRosterPriceInput({
      catalogueId: 'cat',
      detachmentIds: ['flyboyz'],
      disposition: null,
      limit: 2_000,
      picks: [{ entryId: 'warboss', choices: { enhancements: 'master' } }],
    })
    const priced = calculateRosterPrice(
      input,
      loaded,
      flyboyzRules([{ name: 'Master of Manoeuvre', points: 20, description: 'Test', eligibility: { anyOf: [[]], excluded: [] } }]),
    )
    return {
      option: priced?.units[0]?.choices.find((choice) => choice.name === 'Enhancements')?.options[0]?.points,
      unit: priced?.units[0]?.points,
      roster: priced?.points,
      assessment: calculateRosterAssessment(input, loaded, null)?.points,
      savedTotal: calculateRosterTotals(input, loaded, null)?.points,
    }
  }

  it('uses VS Data enhancement points in the option, roster, assessment, and saved total', () => {
    expect(flyboyzPriced(15, null)).toEqual({ option: 15, unit: 90, roster: 90, assessment: 90, savedTotal: 90 })
  })

  it('keeps the catalogue price of an Enhancement VS Data leaves out, though the field manual prices it', () => {
    expect(flyboyzPriced(null, 15)).toEqual({ option: 20, unit: 95, roster: 95, assessment: 95, savedTotal: 95 })
  })
})

describe('King of the Colosseum army construction', () => {
  const unit = (entryId: string, keywords: string[], toughness: number, warlord = false) => ({
    entryId,
    name: entryId,
    keywords,
    toughness,
    warlord,
  })

  it('accepts a legal KOTC roster', () => {
    expect(
      kotcViolations(
        1,
        [unit('leader', ['Infantry', 'Character'], 4, true), unit('troops', ['Infantry', 'Battleline'], 4), unit('tank', ['Vehicle'], 9)],
        600,
        [],
        0,
      ),
    ).toEqual([])
  })

  it('requires exactly one Character Warlord', () => {
    const infantry = unit('infantry', ['Infantry'], 4)
    const character = unit('character', ['Infantry', 'Character'], 4)
    expect(kotcViolations(1, [{ ...infantry, warlord: true }, character], 600, [], 0).map((error) => error.message)).toEqual([
      'Warlord must have the Character keyword',
    ])
    expect(
      kotcViolations(
        1,
        [
          { ...character, warlord: true },
          { ...infantry, warlord: true },
        ],
        600,
        [],
        0,
      ).map((error) => error.message),
    ).toEqual(['needs exactly 1 Warlord, has 2', 'Warlord must have the Character keyword'])
  })

  it('does not count a toggle absent from the catalogue as a Warlord', () => {
    const loaded = bookOf({ selectionEntries: [cappedLord('lord', 'Lord')] })
    const price = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        limit: 600,
        units: [{ entryId: 'lord', toggles: { invented: 1 } }],
      },
      loaded,
      rulesWithout,
    )
    expect(price?.errors.map((error) => error.message)).toContain('needs a Warlord')
  })

  it('leaves a saved toggle the catalogue no longer has to its reset, not the unchecked rules', () => {
    const loaded = bookOf({ selectionEntries: [cappedLord('lord', 'Lord')] })
    const price = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        limit: 600,
        units: [{ entryId: 'lord', toggles: { invented: 1 } }],
      },
      loaded,
      rulesWithout,
    )
    expect(price?.unhandled.filter((note) => note.includes('invented'))).toEqual([])
  })

  it('judges a Toughness 9 unit by its datasheet, whatever leads it', () => {
    const datasheet = (id: string, toughness: number, keywords: string[]) => ({
      id,
      name: id,
      type: 'unit' as const,
      costs: pointsCost(50),
      categoryLinks: categories(...keywords),
      profiles: [{ id: `${id}-profile`, name: id, typeName: 'Unit', characteristics: [{ name: 'T', $text: String(toughness) }] }],
    })
    const loaded = bookOf({
      selectionEntries: [
        datasheet('robots', 9, ['Vehicle']),
        datasheet('datasmith', 4, ['Infantry', 'Character']),
        datasheet('troops', 4, ['Infantry']),
      ],
    })
    const price = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        limit: 600,
        waivedRules: ['detachments', 'kotc-warlord'],
        units: [{ entryId: 'robots' }, { entryId: 'datasmith', attachedTo: 0 }, { entryId: 'troops' }],
      },
      loaded,
      rulesWithout,
    )
    expect(price?.errors.filter((error) => /Toughness/.test(error.message))).toEqual([])
  })

  it('reports every KOTC-specific restriction without guessing unknown toughness', () => {
    const errors = kotcViolations(
      2,
      [unit('hero', ['Infantry', 'Epic Hero'], 10), unit('tank', ['Vehicle'], 9), unit('tank', ['Vehicle'], 9)],
      600,
      [],
      0,
    )
    expect(errors.map((error) => error.message)).toEqual([
      'needs exactly 1 detachment, has 2',
      'needs at least 2 Infantry units',
      'needs a Warlord',
      'does not allow Epic Heroes',
      'does not allow Toughness 10',
      'allows at most 1 Toughness 9 unit, has 2',
      'allows at most 1 of this datasheet, has 2',
    ])
  })

  it('stops enforcing a restriction the roster has waived', () => {
    const army = [unit('hero', ['Infantry', 'Character', 'Epic Hero'], 4, true), unit('troops', ['Infantry', 'Battleline'], 4)]
    expect(kotcViolations(1, army, 600, [], 0).map((error) => error.message)).toEqual(['does not allow Epic Heroes'])
    expect(kotcViolations(1, army, 600, ['kotc-epic-heroes'], 0)).toEqual([])
  })

  it('waives only the rule named, leaving the rest of the format intact', () => {
    const errors = kotcViolations(2, [unit('hero', ['Infantry', 'Epic Hero'], 10)], 600, ['kotc-toughness'], 0)
    expect(errors.map((error) => error.message)).toEqual([
      'needs exactly 1 detachment, has 2',
      'needs at least 2 Infantry units',
      'needs a Warlord',
      'does not allow Epic Heroes',
    ])
  })

  it('says nothing about a Toughness the catalogue cannot state once the cap is waived', () => {
    const army = [
      { entryId: 'mystery', name: 'mystery', keywords: ['Infantry', 'Character'], toughness: null, warlord: true },
      unit('troops', ['Infantry', 'Battleline'], 4),
    ]
    expect(kotcViolations(1, army, 600, [], 0).map((error) => error.message)).toEqual([
      'cannot verify its Toughness from the synced catalogue',
    ])
    expect(kotcViolations(1, army, 600, ['kotc-toughness'], 0)).toEqual([])
  })

  it('lets a waived datasheet cap take as many copies as the catalogue allows', () => {
    const army = [
      unit('leader', ['Infantry', 'Character'], 4, true),
      unit('troops', ['Infantry'], 4),
      unit('troops', ['Infantry'], 4),
      unit('troops', ['Infantry'], 4),
    ]
    expect(kotcViolations(1, army, 600, [], 0).map((error) => error.message)).toEqual(['allows at most 1 of this datasheet, has 3'])
    expect(kotcViolations(1, army, 600, ['kotc-datasheet-copies'], 0)).toEqual([])
  })
})

/**
 * Some community catalogues cap an entry at fewer than their own squad composition
 * puts in the squad. A player given no choice in the matter should not be shown that
 * as their mistake.
 */
describe('a limit the catalogue breaks itself', () => {
  const composed = new Map([['exchange-rifle', 'Decimus Kill Team']])

  it('is not the player’s to answer for when the catalogue built the unit', () => {
    expect(isCatalogueSelfContradiction({ entryId: 'exchange-rifle', limit: { max: 1, measured: 2 } }, composed)).toBe(true)
  })

  it('still counts against a unit the player composed', () => {
    expect(isCatalogueSelfContradiction({ entryId: 'sternguard-rifle', limit: { max: 9, measured: 10 } }, composed)).toBe(false)
  })

  it('leaves every other kind of complaint alone', () => {
    expect(isCatalogueSelfContradiction({ entryId: 'exchange-rifle' }, composed)).toBe(false)
  })

  /**
   * The map holds what the catalogue puts in a unit by itself. An enhancement the
   * player chose is inside that unit too, and one relic in two armies' worth of
   * characters is theirs to answer for, so it must never be in the map to begin with.
   */
  it('still counts against an enhancement the player chose', () => {
    expect(isCatalogueSelfContradiction({ entryId: 'destroyer-ankh', limit: { max: 1, measured: 2 } }, composed)).toBe(false)
  })
})

/** The roster card and the loadout panel answer the same question, so the card counts the model kinds. */
describe('what a unit is carrying', () => {
  const kind = (over: Partial<Parameters<typeof heldWargear>[0][number]>) => ({
    name: 'Veteran',
    fixed: [],
    members: [{ id: 'veteran', choiceKey: null, baseCount: 0 }],
    rows: [],
    ...over,
  })

  it('gives every model of a kind what that kind always carries', () => {
    const models = [kind({ fixed: [{ name: 'Bolt pistol' }], members: [{ id: 'veteran', choiceKey: null, baseCount: 4 }] })]
    expect(heldWargear(models, [], [])).toEqual([{ name: 'Bolt pistol', count: 4 }])
  })

  it('counts a choosable weapon as the squad divided it', () => {
    const models = [kind({ rows: [{ name: 'Combi-weapon', choiceKey: 'models', optionId: 'combi' }] })]
    const choices = [{ key: 'models', options: [{ id: 'combi', count: 3 }] }]
    expect(heldWargear(models, choices, [])).toEqual([{ name: 'Combi-weapon', count: 3 }])
  })

  it('adds the same weapon selected through more than one choice', () => {
    const models = [
      kind({
        rows: [
          {
            name: 'Accursed weapon',
            choiceKey: 'pistol',
            optionId: 'pistol-accursed',
            alternatives: [{ choiceKey: 'bolter', optionId: 'bolter-accursed' }],
          },
        ],
      }),
    ]
    const choices = [
      { key: 'pistol', options: [{ id: 'pistol-accursed', count: 1 }] },
      { key: 'bolter', options: [{ id: 'bolter-accursed', count: 1 }] },
    ]

    expect(heldWargear(models, choices, [])).toEqual([{ name: 'Accursed weapon', count: 2 }])
  })

  it('adds up one weapon carried by more than one kind of model', () => {
    const models = [
      kind({ name: 'Veteran', fixed: [{ name: 'Bolt pistol' }], members: [{ id: 'veteran', choiceKey: null, baseCount: 4 }] }),
      kind({ name: 'Sergeant', fixed: [{ name: 'Bolt pistol' }], members: [{ id: 'sergeant', choiceKey: null, baseCount: 1 }] }),
    ]
    expect(heldWargear(models, [], [])).toEqual([{ name: 'Bolt pistol', count: 5 }])
  })

  it('keeps what the kinds never mention, such as an enhancement', () => {
    const models = [kind({ fixed: [{ name: 'Bolt pistol' }], members: [{ id: 'veteran', choiceKey: null, baseCount: 1 }] })]
    expect(
      heldWargear(
        models,
        [],
        [
          { name: 'Bolt pistol', count: 1 },
          { name: 'Artificer Armour', count: 1 },
        ],
      ),
    ).toEqual([
      { name: 'Bolt pistol', count: 1 },
      { name: 'Artificer Armour', count: 1 },
    ])
  })

  it('includes selected nested wargear that shares a name with a model row', () => {
    const models = [
      kind({
        rows: [{ name: 'Power fist', choiceKey: 'models', optionId: 'terminator' }],
      }),
    ]
    const choices = [
      { key: 'models', options: [{ id: 'terminator', count: 3 }] },
      { key: 'sergeant-weapon', options: [{ id: 'fist', name: 'Power fist', count: 1 }] },
    ]

    expect(heldWargear(models, choices, [{ name: 'Power fist', count: 4 }])).toEqual([{ name: 'Power fist', count: 4 }])
  })

  it('does not restore catalogue defaults that the drawn models replaced', () => {
    const models = [
      kind({
        fixed: [{ name: 'Plague knives' }],
        members: [{ id: 'specialist', choiceKey: 'models', baseCount: 0 }],
        rows: [{ name: 'Boltgun', choiceKey: 'guns', optionId: 'boltgun' }],
      }),
    ]
    const choices = [
      { key: 'models', options: [{ id: 'specialist', count: 4 }] },
      { key: 'guns', options: [{ id: 'boltgun', count: 0 }] },
    ]

    expect(
      heldWargear(models, choices, [
        { name: 'Plague knives', count: 5 },
        { name: 'Boltgun', count: 1 },
      ]),
    ).toEqual([{ name: 'Plague knives', count: 4 }])
  })

  it('does not count a fixed-size composition choice as extra wargear', () => {
    const models = [kind({ fixed: [{ name: 'Heavy thunder hammer' }], members: [{ id: 'veteran', choiceKey: null, baseCount: 1 }] })]
    const choices = [
      {
        key: 'composition',
        name: 'Unit composition',
        options: [{ id: 'five-models', count: 1, pieceCounts: [{ name: 'Heavy thunder hammer', count: 1 }] }],
      },
    ]

    expect(heldWargear(models, choices, [{ name: 'Heavy thunder hammer', count: 1 }])).toEqual([{ name: 'Heavy thunder hammer', count: 1 }])
  })

  it('counts the pieces selected by one composite model row', () => {
    const models = [
      kind({
        rows: [
          {
            name: 'Power weapon and Astartes shield',
            choiceKey: 'weapon',
            optionId: 'sword-and-shield',
            pieces: ['Power weapon', 'Astartes shield'],
          },
        ],
      }),
    ]
    const choices = [{ key: 'weapon', options: [{ id: 'sword-and-shield', count: 1 }] }]

    expect(heldWargear(models, choices, [])).toEqual([
      { name: 'Power weapon', count: 1 },
      { name: 'Astartes shield', count: 1 },
    ])
  })

  /**
   * A pairing a player takes by name is what opens a choice for each weapon in it, and
   * each of those is drawn as a row of its own below. The row below is where the count
   * comes from, and counting the pairing as well armed one Nob like two.
   */
  it('counts a weapon once when a pairing and the choice it opens both name it', () => {
    const models = [
      kind({
        name: 'Nob',
        members: [{ id: 'nob', choiceKey: null, baseCount: 1 }],
        rows: [
          {
            name: 'Kustom Choppa and Kombi-skorcha',
            choiceKey: 'nob/weapons',
            optionId: 'pairing',
            pieces: ['Kustom Choppa', 'Kombi-skorcha'],
          },
          { name: 'Kustom Choppa', choiceKey: 'nob/weapons/pairing/choppa', optionId: 'kustom-choppa' },
          { name: 'Power Klaw', choiceKey: 'nob/weapons/pairing/choppa', optionId: 'power-klaw' },
          { name: 'Kombi-skorcha', choiceKey: 'nob/weapons/pairing/skorcha', optionId: 'kombi-skorcha' },
        ],
      }),
    ]
    const choices = [
      { key: 'nob/weapons', options: [{ id: 'pairing', count: 1 }] },
      {
        key: 'nob/weapons/pairing/choppa',
        options: [
          { id: 'kustom-choppa', count: 1 },
          { id: 'power-klaw', count: 0 },
        ],
      },
      { key: 'nob/weapons/pairing/skorcha', options: [{ id: 'kombi-skorcha', count: 1 }] },
    ]

    expect(
      heldWargear(models, choices, [
        { name: 'Kustom Choppa', count: 1 },
        { name: 'Kombi-skorcha', count: 1 },
      ]),
    ).toEqual([
      { name: 'Kustom Choppa', count: 1 },
      { name: 'Kombi-skorcha', count: 1 },
    ])
  })

  it('takes the weapon the opened choice settled on rather than the pairing’s own name for it', () => {
    const models = [
      kind({
        name: 'Nob',
        members: [{ id: 'nob', choiceKey: null, baseCount: 1 }],
        rows: [
          {
            name: 'Kustom Choppa and Kombi-skorcha',
            choiceKey: 'nob/weapons',
            optionId: 'pairing',
            pieces: ['Kustom Choppa', 'Kombi-skorcha'],
          },
          { name: 'Kustom Choppa', choiceKey: 'nob/weapons/pairing/choppa', optionId: 'kustom-choppa' },
          { name: 'Power Klaw', choiceKey: 'nob/weapons/pairing/choppa', optionId: 'power-klaw' },
          { name: 'Kombi-skorcha', choiceKey: 'nob/weapons/pairing/skorcha', optionId: 'kombi-skorcha' },
        ],
      }),
    ]
    const choices = [
      { key: 'nob/weapons', options: [{ id: 'pairing', count: 1 }] },
      {
        key: 'nob/weapons/pairing/choppa',
        options: [
          { id: 'kustom-choppa', count: 0 },
          { id: 'power-klaw', count: 1 },
        ],
      },
      { key: 'nob/weapons/pairing/skorcha', options: [{ id: 'kombi-skorcha', count: 1 }] },
    ]

    expect(
      heldWargear(models, choices, [
        { name: 'Power Klaw', count: 1 },
        { name: 'Kombi-skorcha', count: 1 },
      ]),
    ).toEqual([
      { name: 'Power Klaw', count: 1 },
      { name: 'Kombi-skorcha', count: 1 },
    ])
  })

  it('falls back to the catalogue for a unit with no kinds at all', () => {
    expect(heldWargear([], [], [{ name: 'Relic blade', count: 1 }])).toEqual([{ name: 'Relic blade', count: 1 }])
  })
})

describe('saved roster price input', () => {
  const saved = {
    catalogueId: 'necrons',
    detachmentIds: ['skyshroud-spearhead'],
    disposition: 'priority-assets',
    limit: 600,
    picks: [],
    waivedRules: [],
    optionalRules: ['kotc-borrowed-disposition'] as OptionalRuleId[],
    borrowedDetachmentId: 'the-phaerons-armoury',
  }

  it('carries the borrow so the borrowed disposition stays allowed', () => {
    expect(savedRosterPriceInput(saved)).toMatchObject({
      disposition: 'priority-assets',
      borrowedDetachmentId: 'the-phaerons-armoury',
      optionalRules: ['kotc-borrowed-disposition'],
    })
  })

  it('defaults a list that borrows nothing to no borrow', () => {
    const { optionalRules: _rules, borrowedDetachmentId: _borrowed, ...plain } = saved
    expect(savedRosterPriceInput(plain)).toMatchObject({ borrowedDetachmentId: null, optionalRules: undefined })
  })
})

describe('the name an unnamed list falls back on', () => {
  const necrons = () =>
    bookOf({
      name: 'Necrons',
      selectionEntries: [
        { id: 'ctan', name: "C'tan Shard of the Nightbringer", type: 'unit', costs: pointsCost(330) },
        {
          id: 'hexmark',
          name: 'Hexmark Destroyer',
          type: 'unit',
          costs: pointsCost(90),
          selectionEntries: [{ id: 'warlord', name: 'Warlord', type: 'upgrade' }],
        },
      ],
      sharedSelectionEntries: [
        {
          id: 'wrapper',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'choices',
              name: 'Detachment',
              selectionEntries: [{ id: 'hypercrypt', name: 'Hypercrypt Legion', type: 'upgrade' }],
            },
          ],
        },
      ],
    })

  const priceOf = (units: { entryId: string; toggles?: Record<string, number> }[]) =>
    calculateRosterPrice({ catalogueId: 'cat', detachmentIds: ['hypercrypt'], disposition: null, limit: 1_000, units }, necrons(), null)

  it('names the detachment, the size, the centrepiece and the Warlord', () => {
    expect(priceOf([{ entryId: 'ctan' }, { entryId: 'hexmark', toggles: { warlord: 1 } }])?.label).toBe("HL 1K - C'tan & Hexmark")
  })

  it('does not name an invented Warlord toggle', () => {
    expect(priceOf([{ entryId: 'ctan' }, { entryId: 'hexmark', toggles: { invented: 1 } }])?.label).toBe("HL 1K - C'tan")
  })

  it('is the detachment and the size while the list is still empty', () => {
    expect(priceOf([])?.label).toBe('HL 1K')
  })
})

describe('roster-aware picker limits', () => {
  const loaded = bookOf({
    categoryEntries: [
      {
        id: 'allies',
        name: 'Allies',
        constraints: [{ id: 'cap', type: 'max', field: 'selections', scope: 'roster', includeChildSelections: true, value: 0 }],
        modifiers: [
          {
            field: 'cap',
            type: 'increment',
            value: 1,
            repeats: [{ childId: 'line', field: 'selections', scope: 'roster', includeChildSelections: true, value: 1, repeats: 1 }],
          },
        ],
      },
    ],
    selectionEntries: ['line', 'beast', 'hero'].map((id) => ({
      ...cappedLord(id, id),
      categoryLinks: id === 'line' ? [] : [{ id: `${id}-ally`, targetId: 'allies' }],
    })),
  })
  it.each([
    [[], 0],
    [['line'], 1],
    [['line', 'line'], 2],
    [['line', 'hero'], 0],
    [['line', 'beast'], 1],
  ] as const)('prices the available beast copies with roster %j', (ids, expected) => {
    const result = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        limit: 2000,
        units: ids.map((entryId) => ({ entryId })),
        includeUnitLimits: true,
      },
      loaded,
      rulesWithout,
    )
    expect(result?.unitLimits?.find((unit) => unit.id === 'beast')?.limit).toBe(expected)
  })
})

describe('a saved loadout applied to another roster', () => {
  const into = (
    loaded: ReturnType<typeof bookOf>,
    limit: number,
    held: { entryId: string }[],
    loadout: Parameters<typeof loadoutPicks>[0],
  ) =>
    calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        waivedRules: ['warlord'],
        limit,
        units: [...held, ...loadoutPicks(loadout, 'cat')!],
      },
      loaded,
      rulesWithout,
    )?.errors.map((error) => error.message)

  it('reports a wargear choice the destination rules version no longer offers', () => {
    const loaded = bookOf({ selectionEntries: [{ id: 'current', name: 'Current unit', type: 'model', costs: pointsCost(50) }] })
    const loadout = { catalogueId: 'mfm-15~cat', pick: { entryId: 'current', choices: { old: 'weapon' } } }

    expect(into(loaded, 2_000, [], loadout)).toEqual(['a saved choice is no longer available; reselect this unit’s options'])
  })

  it('reports a copy beyond the destination battle size limit', () => {
    const loaded = bookOf({ selectionEntries: [cappedLord('lord', 'Warlord')] })
    const loadout = { catalogueId: 'cat', pick: { entryId: 'lord' } }

    expect(into(loaded, 1_000, [{ entryId: 'lord' }, { entryId: 'lord' }], loadout)).toEqual(['allows at most 2, has 3'])
  })
})

describe('a datasheet VS Data prices', () => {
  const walker = {
    id: 'walker',
    name: 'Walker',
    type: 'model' as const,
    costs: pointsCost(100),
    selectionEntryGroups: [
      {
        id: 'arms',
        name: 'Arms',
        defaultSelectionEntryId: 'claw',
        constraints: [
          { id: 'arms-min', type: 'min' as const, value: 1, field: 'selections', scope: 'parent' },
          { id: 'arms-max', type: 'max' as const, value: 1, field: 'selections', scope: 'parent' },
        ],
        selectionEntries: [
          { id: 'claw', name: 'Claw', type: 'upgrade' as const },
          { id: 'lance', name: 'Lance', type: 'upgrade' as const, costs: pointsCost(15) },
        ],
      },
    ],
  }
  const loaded = {
    ...bookOf({ selectionEntries: [walker] }),
    vsPoints: {
      books: { cat: 'host' },
      factions: { host: { name: 'Host' } },
      units: {
        walker: {
          faction: 'host',
          tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 80 }] }],
          wargear: [{ item: 'Lance', points: 10 }],
        },
      },
      detachments: {},
    },
  }
  const price = (choices?: Record<string, string>) =>
    calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        waivedRules: ['warlord'],
        limit: 2000,
        units: [{ entryId: 'walker', choices }],
      },
      loaded,
      rulesWithout,
    )?.points

  it('costs its VS Data row, whatever the catalogue charges', () => {
    expect(price()).toBe(80)
  })

  it('adds the VS Data price of a priced item it takes, once', () => {
    expect(price({ arms: 'lance' })).toBe(90)
  })
})

describe('a pick saved in an earlier rules version its list no longer holds', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  /** One rules version's VS Data, its squad fielding `model` at `points`. */
  const version = (update: string, model: string, points: number) =>
    vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update },
        unavailable: [],
        points: [
          {
            id: 'test',
            factions: [
              {
                id: 'host',
                detachments: [],
                units: [{ id: 'host.squad', name: 'Squad', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points }] }] }],
              },
            ],
          },
        ],
        definitions: {
          faction: { host: record('Host', {}) },
          unit: { 'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }) },
          model: { [`host.squad.${model}`]: record(model, { unit: 'host.squad', min: 1, max: 1, wargear: {} }) },
        },
      },
      { books: { cat: 'host' }, detachments: {}, units: { squad: 'host.squad' }, enhancements: {} },
      null,
      (id) => (id === 'squad' ? 'Squad' : undefined),
    )
  const legacy = version('MFM 1.4', 'veteran', 90)
  const loaded = {
    ...bookOf({ selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit', costs: pointsCost(100) }] }),
    vsRoster: version('MFM 1.6', 'trooper', 80),
    vsRosterIn: (rulesVersion: string) => (rulesVersion === 'legacy' ? legacy : null),
  }
  const price = (veterans: number, picksForPrice: (picks: RosterPick[]) => RosterPick[] = (picks) => picks) =>
    calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        waivedRules: ['warlord'],
        limit: 2000,
        units: picksForPrice([
          { entryId: 'squad', vs: { models: { 'host.squad.veteran': veterans }, options: {} }, rulesVersion: 'legacy' },
        ]),
      },
      loaded,
      rulesWithout,
    )

  it('costs what its saved rules version charges', () => {
    expect(price(1)?.points).toBe(90)
  })

  it('still uses the earlier price when the roster builder prepares the picks', () => {
    const assessment = price(1, normalisePicks)
    expect(assessment?.points).toBe(90)
    expect(assessment?.unhandled).toContain(
      'Squad is kept as saved under MFM 1.4, since MFM 1.6 no longer has its loadout. Remove it and add it again to field it under MFM 1.6.',
    )
  })

  it('says the unit is kept as saved, and how to field it under the current rules', () => {
    expect(price(1)?.unhandled).toContain(
      'Squad is kept as saved under MFM 1.4, since MFM 1.6 no longer has its loadout. Remove it and add it again to field it under MFM 1.6.',
    )
  })

  it('is checked by its saved rules version', () => {
    expect(price(2)?.errors.some((error) => error.entryId === 'squad')).toBe(true)
  })
})

describe('a unit’s own piece named as one of its Detachment’s Enhancements', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const weapon = (id: string, name: string) => ({
    id,
    name,
    type: 'upgrade' as const,
    constraints: [
      { id: `${id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' },
      { id: `${id}-max`, type: 'max' as const, value: 1, field: 'selections', scope: 'parent' },
    ],
    profiles: [
      {
        id: `${id}-profile`,
        name,
        typeId: 'ranged',
        typeName: 'Ranged Weapons',
        characteristics: [{ name: 'Range', typeId: 'range', $text: '12"' }],
      },
    ],
  })
  // As Yvraine's Storm of Whispers, a weapon of hers, beside Devoted of Ynnead's Enhancement of that name that only a
  // WARLOCK may take: the frozen maps file the Enhancement's own option, never her weapon.
  const loaded = {
    ...bookOf({
      selectionEntries: [
        {
          id: 'detachment',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'ynnead', name: 'Devoted of Ynnead', type: 'upgrade' }] },
          ],
        },
        {
          id: 'herald',
          name: 'Herald',
          type: 'unit',
          selectionEntries: [
            {
              id: 'herald-model',
              name: 'Herald',
              type: 'model',
              constraints: [
                { id: 'herald-model-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                { id: 'herald-model-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
              ],
              selectionEntries: [weapon('whispers', 'Storm of Whispers'), weapon('fan', 'Fan')],
            },
          ],
        },
      ],
    }),
    vsPoints: {
      books: {},
      factions: {},
      units: {},
      detachments: {
        ynnead: {
          faction: 'host',
          name: 'Devoted of Ynnead',
          dp: 1,
          enhancements: [{ name: 'Storm of Whispers', points: 10, id: 'host.ynnead.storm' }],
          enhancementIds: { 'storm-option': 'host.ynnead.storm' },
        },
      },
    } satisfies VsPointsIndex,
    vsRoster: vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { host: record('Host', {}) },
          detachment: { 'host.ynnead': record('Devoted of Ynnead', { faction: 'host' }) },
          enhancement: {
            'host.ynnead.storm': record('Storm of Whispers', {
              detachment: 'host.ynnead',
              type: 'model',
              eligibility: { anyOf: [{ keywords: ['WARLOCK'] }] },
            }),
          },
        },
      },
      { books: {}, detachments: { ynnead: 'host.ynnead' }, units: {}, enhancements: {} },
      null,
      () => undefined,
    ),
  }

  it('is the unit’s wargear, not an Enhancement it is forced to take', () => {
    const unit = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: ['ynnead'],
        disposition: null,
        waivedRules: ['warlord'],
        limit: 2000,
        units: [{ entryId: 'herald' }],
      },
      loaded,
      rulesWithout,
    )?.units[0]
    expect({
      enhancements: unit?.enhancements,
      wargear: unit?.wargear.map((piece) => piece.name),
      fixedEnhancements: unit?.fixedEnhancements ?? [],
    }).toEqual({ enhancements: [], wargear: ['Storm of Whispers', 'Fan'], fixedEnhancements: [] })
  })
})

describe('a Detachment that needs a particular Warlord, held by a VS pick', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  // As Devoted of Ynnead's error until Yvraine holds the Warlord: it counts her Warlord across the roster, which VS Data's
  // pick holds in its own stead while its tree leaves the catalogue's evaluation.
  const loaded = bookOf({
    selectionEntries: [
      {
        id: 'detachment',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          {
            id: 'detachments',
            name: 'Detachment',
            selectionEntries: [
              {
                id: 'ynnead',
                name: 'Devoted of Ynnead',
                type: 'upgrade',
                modifiers: [
                  {
                    type: 'add',
                    field: 'error',
                    value: 'needs Yvraine as Warlord',
                    conditions: [
                      {
                        type: 'lessThan',
                        value: 1,
                        field: 'selections',
                        scope: 'roster',
                        childId: 'yvraine-warlord',
                        shared: true,
                        includeChildSelections: true,
                        includeChildForces: true,
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        id: 'yvraine',
        name: 'Yvraine',
        type: 'unit',
        costs: pointsCost(100),
        selectionEntries: [{ id: 'yvraine-warlord', name: 'Warlord', type: 'upgrade' }],
      },
      {
        // A catalogue pick her Warlord makes illegal, which only the read that counts her finds.
        id: 'auxiliary',
        name: 'Auxiliary',
        type: 'unit',
        costs: pointsCost(50),
        modifiers: [
          {
            type: 'add',
            field: 'error',
            value: 'cannot serve beside Yvraine as Warlord',
            conditions: [
              {
                type: 'atLeast',
                value: 1,
                field: 'selections',
                scope: 'roster',
                childId: 'yvraine-warlord',
                shared: true,
                includeChildSelections: true,
                includeChildForces: true,
              },
            ],
          },
        ],
      },
    ],
  })
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      definitions: {
        faction: { host: record('Host', {}) },
        detachment: { 'host.ynnead': record('Devoted of Ynnead', { faction: 'host', requiredWarlords: ['host.yvraine.yvraine'] }) },
        unit: { 'host.yvraine': record('Yvraine', { faction: 'host', keywords: ['CHARACTER'], sizes: [1] }) },
        model: { 'host.yvraine.yvraine': record('Yvraine', { unit: 'host.yvraine', min: 1, max: 1, wargear: {} }) },
      },
      points: [
        {
          id: 'test',
          factions: [
            {
              id: 'host',
              detachments: [{ id: 'host.ynnead', dp: 1, enhancements: [] }],
              units: [{ id: 'host.yvraine', name: 'Yvraine', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 100 }] }] }],
            },
          ],
        },
      ],
    },
    { books: { cat: 'host' }, detachments: { ynnead: 'host.ynnead' }, units: { yvraine: 'host.yvraine' }, enhancements: {} },
    null,
    (id) => (id === 'yvraine' ? 'Yvraine' : undefined),
  )
  const errorsWith = (warlord: string | undefined, others: { entryId: string }[] = []) =>
    calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: ['ynnead'],
        disposition: null,
        limit: 2_000,
        units: [{ entryId: 'yvraine', vs: { models: { 'host.yvraine.yvraine': 1 }, options: {}, warlord } }, ...others],
      },
      { ...loaded, vsRoster },
      rulesWithout,
    )!.errors.map((error) => error.message)

  it('is met once the pick holds it', () => {
    expect(errorsWith('host.yvraine.yvraine')).not.toContain('needs Yvraine as Warlord')
  })

  it('stands while no unit holds it', () => {
    expect(errorsWith(undefined)).toContain('needs Yvraine as Warlord')
  })

  it('keeps the error her Warlord raises on a catalogue pick', () => {
    const errors = errorsWith('host.yvraine.yvraine', [{ entryId: 'auxiliary' }])
    expect(errors).not.toContain('needs Yvraine as Warlord')
    expect(errors).toContain('cannot serve beside Yvraine as Warlord')
  })
})

describe('a unit that must be the Warlord beside a Warlord only VS Data defines', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const loaded = bookOf({ selectionEntries: [{ id: 'primarch', name: 'Primarch', type: 'unit', costs: pointsCost(300) }] })
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        unit: {
          'host.primarch': record('Primarch', { faction: 'host', keywords: ['CHARACTER'], sizes: [1] }),
          'host.hero': record('Hero', { faction: 'host', keywords: ['CHARACTER'], sizes: [1] }),
        },
        model: {
          'host.primarch.primarch': record('Primarch', { unit: 'host.primarch', min: 1, max: 1, wargear: {}, warlord: 'required' }),
          'host.hero.hero': record('Hero', { unit: 'host.hero', min: 1, max: 1, wargear: {} }),
        },
      },
    },
    { books: { cat: 'host' }, detachments: {}, units: { primarch: 'host.primarch' }, enhancements: {} },
    null,
    (id) => (id === 'primarch' ? 'Primarch' : undefined),
  )

  it('yields the Warlord to it', () => {
    const priced = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        limit: 2_000,
        units: [
          { entryId: 'vs:host.hero', vs: { models: { 'host.hero.hero': 1 }, options: {}, warlord: 'host.hero.hero' } },
          { entryId: 'primarch', vs: { models: { 'host.primarch.primarch': 1 }, options: {} } },
        ],
      },
      { ...loaded, vsRoster },
      rulesWithout,
    )!
    expect(priced.units[1]!.toggles.filter((toggle) => toggle.name === 'Warlord').map((toggle) => toggle.required ?? false)).toEqual([
      false,
    ])
  })
})

describe('an option price a catalogue pick shows on the current rules version', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const unsettled = { unresolved: 'not yet priced' }
  const construction = {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'test' },
    unavailable: [],
    definitions: {
      faction: { host: record('Host', {}), ally: record('Ally', {}) },
      detachment: { 'host.guard': record('Guard', { faction: 'host' }), 'host.wall': record('Wall', { faction: 'host' }) },
      enhancement: {
        'host.guard.banner': record('Banner', { detachment: 'host.guard', type: 'model', eligibility: { anyOf: [{}] } }),
        'host.wall.banner': record('Banner', { detachment: 'host.wall', type: 'model', eligibility: { anyOf: [{}] } }),
        'host.guard.relic': record('Relic', { detachment: 'host.guard', type: 'model', eligibility: { anyOf: [{}] } }),
      },
      unit: {
        'host.captain': record('Captain', { faction: 'host', keywords: ['CHARACTER'], sizes: [1] }),
        'host.retinue': record('Retinue', { faction: 'host', keywords: ['CHARACTER'], sizes: [3, 6] }),
        'host.priest': record('Priest', { faction: 'host', keywords: ['CHARACTER'], sizes: [1] }),
        'host.guardians': record('Guardians', { faction: 'host', keywords: ['INFANTRY'], sizes: [2, 3] }),
        'host.tank': record('Tank', { faction: 'host', keywords: ['VEHICLE'], sizes: [1] }),
        'host.wardens': record('Wardens', { faction: 'host', keywords: ['INFANTRY'], sizes: [2, 3] }),
        'host.lord': record('Lord', { faction: 'host', keywords: ['CHARACTER'], sizes: [1] }),
        'ally.priest': record('Priest', { faction: 'ally', keywords: ['CHARACTER'], sizes: [1] }),
      },
      model: {
        'host.retinue.hunter': record('Hunter', { unit: 'host.retinue', min: 3, max: 6, wargear: {} }),
        'host.retinue.hound': record('Hound', { unit: 'host.retinue', min: 0, max: 3, wargear: {} }),
        'host.guardians.guardian': record('Guardian', { unit: 'host.guardians', min: 2, max: 3, wargear: {} }),
        'host.wardens.warden': record('Warden', { unit: 'host.wardens', min: 2, max: 3, wargear: {} }),
      },
      wargear: {
        'host.captain.relic': record('Relic', {}),
        'host.priest.melta': record('Melta', {}),
        'host.priest.plasma': record('Plasma', {}),
        'host.tank.lascannon': record('Lascannon', {}),
        'host.lord.blade': record("Overlord's blade", {}),
        'ally.priest.melta': record('Melta', {}),
      },
    },
    points: [
      {
        id: 'test',
        factions: [
          {
            id: 'host',
            detachments: [
              {
                id: 'host.guard',
                dp: 1,
                enhancements: [
                  { id: 'host.guard.banner', points: 10 },
                  { id: 'host.guard.relic', points: unsettled },
                ],
              },
              { id: 'host.wall', dp: 1, enhancements: [{ id: 'host.wall.banner', points: 25 }] },
            ],
            units: [
              {
                id: 'host.captain',
                name: 'Captain',
                tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 80 }] }],
                wargear: [{ item: 'host.captain.relic', points: 10 }],
              },
              {
                id: 'host.retinue',
                name: 'Retinue',
                tiers: [
                  {
                    copies: { from: 1 },
                    costs: [
                      { models: 3, points: 60 },
                      { models: 6, points: 115, mix: { 'host.retinue.hunter': 3, 'host.retinue.hound': 3 } },
                      { models: 6, points: 170, mix: { 'host.retinue.hunter': 6 } },
                    ],
                  },
                ],
              },
              {
                id: 'host.tank',
                name: 'Tank',
                tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 160 }] }],
                wargear: [{ item: 'host.tank.lascannon', points: 5 }],
              },
              {
                id: 'host.wardens',
                name: 'Wardens',
                tiers: [
                  {
                    copies: { from: 1 },
                    costs: [
                      { models: 2, points: unsettled },
                      { models: 3, points: 195 },
                    ],
                  },
                ],
              },
              {
                id: 'host.lord',
                name: 'Lord',
                tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 90 }] }],
                wargear: [{ item: 'host.lord.blade', points: 10 }],
              },
              {
                id: 'host.guardians',
                name: 'Guardians',
                tiers: [
                  {
                    copies: { from: 1 },
                    costs: [
                      { models: 2, points: 130 },
                      { models: 3, points: 195 },
                    ],
                  },
                ],
              },
              {
                id: 'host.priest',
                name: 'Priest',
                tiers: [
                  { copies: { from: 1, to: 1 }, costs: [{ models: 1, points: 50 }] },
                  { copies: { from: 2 }, costs: [{ models: 1, points: 60 }] },
                ],
                wargear: [
                  { item: 'host.priest.melta', points: 10 },
                  { item: 'host.priest.plasma', points: unsettled },
                ],
              },
            ],
          },
          {
            id: 'ally',
            detachments: [],
            units: [
              {
                id: 'ally.priest',
                name: 'Priest',
                tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 50 }] }],
                wargear: [{ item: 'ally.priest.melta', points: 20 }],
              },
            ],
          },
        ],
      },
    ],
  }
  // Each Detachment prints a Banner; the captain's and the retinue's options are the Guard's, filed under it alone. The
  // priest is another unit read in the ally's book than in the list's own.
  const ids = {
    books: { cat: 'host', ally: 'ally' },
    detachments: { guard: 'host.guard', wall: 'host.wall' },
    units: {
      captain: 'host.captain',
      retinue: 'host.retinue',
      priest: 'host.priest',
      'ally/priest': 'ally.priest',
      guardians: 'host.guardians',
      tank: 'host.tank',
      wardens: 'host.wardens',
      lord: 'host.lord',
    },
    enhancements: {
      'host.guard/banner': 'host.guard.banner',
      'host.guard/retinue-banner': 'host.guard.banner',
      'host.wall/wall-banner': 'host.wall.banner',
      'host.guard/relic': 'host.guard.relic',
    },
  }
  const names: Record<string, string> = {
    captain: 'Captain',
    retinue: 'Retinue',
    priest: 'Priest',
    guardians: 'Guardians',
    tank: 'Tank',
    wardens: 'Wardens',
    lord: 'Lord',
    banner: 'Banner',
    'retinue-banner': 'Banner',
    'wall-banner': 'Banner',
    relic: 'Relic',
  }
  const nameOf = (id: string) => names[id]
  const enhancements = (id: string, options: [string, string][]) => ({
    id,
    name: 'Enhancements',
    constraints: [{ id: `${id}-max`, field: 'selections', scope: 'self', type: 'max' as const, value: 1 }],
    selectionEntries: options.map(([option, name]) => ({ id: option, name, type: 'upgrade' as const, costs: pointsCost(15) })),
  })
  /** A unit whose size is a choice of composition, each holding its models, as the Allarus Custodians' is. */
  const composed = (id: string, name: string) => ({
    id,
    name,
    type: 'unit' as const,
    selectionEntryGroups: [
      {
        id: `${id}-composition`,
        name: 'Unit Composition',
        defaultSelectionEntryId: `${id}-2`,
        constraints: [
          { id: `${id}-composition-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' },
          { id: `${id}-composition-max`, type: 'max' as const, value: 1, field: 'selections', scope: 'parent' },
        ],
        selectionEntries: [2, 3].map((models) => ({
          id: `${id}-${models}`,
          name: `${models} models`,
          type: 'upgrade' as const,
          costs: pointsCost(models * 130),
          selectionEntries: [
            {
              id: `${id}-${models}-model`,
              name: name.slice(0, -1),
              type: 'model' as const,
              constraints: [
                { id: `${id}-${models}-min`, type: 'min' as const, value: models, field: 'selections', scope: 'parent' },
                { id: `${id}-${models}-max`, type: 'max' as const, value: models, field: 'selections', scope: 'parent' },
              ],
            },
          ],
        })),
      },
    ],
  })
  const loaded = {
    ...bookOf({
      selectionEntries: [
        {
          id: 'detachment',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'detachments',
              name: 'Detachment',
              selectionEntries: [
                { id: 'guard', name: 'Guard', type: 'upgrade' },
                { id: 'wall', name: 'Wall', type: 'upgrade' },
              ],
            },
          ],
        },
        {
          id: 'captain',
          name: 'Captain',
          type: 'unit',
          costs: pointsCost(80),
          selectionEntryGroups: [
            enhancements('enhancements', [
              ['banner', 'Banner'],
              ['relic', 'Relic'],
            ]),
          ],
        },
        {
          id: 'retinue',
          name: 'Retinue',
          type: 'unit',
          selectionEntries: [
            {
              id: 'retinue-body',
              name: 'Body',
              type: 'model',
              costs: pointsCost(20),
              constraints: [
                { id: 'body-min', type: 'min', value: 3, field: 'selections', scope: 'parent' },
                { id: 'body-max', type: 'max', value: 6, field: 'selections', scope: 'parent' },
              ],
            },
          ],
          selectionEntryGroups: [enhancements('retinue-enhancements', [['retinue-banner', 'Banner']])],
        },
        {
          // Its sponson holds a lascannon VS Data prices, which a heavy bolter it doesn't price may replace.
          id: 'tank',
          name: 'Tank',
          type: 'model',
          costs: pointsCost(160),
          selectionEntryGroups: [
            {
              id: 'tank-sponson',
              name: 'Lascannon',
              defaultSelectionEntryId: 'tank-lascannon',
              constraints: [
                { id: 'sponson-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                { id: 'sponson-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
              ],
              selectionEntries: [
                { id: 'tank-lascannon', name: 'Lascannon', type: 'upgrade', costs: pointsCost(0) },
                { id: 'tank-bolter', name: 'Heavy bolter', type: 'upgrade', costs: pointsCost(0) },
              ],
            },
          ],
        },
        composed('guardians', 'Guardians'),
        // VS Data hasn't settled the price of its two-model size.
        composed('wardens', 'Wardens'),
        {
          // Its blade is a described weapon that holds a resurrection orb, which VS Data doesn't price.
          id: 'lord',
          name: 'Lord',
          type: 'model',
          costs: pointsCost(90),
          selectionEntryGroups: [
            {
              id: 'lord-weapon',
              name: 'Weapon',
              defaultSelectionEntryId: 'lord-staff',
              constraints: [
                { id: 'lord-weapon-min', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                { id: 'lord-weapon-max', type: 'max', value: 1, field: 'selections', scope: 'parent' },
              ],
              selectionEntries: [
                { id: 'lord-staff', name: 'Staff', type: 'upgrade', costs: pointsCost(0) },
                {
                  id: 'lord-blade',
                  name: "Overlord's blade",
                  type: 'upgrade',
                  costs: pointsCost(0),
                  profiles: [{ id: 'lord-blade-profile', name: "Overlord's blade", typeName: 'Melee Weapons' }],
                  selectionEntries: [
                    {
                      id: 'lord-orb',
                      name: 'Resurrection orb',
                      type: 'upgrade',
                      costs: pointsCost(0),
                      constraints: [{ id: 'lord-orb-min', type: 'min', value: 1, field: 'selections', scope: 'parent' }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: 'priest',
          name: 'Priest',
          type: 'unit',
          costs: pointsCost(50),
          selectionEntryGroups: [
            {
              id: 'priest-arms',
              name: 'Arms',
              constraints: [{ id: 'priest-arms-max', type: 'max', value: 1, field: 'selections', scope: 'parent' }],
              // Plasma's VS Data price isn't settled, and VS Data prices no Censer, so neither adds to the charge.
              selectionEntries: [
                { id: 'priest-melta', name: 'Melta', type: 'upgrade', costs: pointsCost(5) },
                { id: 'priest-plasma', name: 'Plasma', type: 'upgrade', costs: pointsCost(5) },
                { id: 'priest-censer', name: 'Censer', type: 'upgrade', costs: pointsCost(5) },
              ],
            },
          ],
        },
      ],
    }),
    vsRoster: vsRosterData(construction, ids, null, nameOf),
    vsPoints: vsPointsIndex(vsRosterDefinitions(vsRosterData(construction, ids, null, nameOf)), ids, null, nameOf),
  }
  const priced = (detachmentIds: string[], pick: RosterPick) =>
    calculateRosterPrice({ catalogueId: 'cat', detachmentIds, disposition: null, limit: 2000, units: [pick] }, loaded, rulesWithout)
      ?.units[0]
  /** The price the pick shows for the option, and what taking it adds to the pick's charged points. */
  const shownAndCharged = (detachmentIds: string[], pick: RosterPick, choice: string, option: string) => {
    const taken = priced(detachmentIds, { ...pick, choices: { [choice]: option } })
    const without = priced(detachmentIds, pick)
    return {
      shown: taken?.choices.find((candidate) => candidate.key === choice)?.options.find((candidate) => candidate.id === option)?.points,
      charged: (taken?.points ?? 0) - (without?.points ?? 0),
    }
  }

  it('shows an Enhancement at its filed record’s price, as the unit is charged, though another Detachment names one alike', () => {
    const unit = priced(['guard', 'wall'], { entryId: 'captain', choices: { enhancements: 'banner' } })
    expect({
      shown: unit?.choices.find((choice) => choice.key === 'enhancements')?.options.find((option) => option.id === 'banner')?.points,
      charged: unit?.points,
    }).toEqual({ shown: 10, charged: 90 })
  })

  it('shows an Enhancement at the catalogue’s price where the pick’s size leaves VS Data unable to charge it', () => {
    expect(shownAndCharged(['guard', 'wall'], { entryId: 'retinue', models: 6 }, 'retinue-enhancements', 'retinue-banner')).toEqual({
      shown: 15,
      charged: 15,
    })
  })

  it('shows an allied pick’s item at the price of the unit its list’s book charges it as', () => {
    expect(shownAndCharged([], { entryId: 'priest', catalogueId: 'ally' }, 'priest-arms', 'priest-melta')).toEqual({
      shown: 10,
      charged: 10,
    })
  })

  it.each([
    ['whose VS Data price is not settled', 'priest-plasma'],
    ['VS Data does not price', 'priest-censer'],
  ])('shows an item %s at nothing, as the charge adds nothing', (_, option) => {
    expect(shownAndCharged([], { entryId: 'priest' }, 'priest-arms', option)).toEqual({ shown: 0, charged: 0 })
  })

  const shownOn = (pick: RosterPick, choice: string, option: string) =>
    priced([], pick)
      ?.choices.find((candidate) => candidate.key === choice)
      ?.options.find((candidate) => candidate.id === option)?.points

  it('shows a size option at what choosing it moves the charge from the size the pick is saved at', () => {
    const saved = { entryId: 'guardians', models: 2 }
    expect({
      shown: shownOn(saved, 'guardians-composition', 'guardians-3'),
      charged:
        (priced([], { entryId: 'guardians', choices: { 'guardians-composition': 'guardians-3' } })?.points ?? 0) -
        (priced([], saved)?.points ?? 0),
    }).toEqual({ shown: 65, charged: 65 })
  })

  it('shows a smaller size at nothing though it lowers the charge, the builder showing no negative price', () => {
    const larger = { entryId: 'guardians', choices: { 'guardians-composition': 'guardians-3' } }
    expect({
      shown: shownOn(larger, 'guardians-composition', 'guardians-2'),
      lowered:
        (priced([], { entryId: 'guardians', choices: { 'guardians-composition': 'guardians-2' } })?.points ?? 0) -
        (priced([], larger)?.points ?? 0),
    }).toEqual({ shown: 0, lowered: -65 })
  })

  it('shows a size VS Data has not priced at nothing, not the catalogue’s price', () => {
    expect(shownOn({ entryId: 'wardens', choices: { 'wardens-composition': 'wardens-3' } }, 'wardens-composition', 'wardens-2')).toBe(0)
  })

  it('shows an option that only lowers the charge at nothing, the builder showing no negative price', () => {
    const bolter = { entryId: 'tank', choices: { 'tank-sponson': 'tank-bolter' } }
    expect({
      shown: shownOn(bolter, 'tank-sponson', 'tank-bolter'),
      lowered: (priced([], bolter)?.points ?? 0) - (priced([], { entryId: 'tank' })?.points ?? 0),
    }).toEqual({ shown: 0, lowered: -5 })
  })

  it('shows a weapon holding an item VS Data does not price at its own price, as it is charged', () => {
    expect(shownAndCharged([], { entryId: 'lord' }, 'lord-weapon', 'lord-blade')).toEqual({ shown: 10, charged: 10 })
  })

  it('shows a later copy’s item at what it adds to that copy’s charge', () => {
    const second = (choices?: Record<string, string>) =>
      calculateRosterPrice(
        {
          catalogueId: 'cat',
          detachmentIds: [],
          disposition: null,
          limit: 2000,
          units: [{ entryId: 'priest' }, { entryId: 'priest', ...(choices ? { choices } : {}) }],
        },
        loaded,
        rulesWithout,
      )?.units[1]
    const taken = second({ 'priest-arms': 'priest-melta' })
    expect({
      shown: taken?.choices.find((choice) => choice.key === 'priest-arms')?.options.find((option) => option.id === 'priest-melta')?.points,
      charged: (taken?.points ?? 0) - (second()?.points ?? 0),
      copy: second()?.points,
    }).toEqual({ shown: 10, charged: 10, copy: 60 })
  })

  it('shows an Enhancement whose price VS Data has not settled at its catalogue option’s price, not an item of its name', () => {
    expect(shownAndCharged(['guard'], { entryId: 'captain' }, 'enhancements', 'relic')).toEqual({ shown: 15, charged: 15 })
  })
})
