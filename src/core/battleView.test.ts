import { describe, expect, it } from 'vitest'
import { type BattleState, type Command, reduceBattle, validate } from './battle'
import { battleReport } from './battleReport'
import { battleView } from './battleView'
import { fieldedUnits, unitsMovedByStratagem } from './battleUnits'
import { ALICE, attachedRoster, BOB, builtRoster, fold, log, NAMES, PLAYERS, roster, setPrep, started, turns } from './battle.fixtures'

const view = (state: BattleState, viewer = ALICE) => battleView({ token: 'abc' }, NAMES, state, viewer)
/** Alice's army as she reads it. */
const aliceSide = (state: BattleState) => view(state).players[0]!
const aliceUnit = (state: BattleState) => state.players[0]?.units.find((unit) => unit.key === 'u0')
const wound = (delta: number, line?: number): [string, Command] => [
  ALICE,
  { kind: 'wound-unit', unitKey: 'u0', delta, ...(line === undefined ? {} : { line }) },
]
const damage = (delta: number, line?: number): [string, Command] => [
  ALICE,
  { kind: 'damage-unit', unitKey: 'u0', delta, ...(line === undefined ? {} : { line }) },
]
const lose = (destroyed = true): [string, Command] => [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed }]

describe('the view', () => {
  it('names the turn a battle ended in, so a pick lasting into the next turn still reads after a concession', () => {
    const conceded = fold(...started(), [BOB, { kind: 'end-battle', reason: 'conceded', concededBy: BOB }])
    expect(view(conceded, BOB).resumePlayerId).toBe(ALICE)
    expect(view(fold(...started()), BOB).resumePlayerId).toBeNull()
  })

  it('shows roster reminders only to their owner', () => {
    const command = builtRoster('Ultramarines', [])
    command.roster.reminders = [
      {
        key: 'faction:oath-of-moment:army',
        ability: 'Oath of Moment',
        description: 'At the start of your Command phase, select one enemy unit.',
        timings: [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }],
      },
    ]
    command.roster.remindersEnabled = true
    const state = fold([ALICE, command])

    expect(aliceSide(state).roster?.reminders).toHaveLength(1)
    expect(view(state, BOB).players[0]?.roster).not.toHaveProperty('reminders')
  })

  describe('unit nicknames and notes', () => {
    const annotated = () => {
      const command = builtRoster('Ultramarines', ['Intercessors', 'Intercessors'])
      command.roster.built.units = command.roster.built.units.map((unit, index) => ({
        ...unit,
        nickname: index ? 'Bravo' : 'Alpha',
        note: index ? 'Push the far objective.' : 'Hold home.',
      }))
      command.roster.built.picks = [
        { entryId: 'intercessors', nickname: 'Alpha', note: 'Hold home.' },
        { entryId: 'intercessors', nickname: 'Bravo', note: 'Push the far objective.' },
      ]
      return fold([ALICE, command], [BOB, roster('Death Guard')])
    }

    it('shows both nicknames to the opponent', () => {
      const army = view(annotated(), BOB).players[0]
      expect([army?.units.map((unit) => unit.nickname), army?.roster?.built?.picks?.map((pick) => pick.nickname)]).toEqual([
        ['Alpha', 'Bravo'],
        ['Alpha', 'Bravo'],
      ])
    })

    it('keeps the owner’s notes out of the opponent’s view', () => {
      expect(JSON.stringify(view(annotated(), BOB).players[0])).not.toMatch(/Hold home|far objective/)
    })

    it('shows the owner their notes on units and frozen picks', () => {
      const army = aliceSide(annotated())
      expect([army?.units.map((unit) => unit.note), army?.roster?.built?.picks?.map((pick) => pick.note)]).toEqual([
        ['Hold home.', 'Push the far objective.'],
        ['Hold home.', 'Push the far objective.'],
      ])
    })
  })

  it('only shows alerts for units still standing and restores them when a loss is undone', () => {
    const command = builtRoster('Ultramarines', ['Intercessors', 'Captain'])
    const timing = { moment: 'phase-start' as const, phase: 'command' as const, turn: 'your-turn' as const }
    command.roster.reminders = [
      { key: 'army', ability: 'Army', description: '', timings: [timing] },
      { key: 'intercessors', ability: 'Intercessors', description: '', unit: { index: 0, name: 'Intercessors' }, timings: [timing] },
      { key: 'captain', ability: 'Captain', description: '', unit: { index: 1, name: 'Captain' }, timings: [timing] },
    ]
    const history = log(...started(command), lose())
    const keys = (entries: typeof history) =>
      view(reduceBattle(PLAYERS, entries)).players[0]?.roster?.reminders?.map((reminder) => reminder.key)

    expect(keys(history)).toEqual(['army', 'captain'])
    expect(keys(log(...started(command), wound(-5)))).toEqual(['army', 'captain'])
    expect(keys(log(...started(command)))).toEqual(['army', 'intercessors', 'captain'])
    expect(keys(log(...started(command), lose(), lose(false)))).toEqual(['army', 'intercessors', 'captain'])
  })

  it('retains an opted-in destroyed-unit reminder only for its owner', () => {
    const command = builtRoster('World Eaters', ['Angron'])
    command.roster.reminders = [
      {
        key: 'reborn',
        ability: 'Reborn in Blood',
        description: '',
        unit: { index: 0, name: 'Angron' },
        whileDestroyed: true,
        timings: [{ moment: 'round-start', phase: null, turn: 'either' }],
      },
    ]
    const state = fold(...started(command), lose())
    expect(aliceSide(state).roster?.reminders?.map((reminder) => reminder.key)).toEqual(['reborn'])
    expect(view(state, BOB).players[0]?.roster).not.toHaveProperty('reminders')
  })

  it('does not expose a reminder for a missing unit even when enabled while destroyed', () => {
    const command = builtRoster('World Eaters', [])
    command.roster.reminders = [
      {
        key: 'missing',
        ability: 'Missing unit',
        description: '',
        unit: { index: 0, name: 'Angron' },
        whileDestroyed: true,
        timings: [{ moment: 'round-start', phase: null, turn: 'either' }],
      },
    ]
    const state = fold([ALICE, command])
    expect(aliceSide(state).roster?.reminders).toEqual([])
  })

  it('shows every tactical deck to the table', () => {
    const cards = [
      { key: 'a', name: 'Area Denial' },
      { key: 'b', name: 'Bring It Down' },
    ]
    const state = fold(...started(), [ALICE, setPrep({ playerId: BOB, secondaryDeck: cards, secondaryMode: 'tactical' })])
    const seats = [
      { id: ALICE, name: 'Alice' },
      { id: BOB, name: 'Practice Opponent', automated: true },
    ]

    expect(battleView({ token: 'abc' }, seats, state, ALICE).players[1]).toMatchObject({
      automated: true,
      secondaryDeckReady: true,
      remainingSecondaries: cards,
    })
    expect(view(state).players[1]).toMatchObject({
      secondaryDeckReady: true,
      remainingSecondaries: cards,
    })
  })

  it('names a seat its creator plays after the army it brings, never after the account behind it', () => {
    const state = fold([ALICE, { ...roster('Orks of the Creator'), playerId: BOB }])
    const seats = [
      { id: ALICE, name: 'Alice' },
      { id: BOB, name: 'Practice Opponent', automated: true },
    ]
    expect(battleView({ token: 'abc' }, seats, state, ALICE).players[1]!.name).toBe('Orks of the Creator')
  })

  it('names a seat its creator plays by its place until it has an army', () => {
    const seats = [
      { id: ALICE, name: 'Alice' },
      { id: BOB, name: 'Practice Opponent', automated: true },
    ]
    expect(battleView({ token: 'abc' }, seats, reduceBattle(PLAYERS, []), ALICE).players[1]!.name).toBe('Opponent')
  })

  it('offers the latest undo to both players', () => {
    const state = fold(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }])
    expect(view(state, BOB)).toMatchObject({ undoable: state.undoable?.seq, undoableDraw: false })
  })

  it.each<[string, Command]>([
    ['a randomly drawn mission to its deck', { kind: 'draw-secondary', secondary: { key: 'assassination', name: 'Assassination' } }],
    [
      'a grouped refill to its deck',
      {
        kind: 'draw-secondaries',
        secondaries: [
          { key: 'beacon', name: 'Establish Locus' },
          { key: 'assassination', name: 'Assassination' },
        ],
      },
    ],
  ])('marks an undo that returns %s', (_title, command) => {
    const state = fold(...started(), [ALICE, command])
    expect(view(state, BOB)).toMatchObject({ undoable: state.undoable?.seq, undoableDraw: true })
  })

  it('totals a player’s victory points', () => {
    const state = fold(
      ...started(),
      [ALICE, { kind: 'score', category: 'primary', delta: 5 }],
      [ALICE, { kind: 'score', category: 'secondary', delta: 3 }],
    )
    expect(aliceSide(state).total).toBe(8)
  })

  it('attributes scores to the round they were made', () => {
    const state = fold(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }], ...turns(6, ALICE), ...turns(6, BOB), [
      ALICE,
      { kind: 'score', category: 'primary', delta: 3 },
    ])
    expect(aliceSide(state).rounds.slice(0, 2)).toMatchObject([
      { primary: 5, total: 5 },
      { primary: 3, total: 3 },
    ])
  })
})

