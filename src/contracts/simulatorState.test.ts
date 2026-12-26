import { describe, expect, it } from 'vitest'
import {
  datasheetMatchup,
  decodeSimulatorState,
  encodeSimulatorState,
  rosterMatchup,
  rosterSourceFromKey,
  rosterSourceKey,
  simulatorPairing,
  type SimulatorState,
} from './simulatorState'

const state: SimulatorState = {
  v: 1,
  sides: [
    { catalogueId: 'necrons', pick: { entryId: 'immortals', models: 10, spreads: { gun: { tesla: 10 } } }, rules: { command: 2 } },
    { catalogueId: 'necrons', pick: { entryId: 'tomb-blades' }, rules: {} },
  ],
  swapped: true,
  matchup: {
    adjustments: { ranged: { cover: true }, weapons: { all: { skill: 1 } }, target: { save: -1 } },
    preferences: { 'Gauss blaster': 'Gauss blaster – sustained' },
    excluded: { ranged: ['Tesla carbine'], melee: [] },
    allocation: ['Tomb Blade – shieldvanes'],
  },
}
/** The matchup with fields added to its first side. */
const withFirst = (side: Partial<NonNullable<SimulatorState['sides'][0]>>): SimulatorState => ({
  ...state,
  sides: [{ ...state.sides[0]!, ...side }, state.sides[1]],
})
const withOthers = (count: number): SimulatorState => ({
  ...state,
  others: Array.from({ length: count }, () => ({ side: state.sides[1]!, phases: 'ranged' as const })),
})
const joinedAt = (attachedTo: number) => withFirst({ attached: [{ entryId: 'command-squad' }, { entryId: 'nork', attachedTo }] })
const sealedEvent = { token: 'sealed-event-1', eventToken: 'event-1', userId: 'friend-1' }

describe('simulator links', () => {
  it.each<[string, SimulatorState]>([
    ['the matchup they were made from', state],
    ['a rule with every one of five options switched on, its 31st choice', withFirst({ rules: { drugs: 31 } })],
    [
      'Fire Overwatch and Plunging Fire switched on',
      {
        ...withFirst({ rules: { 'stratagem:core.fire-overwatch': 1 } }),
        matchup: { ...state.matchup!, adjustments: { ranged: { plungingFire: true } } },
      },
    ],
    ['names outside ASCII', { ...state, matchup: { ...state.matchup!, allocation: ['Ætherwing – ★'] } }],
    [
      'leader and support loadouts alongside the main squad',
      withFirst({ attached: [{ entryId: 'overlord', choices: { weapon: 'voidscythe' } }, { entryId: 'plasmancer' }] }),
    ],
    ['the attached unit another joined', joinedAt(1)],
    [
      'both sides’ weapon profiles while the optimized side defends',
      {
        ...state,
        sides: [
          { ...state.sides[0]!, preferences: { 'melee:0:staff': 'sweep' } },
          { ...state.sides[1]!, preferences: { 'ranged:0:gun': 'focused' } },
        ],
      },
    ],
    ['the saved roster and unit a side names', withFirst({ roster: { id: 'roster-1', pickIndex: 3 } })],
    ['the sealed list and unit a side names', withFirst({ roster: { sealedEvent, pickIndex: 2 } })],
    [
      'the battle’s fielded list and unit a side names',
      withFirst({ roster: { battle: { token: 'battle-1', playerId: 'player-1' }, pickIndex: 2 } }),
    ],
    ['every attacker and the phases it attacks in', withOthers(5)],
  ])('restore %s', (_, matchup) => {
    expect(decodeSimulatorState(encodeSimulatorState(matchup))).toEqual(matchup)
  })

  it('stay safe to put in a URL', () => {
    expect(encodeSimulatorState(state)).toMatch(/^[\w-]+$/)
  })

  it.each<[string, unknown]>([
    ['whose matchup does not validate', { ...state, swapped: 'yes' }],
    ['from another version', { ...state, v: 2 }],
    [
      'longer than any real matchup',
      { ...state, matchup: { ...state.matchup!, allocation: Array.from({ length: 20 }, () => '★'.repeat(200)) } },
    ],
    ['with more units on a side than one holds', withFirst({ attached: Array.from({ length: 8 }, () => ({ entryId: 'leader' })) })],
    ['whose attached unit joins itself', joinedAt(2)],
    ['whose attached unit joins a later one', joinedAt(3)],
    ['with more attackers than are calculated', withOthers(6)],
  ])('open an empty simulator for one %s', (_, matchup) => {
    expect(decodeSimulatorState(encodeSimulatorState(matchup as SimulatorState))).toBeNull()
  })

  it('open an empty simulator when the text is not a link', () => {
    expect(decodeSimulatorState('not a link!')).toBeNull()
  })

  it('leave one made before several attackers as it was', () => {
    const earlier =
      'eyJ2IjoxLCJzaWRlcyI6W3siY2F0YWxvZ3VlSWQiOiJuZWNyb25zIiwicGljayI6eyJlbnRyeUlkIjoiaW1tb3J0YWxzIn0sInJ1bGVzIjp7fX0sbnVsbF0sInN3YXBwZWQiOmZhbHNlfQ'
    expect(encodeSimulatorState(decodeSimulatorState(earlier)!)).toBe(earlier)
  })

  it('restore the source of one that spells it league', () => {
    const shared = encodeSimulatorState(withFirst({ roster: { league: sealedEvent, pickIndex: 2 } as never }))
    expect(decodeSimulatorState(shared)?.sides[0]?.roster).toEqual({ sealedEvent, pickIndex: 2 })
  })
})

