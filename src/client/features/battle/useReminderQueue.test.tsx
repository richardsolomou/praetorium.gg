// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { reduceBattle, type Command, type Roster } from '../../../core/battle'
import { advance, ALICE, BOB, builtRoster, log, NAMES, PLAYERS, roster, setPrep, turns } from '../../../core/battle.fixtures'
import { battleView, type BattleView } from '../../../core/battleView'
import type { ReminderPhase, ReminderTiming, RosterReminder } from '../../../core/reminders'
import { sides } from '../../sides'
import { writeStoredValue } from '../../storedValue'
import type { ReferenceCard } from './MissionCards'
import { useReminderQueue } from './useReminderQueue'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Entries = [string, Command][]

const timing = (moment: 'phase-start' | 'phase-end', phase: ReminderPhase): ReminderTiming => ({ moment, phase, turn: 'your-turn' })
const reminder = (key: string, ...timings: ReminderTiming[]): RosterReminder => ({ key, ability: key, description: '', timings })
const army = (reminders: RosterReminder[], more: Partial<Roster> = {}): Command => ({
  kind: 'attach-roster',
  roster: { name: 'Ultramarines', text: '10 Intercessors', reminders, ...more },
})
const BEGIN: [string, Command] = [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }]
/** Alice and Bob fielded, Alice going first, so the battle opens on Alice's Command phase in the first round. */
const started = (reminders: RosterReminder[], more?: Partial<Roster>): Entries => [
  [ALICE, army(reminders, more)],
  [BOB, roster('Death Guard')],
  BEGIN,
]
const battle = (entries: Entries, { token = 'test', viewer = ALICE } = {}) =>
  battleView({ token }, NAMES, reduceBattle(PLAYERS, log(...entries)), viewer)

/** The primary card's one action, started in the Command phase of its holder's turn. */
const referenceFor = (key: string): ReferenceCard | undefined =>
  key === 'take' ? ({ actions: [{ id: 'raise', name: 'Raise Banners', starts: { phase: 'command', turn: 'own' } }] } as never) : undefined

let queue: Queue
let root: Root | null = null
type Queue = ReturnType<typeof useReminderQueue>
function Probe({ view, seen }: { view: BattleView; seen: (queue: Queue) => void }) {
  seen(
    useReminderQueue(
      view,
      sides(view).find((side) => side.isActive),
      referenceFor,
    ),
  )
  return null
}
const show = (view: BattleView) => {
  root ??= createRoot(document.createElement('div'))
  act(() => root!.render(<Probe view={view} seen={(latest) => (queue = latest)} />))
}
const close = () => {
  act(() => root?.unmount())
  root = null
}
/** The page opened again on the same device, which reads back only what it stored. */
const reopen = (view: BattleView) => {
  close()
  show(view)
}
const moments = () => queue.prompts.map((prompt) => prompt.moment)
const keys = () => queue.prompt?.reminders.map((each) => each.key) ?? []

afterEach(() => {
  close()
  // Stored values stay in memory whatever `localStorage` holds, so clear both.
  for (const token of ['test', 'other'])
    for (const kind of ['reminder-moment', 'reminders', 'action-reminders']) writeStoredValue(`praetorium.${kind}.${token}`, null)
  localStorage.clear()
})

describe('catching up on a reopened battle', () => {
  it('queues the moments passed since this device last looked ahead of the current one, without the start it already showed', () => {
    const entries = started([
      reminder('command-start', timing('phase-start', 'command')),
      reminder('command-end', timing('phase-end', 'command')),
      reminder('movement-start', timing('phase-start', 'movement')),
      reminder('shooting-start', timing('phase-start', 'shooting')),
    ])
    show(battle(entries))
    expect(keys()).toEqual(['command-start'])

    reopen(battle([...entries, ...turns(2, ALICE)]))
    expect(moments()).toEqual(['End of your Command phase', 'Start of your Movement phase', 'Start of your Shooting phase'])
    expect(queue.promptIsNow).toBe(false)

    act(() => {
      for (const passed of queue.prompts.slice(0, 2)) for (const each of passed.reminders) queue.dismiss(each.key, 'phase', passed.context)
    })
    expect(moments()).toEqual(['Start of your Shooting phase'])
    expect(queue.promptIsNow).toBe(true)
  })

  it.each([
    ['phase', ['Start of your Shooting phase']],
    ['turn', []],
  ] as const)('a %s dismissal hides the reminder from every queued moment it covers, and stays after reopening', (scope, left) => {
    const entries = started([reminder('every-phase', timing('phase-start', 'any'))])
    show(battle(entries))
    const shooting = battle([...entries, ...turns(2, ALICE)])
    reopen(shooting)
    expect(moments()).toEqual(['Start of your Movement phase', 'Start of your Shooting phase'])

    act(() => queue.dismiss('every-phase', scope, queue.prompt!.context))
    expect(moments()).toEqual(left)
    reopen(shooting)
    expect(moments()).toEqual(left)
  })
})

