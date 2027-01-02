import { describe, expect, it } from 'vitest'
import { type Command, commandRefusal, type LoggedCommand, reduceBattle, validate } from './battle'
import { BATTLE_ROUNDS } from './battlePhases'
import { commandSchema } from './commands'
import { battleView } from './battleView'
import { battleReport } from './battleReport'
import {
  advance,
  ALICE,
  append,
  BOB,
  CAROL,
  configureBattle,
  fold,
  log,
  NAMES,
  PLAYERS,
  roster,
  setPrep,
  started,
  turns,
} from './battle.fixtures'

const BEGIN: Command = { kind: 'begin-battle', firstPlayerId: ALICE }
const ROUND = [...turns(6, ALICE), ...turns(6, BOB)]
const EVERY_ROUND = Array.from({ length: BATTLE_ROUNDS }, () => ROUND).flat()
/** Alice alone against Bob and Carol, but for the sides a test seats. */
const teamGame = (after: [string, Command][], sides = [0, 1, 1]) =>
  reduceBattle(
    [ALICE, BOB, CAROL],
    log(
      [ALICE, configureBattle({ teamBattle: true })],
      [ALICE, roster('Knights')],
      [BOB, roster('Marines')],
      [CAROL, roster('Guard')],
      ...after,
    ),
    sides,
  )