describe('a datasheet opened in the simulator', () => {
  const unit = { catalogueId: 'necrons', pick: { entryId: 'immortals', catalogueId: 'necrons' }, rules: {} }

  it('attacks with the unit and leaves the defender to choose', () => {
    expect(decodeSimulatorState(datasheetMatchup('necrons', 'immortals', 'attacker'))?.sides).toEqual([unit, null])
  })

  it('defends with the unit and leaves the attacker to choose', () => {
    expect(decodeSimulatorState(datasheetMatchup('necrons', 'immortals', 'defender'))?.sides).toEqual([null, unit])
  })
})

describe('the pairing two links share', () => {
  type RosterSide = NonNullable<NonNullable<SimulatorState['sides'][0]>['roster']>
  const pairing = (roster?: RosterSide) => simulatorPairing(encodeSimulatorState(roster ? withFirst({ roster }) : state))

  it.each<[string, RosterSide, RosterSide | undefined]>([
    ['without a roster', { id: 'roster-1', pickIndex: 3 }, undefined],
    ['in another roster', { id: 'roster-1', pickIndex: 3 }, { id: 'roster-2', pickIndex: 3 }],
    [
      'from the same entrant in another event',
      { sealedEvent, pickIndex: 2 },
      { sealedEvent: { ...sealedEvent, eventToken: 'event-2' }, pickIndex: 2 },
    ],
  ])('tells a roster’s unit from the same unit %s', (_, roster, other) => {
    expect(pairing(roster)).not.toBe(pairing(other))
  })

  it('is the same for a roster unit whichever position it moved to', () => {
    expect(pairing({ id: 'roster-1', pickIndex: 3 })).toBe(pairing({ id: 'roster-1', pickIndex: 0 }))
  })
})

it('defends with a unit from another player’s roster and leaves the attacker to choose', () => {
  const pick = { entryId: 'warriors', models: 20 }
  expect(decodeSimulatorState(rosterMatchup('necrons', pick, { id: 'roster-1' }, 4))?.sides).toEqual([
    null,
    { catalogueId: 'necrons', pick, rules: {}, roster: { id: 'roster-1', pickIndex: 4 } },
  ])
})

describe('roster source keys', () => {
  it.each([
    { id: 'roster-1' },
    { battle: { token: 'battle-1', playerId: 'player-1' } },
    { sealedEvent: { token: 's', eventToken: 'e', userId: 'u' } },
  ])('name the source they came from: %j', (source) => expect(rosterSourceFromKey(rosterSourceKey(source))).toEqual(source))
})

it('never says in a link where a unit starts, on either side, a unit joined to it or another attacker', () => {
  const planned = { catalogueId: 'necrons', pick: { entryId: 'immortals', models: 10, startsIn: 'deep-strike' as const }, rules: {} }
  const attached = [{ entryId: 'overlord', embarkedIn: 3 }]
  const plain = { ...planned, pick: { entryId: 'immortals', models: 10 } }
  const link = encodeSimulatorState({
    ...state,
    sides: [{ ...planned, attached }, planned],
    others: [{ side: planned, phases: 'both' }],
  })
  expect(atob(link.replaceAll('-', '+').replaceAll('_', '/'))).not.toMatch(/startsIn|embarkedIn/)
  expect(decodeSimulatorState(link)).toEqual({
    ...state,
    sides: [{ ...plain, attached: [{ entryId: 'overlord' }] }, plain],
    others: [{ side: plain, phases: 'both' }],
  })
})