describe('dismissing', () => {
  it('keeps every dismissal made in one handler', () => {
    const view = battle(
      started([reminder('first', timing('phase-start', 'command')), reminder('second', timing('phase-start', 'command'))]),
    )
    show(view)
    expect(keys()).toEqual(['first', 'second'])

    act(() => {
      queue.dismiss('first', 'battle', queue.context)
      queue.dismiss('second', 'battle', queue.context)
    })
    expect(queue.prompt).toBeNull()
    reopen(view)
    expect(queue.prompt).toBeNull()
  })

  it("shows a round's reminders alone first, then the phase's own once they are dismissed", () => {
    show(
      battle(
        started([
          reminder('round', { moment: 'round-start', phase: null, turn: 'either' }),
          reminder('command', timing('phase-start', 'command')),
        ]),
      ),
    )
    expect(queue.prompt).toMatchObject({ moment: 'Start of round', reminders: [{ key: 'round' }] })

    act(() => queue.dismiss('round', 'round', queue.context))
    expect(queue.prompt).toMatchObject({ moment: 'Your turn · Command phase', reminders: [{ key: 'command' }] })
    expect(queue.promptIsNow).toBe(true)
  })

  it('alerts again after undoing back into a moment it was dismissed in', () => {
    const entries = started([reminder('command', timing('phase-start', 'command'))])
    show(battle(entries))
    act(() => queue.dismiss('command', 'phase', queue.context))
    const advanced: Entries = [...entries, [ALICE, advance()]]
    show(battle(advanced))
    expect(queue.prompt).toBeNull()

    show(battle([...advanced, [ALICE, { kind: 'undo', target: advanced.length }]]))
    expect(keys()).toEqual(['command'])
  })
})

describe('what leaves the queue', () => {
  const entries = started([reminder('command', timing('phase-start', 'command'))])

  it('drops a reminder taken off the roster', () => {
    show(battle(entries))
    expect(keys()).toEqual(['command'])
    show(battle([...entries, [ALICE, army([])]]))
    expect(queue.prompts).toEqual([])
  })

  it("drops the last battle's prompts in another battle", () => {
    show(battle(entries))
    expect(keys()).toEqual(['command'])
    show(battle([...entries, [ALICE, advance()]], { token: 'other' }))
    expect(queue.prompts).toEqual([])
  })

  it('shows none of a roster whose reminders are turned off', () => {
    show(battle(started([reminder('command', timing('phase-start', 'command'))], { remindersEnabled: false })))
    expect(queue.prompt).toBeNull()
  })
})

it('updates a unit alert from its recorded option, and reads the earlier option again after undo', () => {
  const requiresUnitOption = { ruleRecord: 'ability:test.stances', optionId: 'hold', label: 'Hold' }
  const alarms = ['First squad', 'Second squad'].map((name, index) => ({
    ...reminder(`stance:${index}`, { moment: 'phase-start', phase: 'fight', turn: 'either' }),
    unit: { name, index },
    requiresUnitOption,
  }))
  const {
    roster: { built },
  } = builtRoster('Ultramarines', ['First squad', 'Second squad'])
  const fight: Entries = [...started(alarms, { built }), ...turns(4, ALICE)]
  const pick = (option: string, unitOptionId: string): Command => ({
    kind: 'use-army-choice',
    rule: 'Renamed stances',
    ruleRecord: requiresUnitOption.ruleRecord,
    option,
    unitOptionId,
    unitKey: 'u0',
  })
  const picked: Entries = [...fight, [ALICE, pick('Renamed Hold', 'hold')]]
  const changed: Entries = [...picked, [ALICE, pick('Advance', 'advance')]]
  const shown = () => queue.prompt?.reminders.map((each) => [each.unit?.name, each.requiresUnitOption?.label])
  show(battle(fight))
  expect(shown()).toEqual([
    ['First squad', 'Hold'],
    ['Second squad', 'Hold'],
  ])
  show(battle(picked))
  expect(shown()).toEqual([
    ['First squad', undefined],
    ['Second squad', 'Hold'],
  ])
  show(battle(changed))
  expect(shown()).toEqual([['Second squad', 'Hold']])
  show(battle([...changed, [ALICE, { kind: 'undo', target: changed.length }]]))
  expect(shown()).toEqual([
    ['First squad', undefined],
    ['Second squad', 'Hold'],
  ])
})

