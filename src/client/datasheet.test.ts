import { describe, expect, it } from 'vitest'
import {
  abilityPicks,
  addedKeywords,
  attachmentGroups,
  primaryUnitProfile,
  profileTableColumns,
  profileTableValue,
  referenceAbilities,
  ruleProfileSections,
  weaponProfileGroupName,
  weaponProfileGroups,
  weaponProfileMode,
} from './datasheet'
import { datasheetDescription, datasheetPoints, priceRows, unitCostsSummary } from './datasheetSummary'

describe('price rows', () => {
  const cost = (models: number, points: number, copies?: string) => ({
    models: String(models),
    cost: String(points),
    keyword: null,
    faction: null,
    detachment: null,
    ...(copies ? { copies } : {}),
  })
  const shown = (costs: Parameters<typeof priceRows>[0]) =>
    priceRows(costs).map((row) => [row.from, row.to, row.cost, ...row.conditions].join(' '))

  it('reads neighbouring sizes at one price as one row', () => {
    expect(shown([cost(12, 180), cost(10, 80), cost(11, 180), cost(13, 180)])).toEqual(['10 10 80', '11 13 180'])
  })

  it('keeps sizes apart where one between them is not sold', () => {
    expect(shown([cost(5, 100), cost(10, 100)])).toEqual(['5 5 100', '10 10 100'])
  })

  it('never merges prices for different copies', () => {
    expect(shown([cost(1, 90, 'first'), cost(2, 90, 'first'), cost(1, 95, 'later'), cost(2, 90, 'later')])).toEqual([
      '1 2 90 first',
      '1 1 95 later',
      '2 2 90 later',
    ])
  })
})

describe('datasheet search description', () => {
  it('answers points and base-size searches from printed facts', () => {
    expect(datasheetDescription({ name: 'Enginseer', points: 55, costs: [], baseSize: '32mm' }, 'Adeptus Mechanicus')).toBe(
      'Enginseer datasheet for Adeptus Mechanicus. 55 points. Base size: 32mm. Profiles, weapons, abilities and wargear.',
    )
  })

  it('states every unconditional unit size in place of the single points value', () => {
    const costs = [
      { models: '10', cost: '90', keyword: null, faction: null, detachment: null },
      { models: '20', cost: '180', keyword: null, faction: null, detachment: null },
    ]
    expect(datasheetDescription({ name: 'Boyz', points: 90, costs, baseSize: '32mm' }, 'Orks')).toBe(
      'Boyz datasheet for Orks. 10 models for 90 pts, 20 models for 180 pts. Base size: 32mm. Profiles, weapons, abilities and wargear.',
    )
  })

  it('does not invent unavailable points or base sizes', () => {
    expect(datasheetDescription({ name: 'Enginseer', points: null, costs: [], baseSize: null }, 'Adeptus Mechanicus')).toBe(
      'Enginseer datasheet for Adeptus Mechanicus. Profiles, weapons, abilities and wargear.',
    )
  })

  it('leaves multi-model base details on the page instead of crowding the snippet', () => {
    expect(
      datasheetDescription({ name: 'Command Squad', points: null, costs: [], baseSize: 'Captain: 40mm\nRetinue: 32mm' }, 'Space Marines'),
    ).toBe('Command Squad datasheet for Space Marines. Profiles, weapons, abilities and wargear.')
  })
})