describe('the turn sequence', () => {
  it('grants both sides a command point as the battle opens', () => {
    const state = fold(...started())
    expect(state.players.map((player) => player.cp)).toEqual([1, 1])
  })

  it('grants both sides a command point at the start of every turn', () => {
    const firstTurns = fold(...started(), ...turns(6, ALICE))
    expect(firstTurns.players.map((player) => player.cp)).toEqual([2, 2])

    const nextRound = fold(...started(), ...ROUND)
    expect(nextRound.players.map((player) => player.cp)).toEqual([3, 3])
  })

  it('steps through the phases in order', () => {
    const state = fold(...started(), ...turns(2, ALICE))
    expect(state.phase).toBe('shooting')
  })

  it('passes the turn to the opponent’s command phase in the same round after the end phase', () => {
    expect(fold(...started(), ...turns(6, ALICE))).toMatchObject({ activePlayerId: BOB, phase: 'command', round: 1 })
  })

  it('returns the first turn of the next round to whoever went first once the second player finishes', () => {
    expect(fold(...started(), ...ROUND)).toMatchObject({ activePlayerId: ALICE, round: 2 })
  })

  it('settles the first player’s final opponent turn before finishing the battle', () => {
    const waiting = fold(...started(), ...EVERY_ROUND)
    const state = fold(
      ...started(),
      ...EVERY_ROUND,
      [ALICE, { kind: 'score-settlement', round: BATTLE_ROUNDS, scores: [{ category: 'primary', delta: 5 }] }],
      [BOB, { kind: 'settle-opponent-turn' }],
    )

    expect(waiting).toMatchObject({
      status: 'playing',
      round: BATTLE_ROUNDS,
      completionPending: true,
      pendingSettlement: { playerId: ALICE, round: BATTLE_ROUNDS },
    })
    expect(state).toMatchObject({ status: 'finished', completionPending: false, result: { reason: 'completed' } })
    expect(state.players[0]?.primaryByRound[BATTLE_ROUNDS - 1]).toBe(5)
  })

  it.each([500, 600])('finishes %i-point King of the Colosseum after five rounds', (limit) => {
    const configured: [string, Command] = [ALICE, configureBattle({ limit })]
    const state = fold(configured, ...started(), ...EVERY_ROUND, [ALICE, { kind: 'settle-opponent-turn' }])
    const view = battleView({ token: 'abc' }, NAMES, state, ALICE)

    expect(state).toMatchObject({ status: 'finished', round: 5, result: { reason: 'completed' } })
    expect(view.rounds).toBe(5)
    expect(view.players[0]?.rounds).toHaveLength(5)
  })

  // A one-seat battle can no longer be started, but the logs of the ones that were
  // still have to fold. These two read that history rather than describe a format.
  it.each([
    ['records each round of a one-seat log as its own turn', 1, { round: 2, activePlayerId: ALICE }],
    [
      'completes all five rounds of a one-seat log',
      BATTLE_ROUNDS,
      { status: 'finished', result: { reason: 'completed', concededBy: null } },
    ],
  ])('%s', (_title, rounds, expected) => {
    const history = log([ALICE, configureBattle()], [ALICE, roster('Practice army')], [ALICE, BEGIN], ...turns(rounds * 6, ALICE))
    expect(reduceBattle([ALICE], history)).toMatchObject(expected)
  })

  it('requires an opponent to name the active player when ending their phase', () => {
    const state = fold(...started())
    expect(validate(state, BOB, advance())).toBe('it is not your turn')
  })

  it('lets an opponent end the active player’s phase for them', () => {
    const history = log(...started(), [BOB, { kind: 'advance', playerId: ALICE }])

    expect(validate(fold(...started()), BOB, { kind: 'advance', playerId: ALICE })).toBeNull()
    expect(reduceBattle(PLAYERS, history).phase).toBe('movement')
  })

  it('shares and reports an advance request without changing the undo target', () => {
    const history = log(
      ...started(),
      [ALICE, { kind: 'score', category: 'primary', delta: 1 }],
      [BOB, { kind: 'request-advance', playerId: ALICE }],
    )
    const state = reduceBattle(PLAYERS, history)

    expect(validate(fold(...started()), BOB, { kind: 'request-advance', playerId: ALICE })).toBeNull()
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).advanceRequested).toBe(true)
    expect(battleView({ token: 'abc' }, NAMES, state, BOB).advanceRequested).toBe(true)
    expect(state.undoable?.seq).toBe(history.at(-2)?.seq)
    expect(battleReport(NAMES, history).some((entry) => entry.commandKind === 'request-advance')).toBe(true)

    const cancelled = fold(
      ...started(),
      [BOB, { kind: 'request-advance', playerId: ALICE }],
      [ALICE, { kind: 'cancel-advance', playerId: ALICE }],
    )
    expect(cancelled.advanceRequested).toBe(false)
  })

  it('shares that scoring was reviewed even when it paid no points', () => {
    const history = log(...started(), [ALICE, { kind: 'request-advance' }], [BOB, { kind: 'acknowledge-scoring', playerId: ALICE }])
    const state = reduceBattle(PLAYERS, history)

    expect(
      validate(fold(...started(), [ALICE, { kind: 'request-advance' }]), BOB, {
        kind: 'acknowledge-scoring',
        playerId: ALICE,
      }),
    ).toBeNull()
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE).scoringAcknowledged).toBe(true)
    expect(battleView({ token: 'abc' }, NAMES, state, BOB).scoringAcknowledged).toBe(true)
    expect(battleReport(NAMES, history).some((entry) => entry.commandKind === 'acknowledge-scoring')).toBe(true)
  })

  it('refuses to pass a scoring moment recorded with the battle until it is reviewed', () => {
    const award = {
      vp: 5,
      per: null,
      mode: null,
      max: null,
      group: null,
      criteria: 'Control an objective marker.',
      trigger: { timing: 'end-of-phase', phase: 'command', playerTurn: 'your-turn', roundMin: null, roundMax: null },
    }
    const prepared: [string, Command][] = [
      ...started().slice(0, 2),
      [ALICE, setPrep({ primary: { key: 'primary', name: 'Take and Hold', awards: [award] } })],
      [ALICE, BEGIN],
    ]
    const before = fold(...prepared)
    const requested = fold(...prepared, [ALICE, { kind: 'request-advance' }])
    const reviewed = fold(...prepared, [ALICE, { kind: 'request-advance' }], [ALICE, { kind: 'acknowledge-scoring' }])

    expect(validate(before, ALICE, { kind: 'advance' })).toBe('review mission scoring before ending the phase')
    expect(validate(requested, ALICE, { kind: 'advance' })).toBe('finish mission scoring before ending the phase')
    expect(validate(reviewed, ALICE, { kind: 'advance' })).toBeNull()
    expect(battleView({ token: 'abc' }, NAMES, before, ALICE).players[0]?.primaryCard?.awards).toEqual([award])
  })

  it('moves a shared advance request past scoring when points are recorded', () => {
    const state = fold(
      ...started(),
      [ALICE, { kind: 'request-advance' }],
      [BOB, { kind: 'score-settlement', playerId: ALICE, scores: [{ category: 'primary', delta: 3 }] }],
    )

    expect(state.scoringAcknowledged).toBe(true)
  })

  it('refuses to pass the first turn with an unreviewed standard tactical payout', () => {
    const secondary = {
      key: 'cleanse',
      name: 'Cleanse',
      awards: [
        {
          vp: 2,
          per: null,
          mode: 'standard',
          max: null,
          group: null,
          criteria: 'One objective was cleansed by your army this turn.',
          trigger: { timing: 'end-of-turn', phase: null, playerTurn: 'your-turn', roundMin: null, roundMax: null },
        },
      ],
    }
    const state = fold(
      ...started().slice(0, 2),
      [ALICE, setPrep({ secondaries: [secondary], secondaryDeck: [secondary], secondaryMode: 'tactical' })],
      [ALICE, BEGIN],
      [ALICE, { kind: 'acknowledge-draw' }],
      ...turns(5, ALICE),
    )

    expect(validate(state, ALICE, { kind: 'advance' })).toBe('review mission scoring before ending the phase')
  })

  it('shares a completed tactical draw without replacing its undo target', () => {
    const actions: [string, Command][] = [
      ...started(),
      [ALICE, setPrep({ secondaryDeck: [{ key: 'a', name: 'Area Denial' }], secondaryMode: 'tactical' })],
      [ALICE, { kind: 'draw-secondaries', secondaries: [{ key: 'a', name: 'Area Denial' }] }],
    ]
    const before = fold(...actions)
    const acknowledgedHistory = log(...actions, [BOB, { kind: 'acknowledge-draw', playerId: ALICE }])
    const acknowledged = reduceBattle(PLAYERS, acknowledgedHistory)

    expect(validate(before, BOB, { kind: 'acknowledge-draw', playerId: ALICE })).toBeNull()
    expect(validate(before, ALICE, { kind: 'request-advance' })).toBe('review the new secondary missions before ending the command phase')
    expect(validate(before, ALICE, { kind: 'advance' })).toBe('review the new secondary missions before ending the command phase')
    expect(battleView({ token: 'abc' }, NAMES, acknowledged, ALICE).drawAcknowledged).toBe(true)
    expect(battleView({ token: 'abc' }, NAMES, acknowledged, BOB).drawAcknowledged).toBe(true)
    expect(acknowledged.undoable?.kind).toBe('draw-secondaries')
    expect(battleReport(NAMES, acknowledgedHistory).some((entry) => entry.commandKind === 'acknowledge-draw')).toBe(true)

    const repaired = fold(
      ...actions,
      [BOB, { kind: 'acknowledge-draw', playerId: ALICE }],
      [ALICE, setPrep({ secondaryDeck: [{ key: 'a', name: 'Area Denial' }], secondaryMode: 'tactical' })],
    )
    expect(repaired.drawAcknowledged).toBe(false)

    const drawSeq = acknowledged.undoable?.seq
    if (!drawSeq) throw new Error('The draw must be undoable')
    const undoneActions: [string, Command][] = [
      ...actions,
      [BOB, { kind: 'acknowledge-draw', playerId: ALICE }],
      [ALICE, { kind: 'undo', target: drawSeq }],
    ]
    expect(fold(...undoneActions).drawAcknowledged).toBe(true)

    const redrawn = fold(...undoneActions, [
      BOB,
      { kind: 'draw-secondaries', playerId: ALICE, secondaries: [{ key: 'a', name: 'Area Denial' }] },
    ])
    expect(redrawn.drawAcknowledged).toBe(false)
  })

  it('lets anyone at the table draw for a side but refuses to skip the draw', () => {
    const history = log(
      [ALICE, roster('Ultramarines')],
      [BOB, roster('Death Guard')],
      [ALICE, setPrep({ secondaryDeck: [{ key: 'a', name: 'Area Denial' }], secondaryMode: 'tactical' })],
      [ALICE, BEGIN],
    )

    const state = reduceBattle(PLAYERS, history)

    expect(validate(state, BOB, { kind: 'request-advance', playerId: ALICE })).toBe('draw every card owed before ending the command phase')
    expect(validate(state, BOB, { kind: 'advance', playerId: ALICE })).toBe('draw every card owed before ending the command phase')
  })

  it('holds the command phase until the previous turn is settled', () => {
    const history = log(...started(), ...turns(6, ALICE))
    const pending = reduceBattle(PLAYERS, history)

    expect(validate(pending, ALICE, { kind: 'advance', playerId: BOB })).toBe('settle the previous turn before ending the command phase')
    expect(validate(pending, BOB, { kind: 'settle-opponent-turn' })).toBeNull()

    const settled = fold(...started(), ...turns(6, ALICE), [BOB, { kind: 'settle-opponent-turn' }])
    expect(validate(settled, ALICE, { kind: 'advance', playerId: BOB })).not.toBe(
      'settle the previous turn before ending the command phase',
    )
  })

  it('shows pending opponent-turn scoring and its owner to every seated player', () => {
    const state = fold(...started(), ...turns(6, ALICE))

    expect(battleView({ token: 'abc' }, NAMES, state, BOB)).toMatchObject({ settlementRound: 1, settlementPlayerId: BOB })
    expect(battleView({ token: 'abc' }, NAMES, state, ALICE)).toMatchObject({ settlementRound: 1, settlementPlayerId: BOB })
  })

  it('treats an existing owner advance as settling the previous turn', () => {
    const state = fold(...started(), ...turns(6, ALICE), [BOB, advance()])

    expect(state.phase).toBe('movement')
    expect(battleView({ token: 'abc' }, NAMES, state, BOB).settlementRound).toBeNull()
  })

  it('lets an ally settle the side captain’s previous turn once', () => {
    const state = teamGame([[ALICE, BEGIN], ...turns(6, ALICE)])

    expect(validate(state, CAROL, { kind: 'settle-opponent-turn' })).toBeNull()
  })

  it('reports settlement bookkeeping without changing the undo target', () => {
    const history = log(...started(), ...turns(6, ALICE), [BOB, { kind: 'settle-opponent-turn' }])
    const state = reduceBattle(PLAYERS, history)

    expect(battleView({ token: 'abc' }, NAMES, state, BOB).undoable).toBe(history.at(-2)?.seq)
    expect(battleReport(NAMES, history).some((entry) => entry.commandKind === 'settle-opponent-turn')).toBe(true)
  })

  it('lets an ally draw for the side they share but refuses to skip the draw', () => {
    const state = teamGame([
      [BOB, setPrep({ secondaryDeck: [{ key: 'a', name: 'Area Denial' }], secondaryMode: 'tactical' })],
      [ALICE, { kind: 'begin-battle', firstPlayerId: BOB }],
    ])
    const named = [...NAMES, { id: CAROL, name: 'Carol' }]

    expect(validate(state, CAROL, { kind: 'advance', playerId: BOB })).toBe('draw every card owed before ending the command phase')
    // The pair share one hand, so the ally can see the deck it is drawn from.
    expect(battleView({ token: 'abc' }, named, state, CAROL).players.find((player) => player.id === CAROL)?.remainingSecondaries).toEqual([
      { key: 'a', name: 'Area Denial' },
    ])
  })

  it('preserves target-less team advances already stored in the log', () => {
    const state = teamGame([[ALICE, BEGIN], ...turns(6, BOB)], [0, 0, 1])

    expect({ round: state.round, active: state.activePlayerId }).toEqual({ round: 2, active: ALICE })
  })

  it('refuses to advance for a player outside the battle', () => {
    const state = fold(...started())
    expect(validate(state, BOB, { kind: 'advance', playerId: 'mallory' })).toBe('that player is not in this battle')
  })
})

