// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it } from 'vitest'
import type { SessionState } from './simulatorSession'
import { useCombatSelection } from './useCombatSelection'
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const state: SessionState = { v: 1, sides: [null, null], swapped: true }
let current: ReturnType<typeof useCombatSelection>
function Reader() {
  const latest = useCombatSelection()
  useEffect(() => {
    current = latest
  })
  return null
}

beforeEach(() => {
  act(() => createRoot(document.createElement('div')).render(createElement(Reader)))
  act(() => current.simulate({ playerId: 'alice', unitKey: 'squad' }))
  act(() => current.keepSimulation({ state }))
  act(() => current.closeSimulator())
})

it.each([
  ['the same unit', { playerId: 'alice', unitKey: 'squad' }, state],
  ['the same army', { playerId: 'alice' }, state],
  ['another unit', { playerId: 'alice', unitKey: 'tank' }, undefined],
  ['another army', { playerId: 'bob' }, undefined],
])('reopened for %s', (_, selection, kept) => {
  act(() => current.simulate(selection))
  expect(current.combatSelection?.kept?.state).toEqual(kept)
})