describe('primary unit profile', () => {
  const profile = (id: string, name: string, type = 'Unit') => ({ id, name, type, values: [] })

  it('uses the profile named after the datasheet instead of an optional model listed first', () => {
    const outrider = profile('outrider', 'Outrider Squad')

    expect(
      primaryUnitProfile({
        name: 'Outrider Squad',
        profiles: [profile('atv', 'Invader ATV'), outrider, profile('sergeant', 'Outrider Sergeant')],
      }),
    ).toBe(outrider)
  })

  it('matches a singular primary model after an optional model', () => {
    const guardian = profile('guardian', 'Storm Guardian')

    expect(
      primaryUnitProfile({
        name: 'Storm Guardians',
        profiles: [profile('platform', "Serpent's Scale Platform"), guardian],
      }),
    ).toBe(guardian)
  })

  it('prefers an exact profile over an earlier singular profile', () => {
    const guardians = profile('guardians', 'Storm Guardians')

    expect(
      primaryUnitProfile({
        name: 'Storm Guardians',
        profiles: [profile('guardian', 'Storm Guardian'), guardians],
      }),
    ).toBe(guardians)
  })

  it('falls back to the first unit profile when none matches the datasheet name', () => {
    const champion = profile('champion', 'Aspiring Champion')

    expect(
      primaryUnitProfile({
        name: 'Chosen',
        profiles: [profile('weapon', 'Boltgun', 'Ranged Weapons'), champion, profile('chosen', 'Chosen Warrior')],
      }),
    ).toBe(champion)
  })

  it('keeps the datasheet’s own line when some models stand on no line it prints', () => {
    const farstalkers = profile('farstalkers', 'Farstalkers & Kill-broker')

    expect(
      primaryUnitProfile({ name: 'Kroot Farstalkers', profiles: [farstalkers, profile('hounds', 'Kroot Hounds')] }, [
        { name: 'Kroot Farstalker', models: 10, weapons: [] },
        { name: 'Kroot Hound', models: 2, weapons: [], modelProfileIds: ['hounds'] },
      ]),
    ).toBe(farstalkers)
  })

  it('leaves a unit-wide carrier out of the count, as VS Data gives it a model', () => {
    const troopers = profile('troopers', 'Trooper')

    expect(
      primaryUnitProfile({ name: 'Squad', profiles: [profile('bearer', 'Trooper w/ Shield'), troopers] }, [
        { name: 'Trooper w/ Shield', models: 1, weapons: [], modelProfileIds: ['bearer'] },
        { name: 'Trooper', models: 4, weapons: [], modelProfileIds: ['troopers'] },
        { name: 'Squad', models: 1, weapons: [], unitWide: true },
      ]),
    ).toBe(troopers)
  })

  it('uses the canonical profile kind instead of inferring behavior from its label', () => {
    const commander = { ...profile('commander', 'Commander', 'Orders'), kind: 'unit' as const }

    expect(primaryUnitProfile({ name: 'Commander', profiles: [commander] })).toBe(commander)
  })
})

describe('datasheet profile tables', () => {
  const profiles = [
    { id: 'one', name: 'One', type: 'Unit', values: [{ name: 'M', value: '6"', kind: 'movement' as const }] },
    { id: 'two', name: 'Two', type: 'Unit', values: [{ name: 'Movement', value: '5"', kind: 'movement' as const }] },
  ]

  it('uses one column for different labels with the same semantic kind', () => {
    expect(profileTableColumns(profiles)).toEqual([{ key: 'movement', characteristic: profiles[0]!.values[0] }])
  })

  it('finds a row value through its semantic column', () => {
    expect(profileTableValue(profiles[1]!, profileTableColumns(profiles)[0]!)).toBe(profiles[1]!.values[0])
  })
})

describe('datasheet unit costs summary', () => {
  const cost = (models: string, points: string, condition: Partial<{ keyword: string; faction: string; detachment: string }> = {}) => ({
    models,
    cost: points,
    keyword: null,
    faction: null,
    detachment: null,
    ...condition,
  })

  it.each([
    { states: 'a single model in the singular', costs: [cost('1', '60')], summary: '1 model for 60 pts' },
    {
      states: 'several unit sizes smallest first',
      costs: [cost('10', '210'), cost('5', '105')],
      summary: '5 models for 105 pts, 10 models for 210 pts',
    },
    {
      states: 'no cost that depends on a detachment',
      costs: [cost('5', '105'), cost('5', '90', { detachment: 'Gladius' })],
      summary: '5 models for 105 pts',
    },
    { states: 'nothing when every cost has a condition', costs: [cost('1', '60', { keyword: 'Epic Hero' })], summary: null },
  ])('states $states', ({ costs, summary }) => {
    expect(unitCostsSummary(costs)).toBe(summary)
  })
})

describe('datasheet points', () => {
  const cost = (models: string, points: string, detachment: string | null = null) => ({
    models,
    cost: points,
    keyword: null,
    faction: null,
    detachment,
  })

  it.each([
    { states: 'one unit size as one figure', points: 80, costs: [cost('1', '80')], stated: '80 pts' },
    { states: 'several unit sizes as the range they span', points: 80, costs: [cost('10', '160'), cost('5', '80')], stated: '80–160 pts' },
    { states: 'no cost that depends on a detachment', points: 80, costs: [cost('5', '80'), cost('5', '60', 'Gladius')], stated: '80 pts' },
    { states: 'the sheet’s points when it prints no sizes', points: 55, costs: [], stated: '55 pts' },
    { states: 'nothing when every cost has a condition', points: null, costs: [cost('5', '60', 'Gladius')], stated: null },
    { states: 'nothing for a cost that is not a number', points: 80, costs: [cost('5', '80'), cost('10', 'varies')], stated: null },
  ])('states $states', ({ points, costs, stated }) => {
    expect(datasheetPoints({ points, costs })).toBe(stated)
  })
})

