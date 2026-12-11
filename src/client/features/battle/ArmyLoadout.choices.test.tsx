// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import type { RosterPick } from '../../../core/roster'
import { combatantDatasheetQuery, meQuery } from '../../queries'
import { useBattleChoices } from '../rosters/builder/BattleChoices'
import { normalisePicks } from '../rosters/rosterPicks'
import { standingLoadoutPicks } from './ArmyLoadout'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const routines = {
  id: 'unit:routines',
  name: 'Routines',
  source: 'Unit ability',
  scope: 'unit',
  description:
    'In your Command phase, if this unit is on the battlefield, you can select one routine from those listed below for that unit to enter. Once a unit enters a routine, it remains in that routine until it enters a different one.\n- Strike Routine: Add 2 to the Attacks characteristic of ranged weapons equipped by models in this unit.\n- Guard Routine: Add 1 to the Toughness characteristic of models in this unit.',
}

it('gives each Leader its own pick once their Bodyguard falls, and the Bodyguard brought back what they picked', () => {
  // Warriors led by a Cryptek and a Noble, kept as the battle's Units list keeps them.
  const fielded = normalisePicks([{ entryId: 'warriors' }, { entryId: 'cryptek', attachedTo: 0 }, { entryId: 'noble', attachedTo: 0 }])
  const priced = fielded.map(({ entryId }, key) => ({ key, entryId }))
  const standing = (warriorsDestroyed: boolean) =>
    standingLoadoutPicks(
      fielded,
      fielded.map(({ entryId }, at) => ({ entryId, destroyed: warriorsDestroyed && at === 0 })),
      priced,
    )
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // A visitor, whose picks this browser keeps.
  queryClient.setQueryData(meQuery().queryKey, null)
  for (const picks of [standing(false), standing(true)])
    for (const [pickIndex, { entryId }] of fielded.entries())
      queryClient.setQueryData(combatantDatasheetQuery('necrons', entryId, [], picks, pickIndex, [], { at: undefined }).queryKey, {
        rules: [routines],
        battleChoiceAllowances: [],
      } as never)

  let battle: ReturnType<typeof useBattleChoices> | undefined
  function Unit({ picks, pickIndex }: { picks: readonly RosterPick[]; pickIndex: number }) {
    battle = useBattleChoices({
      scope: 'roster:list',
      catalogueId: 'necrons',
      entryId: fielded[pickIndex]!.entryId,
      detachmentIds: [],
      picks,
      choicePicks: fielded,
      pickIndex,
      fielded: { at: undefined },
    })
    return null
  }
  const root = createRoot(document.createElement('div'))
  const show = (warriorsDestroyed: boolean, pickIndex: number) => {
    act(() =>
      root.render(
        createElement(QueryClientProvider, { client: queryClient }, createElement(Unit, { picks: standing(warriorsDestroyed), pickIndex })),
      ),
    )
    return battle!
  }
  const routine = (warriorsDestroyed: boolean, pickIndex: number) => show(warriorsDestroyed, pickIndex).chosen.Routines
  const choose = (warriorsDestroyed: boolean, pickIndex: number, options: string[]) => {
    const unit = show(warriorsDestroyed, pickIndex)
    act(() => unit.choose('Routines', options))
  }

  // Joined, a routine picked on the Cryptek is the whole unit's.
  choose(false, 1, ['Strike Routine'])
  expect(routine(false, 2)).toEqual(['Strike Routine'])

  // The Warriors fall: each Leader starts from the unit's routine, and changing or clearing one leaves the other's.
  expect([routine(true, 1), routine(true, 2)]).toEqual([['Strike Routine'], ['Strike Routine']])
  choose(true, 1, ['Guard Routine'])
  expect(routine(true, 2)).toEqual(['Strike Routine'])
  choose(true, 2, [])
  expect([routine(true, 1), routine(true, 2)]).toEqual([['Guard Routine'], undefined])

  // The loss undone, the unit rejoined reads the routine its Leaders picked since rather than the one before the loss.
  expect([routine(false, 0), routine(false, 1), routine(false, 2)]).toEqual([['Guard Routine'], ['Guard Routine'], ['Guard Routine']])
  act(() => root.unmount())
})
