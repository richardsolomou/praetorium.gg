import { blockingErrors } from '../core/rosterLegality'
import { describe, expect, it, vi } from 'vitest'
import { checkRoster } from 'vs-data/roster'
import type { OptionalRuleId } from '../core/battle'
import type { FixtureEntry as SelectionEntry } from './catalogue.fixtures'
import { calculateRosterPrice, findEnhancementDescription, savedRosterPriceInput, resolveDisposition } from '../shared/pricing'
import { heldWargear } from '../shared/heldWargear'
import { deploymentRules } from '../shared/rosterDeployment'
import { isCatalogueSelfContradiction, kotcViolations } from '../shared/formatRestrictions'
import { descriptionKey } from '../shared/datacards'
import { vsRosterData, vsRosterDefinitions } from '../shared/vsDataLegality'
import { bookOf, categories, enhancement, points as pointsCost, shelfOf } from './catalogue.fixtures'
import type { LoadedRules } from '../shared/rules'
import { NO_IMPORT_NAMES } from '../shared/importNames'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { RosterPick } from '../core/roster'
import { type VsPointsIndex, vsPointsIndex } from '../shared/vsDataPoints'
import { routeSlug } from '../core/slug'
import { normalisePicks } from '../client/features/rosters/rosterPicks'

// VS Data's own checker, which one test makes refuse every Enhancement limit.
vi.mock('vs-data/roster', async (importOriginal) => {
  const original = await importOriginal<typeof import('vs-data/roster')>()
  return { ...original, checkRoster: vi.fn(original.checkRoster) }
})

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
  })
})

describe('enhancement descriptions', () => {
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
                rules: [],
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
    const noCard = () => ({ ...flyboyzRules(), detachmentDetails: new Map() })

    it('does not count its facts complete where the rules version holds no VS Data facts', () => {
      const withoutFacts = { ...book, vsRoster } as typeof book
      expect(price(noCard(), { entryId: 'warboss' }, withoutFacts)?.strategicReserveFactsComplete).toBe(false)
    })

    const withFacts = (facts: Record<string, object>) => ({ ...loaded, vsRoster: { ...loaded.vsRoster!, facts } }) as typeof book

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

    it('allows one enhancement in each of two units', () => {
      expect(errorsWith(undefined)).toEqual([])
    })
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

  it('is the detachment and the size while the list is still empty', () => {
    expect(priceOf([])?.label).toBe('HL 1K')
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
})

// Only another unit that must be the Warlord frees one, as two SUPREME COMMANDERs do; beside any other it still must be.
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
          'host.hero.hero': record('Hero', { unit: 'host.hero', min: 1, max: 1, wargear: {}, warlord: 'required' }),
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

// A Warlord a Detachment requires is no SUPREME COMMANDER, so the toggle and the problem list both keep one bound beside it.
describe('a unit that must be the Warlord beside one its Detachment requires', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const loaded = bookOf({ selectionEntries: [{ id: 'primarch', name: 'Primarch', type: 'unit', costs: pointsCost(300) }] })
  const tier = (points: number) => [{ copies: { from: 1 }, costs: [{ models: 1, points }] }]
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [
        {
          id: 'test',
          factions: [
            {
              id: 'host',
              detachments: [{ id: 'host.court', dp: 1, enhancements: [] }],
              units: [
                { id: 'host.primarch', name: 'Primarch', tiers: tier(300) },
                { id: 'host.hero', name: 'Hero', tiers: tier(100) },
              ],
            },
          ],
        },
      ],
      definitions: {
        faction: { host: record('Host', {}) },
        detachment: { 'host.court': record('Court', { faction: 'host', requiredWarlords: ['host.hero.hero'] }) },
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
    { books: { cat: 'host' }, detachments: { court: 'host.court' }, units: { primarch: 'host.primarch' }, enhancements: {} },
    null,
    (id) => (id === 'primarch' ? 'Primarch' : undefined),
  )

  it('keeps it bound as the problem list does', () => {
    const priced = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: ['court'],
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
    expect({
      required: priced.units[1]!.toggles.filter((toggle) => toggle.name === 'Warlord').map((toggle) => toggle.required ?? false),
      bound: priced.errors.some((error) => error.message === 'Primarch must be the warlord'),
    }).toEqual({ required: [true], bound: true })
  })
})

// The SUPREME COMMANDER rule reads the Warlord a unit only VS Data defines holds, which has no catalogue tree to hold it.
describe('a unit that must be the Warlord beside a Warlord with no catalogue tree', () => {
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
        // VS Data checks a book only where its faction has a Detachment (`vsDataBook`).
        detachment: { 'host.court': record('Court', { faction: 'host' }) },
        unit: {
          'host.primarch': record('Primarch', { faction: 'host', keywords: ['CHARACTER'], sizes: [1] }),
          'host.captain': record('Captain', { faction: 'host', keywords: ['CHARACTER'], sizes: [1] }),
        },
        model: {
          'host.primarch.primarch': record('Primarch', { unit: 'host.primarch', min: 1, max: 1, wargear: {}, warlord: 'required' }),
          'host.captain.captain': record('Captain', { unit: 'host.captain', min: 1, max: 1, wargear: {} }),
        },
      },
    },
    { books: { cat: 'host' }, detachments: {}, units: { primarch: 'host.primarch' }, enhancements: {} },
    null,
    (id) => (id === 'primarch' ? 'Primarch' : undefined),
  )

  it('says it must be the Warlord', () => {
    const priced = calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: [],
        disposition: null,
        limit: 2_000,
        units: [
          { entryId: 'vs:host.captain', vs: { models: { 'host.captain.captain': 1 }, options: {}, warlord: 'host.captain.captain' } },
          { entryId: 'primarch', vs: { models: { 'host.primarch.primarch': 1 }, options: {} } },
        ],
      },
      { ...loaded, vsRoster },
      rulesWithout,
    )!
    const told = priced.errors.filter((error) => error.message === 'Primarch must be the warlord')
    expect(told.map((error) => error.entryId)).toEqual(['primarch'])
    // The Warlord has its own rule to waive, so a list playing without the list rules is still held to it.
    expect(blockingErrors(told, ['list-rules'])).toEqual(told)
  })
  it.each([
    { size: 'a core battle size', limit: 2_000, rule: 'warlord' as const },
    { size: 'King of the Colosseum', limit: 600, rule: 'kotc-warlord' as const },
  ])('asks a list naming no Warlord for it at $size, unless the list waives its Warlord rule', ({ limit, rule }) => {
    const asked = (waived: boolean) =>
      calculateRosterPrice(
        {
          catalogueId: 'cat',
          detachmentIds: [],
          disposition: null,
          waivedRules: waived ? [rule] : [],
          limit,
          units: [{ entryId: 'primarch', vs: { models: { 'host.primarch.primarch': 1 }, options: {} } }],
        },
        { ...loaded, vsRoster },
        rulesWithout,
      )!.errors.some((error) => error.entryId === 'army' && error.message === 'needs Primarch as its Warlord')
    expect({ enforced: asked(false), waived: asked(true) }).toEqual({ enforced: true, waived: false })
  })
})

