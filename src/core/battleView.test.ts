import { describe, expect, it } from 'vitest'
import { type Command, reduceBattle, validate } from './battle'
import { battleReport } from './battleReport'
import { battleView } from './battleView'
import { ALICE, BOB, NAMES, PLAYERS, attachedRoster, builtRoster, log, roster, started, turns } from './battle.fixtures'

describe('the view', () => {
  it('names the turn a battle ended in, so a pick lasting into the next turn still reads after a concession', () => {
    const conceded = reduceBattle(PLAYERS, log(...started(), [BOB, { kind: 'end-battle', reason: 'conceded', concededBy: BOB }]))
    expect(battleView({ token: 'abc' }, NAMES, conceded, BOB).resumePlayerId).toBe(ALICE)
    expect(battleView({ token: 'abc' }, NAMES, reduceBattle(PLAYERS, log(...started())), BOB).resumePlayerId).toBeNull()
  })

  it('shows roster reminders only to their owner', () => {
    const command = builtRoster('Ultramarines', [])
    if (command.kind !== 'attach-roster') throw new Error('expected a roster command')
    command.roster.reminders = [
      {
        key: 'faction:oath-of-moment:army',
        ability: 'Oath of Moment',
        description: 'At the start of your Command phase, select one enemy unit.',
        timings: [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }],
      },
    ]
    command.roster.remindersEnabled = true
    const state = reduceBattle(PLAYERS, log([ALICE, command]))

    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]?.roster?.reminders).toHaveLength(1)
    expect(battleView({ token: 'abc' }, NAMES, state, BOB).players[0]?.roster).not.toHaveProperty('reminders')
  })

  describe('unit nicknames and notes', () => {
    const annotated = () => {
      const command = builtRoster('Ultramarines', ['Intercessors', 'Intercessors'])
      if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('expected a built roster command')
      command.roster.built.units = command.roster.built.units.map((unit, index) => ({
        ...unit,
        nickname: index ? 'Bravo' : 'Alpha',
        note: index ? 'Push the far objective.' : 'Hold home.',
      }))
      command.roster.built.picks = [
        { entryId: 'intercessors', nickname: 'Alpha', note: 'Hold home.' },
        { entryId: 'intercessors', nickname: 'Bravo', note: 'Push the far objective.' },
      ]
      return reduceBattle(PLAYERS, log([ALICE, command], [BOB, roster('Death Guard')]))
    }

    it('shows both nicknames to the opponent', () => {
      const army = battleView({ token: 'abc' }, NAMES, annotated(), BOB).players[0]
      expect([army?.units.map((unit) => unit.nickname), army?.roster?.built?.picks?.map((pick) => pick.nickname)]).toEqual([
        ['Alpha', 'Bravo'],
        ['Alpha', 'Bravo'],
      ])
    })

    it('keeps the owner’s notes out of the opponent’s view', () => {
      expect(JSON.stringify(battleView({ token: 'abc' }, NAMES, annotated(), BOB).players[0])).not.toMatch(/Hold home|far objective/)
    })

    it('shows the owner their notes on units and frozen picks', () => {
      const army = battleView({ token: 'abc' }, NAMES, annotated(), ALICE).players[0]
      expect([army?.units.map((unit) => unit.note), army?.roster?.built?.picks?.map((pick) => pick.note)]).toEqual([
        ['Hold home.', 'Push the far objective.'],
        ['Hold home.', 'Push the far objective.'],
      ])
    })
  })

  it('only shows alerts for units still standing and restores them when a loss is undone', () => {
    const command = builtRoster('Ultramarines', ['Intercessors', 'Captain'])
    if (command.kind !== 'attach-roster') throw new Error('expected a roster command')
    const timing = { moment: 'phase-start' as const, phase: 'command' as const, turn: 'your-turn' as const }
    command.roster.reminders = [
      { key: 'army', ability: 'Army', description: '', timings: [timing] },
      { key: 'intercessors', ability: 'Intercessors', description: '', unit: { index: 0, name: 'Intercessors' }, timings: [timing] },
      { key: 'captain', ability: 'Captain', description: '', unit: { index: 1, name: 'Captain' }, timings: [timing] },
    ]
    const history = log(
      [ALICE, command],
      [BOB, roster('Death Guard')],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }],
    )
    const keys = (entries: typeof history) =>
      battleView({ token: 'abc' }, NAMES, reduceBattle(PLAYERS, entries), ALICE).players[0]?.roster?.reminders?.map(
        (reminder) => reminder.key,
      )

    expect(keys(history)).toEqual(['army', 'captain'])
    expect(
      keys(
        log(
          [ALICE, command],
          [BOB, roster('Death Guard')],
          [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
          [ALICE, { kind: 'wound-unit', unitKey: 'u0', delta: -5 }],
        ),
      ),
    ).toEqual(['army', 'captain'])
    expect(keys(log([ALICE, command], [BOB, roster('Death Guard')], [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }]))).toEqual([
      'army',
      'intercessors',
      'captain',
    ])
    expect(
      keys(
        log(
          [ALICE, command],
          [BOB, roster('Death Guard')],
          [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
          [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }],
          [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: false }],
        ),
      ),
    ).toEqual(['army', 'intercessors', 'captain'])
  })

  it('retains an opted-in destroyed-unit reminder only for its owner', () => {
    const command = builtRoster('World Eaters', ['Angron'])
    if (command.kind !== 'attach-roster') throw new Error('expected a roster command')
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
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, command],
        [BOB, roster('Death Guard')],
        [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
        [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }],
      ),
    )
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]?.roster?.reminders?.map((reminder) => reminder.key)).toEqual([
      'reborn',
    ])
    expect(battleView({ token: 'abc' }, NAMES, state, BOB).players[0]?.roster).not.toHaveProperty('reminders')
  })

  it('does not expose a reminder for a missing unit even when enabled while destroyed', () => {
    const command = builtRoster('World Eaters', [])
    if (command.kind !== 'attach-roster') throw new Error('expected a roster command')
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
    const state = reduceBattle(PLAYERS, log([ALICE, command]))
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]?.roster?.reminders).toEqual([])
  })

  it('shows every tactical deck to the table', () => {
    const cards = [
      { key: 'a', name: 'Area Denial' },
      { key: 'b', name: 'Bring It Down' },
    ]
    const state = reduceBattle(
      PLAYERS,
      log(...started(), [
        ALICE,
        {
          kind: 'set-prep',
          playerId: BOB,
          stratagems: [],
          secondaries: [],
          secondaryDeck: cards,
          primary: null,
          secondaryMode: 'tactical',
        },
      ]),
    )
    const seats = [
      { id: ALICE, name: 'Alice' },
      { id: BOB, name: 'Practice Opponent', automated: true },
    ]

    const view = battleView({ token: 'abc' }, seats, state, ALICE)
    expect(view.players[1]).toMatchObject({ automated: true, secondaryDeckReady: true, remainingSecondaries: cards })
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players[1]).toMatchObject({
      secondaryDeckReady: true,
      remainingSecondaries: cards,
    })
  })

  it('names a seat its creator plays after the army it brings, never after the account behind it', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, { ...roster('Orks of the Creator'), playerId: BOB } as Command]))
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
    const state = reduceBattle(PLAYERS, log(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }]))
    expect(battleView({ token: 'abc' }, NAMES, state, BOB)).toMatchObject({ undoable: state.undoable?.seq, undoableDraw: false })
  })

  it('marks an undo that returns a randomly drawn mission to its deck', () => {
    const state = reduceBattle(
      PLAYERS,
      log(...started(), [ALICE, { kind: 'draw-secondary', secondary: { key: 'assassination', name: 'Assassination' } }]),
    )
    expect(battleView({ token: 'abc' }, NAMES, state, BOB)).toMatchObject({ undoable: state.undoable?.seq, undoableDraw: true })
  })

  it('marks a grouped refill as a destructive draw undo', () => {
    const state = reduceBattle(
      PLAYERS,
      log(...started(), [
        ALICE,
        {
          kind: 'draw-secondaries',
          secondaries: [
            { key: 'beacon', name: 'Establish Locus' },
            { key: 'assassination', name: 'Assassination' },
          ],
        },
      ]),
    )
    expect(battleView({ token: 'abc' }, NAMES, state, BOB)).toMatchObject({ undoable: state.undoable?.seq, undoableDraw: true })
  })

  it('totals a player’s victory points', () => {
    const state = reduceBattle(
      PLAYERS,
      log(
        ...started(),
        [ALICE, { kind: 'score', category: 'primary', delta: 5 }],
        [ALICE, { kind: 'score', category: 'secondary', delta: 3 }],
      ),
    )
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players.find((player) => player.isViewer)?.total).toBe(8)
  })

  it('attributes scores to the round they were made', () => {
    const state = reduceBattle(
      PLAYERS,
      log(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }], ...turns(6, ALICE), ...turns(6, BOB), [
        ALICE,
        { kind: 'score', category: 'primary', delta: 3 },
      ]),
    )
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]?.rounds.slice(0, 2)).toMatchObject([
      { primary: 5, total: 5 },
      { primary: 3, total: 3 },
    ])
  })
})

