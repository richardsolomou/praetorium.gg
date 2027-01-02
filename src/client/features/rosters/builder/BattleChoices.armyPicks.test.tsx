// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { FrozenChoiceLimit } from '../../../../core/armyChoiceLimits'
import { armyChoiceClock } from '../../../../core/armyChoicePress'
import type { ArmyChoiceUse } from '../../../../core/battle'
import { ALICE, BOB } from '../../../../core/battle.fixtures'
import type { ChoiceMoment } from '../../../../core/battleChoices'
import type { CombatRule } from '../../../../core/combatRules'
import type { RosterPick } from '../../../../core/roster'
import { combatantDatasheetQuery, meQuery } from '../../../queries'
import { writeStoredValue } from '../../../storedValue'
import { type ChoiceBattle, useBattleChoices } from './BattleChoices'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// Each rule's options and selection as VS Data 1.4.0's records give them, compacted as fielding freezes them.
const roundStart = (extra: object = {}) => ({ moment: 'round-start', phase: null, turn: 'either', ...extra }) as unknown as ChoiceMoment
const HARBINGERS = ['N/A - Deathly Terror (Aura)', '1 - Despair (Aura)', '2 - Doom', '3 - Darkness', '4 - Dismay (Aura)']
const DEEDS = ['We vow to lay low the tyrant...', 'We swear to reclaim the realm...', 'We pledge to reap a great tally...']
const QUALITIES = [
  '...with all our martial valour risen over all.',
  '...and we are eager for the challenge.',
  '...yet shall our legacy be unsullied.',
]
const PLAGUES = ['Skullsquirm Blight', 'Rattlejoint Ague', 'Scabrous Soulrot']
const BLESSINGS = ['Martial Excellence', 'Warp Blades', 'Decapitating Strikes']
const ADAPTATIONS = ['Swarming Instincts', 'Hyper-aggression']
const DOCTRINES = ['Devastator Doctrine', 'Tactical Doctrine', 'Assault Doctrine']
const DRUGS = ['Adrenalight', 'Hypex', 'Serpentin']
const ownCommand = { moment: 'phase-start', phase: 'command', turn: 'your-turn' } as unknown as ChoiceMoment
const oathRoll = { count: 1, spends: true, duplicates: 'no-effect' } as const

type Case = { options: string[]; picks?: number; limit?: Omit<FrozenChoiceLimit, 'rule'> }
const RULES: Record<string, Case> = {
  'Harbingers of Dread': {
    options: HARBINGERS,
    picks: 2,
    limit: {
      selection: {
        choose: 1,
        roll: { count: 2, spends: true, duplicates: 'rerolled' },
        at: [roundStart({ rounds: [1, 2, 4] })],
        repeat: 'once-per-battle',
        lasts: 'battle',
        stacks: true,
        starts: ['N/A - Deathly Terror (Aura)'],
      },
    },
  },
  // Under Heroes of Legend, a new Oath opens as the army's turn begins once its Deed is completed.
  'Code Chivalric': {
    options: [...DEEDS, ...QUALITIES],
    limit: {
      selection: {
        choose: 2,
        at: [{ moment: 'battle-formations' }, { moment: 'turn-start', phase: null, turn: 'your-turn' } as unknown as ChoiceMoment],
        repeat: 'once-per-battle',
        lasts: 'battle',
        stacks: true,
        parts: [
          { name: 'Deed', options: DEEDS, choose: 1, roll: oathRoll, lasts: 'until-completed' },
          { name: 'Quality', options: QUALITIES, choose: 1, roll: oathRoll, lasts: 'battle' },
        ],
      },
      selectionFrom: 'Heroes of Legend',
    },
  },
  'Nurgle’s Gift (Aura)': {
    options: PLAGUES,
    limit: {
      selection: { choose: 1, at: [{ moment: 'battle-formations' }], repeat: 'free', lasts: 'battle' },
      addedBy: ['Final Ingredient'],
    },
  },
  'Blessings of Khorne': {
    options: BLESSINGS,
    picks: 2,
    limit: { selection: { choose: 2, at: [roundStart()], repeat: 'free', lasts: 'battle-round' } },
  },
  'Hyper-adaptations': {
    options: ADAPTATIONS,
    limit: { selection: { choose: 1, at: [roundStart({ firstRoundOnly: true })], repeat: 'free', lasts: 'battle' } },
  },
  'Combat Doctrines': {
    options: DOCTRINES,
    limit: { selection: { choose: 1, at: [ownCommand], repeat: 'once-per-battle', lasts: 'next-own-command-phase' } },
  },
  // Chosen, or two rolled, in the army's own Command phase; it doesn't stack.
  'Combat Drugs': {
    options: DRUGS,
    picks: 2,
    limit: {
      selection: {
        choose: 1,
        roll: { count: 2, spends: false, duplicates: 'no-effect' },
        at: [ownCommand],
        repeat: 'once-per-battle',
        lasts: 'next-own-command-phase',
      },
    },
  },
}

