import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screenChanges } from '../../core/battleParts'
import { ALICE, BOB, log, NAMES, started } from '../../core/battle.fixtures'
import type { Command, LoggedCommand } from '../../core/battle'
import { workspaceScreen } from '../../shared/workspaceBattle'
import {
  type BattleAnswer,
  battleRequest,
  type BattleScreen,
  battleSince,
  forgetBattleAnswers,
  newestAnswer,
  watchBattleAnswers,
  wholeAnswer,
} from './confirmedBattles'

const posthog = vi.hoisted(() => ({ capture: vi.fn(), isFeatureEnabled: vi.fn((): boolean | undefined => undefined) }))
vi.mock('posthog-js', () => ({ posthog }))
vi.mock('../../contracts/posthog', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  bundledPostHog: { projectToken: 'test' },
}))

const answer = (seq: number, said: string, viewerId = 'alice') =>
  ({ screen: { kind: 'battle', view: { seq, said, viewerId } } }) as unknown as BattleAnswer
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
  expect(said(newestAnswer(battleRequest('token', 'bob'), answer(4, 'bob', 'bob')))).toBe('bob')
})

it('keeps no answer for another account than the one that asked, as after a change of sign-in in another tab', () => {
  newestAnswer(battleRequest('token', 'alice'), answer(4, 'alice'))
  expect(said(newestAnswer(battleRequest('token', 'alice'), answer(9, 'bob', 'bob')))).toBe('bob')
  expect(battleRequest('token', 'alice').base).toBeNull()
  expect(said(newestAnswer(battleRequest('token', 'alice'), answer(5, 'alice again')))).toBe('alice again')
})

it('forgets a battle its page has left', () => {
  newestAnswer(battleRequest('token', 'alice'), answer(9, 'before'))
  leave()
  leave = watchBattleAnswers('token')
  expect(said(newestAnswer(battleRequest('token', 'alice'), answer(4, 'after')))).toBe('after')
})

describe('an answer that sends only what changed', () => {
  const history = (...more: [string, Command][]) => log(...started(), ...more)
  const drawn = (entries: LoggedCommand[]) => {
    const players = NAMES.map((player, side) => ({ ...player, side, automated: false }))
    const screen = workspaceScreen({ battle: { id: 'battle', token: 'token', createdAt: 0 }, players, log: entries }, ALICE, undefined)
    // Beside something no command changes, so no two of these screens differ by half and each is answered by parts.
    return { ...screen, missions: [{ text: 'rules '.repeat(20_000) }] } as unknown as BattleScreen
  }
  const first = history()
  const second = history([ALICE, { kind: 'adjust-cp', delta: 1 }])
  const copy = { battle: { id: 'battle', token: 'token', createdAt: 0 }, players: [], serverSeq: first.length, serverNow: 1 }
  const full = (entries: LoggedCommand[]) => {
    const screen = drawn(entries)
    const mark = { seq: entries.length, digest: `digest ${entries.length}` }
    return {
      screen,
      marks: { v: 1 as const, parts: screenChanges(screen, undefined).marks, log: mark },
      workspace: { ...copy, log: entries },
    }
  }
  /** What the service sends a page that holds `held` once the battle reads `now`. */
  const changed = (held: LoggedCommand[], now: LoggedCommand[]) => ({
    changes: {
      ...screenChanges(drawn(now), full(held).marks.parts).changes!,
      log: { from: held.length, entries: now.slice(held.length), seq: now.length, count: now.length, digest: `digest ${now.length}` },
      copy: { ...copy, serverSeq: now.length },
    },
  })
  const answered = (entries: LoggedCommand[]) => {
    const request = battleRequest('token', ALICE)
    newestAnswer(request, wholeAnswer(request, full(entries), 'refetch')!)
  }

  it('gives the screen and history a whole answer would', () => {
    answered(first)
    const whole = wholeAnswer(battleRequest('token', ALICE), changed(first, second), 'adjust-cp')
    expect({ screen: whole?.screen, log: whole?.workspace?.log }).toEqual({ screen: drawn(second), log: second })
  })

  it('is joined onto the answer its request started from, though another landed since', () => {
    answered(first)
    const request = battleRequest('token', ALICE)
    answered(history([BOB, { kind: 'adjust-cp', delta: 1 }], [BOB, { kind: 'adjust-cp', delta: 1 }]))
    expect(wholeAnswer(request, changed(first, second), 'adjust-cp')?.screen).toEqual(drawn(second))
  })

  it('starts the next request from nothing when it does not add up, and says which command it answered', () => {
    answered(first)
    const { changes } = changed(first, second)
    expect(wholeAnswer(battleRequest('token', ALICE), { changes: { ...changes, digest: 'elsewhere' } }, 'adjust-cp')).toBeNull()
    expect(battleSince(battleRequest('token', ALICE), true)).toEqual({ v: 1, log: true })
    expect(posthog.capture.mock.lastCall).toEqual(['battle_answer_mismatched', { asked: 'adjust-cp', parts_version: 1 }])
  })

  it('asks for whole answers once changes failed twice in a page’s life', async () => {
    vi.resetModules()
    const page = await import('./confirmedBattles')
    const asked = [0, 1, 2].map(() => {
      const since = page.battleSince(page.battleRequest('token', ALICE), true)
      page.wholeAnswer(page.battleRequest('token', ALICE), changed(first, second), 'refetch')
      return since !== undefined
    })
    expect(asked).toEqual([true, true, false])
  })

  it.each([
    ['on where PostHog has not loaded', undefined, true],
    ['on', true, true],
    ['off', false, false],
  ])('is asked for with the flag %s', (_, flag, asked) => {
    posthog.isFeatureEnabled.mockReturnValueOnce(flag)
    expect(battleSince(battleRequest('token', ALICE), true) !== undefined).toBe(asked)
  })
})
