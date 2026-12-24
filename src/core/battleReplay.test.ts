import { describe, expect, it } from 'vitest'
import { type Command, reduceBattle } from './battle'
import type { FrozenChoiceLimit } from './armyChoiceLimits'
import { battleClock } from './battleClock'
import { battleReport } from './battleReport'
import { battleLogThroughSeq, battleTimeline, drawMoments, reportWithTimeline } from './battleReplay'
import { ALICE, BOB, builtRoster, log, NAMES, PLAYERS, started, turns } from './battle.fixtures'

const fiveRounds = () =>
  log(
    ...started(),
    ...Array.from({ length: 5 }, () => [
      [ALICE, { kind: 'score', category: 'primary', delta: 5 }] as [string, { kind: 'score'; category: 'primary'; delta: number }],
      ...turns(6, ALICE),
      ...turns(6, BOB),
    ]).flat(),
  )

describe('battle replay timeline', () => {
  it('has a stop for every command across five rounds', () => {
    const history = fiveRounds()
    const points = battleTimeline(PLAYERS, history)
    expect({ stops: points.length, rounds: [...new Set(points.map((point) => point.round).filter(Boolean))] }).toEqual({
      stops: history.length,
      rounds: [1, 2, 3, 4, 5],
    })
  })

  it('shows a score only after its command', () => {
    const history = log(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }])
    expect(reduceBattle(PLAYERS, battleLogThroughSeq(history, 3)).players[0]?.primary).toBe(0)
    expect(reduceBattle(PLAYERS, battleLogThroughSeq(history, 4)).players[0]?.primary).toBe(5)
  })

  it('shows an undone action and then its reversal', () => {
    const history = log(...started(), [ALICE, { kind: 'score', category: 'primary', delta: 5 }], [BOB, { kind: 'undo', target: 4 }])
    expect(reduceBattle(PLAYERS, battleLogThroughSeq(history, 4)).players[0]?.primary).toBe(5)
    expect(reduceBattle(PLAYERS, battleLogThroughSeq(history, 5)).players[0]?.primary).toBe(0)
    expect(battleTimeline(PLAYERS, history)).toHaveLength(5)
  })
})

it('names each stop of a finished battle by its line, an undone action and its undo included', () => {
  const history = log(
    ...started(),
    [ALICE, { kind: 'advance' }],
    [ALICE, { kind: 'undo', target: 4 }],
    [BOB, { kind: 'end-battle', reason: 'conceded', concededBy: BOB }],
  )
  const seats = NAMES.map((name, side) => ({ ...name, side, automated: false }))
  const { report, timeline } = reportWithTimeline(seats, history, new Map(), null)
  expect(report).toEqual(battleReport(seats, history, PLAYERS, [0, 1], null, new Map()))
  expect(timeline.map(({ text: _text, ...stop }) => stop)).toEqual(battleTimeline(PLAYERS, history))
  expect(timeline.slice(3).map((stop) => [stop.seq, stop.round, stop.phase, stop.text])).toEqual([
    [4, 1, 'command', 'Action later undone'],
    [5, 1, 'command', 'Undoes the previous action'],
    [6, 1, 'command', 'Bob concedes'],
  ])
})

describe('replay moments', () => {
  it('reads each moment as a fold of the log up to it, through undos, pick limits and a reopening', () => {
    const army = builtRoster('Marines', ['Intercessors']) as Extract<Command, { kind: 'attach-roster' }>
    const oncePerBattle: FrozenChoiceLimit = {
      rule: 'Combat Doctrines',
      selection: {
        choose: 1,
        at: [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }],
        repeat: 'once-per-battle',
        lasts: 'next-own-command-phase',
      },
    }
    const pick = (option: string): Extract<Command, { kind: 'use-army-choice' }> => ({
      kind: 'use-army-choice',
      rule: 'Combat Doctrines',
      option,
    })
    const history = log(
      [ALICE, { kind: 'configure-battle', limit: null, missionPackId: null, terrainLayoutId: null, twistId: null, clockLimitMinutes: 90 }],
      [ALICE, { ...army, roster: { ...army.roster, built: { ...army.roster.built!, choiceLimits: [oncePerBattle] } } }],
      [BOB, { kind: 'attach-roster', roster: { name: 'Bob', text: 'list' } }],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE, attackerId: ALICE }],
      [ALICE, pick('Tactical')],
      [ALICE, { kind: 'score', category: 'primary', delta: 5 }],
      ...turns(6, ALICE),
      ...turns(6, BOB),
      [BOB, { kind: 'undo', target: 18 }],
      [BOB, { kind: 'undo', target: 17 }],
      ...turns(2, BOB),
      // The same option again is marked over the list's limit, until correcting the first one leaves it within it.
      [ALICE, pick('Tactical')],
      [ALICE, { kind: 'add-note', text: 'over the limit' }],
      [ALICE, { ...pick('Assault'), corrects: { round: 1, option: 'Tactical' } }],
      [BOB, { kind: 'end-battle', reason: 'conceded', concededBy: BOB }],
      [ALICE, { kind: 'reopen-battle' }],
      [ALICE, { kind: 'advance' }],
    ).map((entry) => ({ ...entry, at: entry.seq * entry.seq * 1_000 }))
    const seats = NAMES.map((name, side) => ({ ...name, side, automated: false }))
    const drawn = drawMoments(
      seats,
      history,
      history.map((entry) => entry.seq),
      null,
      (moment) => structuredClone(moment),
    )
    const folded = history.map(({ seq }) => {
      const past = battleLogThroughSeq(history, seq)
      return [seq, { state: reduceBattle(PLAYERS, past, [0, 1]), clock: battleClock(PLAYERS, past), report: battleReport(seats, past) }]
    })
    expect([...drawn]).toEqual(folded)
    const overLimit = [...drawn].filter(([, { state }]) => state.players[0]!.choiceUses.some((use) => use.overLimit)).map(([seq]) => seq)
    expect(overLimit).toEqual([23, 24])
  })
})
