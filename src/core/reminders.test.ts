import { describe, expect, it } from 'vitest'
import {
  ABILITY_REMINDERS_MAX,
  abilityReminderFits,
  abilityRemindersFromRosters,
  currentAbilityReminder,
  chosenReminderAbilities,
  fieldedReminders,
  groupedReminders,
  reminderTimingCountsByUnit,
  reminderDue,
  detachmentRuleSubject,
  reminderKey,
  remindersForDetachments,
  savedAbilityReminder,
  stratagemReserves,
  remindersDueAt,
  ROSTER_REMINDERS_MAX,
  withAbilityReminder,
  reminderTimingLabel,
  reminderTimingSchema,
  roundReminderMoment,
  type ReminderTiming,
  suggestReminderTimings,
  suggestReminderWhileDestroyed,
} from './reminders'

it('counts every configured alert timing on a unit', () => {
  expect(
    reminderTimingCountsByUnit([
      {
        key: 'datasheet:single:0',
        ability: 'Single',
        description: '',
        unit: { index: 0, name: 'Overlord' },
        timings: [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }],
      },
      {
        key: 'datasheet:living-lightning:2',
        ability: 'Living Lightning',
        description: '',
        unit: { index: 2, name: 'Plasmancer' },
        timings: [
          { moment: 'phase-start', phase: 'shooting', turn: 'your-turn' },
          { moment: 'phase-start', phase: 'fight', turn: 'either' },
        ],
      },
    ]),
  ).toEqual(
    new Map([
      [0, 1],
      [2, 2],
    ]),
  )
})

describe('suggestReminderTimings', () => {
  const roundStart = { moment: 'round-start', phase: null, turn: 'either' }
  const phaseStart = (phase: string, turn = 'your-turn') => ({ moment: 'phase-start', phase, turn })

  it.each([
    [
      'both Battle Focus round boundaries',
      'If your Army Faction is Asuryani, at the start of the battle round, you receive Battle Focus tokens. At the end of the battle round, all unspent tokens are lost.',
      [roundStart, { moment: 'round-end', phase: null, turn: 'either' }],
    ],
    ['the start of each battle round', 'At the start of each battle round, select one unit.', [roundStart]],
    ['the start of every battle round', 'At the start of every battle round, select one unit.', [roundStart]],
    ['the start of a battle round', 'At the start of a battle round, select one unit.', [roundStart]],
    ['nothing for a round expiry clause', 'This effect lasts until the end of the battle round.', []],
    ['the start of your command phase', 'At the start of your Command phase, select one enemy unit.', [phaseStart('command')]],
    [
      'the start for an ability used during your shooting phase',
      'In your Shooting phase, select one enemy unit within 18".',
      [phaseStart('shooting')],
    ],
    [
      'the end of your opponent’s turn',
      'At the end of your opponent’s turn, place this unit into Strategic Reserves.',
      [{ moment: 'turn-end', phase: null, turn: 'opponent-turn' }],
    ],
    [
      'an activation before its expiry',
      'At the end of your Movement phase, select one enemy unit. Until the start of your next Command phase, mark it.',
      [{ moment: 'phase-end', phase: 'movement', turn: 'your-turn' }],
    ],
    ['nothing for event-driven prose', 'Each time a model in this unit makes an attack, re-roll the Hit roll.', []],
    [
      'an independent turn scope for every named phase',
      'In your Shooting phase or the Fight phase, select one enemy unit.',
      [phaseStart('shooting'), phaseStart('fight', 'either')],
    ],
    [
      'either turn for each player’s phase',
      "At the start of each player's Command phase, select one objective marker.",
      [phaseStart('command', 'either')],
    ],
    [
      'a first-round restriction for Singular Purpose',
      'At the start of the first battle round, select one enemy unit.',
      [{ ...roundStart, firstRoundOnly: true }],
    ],
    ['the start of any phase', 'At the start of any phase, you can use this ability.', [phaseStart('any', 'either')]],
    ['the end of any phase', 'At the end of any phase, you can use this ability.', [{ moment: 'phase-end', phase: 'any', turn: 'either' }]],
    [
      'the end of each phase for Grotesque Regeneration',
      'At the end of each phase, regain lost wounds.',
      [{ moment: 'phase-end', phase: 'any', turn: 'either' }],
    ],
    [
      'no trigger for a reference to an earlier round choice',
      'At the start of your Command phase, select the Benediction you did not select at the start of the first battle round.',
      [phaseStart('command')],
    ],
    ['nothing for a generic phase expiry', 'Until the end of any phase, this effect applies.', []],
  ])('suggests %s', (_title, description, timings) => {
    expect(suggestReminderTimings(description)).toEqual(timings)
  })
})