describe('units on the table', () => {
  const withUnits = (): [string, Command][] => [...started(builtRoster('Ultramarines', ['Intercessors', 'Captain']))]

  it('are counted in the view', () => {
    const state = fold(...withUnits(), lose())
    expect(aliceSide(state).standing).toBe(1)
  })

  it('count attached datasheets as one unit in the view', () => {
    const state = fold([ALICE, attachedRoster()])
    const player = aliceSide(state)

    expect(player).toMatchObject({ unitCount: 1, standing: 1, deployed: 1 })
  })

  it('require another participant to name the army they are changing', () => {
    const state = fold(...withUnits())
    expect(validate(state, BOB, { kind: 'set-unit', unitKey: 'u0', destroyed: true })).toBe('that is not one of your units')
  })

  it('can be changed by another participant on the owner’s behalf', () => {
    const command: Command = { kind: 'set-unit', unitKey: 'u0', destroyed: true, playerId: ALICE }
    const state = fold(...withUnits(), [BOB, command])

    expect(validate(fold(...withUnits()), BOB, command)).toBeNull()
    expect(state.players.find((player) => player.id === ALICE)?.units[0]?.destroyed).toBe(true)
  })

  it('are replaced wholesale when a list is', () => {
    // A different army is a different set of units, so nothing about the old one
    // may survive into it.
    const history = log(
      [ALICE, builtRoster('Ultramarines', ['Intercessors', 'Captain'])],
      [ALICE, builtRoster('Salamanders', ['Aggressors'])],
    )
    expect(reduceBattle(PLAYERS, history).players.find((player) => player.id === ALICE)?.units).toHaveLength(1)
  })

  it('are absent for a pasted list, which names nothing', () => {
    const state = fold([ALICE, roster('Ultramarines')])
    expect(state.players.find((player) => player.id === ALICE)?.units).toEqual([])
  })

  it('travel once in the view: on the player, never repeated under the roster', () => {
    const state = fold(...withUnits())
    const seen = aliceSide(state)
    expect({
      repeated: seen.roster?.built && 'units' in seen.roster.built,
      units: seen.units.map((unit) => unit.name),
    }).toEqual({ repeated: false, units: ['Intercessors', 'Captain'] })
  })
})

