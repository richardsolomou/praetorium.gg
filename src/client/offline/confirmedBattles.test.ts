import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type BattleAnswer, battleRequest, forgetBattleAnswers, newestAnswer, watchBattleAnswers } from './confirmedBattles'

const answer = (seq: number, said: string) => ({ screen: { kind: 'battle', view: { seq, said } } }) as unknown as BattleAnswer
const said = ({ screen }: BattleAnswer) => (screen.view as unknown as { said: string }).said
let leave: () => void
beforeEach(() => {
  leave = watchBattleAnswers('token')
  return () => leave()
})
afterEach(() => forgetBattleAnswers())

describe('a tap and a refetch in flight together', () => {
  // Each reads the battle at some moment; the one that lands last is not always the one that read it last.
  it.each([
    ['the tap answers first, the refetch at an older sequence', ['tap', 'refetch'], { tap: 6, refetch: 5 }, 'tap'],
    ['the refetch answers first, the tap at a newer sequence', ['refetch', 'tap'], { tap: 6, refetch: 5 }, 'tap'],
    ['the refetch answers first with the other seat’s later command', ['refetch', 'tap'], { tap: 6, refetch: 7 }, 'refetch'],
    ['the tap answers first at the same sequence', ['tap', 'refetch'], { tap: 6, refetch: 6 }, 'refetch'],
    ['the refetch answers first at the same sequence', ['refetch', 'tap'], { tap: 6, refetch: 6 }, 'refetch'],
  ] as const)('shows the newer screen when %s', (_, landed, seq, newest) => {
    // The refetch starts after the tap.
    const requests = { tap: battleRequest('token', 'alice'), refetch: battleRequest('token', 'alice') }
    const shown = landed.map((name) => said(newestAnswer(requests[name], answer(seq[name], name))))
    expect(shown.at(-1)).toBe(newest)
  })
})

it('gives no account another’s answer', () => {
  newestAnswer(battleRequest('token', 'alice'), answer(9, 'alice'))
  expect(said(newestAnswer(battleRequest('token', 'bob'), answer(4, 'bob')))).toBe('bob')
})

it('forgets a battle its page has left', () => {
  newestAnswer(battleRequest('token', 'alice'), answer(9, 'before'))
  leave()
  leave = watchBattleAnswers('token')
  expect(said(newestAnswer(battleRequest('token', 'alice'), answer(4, 'after')))).toBe('after')
})