describe('reminderDue', () => {
  const shooting = { moment: 'phase-start', phase: 'shooting', turn: 'opponent-turn' } as const
  const anyPhaseEnd = { moment: 'phase-end', phase: 'any', turn: 'either' } as const
  it.each<[string, ReminderTiming, ReminderTiming, boolean]>([
    ['matches a phase on the configured side of the table', shooting, shooting, true],
    ['does not match the same phase on your turn', shooting, { ...shooting, turn: 'your-turn' }, false],
    [
      'matches either turn',
      { moment: 'turn-end', phase: null, turn: 'either' },
      { moment: 'turn-end', phase: null, turn: 'opponent-turn' },
      true,
    ],
    ['matches a broad phase alert in a named phase', anyPhaseEnd, { moment: 'phase-end', phase: 'charge', turn: 'opponent-turn' }, true],
    [
      'keeps turn ownership for a broad phase alert',
      { ...anyPhaseEnd, turn: 'your-turn' },
      { moment: 'phase-end', phase: 'fight', turn: 'opponent-turn' },
      false,
    ],
    ['does not match a broad phase alert to a turn boundary', anyPhaseEnd, { moment: 'turn-end', phase: null, turn: 'either' }, false],
  ])('%s', (_title, configured, reached, due) => {
    expect(reminderDue(configured, reached, 1)).toBe(due)
  })

  it.each([1, 2, undefined])('restricts first-round alerts in round %s', (round) => {
    const start = { moment: 'round-start', phase: null, turn: 'either' } as const
    expect(reminderDue({ ...start, firstRoundOnly: true }, start, round)).toBe(round === 1)
  })

  it('fires one reminder at each independently configured phase', () => {
    const reminder = {
      key: 'multi-phase',
      ability: 'Two windows',
      description: '',
      timings: [
        { moment: 'phase-start' as const, phase: 'shooting' as const, turn: 'your-turn' as const },
        { moment: 'phase-start' as const, phase: 'fight' as const, turn: 'either' as const },
      ],
    }

    expect(remindersDueAt([reminder], [{ moment: 'phase-start', phase: 'fight', turn: 'opponent-turn' }]).map(({ key }) => key)).toEqual([
      'multi-phase',
    ])
  })
})

it.each([
  ['a datasheet ability by its id, whichever unit shows it', 'datasheet', 'Living Lightning', 'datasheet:own-id'],
  ['a faction ability by its name', 'faction', 'Oath of Moment', 'faction:oath-of-moment'],
  ['a core ability by its name, since every datasheet links it under its own id', 'core', 'Deep Strike', 'core:deep-strike'],
] as const)('keys %s', (_title, kind, name, key) => {
  expect(reminderKey({ id: 'own-id', kind, name })).toBe(key)
})

it('keys a detachment rule by its detachment', () => {
  expect(reminderKey(detachmentRuleSubject('c4ee-83c7', { name: 'Cold Fervour', description: null }))).toBe(
    'detachment:c4ee-83c7/cold-fervour',
  )
})

