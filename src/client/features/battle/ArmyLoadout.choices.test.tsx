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

/**
 * Warriors (0) led by a Cryptek (1) and a Noble (2), read and picked through the battle's save path as units fall: each
 * call names the places destroyed, as the battle's Units list records them. Each test keeps its picks under its own list.
 */
function battle(scope: string) {
  const fielded = normalisePicks([{ entryId: 'warriors' }, { entryId: 'cryptek', attachedTo: 0 }, { entryId: 'noble', attachedTo: 0 }])
  const priced = fielded.map(({ entryId }, key) => ({ key, entryId }))
  const standing = (destroyed: readonly number[]) =>
    standingLoadoutPicks(
      fielded,
      fielded.map(({ entryId }, at) => ({ entryId, destroyed: destroyed.includes(at) })),
      priced,
    )
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // A visitor, whose picks this browser keeps.
  queryClient.setQueryData(meQuery().queryKey, null)
  for (const destroyed of [[], [0], [1], [2], [0, 1], [1, 2]])
    for (const [pickIndex, { entryId }] of fielded.entries())
      queryClient.setQueryData(
        combatantDatasheetQuery('necrons', entryId, [], standing(destroyed), pickIndex, [], { at: undefined }).queryKey,
        {
          rules: [routines],
          battleChoiceAllowances: [],
        } as never,
      )

  let shown: ReturnType<typeof useBattleChoices> | undefined
  function Unit({ picks, pickIndex }: { picks: readonly RosterPick[]; pickIndex: number }) {
    shown = useBattleChoices({
      scope,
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
  const show = (destroyed: readonly number[], pickIndex: number) => {
    act(() =>
      root.render(
        createElement(QueryClientProvider, { client: queryClient }, createElement(Unit, { picks: standing(destroyed), pickIndex })),
      ),
    )
    return shown!
  }
  return {
    routine: (destroyed: readonly number[], pickIndex: number) => show(destroyed, pickIndex).chosen.Routines,
    choose: (destroyed: readonly number[], pickIndex: number, options: string[]) => {
      const unit = show(destroyed, pickIndex)
      act(() => unit.choose('Routines', options))
    },
    end: () => act(() => root.unmount()),
  }
}

it('gives each Leader its own pick once their Bodyguard falls, and the Bodyguard brought back the newest', () => {
  const { routine, choose, end } = battle('roster:rejoined')
  // Joined, a routine picked on the Cryptek is the whole unit's.
  choose([], 1, ['Strike Routine'])
  expect(routine([], 2)).toEqual(['Strike Routine'])

  // The Warriors fall: each Leader starts from the unit's routine, and clearing or changing one leaves the other's.
  expect([routine([0], 1), routine([0], 2)]).toEqual([['Strike Routine'], ['Strike Routine']])
  choose([0], 2, [])
  expect([routine([0], 1), routine([0], 2)]).toEqual([['Strike Routine'], undefined])
  choose([0], 1, ['Guard Routine'])
  expect([routine([0], 1), routine([0], 2)]).toEqual([['Guard Routine'], undefined])

  // The loss undone, the unit rejoined reads the newest routine its Leaders picked rather than the one before the loss.
  expect([routine([], 0), routine([], 1), routine([], 2)]).toEqual([['Guard Routine'], ['Guard Routine'], ['Guard Routine']])
  end()
})

it('keeps a clear made after one Leader falls once the Bodyguard falls too', () => {
  const { routine, choose, end } = battle('roster:cleared')
  choose([], 0, ['Strike Routine'])
  // The Cryptek falls, and the player clears the routine of the Warriors and Noble left.
  expect(routine([1], 2)).toEqual(['Strike Routine'])
  choose([1], 0, [])
  expect(routine([1], 2)).toBeUndefined()
  // The Warriors fall: the Noble keeps the clear rather than the fallen Cryptek's routine.
  expect(routine([0, 1], 2)).toBeUndefined()
  end()
})

it('keeps the Warriors’ clear when the Noble falls and the Cryptek is marked standing again', () => {
  const { routine, choose, end } = battle('roster:restored')
  choose([], 0, ['Strike Routine'])
  // The Cryptek falls, and the player clears the routine of the Warriors and Noble left; then the Noble falls too.
  choose([1], 0, [])
  expect(routine([1, 2], 0)).toBeUndefined()
  // The Cryptek is marked standing again: it rejoins the Warriors, who keep their clear rather than the unit's old routine.
  expect([routine([2], 0), routine([2], 1)]).toEqual([undefined, undefined])
  end()
})
