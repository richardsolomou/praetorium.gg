import { describe, expect, it } from 'vitest'
import type { FrozenCpGain } from './abilityCp'
import { type BattleState, type Command, type PlayerId, reduceBattle, type SubmittedUnit, validate } from './battle'
import { ALICE, BOB, CAROL, log, NAMES, PLAYERS, turns } from './battle.fixtures'
import { battleReport } from './battleReport'

const strategist: FrozenCpGain = {
  ability: 'Grand Strategist',
  timing: { moment: 'phase-start', phase: 'command', turn: 'your-turn' },
  condition: 'on-battlefield',
}
const warlordRule: FrozenCpGain = {
  ability: 'Transhuman Strategist',
  timing: { moment: 'round-start', phase: null, turn: 'either' },
  condition: 'warlord',
}
const CAP = 'a side can gain at most 1 additional command point per battle round'

const fielding = (name: string, units: Partial<SubmittedUnit>[] = [{}]): Command => ({
  kind: 'attach-roster',
  roster: {
    name,
    text: name,
    built: {
      catalogueId: 'cat',
      revision: 'rev',
      limit: 2000,
      detachment: null,
      disposition: null,
      units: units.map((unit, index) => ({ key: `u${index}`, name: `Unit ${index}`, points: 100, models: 1, ...unit })),
    },
  },
})
const begin = (firstPlayerId: PlayerId): Command => ({ kind: 'begin-battle', firstPlayerId })
const cp = (state: BattleState, id: PlayerId) => state.players.find((player) => player.id === id)!.cp
const gains = (state: BattleState) => state.abilityCp.map(({ round, playerId, ability }) => ({ round, playerId, ability }))

/** Alice and Bob fielding these units, Alice going first, then whatever follows. */
const duel = (alice: Partial<SubmittedUnit>[], bob: Partial<SubmittedUnit>[] = [{}], ...after: [string, Command][]) =>
  log([ALICE, fielding('Necrons', alice)], [BOB, fielding('Marines', bob)], [ALICE, begin(ALICE)], ...after)

/** The same, with Alice's battle prep set before the battle begins. */
const prepared = (prep: Command, alice: Partial<SubmittedUnit>[], ...after: [string, Command][]) =>
  log([ALICE, fielding('Necrons', alice)], [BOB, fielding('Marines')], [ALICE, prep], [ALICE, begin(ALICE)], ...after)

/** Alice's first turn, Bob settling it, and Bob's turn, which starts the second battle round. */
const roundOne: [string, Command][] = [...turns(6, ALICE), [BOB, { kind: 'settle-opponent-turn' }], ...turns(6, BOB)]

/** Alice alone on one side, Bob and Carol as allies on the other, Bob going first. */
const team = (bob: Partial<SubmittedUnit>[], carol: Partial<SubmittedUnit>[], ...after: [string, Command][]) =>
  reduceBattle(
    [ALICE, BOB, CAROL],
    log(
      [
        ALICE,
        {
          kind: 'configure-battle',
          limit: 2000,
          missionPackId: null,
          terrainLayoutId: null,
          twistId: null,
          teamBattle: true,
          clockLimitMinutes: null,
        },
      ],
      [ALICE, fielding('Knights')],
      [BOB, fielding('Marines', bob)],
      [CAROL, fielding('Guard', carol)],
      ...after,
      [BOB, begin(BOB)],
    ),
    [0, 1, 1],
  )