describe('fieldedReminders', () => {
  const timings = [{ moment: 'turn-start' as const, phase: null, turn: 'your-turn' as const }]
  const setting = (key: string) => ({ key, ability: key, description: '', timings })
  const unit = (key: number, choices: { kind?: 'enhancement' | 'upgrade'; chosen: string }[] = []) => ({
    key,
    name: `Unit ${key}`,
    choices,
  })
  const field = (settings: ReturnType<typeof setting>[], shown: [number, string[]][], detachmentIds: string[] = []) =>
    fieldedReminders(settings, { detachmentIds, units: shown.map(([key]) => unit(key)) }, shown)

  it('alerts for an Enhancement its Detachment gives the unit', () => {
    const units = [{ ...unit(0), fixedEnhancements: [{ id: 'pantheon.animus-damper' }] }]
    expect(
      fieldedReminders([setting('enhancement:pantheon.animus-damper')], { detachmentIds: [], units }, []).map(({ key }) => key),
    ).toEqual(['enhancement:pantheon.animus-damper:0'])
  })

  it('alerts once for each unit holding the ability', () => {
    expect(
      field(
        [setting('datasheet:shared')],
        [
          [0, ['datasheet:shared']],
          [3, ['datasheet:shared']],
        ],
      ),
    ).toEqual([
      { ...setting('datasheet:shared'), key: 'datasheet:shared:0', unit: { index: 0, name: 'Unit 0' } },
      { ...setting('datasheet:shared'), key: 'datasheet:shared:3', unit: { index: 3, name: 'Unit 3' } },
    ])
  })

  // VS Data's typed values rename a core ability, as Deadly Demise D3 that reads D6, so an alert set under the old value still means it.
  it.each([
    ['Scouts 6"', 'Scouts 8"'],
    ['Deadly Demise D3', 'Deadly Demise D6'],
  ])('still alerts for a core ability saved as %s on a unit now showing %s', (saved, shown) => {
    const key = reminderKey({ kind: 'core', name: saved })
    expect(field([setting(key)], [[0, [reminderKey({ kind: 'core', name: shown })]]]).map((reminder) => reminder.key)).toEqual([`${key}:0`])
  })

  it('alerts a unit once for a core ability, by the alert saved for the value it shows where there is one', () => {
    const [five, six] = ['Feel No Pain 5+', 'Feel No Pain 6+'].map((name) => reminderKey({ kind: 'core', name }))
    expect(field([setting(five!), setting(six!)], [[0, [six!]]]).map((reminder) => reminder.key)).toEqual([`${six}:0`])
  })

  it('leaves out a unit ability no unit holds', () => {
    expect(field([setting('datasheet:elsewhere')], [[0, ['datasheet:shared']]])).toEqual([])
  })

  it('alerts for an enhancement a unit has chosen', () => {
    expect(
      fieldedReminders(
        [setting('enhancement:casket')],
        { detachmentIds: [], units: [unit(1, [{ kind: 'enhancement', chosen: 'casket' }])] },
        [],
      ).map((reminder) => reminder.key),
    ).toEqual(['enhancement:casket:1'])
  })

  it('alerts once for a faction ability any unit holds', () => {
    expect(
      field(
        [setting('faction:oath')],
        [
          [0, ['faction:oath']],
          [1, ['faction:oath']],
        ],
      ),
    ).toEqual([{ ...setting('faction:oath'), key: 'faction:oath:army' }])
  })

  it('leaves out a faction ability of another army', () => {
    expect(field([setting('faction:oath')], [[0, ['faction:reanimation']]])).toEqual([])
  })

  it('keeps a rule of a detachment the roster fields', () => {
    expect(field([setting('detachment:kept/rule')], [], ['kept'])).toEqual([
      { ...setting('detachment:kept/rule'), key: 'detachment:kept/rule:army' },
    ])
  })

  it('leaves out a rule of a detachment the roster does not field', () => {
    expect(field([setting('detachment:other/rule')], [], ['kept'])).toEqual([])
  })

  // The alert keeps the key it was saved under, so its account setting and dismissals still match it; an alert for a
  // rule no record matches, as one only the card prints, freezes as before.
  it('freezes the VS Data record of a Detachment rule beside the key the alert was saved under', () => {
    expect(
      fieldedReminders(
        [setting('detachment:kept/oath'), setting('detachment:kept/card-only')],
        { detachmentIds: ['kept'], units: [] },
        [],
        new Map(),
        new Map([['detachment:kept/oath', 'host.kept.oath']]),
      ),
    ).toEqual([
      { ...setting('detachment:kept/oath'), key: 'detachment:kept/oath:army', vsDataId: 'host.kept.oath' },
      { ...setting('detachment:kept/card-only'), key: 'detachment:kept/card-only:army' },
    ])
  })

  it('still alerts an army rule the Warlord gains CP by as the Warlord’s unit beside a Detachment rule’s record', () => {
    expect(
      fieldedReminders(
        [setting('faction:oath'), setting('detachment:kept/zeal')],
        { detachmentIds: ['kept'], units: [unit(0), unit(1)] },
        [
          [0, ['faction:oath']],
          [1, ['faction:oath']],
        ],
        new Map([['faction:oath', 1]]),
        new Map([['detachment:kept/zeal', 'host.kept.zeal']]),
      ).map(({ key, unit: held, vsDataId }) => [key, held?.index ?? null, vsDataId ?? null]),
    ).toEqual([
      ['faction:oath:1', 1, null],
      ['detachment:kept/zeal:army', null, 'host.kept.zeal'],
    ])
  })

  // A frozen alert's record never becomes an account setting, which holds no record.
  it('drops a frozen record from an account setting read back from a roster', () => {
    const frozen = { ...setting('detachment:kept/oath'), key: 'detachment:kept/oath:army', vsDataId: 'host.kept.oath' }
    expect(abilityRemindersFromRosters([{ updatedAt: 0, reminders: [frozen] }])).toEqual([setting('detachment:kept/oath')])
  })

  it('keeps a battle within the roster reminder limit', () => {
    const shown = Array.from({ length: ROSTER_REMINDERS_MAX + 1 }, (_, key): [number, string[]] => [key, ['datasheet:shared']])
    expect(field([setting('datasheet:shared')], shown)).toHaveLength(ROSTER_REMINDERS_MAX)
  })

  it('never lets another army’s detachment rule take a place within the limit', () => {
    const shown = Array.from({ length: ROSTER_REMINDERS_MAX }, (_, key): [number, string[]] => [key, ['datasheet:shared']])
    expect(
      field([setting('detachment:other/rule'), setting('datasheet:shared')], shown, ['kept']).filter((reminder) => reminder.unit),
    ).toHaveLength(ROSTER_REMINDERS_MAX)
  })
})