it('groups rule profiles by their catalogue type', () => {
  const orders = {
    id: 'orders',
    name: 'Orders',
    type: 'Orders',
    values: [{ name: 'Orders', value: 'This Officer can issue 2 Orders.' }],
  }
  const doctrine = {
    id: 'doctrine',
    name: 'Decisive Command',
    type: 'Hero of Hades Hive',
    values: [{ name: 'Description', value: 'Issue one Order.' }],
  }
  expect(
    ruleProfileSections([{ id: 'unit', name: 'Commander', type: 'Unit', values: [{ name: 'M', value: '10"' }] }, orders, doctrine]),
  ).toEqual([
    { title: 'Orders', profiles: [orders] },
    { title: 'Hero of Hades Hive', profiles: [doctrine] },
  ])
})

describe('datasheet abilities', () => {
  it('sets a pick’s options apart from what the unit always has, in the order the pick lists them', () => {
    const blades = { name: 'Phaeron of the Blades', vsDataId: 'king.blades' }
    const stars = { name: 'Phaeron of the Stars', vsDataId: 'king.stars' }
    const triarch = { name: 'Triarch Abilities', vsDataId: 'king.triarch', offers: ['king.stars', 'king.blades'] }
    const menhirs = { name: 'Triarchal Menhirs', vsDataId: 'king.menhirs' }

    expect(abilityPicks([blades, stars, triarch, menhirs])).toEqual({
      picks: [{ ability: triarch, options: [stars, blades] }],
      always: [menhirs],
    })
  })

  it('keeps an ability whose options the sheet does not hold among the others', () => {
    const triarch = { name: 'Triarch Abilities', vsDataId: 'king.triarch', offers: ['king.stars'] }

    expect(abilityPicks([triarch])).toEqual({ picks: [], always: [triarch] })
  })

  it('keeps attachment keywords on reference datasheets without repeating their rules', () => {
    const abilities = [
      { name: 'Leader', kind: 'core' },
      { name: 'Leader', kind: 'rule' },
      { name: 'Support', kind: 'core' },
      { name: 'Support', kind: 'rule' },
      { name: 'My Will Be Done', kind: 'datasheet' },
    ]

    expect(referenceAbilities(abilities, [{ kind: 'leader' }, { kind: 'support' }])).toEqual([abilities[0], abilities[2], abilities[4]])
  })

  it('keeps an attachment rule when the datasheet has no parsed targets', () => {
    const abilities = [{ name: 'Leader', kind: 'rule' }]

    expect(referenceAbilities(abilities, [])).toEqual(abilities)
  })

  it('uses the editor source filters for every attachment direction and keeps older datasheets readable', () => {
    const matched = { name: 'Regular leader', entryId: 'regular', route: null }
    const legends = { name: 'Old squad [Legends]', entryId: 'old', route: null, kind: 'leader' as const }
    const crucible = { name: 'Crucible squad', entryId: 'crucible', route: null, nonMatchedPlay: 'crucible' as const }
    const sheet = {
      attachments: [legends, { ...crucible, kind: 'support' as const }],
      leaders: [matched, legends],
      supporters: [crucible],
    }

    expect(attachmentGroups(sheet, new Set(['legends', 'crucible']))).toEqual([{ title: 'Can be led by', relationships: [matched] }])
    expect(attachmentGroups(sheet, new Set(['legends'])).map(({ title }) => title)).toEqual([
      'Can support',
      'Can be led by',
      'Can be supported by',
    ])
    expect(attachmentGroups(sheet)).toHaveLength(4)
  })

  it('groups every attachment direction in display order', () => {
    const leader = { name: 'Leader target', entryId: 'leader-target', route: null }
    const support = { name: 'Support target', entryId: 'support-target', route: null }
    const led = { name: 'Attached leader', entryId: 'attached-leader', route: null }
    const supported = { name: 'Attached support', entryId: 'attached-support', route: null }

    expect(
      attachmentGroups({
        attachments: [
          { ...leader, kind: 'leader' },
          { ...support, kind: 'support' },
        ],
        leaders: [led],
        supporters: [supported],
      }),
    ).toEqual([
      { title: 'Can lead', relationships: [{ ...leader, kind: 'leader' }] },
      { title: 'Can support', relationships: [{ ...support, kind: 'support' }] },
      { title: 'Can be led by', relationships: [led] },
      { title: 'Can be supported by', relationships: [supported] },
    ])
  })
})

it.each([
  { names: 'a keyword added to a blank printed characteristic', printed: { value: 'Lethal Hits', baseValue: '' }, added: ['Lethal Hits'] },
  {
    names: 'only what the printed profile does not have',
    printed: { value: 'Lethal Hits, Assault', baseValue: 'Lethal Hits' },
    added: ['Assault'],
  },
  { names: 'nothing on an unmodified profile', printed: { value: 'Lethal Hits' }, added: [] },
  {
    names: 'a keyword the catalogue joined with a non-breaking space',
    printed: { value: 'Lethal Hits,\u00a0Assault', baseValue: 'Lethal Hits' },
    added: ['Assault'],
  },
])('names $names among the keywords the list added to a weapon', ({ printed, added }) => {
  expect(addedKeywords(printed)).toEqual(added)
})