it('keeps a different choice conditional for a unit that can pick again in the phase', () => {
  const {
    roster: { built },
  } = builtRoster('Ultramarines', ['Squad'])
  const alert: RosterReminder = {
    ...reminder('stance:0', timing('phase-start', 'fight')),
    unit: { name: 'Squad', index: 0 },
    requiresUnitOption: { ruleRecord: 'ability:test.stances', optionId: 'hold', label: 'Hold' },
    unitOptionMayRepeat: true,
  }
  show(
    battle([
      ...started([alert], { built }),
      ...turns(4, ALICE),
      [
        ALICE,
        {
          kind: 'use-army-choice',
          rule: 'Stances',
          ruleRecord: 'ability:test.stances',
          option: 'Advance',
          unitOptionId: 'advance',
          unitKey: 'u0',
        },
      ],
    ]),
  )
  expect(queue.prompt?.reminders).toEqual([alert])
})

describe('mission actions', () => {
  const entries: Entries = [
    [ALICE, army([])],
    [BOB, roster('Death Guard')],
    [ALICE, setPrep({ primary: { key: 'take', name: 'Take and Hold' } })],
    BEGIN,
  ]
  const abilities = () => queue.prompt?.reminders.map((each) => each.ability) ?? []

  it('reminds the active player while no advance is asked, and not once the setting is off', () => {
    show(battle(entries))
    expect(abilities()).toEqual(['Take and Hold: Raise Banners'])
    const requested: Entries = [...entries, [ALICE, { kind: 'request-advance' }]]
    show(battle(requested))
    expect(queue.prompt).toBeNull()
    const cancelled = battle([...requested, [ALICE, { kind: 'cancel-advance' }]])
    show(cancelled)
    expect(abilities()).toEqual(['Take and Hold: Raise Banners'])

    act(() => queue.setActionsEnabled(false))
    expect(queue.prompt).toBeNull()
    reopen(cancelled)
    expect(queue.prompt).toBeNull()
  })

  it('does not remind the player whose turn it is not', () => {
    show(battle(entries, { viewer: BOB }))
    expect(queue.prompt).toBeNull()
  })
})

describe('remindBeforeAdvance', () => {
  it.each([
    ['command', 0, 'End of your Command phase', 'End the phase'],
    ['fight', 4, 'End of your Fight phase', 'Continue to end of turn'],
  ] as const)('queues the end of the %s phase, labelled for the advance it leads to', (phase, advances, moment, confirmLabel) => {
    show(battle([...started([reminder('end', timing('phase-end', phase))]), ...turns(advances, ALICE)]))
    let asked = false
    act(() => {
      asked = queue.remindBeforeAdvance()
    })
    expect(asked).toBe(true)
    expect(queue.prompt).toMatchObject({ moment, confirmLabel, advanceAfterDismissal: true, reminders: [{ key: 'end' }] })
  })

  it('answers false and queues nothing when no reminder is due as the phase ends', () => {
    show(battle(started([reminder('end', timing('phase-end', 'movement'))])))
    let asked = true
    act(() => {
      asked = queue.remindBeforeAdvance()
    })
    expect(asked).toBe(false)
    expect(queue.prompts).toEqual([])
  })
})

it('asks for a reserve arrival as the opposing Movement phase ends only while the holder is in reserves', () => {
  const arrival: ReminderTiming = { moment: 'phase-end', phase: 'movement', turn: 'opponent-turn', fromRound: 1 }
  const { built } = builtRoster('Orks', ['Boss Snikrot', 'Boyz']).roster
  const asking = {
    ...reminder('snikrot', arrival),
    unit: { index: 0, name: 'Boss Snikrot' },
    fromReserves: { timings: [arrival] },
  }
  const entries: Entries = [
    [ALICE, roster('Death Guard')],
    [BOB, army([asking], { built })],
    [BOB, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
    BEGIN,
  ]
  show(battle([...entries, ...turns(1, ALICE)], { viewer: BOB }))
  expect(queue.prompt).toBeNull()
  show(battle([...entries, ...turns(2, ALICE)], { viewer: BOB }))
  expect(moments()).toEqual(["End of opponent's Movement phase"])
  show(
    battle([...entries, ...turns(2, ALICE), [BOB, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'battlefield' }]], {
      viewer: BOB,
    }),
  )
  expect(queue.prompt).toBeNull()
})