/** The rule as a unit's datasheet reads it: every option for the whole army, each its own pick. */
const ruleOf = (name: string, armyWide = true): CombatRule => ({
  id: `army:${name}`,
  name,
  source: 'Army rule',
  scope: 'unit',
  description: '',
  reading: {
    compiled: {
      choices: RULES[name]!.options.map((option) => ({
        label: option,
        option,
        ...(armyWide ? { armyWide: true as const } : {}),
        effects: [],
      })),
      defaultChoice: 0,
    },
    legacy: [],
    legacyDefault: 0,
    roles: ['attacker'],
    ...(RULES[name]!.picks ? { picks: RULES[name]!.picks } : {}),
  },
})

const use = (rule: string, option: string, round: number, extra: Partial<ArmyChoiceUse> = {}): ArmyChoiceUse => ({
  rule,
  option,
  round,
  phase: 'command',
  turn: ALICE,
  ...extra,
})

let unmount = () => {}
afterEach(() => unmount())

function mountChoices(queryClient: QueryClient, input: Parameters<typeof useBattleChoices>[0]) {
  let shown: ReturnType<typeof useBattleChoices> | undefined
  function Unit() {
    shown = useBattleChoices(input)
    return null
  }
  const root = createRoot(document.createElement('div'))
  act(() => root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Unit))))
  unmount = () => act(() => root.unmount())
  return () => shown!
}

it('reads a list’s unit choice saved by name and replaces that key when the choice is edited', () => {
  const rule = 'Combat Doctrines'
  const record = 'ability:space-marines.combat-doctrines'
  const scope = 'roster:legacy-list'
  const storage = 'praetorium.battle-choices'
  const picks: RosterPick[] = [{ entryId: 'unit' }]
  const fielded = { at: undefined }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(meQuery().queryKey, null)
  queryClient.setQueryData(combatantDatasheetQuery('book', 'unit', [], picks, 0, [], fielded).queryKey, {
    rules: [{ ...ruleOf(rule, false), choiceRuleRecord: record }],
    battleChoiceAllowances: [],
  } as never)
  const saved = { army: {}, lineUp: 'unit', units: { [`0:${rule}`]: ['Tactical Doctrine'] } }
  writeStoredValue(storage, JSON.stringify([[scope, saved]]))
  try {
    const shown = mountChoices(queryClient, {
      scope,
      catalogueId: 'book',
      entryId: 'unit',
      detachmentIds: [],
      picks,
      pickIndex: 0,
      fielded,
    })
    expect(shown().chosen[record]).toEqual(['Tactical Doctrine'])

    act(() => shown().choose(record, ['Assault Doctrine']))
    expect(shown().chosen[record]).toEqual(['Assault Doctrine'])
    expect(JSON.parse(localStorage.getItem(storage)!)).toEqual([[scope, { ...saved, units: { [`0:@${record}`]: ['Assault Doctrine'] } }]])
  } finally {
    act(() => {
      writeStoredValue(storage, null)
    })
  }
})