describe('abilityReminderFits', () => {
  const held = Array.from({ length: ABILITY_REMINDERS_MAX }, (_, at) => ({ key: `datasheet:${at}` }))

  it('refuses a new alert once a player holds the limit', () => {
    expect(abilityReminderFits(held, 'datasheet:new')).toBe(false)
  })

  it('lets a player at the limit change an alert they hold', () => {
    expect(abilityReminderFits(held, 'datasheet:0')).toBe(true)
  })
})

describe('chosenReminderAbilities', () => {
  it('names a chosen enhancement', () => {
    expect(chosenReminderAbilities([{ kind: 'enhancement', chosen: 'casket' }])).toEqual([['enhancement:casket']])
  })

  it('ignores a declined upgrade', () => {
    expect(chosenReminderAbilities([{ kind: 'upgrade', chosen: '' }])).toEqual([])
  })
})

describe('currentAbilityReminder', () => {
  const alert = (key: string, ability: string) => ({
    key,
    ability,
    description: '',
    timings: [{ moment: 'turn-start' as const, phase: null, turn: 'your-turn' as const }],
  })

  it('files an upgrade once listed as wargear under its current key', () => {
    expect(currentAbilityReminder(alert('wargear:memento', 'Memento Moritoi (Upgrade)'))).toEqual(
      alert('upgrade:memento', 'Memento Moritoi'),
    )
  })

  it('leaves real wargear alone', () => {
    const wargear = alert('wargear:shield', 'Storm Shield')
    expect(currentAbilityReminder(wargear)).toBe(wargear)
  })
})

describe('abilityRemindersFromRosters', () => {
  const timing = (turn: 'your-turn' | 'opponent-turn') => [{ moment: 'turn-start' as const, phase: null, turn }]
  const unitReminder = (key: string, turn: 'your-turn' | 'opponent-turn' = 'your-turn') => ({
    key,
    ability: 'Living Lightning',
    description: 'Text',
    unit: { index: 2, name: 'Plasmancer' },
    timings: timing(turn),
  })

  it('keys a unit alert by its ability alone', () => {
    expect(abilityRemindersFromRosters([{ updatedAt: 1, reminders: [unitReminder('datasheet:lightning:2')] }])).toEqual([
      { key: 'datasheet:lightning', ability: 'Living Lightning', description: 'Text', timings: timing('your-turn') },
    ])
  })

  it('keeps the timings of the most recently saved roster', () => {
    expect(
      abilityRemindersFromRosters([
        { updatedAt: 1, reminders: [unitReminder('datasheet:lightning:2', 'your-turn')] },
        { updatedAt: 5, reminders: [unitReminder('datasheet:lightning:0', 'opponent-turn')] },
      ]).map((reminder) => reminder.timings),
    ).toEqual([timing('opponent-turn')])
  })

  it('rekeys a core ability alert by its name', () => {
    expect(
      abilityRemindersFromRosters([{ updatedAt: 1, reminders: [{ ...unitReminder('core:link-id:2'), ability: 'Deep Strike' }] }]).map(
        (reminder) => reminder.key,
      ),
    ).toEqual(['core:deep-strike'])
  })

  it('keys an army alert without its owner', () => {
    const { unit: _unit, ...army } = unitReminder('detachment:kept/cold-fervour:army')
    expect(abilityRemindersFromRosters([{ updatedAt: 1, reminders: [army] }]).map((reminder) => reminder.key)).toEqual([
      'detachment:kept/cold-fervour',
    ])
  })
})

