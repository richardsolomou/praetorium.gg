// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { reduceBattle, type Command } from '../../../core/battle'
import { ALICE, BOB, log, NAMES } from '../../../core/battle.fixtures'
import { battleView } from '../../../core/battleView'
import { sides } from '../../sides'
import { ManualScore } from './ManualScore'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})

/** Alice's side of a battle scored by hand, beside a button that ends the phase as the page's own does. */
async function renderScore() {
  const view = battleView(
    { token: 'test' },
    NAMES,
    reduceBattle([ALICE, BOB], log([ALICE, { kind: 'begin-battle', firstPlayerId: ALICE, missions: 'later' }])),
    ALICE,
  )
  const sent: Command[] = []
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <>
        <ManualScore side={sides(view)[0]!} actionable pending={false} send={(command) => void sent.push(command)} />
        <button type="button" onClick={() => sent.push({ kind: 'advance' })}>
          End the phase
        </button>
      </>,
    ),
  )
  const press = (name: string) =>
    act(async () =>
      [...container.querySelectorAll('button')]
        .find((button) => (button.getAttribute('aria-label') ?? button.textContent) === name)!
        .click(),
    )
  return { sent, press, root }
}

it('records a run of presses as one change once it stands still', async () => {
  const { sent, press, root } = await renderScore()
  for (let points = 0; points < 5; points += 1) await press('More primary VP for Alice')
  expect(sent).toEqual([])
  await act(async () => vi.advanceTimersByTime(1000))
  expect(sent).toEqual([{ kind: 'score', category: 'primary', delta: 5, playerId: ALICE }])
  await act(async () => root.unmount())
})

it('records the points still being counted as the app is put away', async () => {
  const { sent, press, root } = await renderScore()
  await press('More primary VP for Alice')
  const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
  const counted = [{ kind: 'score', category: 'primary', delta: 1, playerId: ALICE }]
  expect(sent).toEqual(counted)
  // Closing for good follows it, with nothing left to record.
  await act(async () => void window.dispatchEvent(new Event('pagehide')))
  expect(sent).toEqual(counted)
  visible.mockRestore()

  // A reload tells no page it was hidden first.
  await press('More primary VP for Alice')
  await act(async () => void window.dispatchEvent(new Event('beforeunload')))
  expect(sent).toEqual([...counted, ...counted])
  await act(async () => root.unmount())
})

it('records the points counted before the press that ends the phase', async () => {
  const { sent, press, root } = await renderScore()
  await press('More secondary VP for Alice')
  await press('End the phase')
  expect(sent).toEqual([{ kind: 'score', category: 'secondary', delta: 1, playerId: ALICE }, { kind: 'advance' }])
  await act(async () => root.unmount())
})
