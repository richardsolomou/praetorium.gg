// @vitest-environment happy-dom
import { act, createElement, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import type { RosterPick } from '../../../core/roster'
import { usePicks } from './builder/usePicks'
import { useStartOver } from './unitLikeStart'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Picks = ReturnType<typeof usePicks>

/** The dialog's start-over, beside its picks: it starts from `base`, at the first pick the empty list's price gives. */
function Dialog({ base, first, seen }: { base: string; first: Partial<RosterPick>; seen: (picks: Picks) => void }) {
  const picks = usePicks([])
  const { resetPicks } = picks
  // New only when the first pick is, as the dialog's start was when a refetch rebuilt its first picks.
  const start = useCallback(() => resetPicks([{ entryId: base, catalogueId: 'cat', ...first }]), [base, first, resetPicks])
  useStartOver(start, base, 'cat', true)
  seen(picks)
  return null
}

it('keeps a player’s edits when the price refetches, and starts over for another unit', async () => {
  let picks: Picks | undefined
  const root = createRoot(document.createElement('div'))
  const show = (base: string, first: Partial<RosterPick>) =>
    act(async () => root.render(createElement(Dialog, { base, first, seen: (held: Picks) => (picks = held) })))
  await show('squad', { models: 5 })
  await act(async () => picks!.setPicks((held) => held.map((pick) => ({ ...pick, models: 10 }))))
  // A refetch of the empty list's price gives the same unit a rebuilt first pick.
  await show('squad', { models: 5, floor: true })
  const kept = picks!.picks.map((pick) => [pick.entryId, pick.models])
  await show('captain', { models: 1 })
  expect([kept, picks!.picks.map((pick) => [pick.entryId, pick.models])]).toEqual([[['squad', 10]], [['captain', 1]]])
  await act(async () => root.unmount())
})