// King of the Colosseum is no VS Data battle size, so its own cap has to count as VS Data's checker counts elsewhere.
describe('the Enhancements a King of the Colosseum list holds', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const kinds = ['commander', 'ethereal', 'captain', 'scout'] as const
  const each = <T>(of: (kind: (typeof kinds)[number]) => [string, T]) => Object.fromEntries(kinds.map(of))
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        // Either kind of leader, never both, as T'au takes Commander Farsight or an Ethereal.
        faction: {
          host: record('Host', {
            unitLimits: [{ keywords: ['COMMANDER', 'ETHEREAL'], anyOf: [['COMMANDER'], ['ETHEREAL']], exclusive: true }],
          }),
        },
        detachment: { 'host.court': record('Court', { faction: 'host' }) },
        unit: each((kind) => [
          `host.${kind}`,
          record(kind, { faction: 'host', keywords: ['CHARACTER', 'INFANTRY', kind.toUpperCase()], sizes: [1] }),
        ]),
        model: each((kind) => [`host.${kind}.model`, record(kind, { unit: `host.${kind}`, min: 1, max: 1, wargear: {} })]),
        enhancement: each((kind) => [
          `host.court.${kind}`,
          record(`${kind} relic`, { detachment: 'host.court', type: 'model', eligibility: { anyOf: [{ keywords: ['CHARACTER'] }] } }),
        ]),
      },
    },
    { books: { cat: 'host' }, detachments: { court: 'host.court' }, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  const loaded = {
    ...bookOf({
      selectionEntries: [
        {
          id: 'detachment',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'court', name: 'Court', type: 'upgrade' }] },
          ],
        },
      ],
    }),
    vsRoster,
  }
  const overCap = (...held: (typeof kinds)[number][]) =>
    calculateRosterPrice(
      {
        catalogueId: 'cat',
        detachmentIds: ['court'],
        disposition: null,
        limit: 600,
        units: held.map((kind) => ({
          entryId: `vs:host.${kind}`,
          vs: { models: { [`host.${kind}.model`]: 1 }, options: {}, enhancement: `host.court.${kind}` },
        })),
      },
      loaded,
      rulesWithout,
    )!.errors.flatMap((error) => (/Enhancements/.test(error.message) ? [error.message] : []))

  it('counts one held by a unit under an either-or limit', () => {
    expect(overCap('ethereal', 'captain')).toEqual([])
    expect(overCap('ethereal', 'captain', 'scout')).toEqual(['allows at most 2 Enhancements, has 3'])
  })

  it('prices the list and claims no count where the checker refuses every limit', () => {
    let asked = 0
    vi.mocked(checkRoster).mockImplementation(() => {
      // An unbounded search would never return, so it fails here instead of hanging the run.
      if (++asked > 50) throw new Error('asked for limit after limit')
      return [{ code: 'enhancement-limit', message: 'a roster takes at most 0 enhancements' }]
    })
    try {
      expect(overCap('ethereal', 'captain', 'scout')).toEqual([])
    } finally {
      vi.mocked(checkRoster).mockReset()
    }
  })
})