describe('a rule that can put units into Strategic Reserves', () => {
  const leaving: ReminderTiming = { moment: 'turn-end', phase: null, turn: 'opponent-turn' }
  const fielded = (more: Partial<RosterReminder> = {}): Entries => {
    const { built } = builtRoster('Necrons', ['Ophydian Destroyers', 'Immortals']).roster
    const asking = {
      ...reminder('tunnelling', leaving),
      unit: { index: 0, name: 'Ophydian Destroyers' },
      toReserves: { timings: [leaving] },
      ...more,
    }
    return [[BOB, army([asking], { built })], [ALICE, roster('Death Guard')], BEGIN]
  }
  const passed: Entries = turns(6, ALICE)
  const toReserves = (unitKey: string): [string, Command] => [BOB, { kind: 'set-unit-formation', unitKey, formation: 'strategic-reserves' }]
  const shown = (entries: Entries) => {
    show(battle(entries.slice(0, 3), { viewer: BOB }))
    show(battle(entries, { viewer: BOB }))
  }

  it('still asks once the opponent has passed the turn, ahead of anything the new turn asks', () => {
    shown([...fielded(), ...passed])
    expect(moments()).toEqual(["End of opponent's turn"])
    expect(queue.promptIsNow).toBe(false)
  })

  it('stops asking once the unit is off the battlefield', () => {
    const entries = [...fielded(), ...passed]
    shown(entries)
    expect(keys()).toEqual(['tunnelling'])
    show(battle([...entries, toReserves('u0')], { viewer: BOB }))
    expect(queue.prompt).toBeNull()
  })

  it('asks for an army-wide rule while any unit is on the battlefield', () => {
    const entries = [...fielded({ unit: undefined }), ...passed]
    shown([...entries, toReserves('u0')])
    expect(keys()).toEqual(['tunnelling'])
    show(battle([...entries, toReserves('u0'), toReserves('u1')], { viewer: BOB }))
    expect(queue.prompt).toBeNull()
  })

  it('never asks about a unit still in Deep Strike', () => {
    const entries = [...fielded()]
    const { roster: fieldedArmy } = entries[0]![1] as Extract<Command, { kind: 'attach-roster' }>
    fieldedArmy.built = {
      ...fieldedArmy.built!,
      units: fieldedArmy.built!.units.map((unit) => ({ ...unit, formationOptions: ['deep-strike'] })),
    }
    entries.splice(2, 0, [BOB, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'deep-strike' }])
    show(battle(entries, { viewer: BOB }))
    show(battle([...entries, ...passed], { viewer: BOB }))
    expect(queue.prompt).toBeNull()
  })

  it('asks after an older alert left open while the opponent passes phase by phase', () => {
    const older = reminder('older', { moment: 'phase-start', phase: 'fight', turn: 'opponent-turn' })
    const entries = fielded()
    const { roster: fieldedArmy } = entries[0]![1] as Extract<Command, { kind: 'attach-roster' }>
    fieldedArmy.reminders = [...fieldedArmy.reminders!, older]
    for (const count of [4, 5, 6]) show(battle([...entries, ...turns(count, ALICE)], { viewer: BOB }))
    expect(moments()).toEqual(["Start of opponent's Fight phase", "End of opponent's turn"])
  })

  it('asks as its player’s own Fight phase ends, for a rule either player’s Fight phase sets off', () => {
    const eitherFight: ReminderTiming = { moment: 'phase-end', phase: 'fight', turn: 'either' }
    const { built } = builtRoster('Tyranids', ['The Red Terror']).roster
    const asking = {
      ...reminder('hunter', eitherFight),
      unit: { index: 0, name: 'The Red Terror' },
      toReserves: { timings: [eitherFight] },
    }
    show(battle([...started([asking], { built }), ...turns(4, ALICE)]))
    expect(queue.prompt).toBeNull()
    act(() => void queue.remindBeforeAdvance())
    expect(moments()).toEqual(['End of your Fight phase'])
  })

  it('asks beside an alert for the end of the round, which the same moment closes', () => {
    const roundEnd = reminder('round', { moment: 'round-end', phase: null, turn: 'either' })
    const { built } = builtRoster('Necrons', ['Ophydian Destroyers']).roster
    const asking = { ...reminder('tunnelling', leaving), toReserves: { timings: [leaving] } }
    const entries: Entries = [[ALICE, army([asking, roundEnd], { built })], [BOB, roster('Death Guard')], BEGIN, ...turns(6, ALICE)]
    show(battle(entries))
    show(battle([...entries, [BOB, { kind: 'settle-opponent-turn' }], ...turns(6, BOB)]))
    expect(moments()).toEqual(['End of round', "End of opponent's turn"])
  })
})