describe('units on the table', () => {
  const withUnits = (): [string, Command][] => [
    [ALICE, builtRoster('Ultramarines', ['Intercessors', 'Captain'])],
    [BOB, roster('Death Guard')],
    [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
  ]

  it('are counted in the view', () => {
    const state = reduceBattle(PLAYERS, log(...withUnits(), [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }]))
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).players.find((player) => player.isViewer)?.standing).toBe(1)
  })

  it('count attached datasheets as one unit in the view', () => {
    const state = reduceBattle(PLAYERS, log([ALICE, attachedRoster()]))
    const player = battleView({ token: 'abc' }, NAMES, state, ALICE).players.find((candidate) => candidate.isViewer)

    expect(player).toMatchObject({ unitCount: 1, standing: 1, deployed: 1 })
  })

  it('require another participant to name the army they are changing', () => {
    const state = reduceBattle(PLAYERS, log(...withUnits()))
    expect(validate(state, BOB, { kind: 'set-unit', unitKey: 'u0', destroyed: true })).toBe('that is not one of your units')
  })

  it('can be changed by another participant on the owner’s behalf', () => {
    const command: Command = { kind: 'set-unit', unitKey: 'u0', destroyed: true, playerId: ALICE }
    const state = reduceBattle(PLAYERS, log(...withUnits(), [BOB, command]))

    expect(validate(reduceBattle(PLAYERS, log(...withUnits())), BOB, command)).toBeNull()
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
    const state = reduceBattle(PLAYERS, log([ALICE, roster('Ultramarines')]))
    expect(state.players.find((player) => player.id === ALICE)?.units).toEqual([])
  })

  it('travel once in the view: on the player, never repeated under the roster', () => {
    const state = reduceBattle(PLAYERS, log(...withUnits()))
    const seen = battleView({ token: 'abc' }, NAMES, state, ALICE).players.find((player) => player.isViewer)
    expect({
      repeated: seen?.roster?.built && 'units' in seen.roster.built,
      units: seen?.units.map((unit) => unit.name),
    }).toEqual({ repeated: false, units: ['Intercessors', 'Captain'] })
  })
})