describe('the round a settlement belongs to', () => {
  /** Both turns of round one taken, so round two is waiting on what round one owed Alice. */
  const boundary = () => log(...started(), ...ROUND)

  it('waits on the round that the ended turn was in', () => {
    const state = reduceBattle(PLAYERS, boundary())
    expect({ round: state.round, pending: state.pendingSettlement }).toEqual({
      round: 2,
      pending: { playerId: ALICE, round: 1 },
    })
  })

  it('refuses a scoring request while previous-turn settlement is outstanding', () => {
    const state = reduceBattle(PLAYERS, boundary())

    expect(validate(state, ALICE, { kind: 'request-advance', playerId: ALICE })).toBe(
      'settle the previous turn before ending the command phase',
    )
  })

  it('banks what the previous turn owed against that round, not the one now being played', () => {
    const history = boundary()
    const state = reduceBattle(
      PLAYERS,
      append(history, ALICE, { kind: 'score-settlement', round: 1, scores: [{ category: 'primary', delta: 7 }] }),
    )
    const alice = state.players.find((player) => player.id === ALICE)

    expect(alice?.primary).toBe(7)
    expect(alice?.primaryByRound.slice(0, 2)).toEqual([7, 0])
  })

  it('keeps a named secondary in the round its turn was in', () => {
    const history = log(
      [ALICE, roster('Ultramarines')],
      [BOB, roster('Death Guard')],
      [ALICE, setPrep({ secondaries: [{ key: 'beacon', name: 'Establish Locus' }] })],
      [ALICE, BEGIN],
      ...turns(6, ALICE),
      ...turns(6, BOB),
    )
    const state = reduceBattle(
      PLAYERS,
      append(history, ALICE, { kind: 'score-settlement', round: 1, scores: [{ category: 'secondary', key: 'beacon', delta: 4 }] }),
    )
    const alice = state.players.find((player) => player.id === ALICE)

    expect(alice?.secondaryByRound.slice(0, 2)).toEqual([4, 0])
    expect(alice?.scoredByRound.beacon?.slice(0, 2)).toEqual([4, 0])
  })

  it('leaves a log written before the round was named folding into the round being played', () => {
    const history = boundary()
    const state = reduceBattle(PLAYERS, append(history, ALICE, { kind: 'score-settlement', scores: [{ category: 'primary', delta: 7 }] }))

    expect(state.players.find((player) => player.id === ALICE)?.primaryByRound.slice(0, 2)).toEqual([0, 7])
  })

  it.each([
    ['a round that is not the turn waiting to be settled', ALICE, 3],
    ['a round named by the side the settlement is not waiting on', BOB, 1],
  ])('refuses %s', (_title, by, round) => {
    const command: Command = { kind: 'score-settlement', round, scores: [{ category: 'primary', delta: 7 }] }
    expect(validate(reduceBattle(PLAYERS, boundary()), by, command)).toBe('that is not the turn waiting to be settled')
  })

  it('takes the round being played without a settlement waiting', () => {
    const state = fold(...started())
    expect(validate(state, ALICE, { kind: 'score-settlement', round: 1, scores: [{ category: 'primary', delta: 7 }] })).toBeNull()
  })
})