it('keeps weapons with different attack types or carried counts in separate profile groups', () => {
  const profiles = [
    { id: 'focused', name: '➤ Blaster - Focused', type: 'Ranged Weapons', count: 1, values: [] },
    { id: 'dispersed', name: '➤ Blaster - Dispersed', type: 'Ranged Weapons', count: 1, values: [] },
    { id: 'melee', name: 'Blaster (Strike)', type: 'Melee Weapons', count: 1, values: [] },
    { id: 'pair', name: '➤ Blaster - Focused', type: 'Ranged Weapons', count: 2, values: [] },
    { id: 'other', name: 'Heavy blaster', type: 'Ranged Weapons', count: 1, values: [] },
  ]
  expect(weaponProfileGroups(profiles).map((group) => group.map((profile) => profile.id))).toEqual([
    ['focused', 'dispersed'],
    ['melee'],
    ['pair'],
    ['other'],
  ])
})

describe('weapon profile mode labels', () => {
  const profile = (name: string) => ({ id: name, name, type: 'Melee Weapons', values: [] })

  it.each([
    { does: 'capitalizes a lowercase source mode', name: '➤ Spear of the Void Dragon - strike', mode: 'Strike' },
    { does: 'preserves a source mode with deliberate casing', name: '➤ Blaster - FOCUSED', mode: 'FOCUSED' },
  ])('$does', ({ name, mode }) => {
    expect(weaponProfileMode(profile(name))).toBe(mode)
  })

  it.each([
    ['➤ Plasma gun - supercharge (Tempestor Prime)', 'Supercharge (Tempestor Prime)'],
    ['Plasma gun (supercharge)', 'Supercharge'],
  ])('keeps the brackets a mode names inside %s', (name, mode) => {
    expect(weaponProfileMode(profile(name), [{ ...profile(name), equipmentName: 'Plasma gun' }])).toBe(mode)
  })
})

it('groups conditional profiles by equipment ownership without parsing their names', () => {
  expect(
    weaponProfileGroups([
      { id: 'standard', name: 'Rifle', equipmentName: 'Rifle', type: 'Ranged Weapons', values: [] },
      { id: 'conditional', name: 'Special target', equipmentName: 'Rifle', type: 'Ranged Weapons', values: [] },
      { id: 'other', name: 'Rifle', equipmentName: 'Other weapon', type: 'Ranged Weapons', values: [] },
    ]).map((group) => group.map((profile) => profile.id)),
  ).toEqual([['standard', 'conditional'], ['other']])
})

it('keeps distinct weapons in one equipment bundle in separate groups', () => {
  expect(
    weaponProfileGroups([
      {
        id: 'thrower',
        name: 'Kroot bolt thrower',
        equipmentName: 'Kroot bolt thrower and Kroot rifle',
        type: 'Ranged Weapons',
        values: [],
      },
      {
        id: 'rifle',
        name: 'Kroot rifle (Ranged)',
        equipmentName: 'Kroot bolt thrower and Kroot rifle',
        type: 'Ranged Weapons',
        values: [],
      },
    ]).map((group) => group.map((profile) => profile.id)),
  ).toEqual([['thrower'], ['rifle']])
})

it('preserves a bundled weapon’s group heading and mode labels', () => {
  const profiles = [
    { id: 'focused', name: '➤ Cannon - Focused', equipmentName: 'Cannon and Rifle', type: 'Ranged Weapons', values: [] },
    { id: 'dispersed', name: '➤ Cannon - Dispersed', equipmentName: 'Cannon and Rifle', type: 'Ranged Weapons', values: [] },
  ]
  expect([weaponProfileGroupName(profiles), ...profiles.map((profile) => weaponProfileMode(profile, profiles))]).toEqual([
    'Cannon',
    'Focused',
    'Dispersed',
  ])
})

it('keeps a generic equipment container’s distinct weapons separate', () => {
  expect(
    weaponProfileGroups([
      { id: 'blade', name: "Lady's Blade", equipmentName: 'Melee Weapons', type: 'Melee Weapons', values: [] },
      { id: 'fan', name: 'Razor fan', equipmentName: 'Melee Weapons', type: 'Melee Weapons', values: [] },
    ]).map((group) => group.map((profile) => profile.id)),
  ).toEqual([['blade'], ['fan']])
})
