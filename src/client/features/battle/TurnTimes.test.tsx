// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { emptyBattle } from '../../../core/battle'
import { ALICE, NAMES, PLAYERS } from '../../../core/battle.fixtures'
import type { BattleClock } from '../../../core/battleClock'
import { battleView } from '../../../core/battleView'
import { sides } from '../../sides'
import { TurnTimes } from './TurnTimes'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const table = sides(battleView({ token: 'test' }, NAMES, emptyBattle(PLAYERS), ALICE))

it('advances the active side, round, and phase and holds the settled replay totals', () => {
  vi.useFakeTimers()
  vi.setSystemTime(13_000)
  const clock: BattleClock = {
    spans: [{ side: 0, round: 1, phase: 'command', ms: 7_000 }],
    running: { side: 1, round: 2, phase: 'shooting', since: 10_000 },
    paused: false,
    holder: 1,
    limitMs: null,
  }
  const container = document.createElement('div')
  const root = createRoot(container)
  const values = (label: string) => {
    const row = Array.from(container.querySelectorAll('tbody tr')).find((entry) => entry.querySelector('th')?.textContent === label)
    return Array.from(row?.querySelectorAll('td') ?? [], (cell) => cell.textContent)
  }
  const show = (current: BattleClock) => act(() => root.render(<TurnTimes clock={current} sides={table} />))

  try {
    show(clock)
    expect(values('Round 1')).toEqual(['0:07', '0:00'])
    expect(values('Round 2')).toEqual(['0:00', '0:03'])
    expect(values('shooting')).toEqual(['0:00', '0:03'])
    act(() => {
      vi.advanceTimersByTime(4_000)
    })
    expect(values('Round 2')).toEqual(['0:00', '0:07'])
    expect(values('shooting')).toEqual(['0:00', '0:07'])
    expect(values('command')).toEqual(['0:07', '0:00'])

    show({ ...clock, spans: [...clock.spans, { side: 1, round: 2, phase: 'shooting', ms: 7_000 }], running: null, holder: null })
    act(() => {
      vi.advanceTimersByTime(4_000)
    })
    expect(values('Round 2')).toEqual(['0:00', '0:07'])
    expect(values('shooting')).toEqual(['0:00', '0:07'])
    expect(values('Total')).toEqual(['0:07', '0:07'])
  } finally {
    act(() => root.unmount())
    vi.useRealTimers()
  }
})

it('explains an empty clock before any turns are timed', () => {
  const clock: BattleClock = { spans: [], running: null, paused: false, holder: null, limitMs: null }
  expect(renderToStaticMarkup(<TurnTimes clock={clock} sides={table} />)).toContain('No turns have been timed yet.')
})
