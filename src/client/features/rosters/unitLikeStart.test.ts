// @vitest-environment happy-dom
import { act, createElement, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import type { RosterPick } from '../../../core/roster'
import { usePicks } from './builder/usePicks'
import { useStartingPicks, useStartOver } from './unitLikeStart'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Picks = ReturnType<typeof usePicks>

/** The dialog's start-over, beside its picks: it starts from `base`, at the first pick the empty list's price gives. */
function Dialog({
  base,
  first,
  priced = true,
  seen,
}: {
  base: string
  first: Partial<RosterPick>
  priced?: boolean
  seen: (picks: Picks) => void
}) {
  const picks = usePicks([])
  const { resetPicks } = picks
  // New only when the first pick is, as the dialog's start was when a refetch rebuilt its first picks.
  const start = useCallback(() => resetPicks([{ entryId: base, catalogueId: 'cat', ...first }]), [base, first, resetPicks])
  useStartOver(start, base, 'cat', priced)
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

it('keeps a player’s edits when the price drops out and comes back for the same unit', async () => {
  let picks: Picks | undefined
  const root = createRoot(document.createElement('div'))
  const first = { models: 5 }
  const show = (priced: boolean) =>
    act(async () => root.render(createElement(Dialog, { base: 'squad', first, priced, seen: (held: Picks) => (picks = held) })))
  await show(true)
  await act(async () => picks!.setPicks((held) => held.map((pick) => ({ ...pick, models: 10 }))))
  // The pricing endpoint can answer nothing for a moment, then answer again.
  await show(false)
  await show(true)
  expect(picks!.picks.map((pick) => [pick.entryId, pick.models])).toEqual([['squad', 10]])
  await act(async () => root.unmount())
})

type Starting = ReturnType<typeof useStartingPicks>

function Starts({ first, seen }: { first: Partial<RosterPick>; seen: (starting: Starting) => void }) {
  seen(useStartingPicks((id) => ({ entryId: id, catalogueId: 'cat', ...first })))
  return null
}

it('compares each member with the pick it was added at, and one added after a refetch with the refreshed defaults', async () => {
  let starting: Starting | undefined
  const root = createRoot(document.createElement('div'))
  const show = (first: Partial<RosterPick>) =>
    act(async () => root.render(createElement(Starts, { first, seen: (held: Starting) => (starting = held) })))
  await show({ models: 5 })
  await act(async () => starting!.startOver(['squad']))
  // A refetch changes the defaults the unit would now be added at.
  await show({ models: 6 })
  await act(async () => starting!.add('captain'))
  expect([starting!.startOf('squad').models, starting!.startOf('captain').models]).toEqual([5, 6])
  await act(async () => root.unmount())
})