describe('CP an ability gains on its own', () => {
  it('adds 1 CP as its holder’s own Command phase starts, and not in the opponent’s', () => {
    const state = reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }], [{}], ...roundOne))

    expect(gains(state)).toEqual([
      { round: 1, playerId: ALICE, ability: 'Grand Strategist' },
      { round: 2, playerId: ALICE, ability: 'Grand Strategist' },
    ])
    expect(state.players.find((player) => player.id === ALICE)?.bonusCpByRound.slice(0, 2)).toEqual([1, 1])
  })

  it('adds nothing once a +1 CP has spent the round’s extra CP', () => {
    const state = reduceBattle(PLAYERS, duel([{}], [{ cpGains: [strategist] }], [BOB, { kind: 'adjust-cp', delta: 1 }], ...turns(6, ALICE)))

    expect(gains(state)).toEqual([])
    expect(cp(state, BOB)).toBe(3)
  })

  it('adds nothing once a discarded secondary has gained the round’s extra CP', () => {
    const atTurnEnd: FrozenCpGain = { ability: 'Diviner of Futures', timing: { moment: 'turn-end', phase: null, turn: 'your-turn' } }
    const deck = [
      { key: 'a', name: 'Behind Enemy Lines' },
      { key: 'b', name: 'Cleanse' },
    ]
    const tactical: Command = {
      kind: 'set-prep',
      stratagems: [],
      primary: null,
      secondaryMode: 'tactical',
      secondaries: [],
      secondaryDeck: deck,
    }
    const drawn: [string, Command][] = [
      [ALICE, { kind: 'draw-secondaries', secondaries: deck }],
      [ALICE, { kind: 'acknowledge-draw' }],
      ...turns(5, ALICE),
    ]
    const discard: Command = { kind: 'resolve-tactical-hand', keys: ['a'], gainCp: true }
    const atEnd = prepared(tactical, [{ cpGains: [atTurnEnd] }], ...drawn)
    const state = reduceBattle(
      PLAYERS,
      prepared(tactical, [{ cpGains: [atTurnEnd] }], ...drawn, [ALICE, discard], [ALICE, { kind: 'advance' }]),
    )

    expect(validate(reduceBattle(PLAYERS, atEnd), ALICE, discard)).toBeNull()
    expect([gains(state), state.players.find((player) => player.id === ALICE)?.bonusCpByRound[0]]).toEqual([[], 1])
  })

  it('refuses a later +1 CP in the round it gained', () => {
    const state = reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }]))

    expect(validate(state, ALICE, { kind: 'adjust-cp', delta: 1 })).toBe(CAP)
  })

  it('credits an ally’s unit to its side, within the side’s one cap', () => {
    const state = team([{}], [{ cpGains: [strategist] }])

    expect(gains(state)).toEqual([{ round: 1, playerId: BOB, ability: 'Grand Strategist' }])
    expect(validate(state, CAROL, { kind: 'adjust-cp', delta: 1 })).toBe(CAP)
  })

  it('adds nothing for a holder in reserves, or once it is destroyed', () => {
    const reserves = reduceBattle(
      PLAYERS,
      log(
        [ALICE, fielding('Necrons', [{ cpGains: [strategist], formationOptions: ['strategic-reserves'] }])],
        [BOB, fielding('Marines')],
        [ALICE, { kind: 'set-unit-formation', unitKey: 'u0', formation: 'strategic-reserves' }],
        [ALICE, begin(ALICE)],
      ),
    )
    const destroyed = reduceBattle(
      PLAYERS,
      duel([{ cpGains: [strategist] }], [{}], [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }], ...roundOne),
    )

    expect(gains(reserves)).toEqual([])
    expect(gains(destroyed)).toEqual([{ round: 1, playerId: ALICE, ability: 'Grand Strategist' }])
  })

  it('adds a Warlord’s gain as each battle round starts, until the Warlord is destroyed', () => {
    const alive = reduceBattle(PLAYERS, duel([{ warlord: true, cpGains: [warlordRule] }], [{}], ...roundOne))
    const fallen = reduceBattle(
      PLAYERS,
      duel([{ warlord: true, cpGains: [warlordRule] }], [{}], [ALICE, { kind: 'set-unit', unitKey: 'u0', destroyed: true }], ...roundOne),
    )

    expect(gains(alive).map((gain) => gain.round)).toEqual([1, 2])
    expect(gains(fallen).map((gain) => gain.round)).toEqual([1])
  })

  it('adds nothing for a rule on a unit that is not its side’s Warlord', () => {
    const lord = { warlord: true, cpGains: [warlordRule] }
    const chosen = (playerId: PlayerId): [string, Command] => [BOB, { kind: 'set-side-warlord', side: 1, playerId }]

    expect(gains(team([{ warlord: true }], [lord], chosen(BOB)))).toEqual([])
    expect(gains(team([{ warlord: true }], [lord], chosen(CAROL)))).toEqual([{ round: 1, playerId: BOB, ability: 'Transhuman Strategist' }])
    expect(gains(reduceBattle(PLAYERS, duel([{ cpGains: [warlordRule] }])))).toEqual([])
  })

  it('funds a spend the battle replays, which a battle without the gain refuses', () => {
    const spend: Command = { kind: 'adjust-cp', delta: -2 }

    expect(validate(reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }])), ALICE, spend)).toBeNull()
    expect(cp(reduceBattle(PLAYERS, duel([{ cpGains: [strategist] }], [{}], [ALICE, spend])), ALICE)).toBe(0)
    const without = reduceBattle(PLAYERS, duel([{}]))
    expect([cp(without, ALICE), gains(without), validate(without, ALICE, spend)]).toEqual([1, [], 'not enough command points'])
  })

  it('takes the gain back when the command that reached its moment is undone', () => {
    const reached = duel([{}], [{ cpGains: [strategist] }], ...turns(6, ALICE))
    const undone = reduceBattle(PLAYERS, [
      ...reached,
      { seq: reached.length + 1, by: ALICE, at: 0, command: { kind: 'undo', target: reached.length } },
    ])

    expect(gains(reduceBattle(PLAYERS, reached))).toEqual([{ round: 1, playerId: BOB, ability: 'Grand Strategist' }])
    expect([gains(undone), cp(undone, BOB)]).toEqual([[], 1])
  })

  it('closes a phase on the CP its end gained, which a spend recorded late against that phase may use', () => {
    const volley: FrozenCpGain = { ability: 'Volley Command', timing: { moment: 'phase-end', phase: 'shooting', turn: 'your-turn' } }
    const armed: Command = {
      kind: 'set-prep',
      stratagems: [{ key: 'grenade', name: 'Grenade', cp: 1, limit: 'phase' }],
      secondaries: [{ key: 'card', name: 'Assassination' }],
      primary: null,
      secondaryMode: 'fixed',
    }
    const charge = reduceBattle(
      PLAYERS,
      prepared(armed, [{ cpGains: [volley] }], [ALICE, { kind: 'use-stratagem', key: 'grenade' }], ...turns(3, ALICE)),
    )

    expect(
      validate(charge, ALICE, { kind: 'use-stratagem', key: 'grenade', missed: { round: 1, phase: 'shooting', turn: ALICE } }),
    ).toBeNull()
  })

  it('reports each gain as a CP line in the battle round that received it', () => {
    const history = duel([{ warlord: true, cpGains: [warlordRule] }], [{}], ...roundOne)
    const lines = battleReport(NAMES, history).filter((entry) => entry.text.includes('Transhuman Strategist'))

    expect(lines.map(({ seq, round, phase, by, text }) => ({ seq, round, phase, by, text }))).toEqual([
      { seq: 3, round: 1, phase: 'command', by: ALICE, text: 'Alice gains 1 CP from Transhuman Strategist' },
      { seq: history.length, round: 2, phase: 'command', by: ALICE, text: 'Alice gains 1 CP from Transhuman Strategist' },
    ])
  })
})