describe('models within a unit', () => {
  const inPlay = (): [string, Command][] => [
    [ALICE, builtRoster('Ultramarines', ['Intercessors'])],
    [BOB, roster('Death Guard')],
    [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
  ]

  const intercessors = (state: ReturnType<typeof reduceBattle>) =>
    state.players.find((player) => player.id === ALICE)?.units.find((unit) => unit.key === 'u0')

  it('come off one at a time', () => {
    const state = reduceBattle(PLAYERS, log(...inPlay(), [ALICE, { kind: 'wound-unit', unitKey: 'u0', delta: -2 }]))
    expect(intercessors(state)?.alive).toBe(3)
  })

  it('cannot go below none', () => {
    const state = reduceBattle(PLAYERS, log(...inPlay()))
    expect(validate(state, ALICE, { kind: 'wound-unit', unitKey: 'u0', delta: -6 })).toBe('there are not that many models left')
  })

  it('cannot exceed what the unit was fielded with', () => {
    const state = reduceBattle(PLAYERS, log(...inPlay()))
    expect(validate(state, ALICE, { kind: 'wound-unit', unitKey: 'u0', delta: 1 })).toBe('that is more models than the unit has')
  })

  it('destroy the unit when the last one goes', () => {
    // Losing the last model and losing the unit are one event, not two states.
    const state = reduceBattle(PLAYERS, log(...inPlay(), [ALICE, { kind: 'wound-unit', unitKey: 'u0', delta: -5 }]))
    expect(intercessors(state)?.destroyed).toBe(true)
  })

  it('are emptied when the unit is marked lost outright', () => {
    const state = reduceBattle(PLAYERS, log(...inPlay(), [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }]))
    expect(intercessors(state)?.alive).toBe(0)
  })

  it('come back whole when the unit is brought back', () => {
    const history = log(
      ...inPlay(),
      [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }],
      [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: false }],
    )
    expect(intercessors(reduceBattle(PLAYERS, history))?.alive).toBe(5)
  })

  it.each<[string, Command]>([
    ['models', { kind: 'wound-unit', unitKey: 'u0', delta: -1 }],
    ['wounds', { kind: 'damage-unit', unitKey: 'u0', delta: -1 }],
    ['a lost unit', { kind: 'set-unit', unitKey: 'u0', destroyed: true }],
  ])('leave %s out of the account', (_casualty, command) => {
    const history = log(...inPlay(), [ALICE, command])
    expect(battleReport(NAMES, history).some((entry) => entry.commandKind === command.kind)).toBe(false)
  })

  it.each<[string, Command]>([
    ['models', { kind: 'wound-unit', unitKey: 'u0', delta: -1 }],
    ['wounds', { kind: 'damage-unit', unitKey: 'u0', delta: -1 }],
    ['a lost unit', { kind: 'set-unit', unitKey: 'u0', destroyed: true }],
  ])('leave the undo target on the action before %s', (_casualty, command) => {
    const history = log(...inPlay(), [ALICE, { kind: 'score', category: 'primary', delta: 1 }], [ALICE, command])
    expect(reduceBattle(PLAYERS, history).undoable?.seq).toBe(history.at(-2)?.seq)
  })

  it('stand when the action before them is undone', () => {
    const scored = log(...inPlay(), [ALICE, { kind: 'score', category: 'primary', delta: 1 }]).at(-1)!.seq
    const history = log(
      ...inPlay(),
      [ALICE, { kind: 'score', category: 'primary', delta: 1 }],
      [ALICE, { kind: 'wound-unit', unitKey: 'u0', delta: -2 }],
      [ALICE, { kind: 'undo', target: scored }],
    )
    expect(intercessors(reduceBattle(PLAYERS, history))?.alive).toBe(3)
  })
})