it('keeps a dependent switch across attached datasheets for the same phase and recorded option', () => {
  const menu = { ruleRecord: 'ability:test.stances', optionId: 'salvus', label: 'Salvus' }
  const bonus: CombatRule = {
    id: 'test:range',
    name: 'Extra range',
    source: 'Detachment',
    scope: 'detachment',
    description: '',
    requiresOption: menu,
    reading: {
      compiled: {
        choices: [
          {
            label: 'Additional effect',
            effects: [{ role: 'attacker', phases: ['ranged'], characteristic: { kind: 'range', add: 6 } }],
          },
        ],
        defaultChoice: 0,
      },
      legacy: [],
      legacyDefault: 0,
      roles: ['attacker'],
    },
  }
  const picks: RosterPick[] = [{ entryId: 'unit' }, { entryId: 'leader', attachedTo: 0 }]
  const fielded = { at: 100 }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(meQuery().queryKey, null)
  for (const [index, { entryId }] of picks.entries()) {
    client.setQueryData(combatantDatasheetQuery('book', entryId, [], picks, index, [], fielded).queryKey, {
      rules: [bonus],
      battleChoiceAllowances: [],
    } as never)
  }
  const show = (pickIndex: number, picked: string, phase: 'shooting' | 'fight' = 'shooting') => {
    unmount()
    const round = 1
    const clock = armyChoiceClock(
      { status: 'playing', round, phase, activePlayerId: ALICE, firstPlayerId: ALICE, players: [{ id: ALICE, side: 0 }] },
      ALICE,
    )
    return mountChoices(client, {
      scope: 'roster:dependent-switch',
      catalogueId: 'book',
      entryId: picks[pickIndex]!.entryId,
      detachmentIds: [],
      picks,
      pickIndex,
      fielded,
      battle: {
        fielded: picks,
        fielding: fielded.at,
        changes: [],
        fallen: [],
        armyUses: {
          uses: [use('Stances', picked, round, { ruleRecord: menu.ruleRecord, unitOptionId: picked, unitKey: 'u0', phase: 'shooting' })],
          round,
          unit: {
            key: `u${pickIndex}`,
            keys: ['u0', 'u1'],
            picks: [],
            keywords: [],
            settled: true,
            army: { lines: [], givers: [] },
            clock,
            round,
          },
        },
      },
    })
  }
  try {
    const initial = show(0, 'salvus')
    expect(initial().chosen[bonus.name]).toEqual(['Additional effect'])
    act(() => initial().choose(bonus.name, []))
    expect(show(1, 'salvus')().chosen[bonus.name]).toBeUndefined()

    const different = show(1, 'calistus')
    expect(different().chosen[bonus.name]).toBeUndefined()
    act(() => different().choose(bonus.name, ['Additional effect']))
    expect(show(0, 'calistus')().chosen[bonus.name]).toEqual(['Additional effect'])
    expect(show(0, 'calistus', 'fight')().chosen[bonus.name]).toBeUndefined()
  } finally {
    act(() => {
      writeStoredValue('praetorium.battle-choices', null)
    })
  }
})

/**
 * A unit's datasheet in Alice's battle, in the Movement phase of `round` of the turn of the player going `first`, holding
 * `rule`, with the limits her list froze for it unless it was fielded without them: what it shows as the army's pick, the
 * options it refuses, and what pressing `press` records.
 */
function datasheet(
  rule: string,
  uses: ArmyChoiceUse[],
  round: number,
  { limits = true, press, first = ALICE }: { limits?: boolean; press?: string; first?: string } = {},
) {
  const picks: RosterPick[] = [{ entryId: 'unit' }]
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(meQuery().queryKey, null)
  queryClient.setQueryData(combatantDatasheetQuery('book', 'unit', [], picks, 0, [], { at: undefined }).queryKey, {
    rules: [ruleOf(rule)],
    battleChoiceAllowances: [],
  } as never)
  const clock = armyChoiceClock(
    {
      status: 'playing',
      round,
      phase: 'movement',
      activePlayerId: first,
      firstPlayerId: first,
      players: [
        { id: ALICE, side: 0 },
        { id: BOB, side: 1 },
      ],
    },
    ALICE,
  )
  const recorded: unknown[] = []
  const battle: ChoiceBattle = {
    fielded: picks,
    fielding: 0,
    changes: [undefined],
    fallen: [],
    armyUses: {
      uses,
      round,
      record: (_, change) => recorded.push(change),
      unit: {
        key: 'u0',
        keys: ['u0'],
        picks: [],
        keywords: [],
        settled: false,
        army: { lines: [], givers: [] },
        ...(limits ? { limits: [{ rule, ...RULES[rule]!.limit }] } : {}),
        clock,
        round,
      },
    },
  }
  const shown = mountChoices(queryClient, {
    scope: `test:${rule}`,
    catalogueId: 'book',
    entryId: 'unit',
    detachmentIds: [],
    picks,
    battle,
    pickIndex: 0,
    fielded: { at: undefined },
  })
  const read = shown()
  if (press) {
    const now = read.chosen[rule] ?? []
    act(() => read.choose(rule, now.includes(press) ? now.filter((each) => each !== press) : [...now, press]))
  }
  return { active: read.chosen[rule] ?? [], refused: read.refused?.[rule] ?? [], recorded }
}