describe('models within a unit', () => {
  const inPlay = (): [string, Command][] => [...started(builtRoster('Ultramarines', ['Intercessors']))]

  it('come off one at a time', () => {
    const state = fold(...inPlay(), wound(-2))
    expect(aliceUnit(state)?.alive).toBe(3)
  })

  it('cannot go below none', () => {
    const state = fold(...inPlay())
    expect(validate(state, ...wound(-6))).toBe('there are not that many models left')
  })

  it('cannot exceed what the unit was fielded with', () => {
    const state = fold(...inPlay())
    expect(validate(state, ...wound(1))).toBe('that is more models than the unit has')
  })

  it('destroy the unit when the last one goes', () => {
    // Losing the last model and losing the unit are one event, not two states.
    const state = fold(...inPlay(), wound(-5))
    expect(aliceUnit(state)?.destroyed).toBe(true)
  })

  it('are emptied when the unit is marked lost outright', () => {
    const state = fold(...inPlay(), lose())
    expect(aliceUnit(state)?.alive).toBe(0)
  })

  it('come back whole when the unit is brought back', () => {
    const state = fold(...inPlay(), lose(), lose(false))
    expect(aliceUnit(state)?.alive).toBe(5)
  })

  it.each([
    ['models', wound(-1)],
    ['wounds', damage(-1)],
    ['a lost unit', lose()],
  ])('leave %s out of the account and the undo target on the action before', (_casualty, casualty) => {
    const history = log(...inPlay(), [ALICE, { kind: 'score', category: 'primary', delta: 1 }], casualty)
    expect(battleReport(NAMES, history).some((entry) => entry.commandKind === casualty[1].kind)).toBe(false)
    expect(reduceBattle(PLAYERS, history).undoable?.seq).toBe(history.at(-2)?.seq)
  })

  it('stand when the action before them is undone', () => {
    const scored = log(...inPlay(), [ALICE, { kind: 'score', category: 'primary', delta: 1 }]).at(-1)!.seq
    const state = fold(...inPlay(), [ALICE, { kind: 'score', category: 'primary', delta: 1 }], wound(-2), [
      ALICE,
      { kind: 'undo', target: scored },
    ])
    expect(aliceUnit(state)?.alive).toBe(3)
  })
})