describe('models by kind within a unit', () => {
  /** Boyz led by a Nob, whose models carry different wargear and wounds. */
  const mob = (): [string, Command][] => {
    const boyz = builtRoster('Orks', ['Boyz'], { models: 10 })
    if (boyz.kind !== 'attach-roster' || !boyz.roster.built) throw new Error('expected built roster')
    boyz.roster.built.units[0]!.modelLines = [
      { name: 'Boy', models: 9, wounds: 1, wargear: [{ name: 'Slugga', count: 9 }] },
      { name: 'Nob', models: 1, wounds: 3, wargear: [{ name: 'Power klaw', count: 1 }] },
    ]
    return [
      [ALICE, boyz],
      [BOB, roster('Death Guard')],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    ]
  }

  const boyz = (state: ReturnType<typeof reduceBattle>) => state.players.find((player) => player.id === ALICE)?.units[0]

  it('come off the kind that fell', () => {
    const state = reduceBattle(PLAYERS, log(...mob(), [ALICE, { kind: 'wound-unit', unitKey: 'u0', delta: -1, line: 1 }]))
    expect(boyz(state)?.lines?.map((line) => line.alive)).toEqual([9, 0])
  })

  it('still count the unit as a whole', () => {
    const state = reduceBattle(PLAYERS, log(...mob(), [ALICE, { kind: 'wound-unit', unitKey: 'u0', delta: -1, line: 1 }]))
    expect(boyz(state)?.alive).toBe(9)
  })

  it('must say which kind fell', () => {
    const state = reduceBattle(PLAYERS, log(...mob()))
    expect(validate(state, ALICE, { kind: 'wound-unit', unitKey: 'u0', delta: -1 })).toBe('say which of the unit’s models this is')
  })

  it('cannot take more of a kind than it holds', () => {
    const state = reduceBattle(PLAYERS, log(...mob()))
    expect(validate(state, ALICE, { kind: 'wound-unit', unitKey: 'u0', delta: -2, line: 1 })).toBe('there are not that many models left')
  })

  it('take wounds against the kind’s own characteristic', () => {
    const state = reduceBattle(PLAYERS, log(...mob(), [ALICE, { kind: 'damage-unit', unitKey: 'u0', delta: -2, line: 1 }]))
    expect(boyz(state)?.lines?.[1]).toEqual({ alive: 1, damage: 2 })
  })

  it('come back whole when the unit is brought back', () => {
    const history = log(
      ...mob(),
      [ALICE, { kind: 'wound-unit', unitKey: 'u0', delta: -1, line: 1 }],
      [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }],
      [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: false }],
    )
    expect(boyz(reduceBattle(PLAYERS, history))?.lines?.map((line) => line.alive)).toEqual([9, 1])
  })
})