describe('remindersForDetachments', () => {
  const reminder = (key: string) => ({
    key,
    ability: 'Rule',
    description: '',
    timings: [{ moment: 'turn-start' as const, phase: null, turn: 'your-turn' as const }],
  })

  it('drops alerts for a detachment the roster no longer fields', () => {
    expect(remindersForDetachments([reminder('detachment:removed/cold-fervour:army')], ['kept'])).toEqual([])
  })

  it('keeps alerts for a fielded detachment', () => {
    const kept = reminder('detachment:kept/cold-fervour:army')
    expect(remindersForDetachments([kept], ['kept'])).toEqual([kept])
  })

  it('keeps army and unit alerts', () => {
    const others = [reminder('faction:reanimation-protocols:army'), reminder('datasheet:united-in-destruction:0')]
    expect(remindersForDetachments(others, [])).toEqual(others)
  })
})

it.each<[ReminderTiming, string]>([
  [{ moment: 'turn-end', phase: null, turn: 'opponent-turn' }, "End of opponent's turn"],
  [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }, 'Start of your Command phase'],
  [{ moment: 'round-start', phase: null, turn: 'either' }, 'Start of round'],
  [{ moment: 'round-end', phase: null, turn: 'either' }, 'End of round'],
  [{ moment: 'round-start', phase: null, turn: 'either', firstRoundOnly: true }, 'Start of round · First round only'],
  [{ moment: 'phase-end', phase: 'any', turn: 'either' }, 'End of any phase'],
])('describes %j in player-facing words', (timing, label) => {
  expect(reminderTimingLabel(timing)).toBe(label)
})

describe('round reminder timings', () => {
  it.each(['round-start', 'round-end'])('accepts a shared %s timing', (moment) => {
    expect(reminderTimingSchema.safeParse({ moment, phase: null, turn: 'either' }).success).toBe(true)
  })

  it.each(['your-turn', 'opponent-turn'])('rejects a round timing scoped to %s', (turn) => {
    expect(reminderTimingSchema.safeParse({ moment: 'round-start', phase: null, turn }).success).toBe(false)
  })

  it('rejects a round timing with a phase', () => {
    expect(reminderTimingSchema.safeParse({ moment: 'round-end', phase: 'command', turn: 'either' }).success).toBe(false)
  })

  it.each([
    ['command', 0, 0, 'round-start'],
    ['command', 1, 0, null],
    ['end', 1, 0, 'round-end'],
    ['end', 0, 0, null],
    ['command', 1, 1, 'round-start'],
    ['end', 0, 1, 'round-end'],
    ['fight', 1, 0, null],
  ] as const)('places the round boundary in the %s phase of side %i when side %i went first', (phase, active, first, moment) => {
    expect(roundReminderMoment(phase, active, first)?.moment ?? null).toBe(moment)
  })
})

describe('suggestReminderWhileDestroyed', () => {
  it('suggests retaining a resurrection reminder while destroyed', () => {
    expect(suggestReminderWhileDestroyed('At the start of the battle round, if this model is destroyed, you can return it.')).toBe(true)
  })

  it('does not retain ordinary reminders just because they mention destruction', () => {
    expect(suggestReminderWhileDestroyed('At the end of each phase, if this model has lost wounds but is not destroyed, heal it.')).toBe(
      false,
    )
  })
})