describe('command points', () => {
  it('refuses score corrections before play begins', () => {
    const state = fold()
    expect(validate(state, ALICE, { kind: 'correct-player', playerId: ALICE, resource: 'primary', delta: 1 })).toBe(
      'the battle has not started',
    )
  })
  it('cannot be spent below zero', () => {
    const state = fold(...started())
    expect(validate(state, ALICE, { kind: 'adjust-cp', delta: -2 })).toBe('not enough command points')
  })

  it('are spent from the spender, not the active player', () => {
    const state = fold(...started(), [ALICE, { kind: 'adjust-cp', delta: -1 }])
    expect(state.players.find((player) => player.id === ALICE)?.cp).toBe(0)
  })

  it('can be changed by another participant on the player’s behalf', () => {
    const command: Command = { kind: 'adjust-cp', delta: 1, playerId: ALICE }
    const state = fold(...started(), [BOB, command])

    expect(validate(fold(...started()), BOB, command)).toBeNull()
    expect(state.players.find((player) => player.id === ALICE)?.cp).toBe(2)
    expect(state.players.find((player) => player.id === BOB)?.cp).toBe(1)
  })

  it('caps additional gains without counting the command-phase point', () => {
    const gained = fold(...started(), [ALICE, { kind: 'adjust-cp', delta: 1 }])
    expect(validate(fold(...started()), ALICE, { kind: 'adjust-cp', delta: 1 })).toBeNull()
    expect(validate(gained, ALICE, { kind: 'adjust-cp', delta: 1 })).toBe(
      'a side can gain at most 1 additional command point per battle round',
    )
    expect(validate(fold(...started()), ALICE, { kind: 'adjust-cp', delta: 2 })).toBe(
      'a side can gain at most 1 additional command point per battle round',
    )
  })

  it('does not reopen the gain after spending and resets it next round', () => {
    const spent = fold(...started(), [ALICE, { kind: 'adjust-cp', delta: 1 }], [ALICE, { kind: 'adjust-cp', delta: -1 }])
    expect(validate(spent, ALICE, { kind: 'adjust-cp', delta: 1 })).toBe(
      'a side can gain at most 1 additional command point per battle round',
    )

    const nextRound = fold(...started(), [ALICE, { kind: 'adjust-cp', delta: 1 }], ...ROUND)
    expect(nextRound.round).toBe(2)
    expect(validate(nextRound, ALICE, { kind: 'adjust-cp', delta: 1 })).toBeNull()
  })

  it('leaves explicit corrections outside the additional-gain cap', () => {
    const state = fold(
      ...started(),
      [ALICE, { kind: 'adjust-cp', delta: 1 }],
      [BOB, { kind: 'correct-player', playerId: ALICE, resource: 'cp', delta: 2 }],
    )
    expect(state.players.find((player) => player.id === ALICE)?.cp).toBe(4)
  })

  /** Appends Alice's command only once the domain accepts it, as the repository does. */
  const accept = (history: LoggedCommand[], command: Command): LoggedCommand[] => {
    expect(validate(reduceBattle(PLAYERS, history), ALICE, command)).toBeNull()
    return append(history, ALICE, command)
  }
  const aliceSide = (history: LoggedCommand[]) => battleView({ token: 'abc' }, NAMES, reduceBattle(PLAYERS, history), ALICE).players[0]!

  it.each([1, 2, 3])('gain %i exempt points without spending the round’s additional point', (delta) => {
    const exempt = accept(log(...started()), { kind: 'adjust-cp', delta, exempt: true })
    const side = aliceSide(exempt)

    expect([side.cp, side.cpGained, side.cpByRound[0], side.canGainCp]).toEqual([1 + delta, 1 + delta, 1 + delta, true])
    expect(aliceSide(accept(exempt, { kind: 'adjust-cp', delta: 1 })).cp).toBe(2 + delta)
  })

  it('take an exempt gain after the round’s additional point', () => {
    const gained = accept(accept(log(...started()), { kind: 'adjust-cp', delta: 1 }), { kind: 'adjust-cp', delta: 3, exempt: true })
    const side = aliceSide(gained)

    expect([side.cp, side.canGainCp]).toEqual([5, false])
    expect(validate(reduceBattle(PLAYERS, gained), ALICE, { kind: 'adjust-cp', delta: 1 })).toBe(
      'a side can gain at most 1 additional command point per battle round',
    )
  })

  it.each([
    [0, 'command points move in whole steps'],
    [1.5, 'command points move in whole steps'],
    [-1, 'exempt command point gains are 1 to 3 CP'],
    [4, 'exempt command point gains are 1 to 3 CP'],
  ])('refuse an exempt gain of %s', (delta, message) => {
    expect(validate(fold(...started()), ALICE, { kind: 'adjust-cp', delta, exempt: true })).toBe(message)
  })

  it('refuse an exempt gain that names an ability', () => {
    const state = fold(...started())
    expect(commandRefusal(state, ALICE, { kind: 'adjust-cp', delta: 1, exempt: true, ability: 'Grand Strategist' })?.code).toBe(
      'invalid-amount',
    )
  })

  it('undo an exempt gain without touching the round’s additional point', () => {
    const history = accept(accept(log(...started()), { kind: 'adjust-cp', delta: 1 }), { kind: 'adjust-cp', delta: 2, exempt: true })
    const view = battleView({ token: 'abc' }, NAMES, reduceBattle(PLAYERS, history), ALICE)
    expect(view.undoable).toBe(history.length)
    expect([view.players[0]?.cp, view.players[0]?.canGainCp]).toEqual([4, false])

    const side = aliceSide(accept(history, { kind: 'undo', target: view.undoable ?? 0 }))
    expect([side.cp, side.cpGained, side.cpByRound[0], side.canGainCp]).toEqual([2, 2, 2, false])
  })

  it('read a logged gain with or without the exempt field from its stored JSON', () => {
    // A command travels and is stored as JSON, and the service parses what it reads back through the schema.
    const stored = (command: Command) => commandSchema.parse(JSON.parse(JSON.stringify(command)))
    const folded = (command: Command) => {
      const side = aliceSide(log(...started(), [ALICE, stored(command)]))
      return [side.cp, side.cpGained, side.cpByRound[0], side.canGainCp]
    }
    const plain: Command = { kind: 'adjust-cp', delta: 1 }
    const exempt: Command = { kind: 'adjust-cp', delta: 2, exempt: true, playerId: ALICE }
    const begun = fold(...started())

    expect([stored(plain), stored(exempt)]).toEqual([plain, exempt])
    expect(commandSchema.safeParse({ ...exempt, exempt: false }).success).toBe(false)
    expect([validate(begun, ALICE, stored(plain)), validate(begun, ALICE, stored(exempt))]).toEqual([null, null])
    expect([folded(plain), folded(exempt)]).toEqual([
      [2, 2, 2, false],
      [3, 3, 3, true],
    ])
  })

  it('report gained, used and remaining separately', () => {
    const state = fold(...started(), [ALICE, { kind: 'adjust-cp', delta: -1 }])
    const player = battleView({ token: 'abc' }, NAMES, state, ALICE).players[0]
    expect(player).toMatchObject({ cpGained: 1, cpSpent: 1, cp: 0 })
  })

  it('lets either participant correct either score after completion', () => {
    const state = fold(...started(), [ALICE, { kind: 'end-battle', reason: 'finished-early' }])
    expect(validate(state, BOB, { kind: 'correct-player', playerId: ALICE, resource: 'primary', delta: 5 })).toBeNull()
  })
})