it('keeps every Harbingers of Dread pick on the datasheet once round 2’s is recorded, as they build up', () => {
  const dread = (option: string, round: number) => use('Harbingers of Dread', option, round, { rolled: false })
  expect(datasheet('Harbingers of Dread', [dread('2 - Doom', 1), dread('3 - Darkness', 2)], 2)).toEqual({
    active: ['N/A - Deathly Terror (Aura)', '2 - Doom', '3 - Darkness'],
    // Round 2's pick is made, so only it can be taken back: the start's option and round 1's stay active, the rest wait.
    refused: HARBINGERS.filter((option) => option !== '3 - Darkness'),
    recorded: [],
  })
})

it('keeps the first Quality of Code Chivalric beside the extra Oath Heroes of Legend opens', () => {
  const oath = (option: string, round: number, extra: Partial<ArmyChoiceUse> = {}) =>
    use('Code Chivalric', option, round, { rolled: false, ...extra })
  const uses = [oath(DEEDS[0]!, 1, { completed: 2 }), oath(QUALITIES[0]!, 1), oath(DEEDS[1]!, 3), oath(QUALITIES[1]!, 3)]
  expect(datasheet('Code Chivalric', uses, 3).active).toEqual([DEEDS[1], QUALITIES[0], QUALITIES[1]])
})

it('keeps round 1’s Gift beside the one Final Ingredient adds', () => {
  const gift = (option: string, round: number, extra: Partial<ArmyChoiceUse> = {}) => use('Nurgle’s Gift (Aura)', option, round, extra)
  const uses = [gift('Rattlejoint Ague', 1), gift('Rattlejoint Ague', 2, { carried: true }), gift('Skullsquirm Blight', 2)]
  expect(datasheet('Nurgle’s Gift (Aura)', uses, 2).active).toEqual(['Rattlejoint Ague', 'Skullsquirm Blight'])
})

it('drops a pick that lasted its round once the next round begins', () => {
  const uses = [use('Blessings of Khorne', 'Martial Excellence', 1), use('Blessings of Khorne', 'Warp Blades', 1)]
  expect([datasheet('Blessings of Khorne', uses, 2).active, datasheet('Blessings of Khorne', uses, 2, { limits: false }).active]).toEqual([
    [],
    // A list fielded without limits reads its latest round's pick, as before.
    ['Martial Excellence', 'Warp Blades'],
  ])
})

it('shows the valid Hyper-adaptation over one synced past the limit, and records no press the panel refuses', () => {
  const first = use('Hyper-adaptations', 'Swarming Instincts', 1)
  expect([
    datasheet('Hyper-adaptations', [first, use('Hyper-adaptations', 'Hyper-aggression', 2, { overLimit: 'locked' })], 2).active,
    datasheet('Hyper-adaptations', [first], 2, { press: 'Hyper-aggression' }),
    // Without limits the press records round 2's pick, as it always did.
    datasheet('Hyper-adaptations', [first], 2, { limits: false, press: 'Hyper-aggression' }).recorded,
  ]).toEqual([
    ['Swarming Instincts'],
    { active: ['Swarming Instincts'], refused: ADAPTATIONS, recorded: [] },
    [{ option: 'Hyper-aggression' }],
  ])
})

it('lights a pick the army going second presses before its own Command phase, so a second press takes it back knowingly', () => {
  const uses = [
    use('Combat Doctrines', 'Devastator Doctrine', 1),
    use('Combat Doctrines', 'Tactical Doctrine', 2, { phase: 'movement', turn: BOB }),
  ]
  expect([
    datasheet('Combat Doctrines', uses, 2, { first: BOB }).active,
    datasheet('Combat Doctrines', uses, 2, { first: BOB, press: 'Tactical Doctrine' }).recorded,
  ]).toEqual([['Devastator Doctrine', 'Tactical Doctrine'], [{ option: null }]])
})

it('replaces a chosen drug with each later datasheet press, keeping no other beside it', () => {
  // The first drug as an app from before `rolled` recorded it, unsaid; the second as the datasheet records one, chosen.
  const first = use('Combat Drugs', 'Adrenalight', 2)
  const second = use('Combat Drugs', 'Hypex', 2, { rolled: false })
  expect([
    datasheet('Combat Drugs', [first], 2, { press: 'Hypex' }).recorded,
    datasheet('Combat Drugs', [second], 2, { press: 'Serpentin' }).recorded,
  ]).toStrictEqual([[{ option: 'Hypex', rolled: false }], [{ option: 'Serpentin', rolled: false }]])
})