describe('wounds within a unit', () => {
  /** A squad whose models each take three wounds, so a model dies part-way through a volley. */
  const squad = (): [string, Command][] => [
    [ALICE, builtRoster('Ultramarines', ['Terminators'], { models: 5, wounds: 3 })],
    [BOB, roster('Death Guard')],
    [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
  ]

  /** One model with twelve wounds, which is the case models alone could say nothing about. */
  const walker = (): [string, Command][] => [
    [ALICE, builtRoster('Ultramarines', ['Redemptor Dreadnought'], { models: 1, wounds: 12 })],
    [BOB, roster('Death Guard')],
    [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
  ]

  const unit = (state: ReturnType<typeof reduceBattle>) =>
    state.players.find((player) => player.id === ALICE)?.units.find((entry) => entry.key === 'u0')

  it('come off the one model taking them', () => {
    const state = reduceBattle(PLAYERS, log(...walker(), [ALICE, { kind: 'damage-unit', unitKey: 'u0', delta: -5 }]))
    expect(unit(state)?.damage).toBe(5)
  })

  it('leave a single model standing until its last wound goes', () => {
    const state = reduceBattle(PLAYERS, log(...walker(), [ALICE, { kind: 'damage-unit', unitKey: 'u0', delta: -11 }]))
    expect(unit(state)?.alive).toBe(1)
  })

  it('destroy the unit as the last wound goes', () => {
    const state = reduceBattle(PLAYERS, log(...walker(), [ALICE, { kind: 'damage-unit', unitKey: 'u0', delta: -12 }]))
    expect(unit(state)?.destroyed).toBe(true)
  })

  it('take a model off the squad once they run past one model’s worth', () => {
    const state = reduceBattle(PLAYERS, log(...squad(), [ALICE, { kind: 'damage-unit', unitKey: 'u0', delta: -4 }]))
    expect(unit(state)?.alive).toBe(4)
  })

  it('carry the remainder onto the next model rather than rounding it away', () => {
    const state = reduceBattle(PLAYERS, log(...squad(), [ALICE, { kind: 'damage-unit', unitKey: 'u0', delta: -4 }]))
    expect(unit(state)?.damage).toBe(1)
  })

  it('give the model back when the wounds are', () => {
    const history = log(
      ...squad(),
      [ALICE, { kind: 'damage-unit', unitKey: 'u0', delta: -4 }],
      [ALICE, { kind: 'damage-unit', unitKey: 'u0', delta: 4 }],
    )
    expect(unit(reduceBattle(PLAYERS, history))).toMatchObject({ alive: 5, damage: 0 })
  })

  it('cannot go below none', () => {
    const state = reduceBattle(PLAYERS, log(...walker()))
    expect(validate(state, ALICE, { kind: 'damage-unit', unitKey: 'u0', delta: -13 })).toBe('there are not that many wounds left')
  })

  it('cannot exceed what the unit was fielded with', () => {
    const state = reduceBattle(PLAYERS, log(...walker()))
    expect(validate(state, ALICE, { kind: 'damage-unit', unitKey: 'u0', delta: 1 })).toBe('that is more wounds than the unit has')
  })

  it('are refused for a unit whose datasheet gives no single wounds characteristic', () => {
    const unspecified: [string, Command][] = [
      [ALICE, builtRoster('Ultramarines', ['Wolf Guard Terminators'])],
      [BOB, roster('Death Guard')],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    ]
    const state = reduceBattle(PLAYERS, log(...unspecified))
    expect(validate(state, ALICE, { kind: 'damage-unit', unitKey: 'u0', delta: -1 })).toBe(
      'the datasheet does not give this unit a single wounds characteristic',
    )
  })

  it('are cleared when a whole model is taken off instead', () => {
    // The model carrying the damage is the one that just left the table.
    const history = log(
      ...squad(),
      [ALICE, { kind: 'damage-unit', unitKey: 'u0', delta: -1 }],
      [ALICE, { kind: 'wound-unit', unitKey: 'u0', delta: -1 }],
    )
    expect(unit(reduceBattle(PLAYERS, history))).toMatchObject({ alive: 4, damage: 0 })
  })

  it('are cleared when the unit is brought back', () => {
    const history = log(
      ...squad(),
      [ALICE, { kind: 'damage-unit', unitKey: 'u0', delta: -1 }],
      [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }],
      [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: false }],
    )
    expect(unit(reduceBattle(PLAYERS, history))).toMatchObject({ alive: 5, damage: 0 })
  })
})