describe('models by kind within a unit', () => {
  /** Boyz led by a Nob, whose models carry different wargear and wounds. */
  const mob = (): [string, Command][] => {
    const command = builtRoster('Orks', ['Boyz'], { models: 10 })
    command.roster.built.units[0]!.modelLines = [
      { name: 'Boy', models: 9, wounds: 1, wargear: [{ name: 'Slugga', count: 9 }] },
      { name: 'Nob', models: 1, wounds: 3, wargear: [{ name: 'Power klaw', count: 1 }] },
    ]
    return started(command)
  }

  it('come off the kind that fell and off the unit as a whole', () => {
    const unit = aliceUnit(fold(...mob(), wound(-1, 1)))
    expect([unit?.lines?.map((line) => line.alive), unit?.alive]).toEqual([[9, 0], 9])
  })

  it('must say which kind fell', () => {
    const state = fold(...mob())
    expect(validate(state, ...wound(-1))).toBe('say which of the unit’s models this is')
  })

  it('cannot take more of a kind than it holds', () => {
    const state = fold(...mob())
    expect(validate(state, ...wound(-2, 1))).toBe('there are not that many models left')
  })

  it('take wounds against the kind’s own characteristic', () => {
    const state = fold(...mob(), damage(-2, 1))
    expect(aliceUnit(state)?.lines?.[1]).toEqual({ alive: 1, damage: 2 })
  })

  it('come back whole when the unit is brought back', () => {
    const state = fold(...mob(), wound(-1, 1), lose(), lose(false))
    expect(aliceUnit(state)?.lines?.map((line) => line.alive)).toEqual([9, 1])
  })
})

describe('wounds within a unit', () => {
  /** A squad whose models each take three wounds, so a model dies part-way through a volley. */
  const squad = (): [string, Command][] => [...started(builtRoster('Ultramarines', ['Terminators'], { models: 5, wounds: 3 }))]

  /** One model with twelve wounds, which is the case models alone could say nothing about. */
  const walker = (): [string, Command][] => [...started(builtRoster('Ultramarines', ['Redemptor Dreadnought'], { models: 1, wounds: 12 }))]

  it('come off the one model taking them, which stands until its last wound goes', () => {
    expect(aliceUnit(fold(...walker(), damage(-11)))).toMatchObject({ alive: 1, damage: 11 })
  })

  it('destroy the unit as the last wound goes', () => {
    const state = fold(...walker(), damage(-12))
    expect(aliceUnit(state)?.destroyed).toBe(true)
  })

  it('take a model off the squad past one model’s worth and carry the remainder onto the next', () => {
    expect(aliceUnit(fold(...squad(), damage(-4)))).toMatchObject({ alive: 4, damage: 1 })
  })

  it('give the model back when the wounds are', () => {
    const state = fold(...squad(), damage(-4), damage(4))
    expect(aliceUnit(state)).toMatchObject({ alive: 5, damage: 0 })
  })

  it('cannot go below none', () => {
    const state = fold(...walker())
    expect(validate(state, ...damage(-13))).toBe('there are not that many wounds left')
  })

  it('cannot exceed what the unit was fielded with', () => {
    const state = fold(...walker())
    expect(validate(state, ...damage(1))).toBe('that is more wounds than the unit has')
  })

  it('are refused for a unit whose datasheet gives no single wounds characteristic', () => {
    const unspecified: [string, Command][] = [...started(builtRoster('Ultramarines', ['Wolf Guard Terminators']))]
    const state = fold(...unspecified)
    expect(validate(state, ...damage(-1))).toBe('the datasheet does not give this unit a single wounds characteristic')
  })

  it('are cleared when a whole model is taken off instead', () => {
    // The model carrying the damage is the one that just left the table.
    const state = fold(...squad(), damage(-1), wound(-1))
    expect(aliceUnit(state)).toMatchObject({ alive: 4, damage: 0 })
  })

  it('are cleared when the unit is brought back', () => {
    const state = fold(...squad(), damage(-1), lose(), lose(false))
    expect(aliceUnit(state)).toMatchObject({ alive: 5, damage: 0 })
  })
})

