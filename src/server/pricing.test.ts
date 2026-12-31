import { blockingErrors } from '../core/rosterLegality'
import { describe, expect, it, vi } from 'vitest'
import { checkRoster } from 'vs-data/roster'
import type { OptionalRuleId } from '../core/battle'
import type { PriceInput } from '../contracts/schemas'
import { calculateRosterPrice, findEnhancementDescription, savedRosterPriceInput, resolveDisposition } from '../shared/pricing'
import { deploymentRules } from '../shared/rosterDeployment'
import { kotcViolations } from '../shared/formatRestrictions'
import { descriptionKey } from '../shared/datacards'
import { type VsRosterData, vsRosterDefinitions } from '../shared/vsDataLegality'
import { bookOf, categories, detachmentWrapper, shelfOf, testVsRoster } from './catalogue.fixtures'
import type { LoadedRules } from '../shared/rules'
import { NO_IMPORT_NAMES } from '../shared/importNames'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { RosterPick } from '../core/roster'
import type { PointsSnapshot } from '../core/vsDataConstruction'
import { type VsPointsIndex, vsPointsIndex } from '../shared/vsDataPoints'
import { normalisePicks } from '../client/features/rosters/rosterPicks'
import { record } from '../core/vsRecord.fixtures'

// VS Data's own checker, which one test makes refuse every Enhancement limit.
vi.mock('vs-data/roster', async (importOriginal) => {
  const original = await importOriginal<typeof import('vs-data/roster')>()
  return { ...original, checkRoster: vi.fn(original.checkRoster) }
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

type PointsFaction = PointsSnapshot['factions'][number]

const hostPoints = (units: PointsFaction['units'], detachments: PointsFaction['detachments'] = []) => [
  { id: 'test', factions: [{ id: 'host', detachments, units }] },
]

const tier = (points: number) => [{ copies: { from: 1 }, costs: [{ models: 1, points }] }]

/** A 2,000-point list of the book, priced without rules unless `rules` says otherwise. */
const priceOf = (loaded: LoadedCatalogue, input: Partial<PriceInput> = {}, rules: LoadedRules | null = rulesWithout) =>
  calculateRosterPrice({ catalogueId: 'cat', detachmentIds: [], disposition: null, limit: 2_000, units: [], ...input }, loaded, rules)

const oneUnitBook = bookOf({ selectionEntries: [{ id: 'current', name: 'Current unit', type: 'model' }] })

/** Rules that know BSData's names for each stored ID, newest last; an earlier rules version keeps its own under its prefix. */
const rulesNaming = (...datasheetNames: [string, string[]][]) =>
  ({ ...rulesWithout, importNames: { ...NO_IMPORT_NAMES, datasheetNames: new Map(datasheetNames) } }) as LoadedRules

it('marks a saved datasheet missing from the new source as illegal', () => {
  expect(priceOf(oneUnitBook, { units: [{ entryId: 'retired' }] })?.errors).toContainEqual({
    entryId: 'retired',
    entryName: 'A retired unit',
    message: 'this saved datasheet is no longer available; choose a current unit',
    picks: [0],
  })
})

it('names a saved datasheet no rules version defines as the rules version it was saved in named it, never by its ID', () => {
  const rules = rulesNaming(['retired', ['Sagittarum Guard', 'Sagittarum Custodians']], ['version-a~older', ['Vexilus Praetor']])
  const names = (entryId: string) =>
    priceOf(oneUnitBook, { units: [{ entryId }] }, rules)?.errors.find((error) => error.entryId === entryId)?.entryName
  expect([names('retired'), names('older'), names('unknown')]).toEqual(['Sagittarum Custodians', 'Vexilus Praetor', 'A retired unit'])
})

it('names a retired datasheet by the rules version its pick was saved in, and by none where other versions disagree', () => {
  const rules = rulesNaming(
    ['sicaran', ['Sicaran Battle Tank']],
    ['version-a~sicaran', ['Sicaran Venator']],
    ['version-b~sicaran', ['Sicaran Punisher']],
    ['version-a~kept', ['Kept Squad']],
    ['version-b~kept', ['Kept Squad']],
    ['version-a~split', ['Split Squad']],
    ['version-b~split', ['Parted Squad']],
  )
  const names = (pick: RosterPick) => priceOf(oneUnitBook, { units: [pick] }, rules)?.errors.map((error) => error.entryName)
  expect([
    names({ entryId: 'sicaran', rulesVersion: 'version-a' }),
    names({ entryId: 'sicaran', rulesVersion: 'version-b' }),
    names({ entryId: 'kept' }),
    names({ entryId: 'split' }),
  ]).toEqual([['Sicaran Venator'], ['Sicaran Punisher'], ['Kept Squad'], ['A retired unit']])
})

it('names a datasheet saved in the base rules version by the base names, over the loaded version’s', () => {
  // The base version's names are stored under bare IDs; the loaded version only where it names an ID differently.
  const rules = rulesNaming(['basecase', ['Base Name']], ['loaded-edition~basecase', ['Loaded Name']])
  const loaded = { ...oneUnitBook, edition: { id: 'loaded-edition' } } as unknown as LoadedCatalogue
  const priced = priceOf(loaded, { units: [{ entryId: 'basecase', rulesVersion: 'mfm-1-6' }] }, rules)
  expect(priced?.errors.map((error) => error.entryName)).toEqual(['Base Name'])
})

it('keeps each unbuilt copy of a datasheet to its own pick and name, and says a shared name once', () => {
  const rules = rulesNaming(
    ['version-a~sicaran', ['Sicaran Venator']],
    ['version-b~sicaran', ['Sicaran Punisher']],
    ['kept', ['Kept Squad']],
  )
  const units: RosterPick[] = [
    { entryId: 'sicaran', rulesVersion: 'version-b' },
    { entryId: 'sicaran', rulesVersion: 'version-a' },
    { entryId: 'kept' },
    { entryId: 'kept' },
  ]
  expect(
    priceOf(oneUnitBook, { units }, rules)?.errors.map((error) => [error.entryName, 'picks' in error ? error.picks : undefined]),
  ).toEqual([
    ['Sicaran Punisher', [0]],
    ['Sicaran Venator', [1]],
    ['Kept Squad', [2, 3]],
  ])
})

describe('force disposition', () => {
  it.each([
    [
      'with a detachment no longer offered by its faction',
      oneUnitBook,
      ['retired-detachment'],
      'This roster has a detachment that is no longer available. Choose a current detachment.',
    ],
    [
      'from a replaced faction',
      { ...oneUnitBook, factions: [] },
      [],
      'This roster uses a replaced faction catalogue. Choose a current faction and detachment.',
    ],
  ])('does not price a saved roster %s as legal', (_, loaded, detachmentIds, message) => {
    expect(priceOf(loaded, { detachmentIds })?.detachmentError).toBe(message)
  })

  describe("a book whose Detachments VS Data's Detachment points price", () => {
    const loaded = {
      ...bookOf({
        selectionEntries: [{ id: 'intercessors', name: 'Intercessors', type: 'unit' }],
        sharedSelectionEntries: [
          detachmentWrapper([
            { id: 'one', name: 'First' },
            { id: 'three', name: 'Second' },
          ]),
        ],
      }),
      vsPoints: vsDetachmentPoints({ one: ['First', 1], three: ['Second', 3] }),
    }

    it('counts what a list buys', () => {
      expect(priceOf(loaded, { detachmentIds: ['one', 'three'] })).toMatchObject({ detachmentPointsSpent: 4, detachmentPointsOver: true })
    })

    it('counts a borrowed King of the Colosseum Detachment', () => {
      expect(
        priceOf(loaded, {
          detachmentIds: ['one'],
          limit: 600,
          optionalRules: ['kotc-borrowed-disposition'],
          borrowedDetachmentId: 'three',
        })?.borrowedError,
      ).toBe('This combination costs 4 DP; the borrowed disposition rule allows 3 DP.')
    })
  })

  it('prices a parent detachment offered to a chapter from VS Data', () => {
    const bookWith = (name: string, unit: string, id: string, detachment: string) => ({
      name,
      selectionEntries: [{ id: `${id}-unit`, name: unit, type: 'unit' }],
      sharedSelectionEntries: [detachmentWrapper([{ id, name: detachment, categoryLinks: categories('Take and Hold') }])],
    })
    const loaded = shelfOf(
      bookWith('Dark Angels', "Lion El'Jonson", 'wrath', 'Wrath of the Rock'),
      bookWith('Space Marines', 'Intercessors', 'assault', 'Assault Brethren'),
    )
    loaded.vsPoints = vsDetachmentPoints({ wrath: ['Wrath of the Rock', 2], assault: ['Assault Brethren', 1] })
    const inherited = loaded.detachments.get('cat-1')!.options[0]!
    loaded.detachments.get('cat')!.options.push(inherited)

    expect(priceOf(loaded, { detachmentIds: ['assault'] })).toMatchObject({
      detachments: [{ name: 'Assault Brethren', points: 1 }],
      detachmentPointsSpent: 1,
      disposition: 'take-and-hold',
    })
  })

  it.each([
    ['uses the only available disposition', ['reconnaissance'], null, 'reconnaissance'],
    ['leaves the choice open when several are available', ['reconnaissance', 'disruption'], null, null],
    ['keeps a valid choice', ['reconnaissance', 'disruption'], 'disruption', 'disruption'],
  ])('%s', (_, allowed, selected, expected) => {
    expect(resolveDisposition(allowed, selected)).toBe(expected)
  })

  it("plays VS Data's dispositions for a Detachment, over its card's and the catalogue's", () => {
    const loaded = {
      ...bookOf({
        name: 'Death Guard',
        sharedSelectionEntries: [
          detachmentWrapper([{ id: 'flyblown-host', name: 'Flyblown Host', categoryLinks: categories('Disruption') }]),
        ],
      }),
      vsRoster: testVsRoster(
        {
          definitions: {
            faction: { dg: record('Death Guard') },
            detachment: {
              'dg.flyblown': record('Flyblown Host', { faction: 'dg', dispositions: ['pack.take-and-hold', 'pack.reconnaissance'] }),
            },
          },
        },
        { books: { cat: 'dg' }, detachments: { 'flyblown-host': 'dg.flyblown' } },
      ),
    }
    const card = { enhancements: 0, upgrades: 0, stratagems: 0, points: null, dispositions: ['purge-the-foe'] }
    const rules = {
      ...rulesWithout,
      factionKeys: new Map([['death-guard', 'death-guard']]),
      detachmentReferences: new Map([['death-guard', new Map([['flyblown-host', card]])]]),
    } as LoadedRules
    expect(priceOf(loaded, { detachmentIds: ['flyblown-host'] }, rules)?.dispositions).toEqual(['take-and-hold', 'reconnaissance'])
  })
})

describe('enhancement descriptions', () => {
  it('matches an aura suffix supplied by the rules source', () => {
    const descriptions = new Map([[descriptionKey('Awakened Dynasty', 'Phasal Subjugator (Aura)'), 'Improve nearby attacks.']])

    expect(findEnhancementDescription(descriptions, [{ name: 'Awakened Dynasty' }], 'Phasal Subjugator')).toBe('Improve nearby attacks.')
  })
})

it('leaves a VS pick’s upgrade, whose options are VS Data’s own, an upgrade of its Detachment', () => {
  const ids = {
    books: { cat: 'host' },
    detachments: { outcasts: 'host.outcasts' },
    units: { rangers: 'host.rangers' },
    enhancements: { 'host.outcasts/eye': 'host.outcasts.eye' },
  }
  const nameOf = (id: string) => (id === 'rangers' ? 'Rangers' : id === 'eye' ? 'Hunter’s Eye' : undefined)
  const vsRoster = testVsRoster(
    {
      points: hostPoints(
        [{ id: 'host.rangers', name: 'Rangers', tiers: tier(75) }],
        [{ id: 'host.outcasts', dp: 1, enhancements: [{ id: 'host.outcasts.eye', upgrade: true, points: 10 }] }],
      ),
      definitions: {
        faction: { host: record('Host') },
        detachment: { 'host.outcasts': record('Outcasts', { faction: 'host' }) },
        unit: { 'host.rangers': record('Rangers', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }) },
        model: { 'host.rangers.ranger': record('Ranger', { unit: 'host.rangers', min: 1, max: 1, wargear: {} }) },
        enhancement: {
          'host.outcasts.eye': record('Hunter’s Eye', { detachment: 'host.outcasts', type: 'upgrade', eligibility: { anyOf: [{}] } }),
        },
      },
    },
    ids,
    nameOf,
  )
  const loaded = {
    ...bookOf({
      selectionEntries: [detachmentWrapper([{ id: 'outcasts', name: 'Outcasts' }]), { id: 'rangers', name: 'Rangers', type: 'unit' }],
    }),
    vsRoster,
    vsPoints: vsPointsIndex(vsRosterDefinitions(vsRoster), ids, null, nameOf),
  }
  const card = {
    id: 'outcasts',
    name: 'Outcasts',
    points: 1,
    dispositions: [],
    rules: [],
    enhancements: [],
    upgrades: [{ name: 'Hunter’s Eye', points: 10, description: 'Hunter’s Eye.' }],
    stratagems: [],
  }
  const rules = {
    ...rulesWithout,
    factionKeys: new Map([['test-catalogue', 'test-catalogue']]),
    detachmentDetails: new Map([['test-catalogue', new Map([['outcasts', card]])]]),
  } as LoadedRules
  const unit = priceOf(
    loaded,
    {
      detachmentIds: ['outcasts'],
      waivedRules: ['warlord'],
      units: [{ entryId: 'rangers', vs: { models: { 'host.rangers.ranger': 1 }, options: {}, enhancement: 'host.outcasts.eye' } }],
    },
    rules,
  )?.units[0]
  const choice = unit?.choices.find((candidate) => candidate.name === 'Upgrades')
  expect({ kind: choice?.kind, option: choice?.options[0] }).toMatchObject({
    kind: 'upgrade',
    option: { detachment: 'outcasts', vsDataId: 'host.outcasts.eye' },
  })
})

describe('deployment rules', () => {
  it.each([
    [['Authority of the Inquisition'], { formationOptions: [], prebattleRules: [], embarksWithBodyguard: true }],
    [['Loyal Protector'], { formationOptions: [], prebattleRules: [], embarksWithBodyguard: true, embarkedSpace: 3 }],
    [['Attachés'], { formationOptions: [], prebattleRules: [], embarksWithBodyguard: true }],
    [['Leader', 'Stealth'], { formationOptions: [], prebattleRules: [] }],
  ])('reads what a unit with %j may do before the battle', (abilities, expected) => {
    expect(deploymentRules(abilities, { own: [], granted: [] })).toEqual(expected)
  })

  // The names are read only for a release from before VS Data typed `embarking`.
  it('reads who embarks with the unit it joins from what its abilities type, over their names', () => {
    const none = { own: [], granted: [] }
    expect([
      deploymentRules(['Loyal Protector'], none, []),
      deploymentRules(['High-handed Authority'], none, [{ with: 'attached-unit' }]),
      deploymentRules([], none, [
        { with: 'own-unit', models: ['GRAVIS VETERAN'], space: 2 },
        { with: 'attached-unit', space: 3 },
      ]),
    ]).toEqual([
      { formationOptions: [], prebattleRules: [] },
      { formationOptions: [], prebattleRules: [], embarksWithBodyguard: true },
      { formationOptions: [], prebattleRules: [], embarksWithBodyguard: true, embarkedSpace: 3 },
    ])
  })

  it('removes a core ability by its typed value and lets a later grant give it back', () => {
    const own = [{ ability: 'scouts', inches: 9 }] as const
    const remains = (core: { ability: 'scouts'; inches?: number }) =>
      deploymentRules([], { own, granted: [], removed: [{ ability: 'Infiltrators', core, recipient: 'bearer' }] }).prebattleRules
    expect(remains({ ability: 'scouts', inches: 6 })).toEqual(['scouts'])
    expect(remains({ ability: 'scouts', inches: 9 })).toEqual([])
    expect(remains({ ability: 'scouts' })).toEqual([])
    expect(
      deploymentRules([], {
        own,
        granted: [{ name: 'Scouts 6"', core: { ability: 'scouts', inches: 6 } }],
        removed: [{ ability: 'Infiltrators', core: { ability: 'scouts' }, recipient: 'bearer' }],
      }).prebattleRules,
    ).toEqual(['scouts'])
  })

  describe('whether every reserve rule is known', () => {
    const relic = 'orks.flyboyz.relic'
    const [loons, dakka] = ['orks.flyboyz.loons', 'orks.flyboyz.dakka']
    const book = bookOf({
      sharedSelectionEntries: [detachmentWrapper([{ id: 'flyboyz', name: 'Flyboyz' }])],
      selectionEntries: [{ id: 'boyz', name: 'Boyz', type: 'unit' }],
    })
    const rosterOf = (rules: string[], facts?: VsRosterData['facts']): VsRosterData => ({
      ...testVsRoster(
        {
          definitions: {
            faction: { orks: record('Orks') },
            detachment: { 'orks.flyboyz': record('Flyboyz', { faction: 'orks', rules, enhancements: [relic] }) },
            enhancement: { [relic]: record('Relic', { detachment: 'orks.flyboyz', type: 'enhancement', eligibility: { anyOf: [{}] } }) },
          },
        },
        { books: { cat: 'orks' }, detachments: { flyboyz: 'orks.flyboyz' } },
      ),
      facts,
    })
    const read = { [`ability:${relic}`]: {} }

    it.each<[string, VsRosterData | undefined, boolean]>([
      ['VS Data reads every rule and Enhancement', rosterOf([loons], { ...read, [`ability:${loons}`]: {} }), true],
      ['the book has no VS Data', undefined, false],
      ['the rules version holds no VS Data facts', rosterOf([loons]), false],
      ['VS Data names none of the Detachment’s rules', rosterOf([], read), false],
      ['VS Data leaves a rule’s reserves unresolved', rosterOf([loons], { ...read, [`ability:${loons}`]: { reserveUnread: true } }), false],
      [
        'one rule is unresolved and another has no facts',
        rosterOf([loons, dakka], { ...read, [`ability:${loons}`]: { reserveUnread: true } }),
        false,
      ],
      ['an Enhancement has no facts', rosterOf([loons], { [`ability:${loons}`]: {} }), false],
    ])('where %s', (_, vsRoster, complete) => {
      expect(priceOf({ ...book, vsRoster }, { detachmentIds: ['flyboyz'] })?.strategicReserveFactsComplete).toBe(complete)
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

it('names an unnamed empty list by its Detachment and size', () => {
  const necrons = bookOf({
    selectionEntries: [{ id: 'ctan', name: "C'tan Shard of the Nightbringer", type: 'unit' }],
    sharedSelectionEntries: [detachmentWrapper([{ id: 'hypercrypt', name: 'Hypercrypt Legion' }])],
  })
  expect(priceOf(necrons, { detachmentIds: ['hypercrypt'], limit: 1_000 }, null)?.label).toBe('HL 1K')
})

it('costs a datasheet its VS Data row', () => {
  const loaded = {
    ...bookOf({ selectionEntries: [{ id: 'walker', name: 'Walker', type: 'model' }] }),
    vsPoints: {
      books: { cat: 'host' },
      factions: { host: { name: 'Host' } },
      units: { walker: { faction: 'host', tiers: tier(80) } },
      detachments: {},
    },
  }
  expect(priceOf(loaded, { waivedRules: ['warlord'], units: [{ entryId: 'walker' }] })?.points).toBe(80)
})

describe('a pick saved in an earlier rules version its list no longer holds', () => {
  /** One rules version's VS Data, its squad fielding `model` at `points`. */
  const version = (update: string, model: string, points: number) =>
    testVsRoster(
      {
        rulesVersion: { edition: '11th', update },
        points: hostPoints([{ id: 'host.squad', name: 'Squad', tiers: tier(points) }]),
        definitions: {
          faction: { host: record('Host') },
          unit: { 'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [1] }) },
          model: { [`host.squad.${model}`]: record(model, { unit: 'host.squad', min: 1, max: 1, wargear: {} }) },
        },
      },
      { books: { cat: 'host' }, units: { squad: 'host.squad' } },
      (id) => (id === 'squad' ? 'Squad' : undefined),
    )
  const legacy = version('MFM 1.4', 'veteran', 90)
  const loaded = {
    ...bookOf({ selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit' }] }),
    vsRoster: version('MFM 1.6', 'trooper', 80),
    vsRosterIn: (rulesVersion: string) => (rulesVersion === 'legacy' ? legacy : null),
  }
  const pickOf = (veterans: number): RosterPick => ({
    entryId: 'squad',
    vs: { models: { 'host.squad.veteran': veterans }, options: {} },
    rulesVersion: 'legacy',
  })
  const price = (...units: RosterPick[]) => priceOf(loaded, { waivedRules: ['warlord'], units })

  it.each([
    ['as saved', [pickOf(1)]],
    ['as the roster builder prepares it', normalisePicks([pickOf(1)])],
  ])('costs what its saved rules version charges %s, and says how to field it under the current rules', (_, units) => {
    const assessment = price(...units)
    expect(assessment?.points).toBe(90)
    expect(assessment?.unhandled).toContain(
      'Squad is kept as saved under MFM 1.4, since MFM 1.6 no longer has its loadout. Remove it and add it again to field it under MFM 1.6.',
    )
  })

  it('is checked by its saved rules version', () => {
    expect(price(pickOf(2))?.errors.some((error) => error.entryId === 'squad')).toBe(true)
  })
})

describe('a unit that must be the Warlord', () => {
  const book = bookOf({
    selectionEntries: [{ id: 'primarch', name: 'Primarch', type: 'unit' }],
    sharedSelectionEntries: [detachmentWrapper([{ id: 'court', name: 'Court' }])],
  })
  const character = (name: string) => record(name, { faction: 'host', keywords: ['CHARACTER'], sizes: [1] })
  const only = (name: string, unit: string, data: Record<string, unknown> = {}) =>
    record(name, { unit, min: 1, max: 1, wargear: {}, ...data })
  /** The book's Primarch, who must be the Warlord, and the Hero, which only VS Data defines. */
  const bookWith = ({ hero, court }: { hero?: Record<string, unknown>; court?: Record<string, unknown> } = {}) => ({
    ...book,
    vsRoster: testVsRoster(
      {
        points: hostPoints(
          [
            { id: 'host.primarch', name: 'Primarch', tiers: tier(300) },
            { id: 'host.hero', name: 'Hero', tiers: tier(100) },
          ],
          [{ id: 'host.court', dp: 1, enhancements: [] }],
        ),
        definitions: {
          faction: { host: record('Host') },
          // VS Data checks a book only where its faction has a Detachment (`vsDataBook`).
          detachment: { 'host.court': record('Court', { faction: 'host', ...court }) },
          unit: { 'host.primarch': character('Primarch'), 'host.hero': character('Hero') },
          model: {
            'host.primarch.primarch': only('Primarch', 'host.primarch', { warlord: 'required' }),
            'host.hero.hero': only('Hero', 'host.hero', hero),
          },
        },
      },
      { books: { cat: 'host' }, detachments: { court: 'host.court' }, units: { primarch: 'host.primarch' } },
      (id) => (id === 'primarch' ? 'Primarch' : undefined),
    ),
  })
  const primarch: RosterPick = { entryId: 'primarch', vs: { models: { 'host.primarch.primarch': 1 }, options: {} } }
  const heroWarlord: RosterPick = {
    entryId: 'vs:host.hero',
    vs: { models: { 'host.hero.hero': 1 }, options: {}, warlord: 'host.hero.hero' },
  }
  const besideHero = (loaded: LoadedCatalogue, detachmentIds: string[] = []) => {
    const priced = priceOf(loaded, { detachmentIds, units: [heroWarlord, primarch] })!
    return {
      required: priced.units[1]!.toggles.filter((toggle) => toggle.name === 'Warlord').map((toggle) => toggle.required ?? false),
      told: priced.errors.filter((error) => error.message === 'Primarch must be the warlord'),
    }
  }

  // Only another unit that must be the Warlord frees one, as two SUPREME COMMANDERs do.
  it('yields the Warlord to another that must hold it', () => {
    expect(besideHero(bookWith({ hero: { warlord: 'required' } })).required).toEqual([false])
  })

  // A Warlord a Detachment requires is no SUPREME COMMANDER, so the toggle and the problem list both keep one bound beside it.
  it('stays bound beside a Warlord its Detachment requires', () => {
    const { required, told } = besideHero(bookWith({ court: { requiredWarlords: ['host.hero.hero'] } }), ['court'])
    expect({ required, bound: told.length > 0 }).toEqual({ required: [true], bound: true })
  })

  it('says it must be the Warlord beside any other', () => {
    const { told } = besideHero(bookWith())
    expect(told.map((error) => error.entryId)).toEqual(['primarch'])
    // The Warlord has its own rule to waive, so a list playing without the list rules is still held to it.
    expect(blockingErrors(told, ['list-rules'])).toEqual(told)
  })

  it.each([
    { size: 'a core battle size', limit: 2_000, rule: 'warlord' as const },
    { size: 'King of the Colosseum', limit: 600, rule: 'kotc-warlord' as const },
  ])('is asked for at $size by a list naming no Warlord, unless the list waives its Warlord rule', ({ limit, rule }) => {
    const asked = (waivedRules: PriceInput['waivedRules']) =>
      priceOf(bookWith(), { waivedRules, limit, units: [primarch] })!.errors.some(
        (error) => error.entryId === 'army' && error.message === 'needs Primarch as its Warlord',
      )
    expect({ enforced: asked([]), waived: asked([rule]) }).toEqual({ enforced: true, waived: false })
  })
})

// King of the Colosseum is no VS Data battle size, so its own cap has to count as VS Data's checker counts elsewhere.
describe('the Enhancements a King of the Colosseum list holds', () => {
  const kinds = ['commander', 'ethereal', 'captain', 'scout'] as const
  const each = <T>(of: (kind: (typeof kinds)[number]) => [string, T]) => Object.fromEntries(kinds.map(of))
  const vsRoster = testVsRoster(
    {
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
    { books: { cat: 'host' }, detachments: { court: 'host.court' } },
  )
  const loaded = {
    ...bookOf({ selectionEntries: [detachmentWrapper([{ id: 'court', name: 'Court' }])] }),
    vsRoster,
  }
  const overCap = (...held: (typeof kinds)[number][]) =>
    priceOf(loaded, {
      detachmentIds: ['court'],
      limit: 600,
      units: held.map((kind) => ({
        entryId: `vs:host.${kind}`,
        vs: { models: { [`host.${kind}.model`]: 1 }, options: {}, enhancement: `host.court.${kind}` },
      })),
    })!.errors.flatMap((error) => (/Enhancements/.test(error.message) ? [error.message] : []))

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