describe('savedAbilityReminder', () => {
  const setting = (name: string) => ({ key: reminderKey({ kind: 'core', name }), ability: name, description: '', timings: [] })

  it('finds the alert saved for a core ability under the value its name showed before', () => {
    expect(savedAbilityReminder([setting('Deadly Demise D3')], reminderKey({ kind: 'core', name: 'Deadly Demise D6' }))).toEqual(
      setting('Deadly Demise D3'),
    )
  })

  it('prefers the alert saved for the value shown, and finds none for another core ability', () => {
    const saved = [setting('Feel No Pain 5+'), setting('Feel No Pain 6+')]
    expect(savedAbilityReminder(saved, reminderKey({ kind: 'core', name: 'Feel No Pain 6+' }))).toEqual(setting('Feel No Pain 6+'))
    expect(savedAbilityReminder(saved, reminderKey({ kind: 'core', name: 'Scouts 6"' }))).toBeUndefined()
  })
})

describe('withAbilityReminder', () => {
  const setting = (key: string, turn: 'your-turn' | 'opponent-turn' = 'your-turn') => ({
    key,
    ability: key,
    description: '',
    timings: [{ moment: 'turn-start' as const, phase: null, turn }],
  })

  it('replaces the alert already set for an ability', () => {
    expect(withAbilityReminder([setting('datasheet:a')], setting('datasheet:a', 'opponent-turn'))).toEqual([
      setting('datasheet:a', 'opponent-turn'),
    ])
  })
})

it('merges reminders that read the same and counts the units holding them', () => {
  const reminder = (key: string, ability: string, unit?: string) => ({
    key,
    ability,
    description: 'Deep strike nearby.',
    timings: [{ moment: 'phase-end' as const, phase: 'movement' as const, turn: 'your-turn' as const }],
    ...(unit ? { unit: { index: Number(key.at(-1)), name: unit } } : {}),
  })
  const groups = groupedReminders([
    reminder('a:1', 'Tunnelling Horrors', 'Ophydian Destroyers'),
    reminder('a:2', 'Tunnelling Horrors', 'Ophydian Destroyers'),
    reminder('a:3', 'Tunnelling Horrors', 'Canoptek Wraiths'),
    reminder('b:4', 'Reanimation Protocols'),
  ])
  expect(groups.map(({ members, units }) => [members.map((member) => member.key), units])).toEqual([
    [['a:1', 'a:2', 'a:3'], 'Ophydian Destroyers ×2, Canoptek Wraiths'],
    [['b:4'], null],
  ])
})

describe('stratagemReserves', () => {
  const at = (moment: 'phase-start' | 'phase-end', phase: 'command' | 'movement' | 'fight', turn: 'your-turn' | 'opponent-turn') => ({
    moment,
    phase,
    turn,
  })
  it.each([
    ['takes units off as a Fight phase ends', at('phase-end', 'fight', 'opponent-turn'), 'to-reserves'],
    ['takes units off as a Command phase ends', at('phase-end', 'command', 'your-turn'), 'to-reserves'],
    ['answers the opponent’s move', at('phase-start', 'movement', 'opponent-turn'), 'to-reserves'],
    ['brings units in as a Movement phase ends', at('phase-end', 'movement', 'opponent-turn'), 'from-reserves'],
    ['takes a unit off and back in its own Movement phase', at('phase-start', 'movement', 'your-turn'), undefined],
  ] as const)('reads one that %s', (_, timing, move) => {
    expect(stratagemReserves({ references: ['Strategic Reserves'], reminder: { timings: [timing] } })).toBe(move)
    expect(stratagemReserves({ references: [], reminder: { timings: [timing] } })).toBeUndefined()
  })
  it('reads the move VS Data types, whatever the rule’s other timings say', () => {
    const reminder = { timings: [at('phase-end', 'fight', 'opponent-turn')] }
    expect(stratagemReserves({ arrival: { to: 'unit', fromRound: 1 }, reminder })).toBe('from-reserves')
    expect(stratagemReserves({ departure: { to: 'unit', timings: [] } })).toBe('to-reserves')
    expect(
      stratagemReserves({ departure: { to: 'unit', timings: [], samePhase: true }, references: ['Strategic Reserves'], reminder }),
    ).toBe(undefined)
  })
})