it('names the use of a Stratagem that moves units in its own turn and the next, and a new one after an undo', () => {
  const stratagem = { key: 'ingress', name: 'Rapid Ingress', cp: 0, limit: 'unlimited' as const, reserves: 'from-reserves' as const }
  const used: [string, Command][] = [
    [ALICE, builtRoster('Ultramarines', ['Intercessors'])],
    [BOB, roster('Death Guard')],
    [ALICE, { kind: 'set-prep', stratagems: [stratagem], secondaries: [], primary: null, secondaryMode: 'fixed' }],
    [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    [ALICE, { kind: 'use-stratagem', key: 'ingress' }],
  ]
  // Each turn is six phases, and the other side settles it before the next begins.
  const after = (count: number) =>
    Array.from({ length: count }, (_, turn): [string, Command][] => [
      ...turns(6, turn % 2 ? BOB : ALICE),
      [turn % 2 ? ALICE : BOB, { kind: 'settle-opponent-turn' }],
    ]).flat()
  const lastUse = (...more: [string, Command][]) => aliceSide(fold(...used, ...more)).stratagems[0]?.lastUse
  expect([0, 1, 2, 3].map((count) => lastUse(...after(count)))).toEqual([5, 5, undefined, undefined])
  const undone: [string, Command] = [ALICE, { kind: 'undo', target: 5 }]
  expect(lastUse(undone)).toBeUndefined()
  expect(lastUse(undone, [ALICE, { kind: 'use-stratagem', key: 'ingress' }])).toBe(7)
})

it('freezes a Stratagem round restriction while keeping the earlier pool playable', () => {
  const stratagem = { key: 'ingress', name: 'Rapid Ingress', cp: 0, limit: 'phase' as const }
  const playedCard = (card: typeof stratagem & { excludedRounds?: number[] }) =>
    aliceSide(
      fold(
        [ALICE, builtRoster('Ultramarines', ['Intercessors'])],
        [BOB, roster('Death Guard')],
        [ALICE, { kind: 'set-prep', stratagems: [card], secondaries: [], primary: null, secondaryMode: 'fixed' }],
        [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      ),
    ).stratagems[0]
  expect(playedCard(stratagem)?.refusalAtAnyCost).toBeNull()
  expect(playedCard({ ...stratagem, excludedRounds: [1] })).toMatchObject({
    excludedRounds: [1],
    refusalAtAnyCost: 'Rapid Ingress cannot be used in battle round 1',
  })
})

it('matches reserve Stratagems against the standing members of each attached unit', () => {
  const units = fieldedUnits([
    { key: 'host', entryId: 'host', name: 'Squad', points: 90, models: 5, keywords: ['LEGIONES DAEMONICA'] },
    { key: 'leader', entryId: 'leader', name: 'Leader', points: 90, models: 1, attachedTo: 'host', keywords: ['MOUNTED'] },
    { key: 'aircraft', entryId: 'aircraft', name: 'Flyer', points: 90, models: 1, keywords: ['AIRCRAFT'] },
  ]).map((unit) => ({ ...unit, formation: 'strategic-reserves' as const }))
  const choices = (reserveTargets: Parameters<typeof unitsMovedByStratagem>[1]['reserveTargets']) =>
    unitsMovedByStratagem(units, { reserves: 'from-reserves', reserveTargets }).map(({ key }) => key)

  expect(choices([{ allowed: [['LEGIONES DAEMONICA', 'MOUNTED']], excluded: [] }])).toEqual(['host'])
  expect(choices([{ allowed: [], excluded: ['AIRCRAFT'] }])).toEqual(['host'])
  expect(choices([])).toEqual([])
  expect(choices(undefined)).toEqual(['host', 'aircraft'])
  units[1]!.destroyed = true
  expect(choices([{ allowed: [['MOUNTED']], excluded: [] }])).toEqual([])
})
