// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { type Command, reduceBattle } from '../../../core/battle'
import { ALICE, BOB, log, PLAYERS, roster } from '../../../core/battle.fixtures'
import type { RosterPick } from '../../../core/roster'
import { combatantDatasheetQuery, meQuery } from '../../queries'
import { type ChoiceBattle, useBattleChoices } from '../rosters/builder/BattleChoices'
import { normalisePicks } from '../rosters/rosterPicks'
import { loadoutPicksBattle, standingLoadoutPicks } from './ArmyLoadout'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const routines = {
  id: 'unit:routines',
  name: 'Routines',
  source: 'Unit ability',
  scope: 'unit',
  description:
    'In your Command phase, if this unit is on the battlefield, you can select one routine from those listed below for that unit to enter. Once a unit enters a routine, it remains in that routine until it enters a different one.\n- Strike Routine: Add 2 to the Attacks characteristic of ranged weapons equipped by models in this unit.\n- Guard Routine: Add 1 to the Toughness characteristic of models in this unit.',
}

/** The Cryptek's own rule, which reaches the Warriors only while the Cryptek stands. */
const rites = {
  ...routines,
  id: 'roster:rites',
  name: 'Rites',
  source: 'Cryptek',
  scope: 'nearby',
}

const WARRIORS = 0
const CRYPTEK = 1
const NOBLE = 2

const necrons: Command = {
  kind: 'attach-roster',
  roster: {
    name: 'Necrons',
    text: 'Necron Warriors\nCryptek\nNoble',
    built: {
      catalogueId: 'necrons',
      revision: 'rev',
      limit: 2000,
      detachment: 'Awakened Dynasty',
      disposition: 'reconnaissance',
      units: [
        { key: 'u0', name: 'Necron Warriors', entryId: 'warriors', points: 90, models: 10, group: 'battleline' },
        { key: 'u1', name: 'Cryptek', entryId: 'cryptek', points: 60, models: 1, group: 'character', attachedTo: 'u0' },
        { key: 'u2', name: 'Noble', entryId: 'noble', points: 60, models: 1, group: 'character', attachedTo: 'u0' },
      ],
    },
  },
}

/**
 * Warriors led by a Cryptek and a Noble, read and picked through the battle's save path. Each loss and return is a
 * `set-unit` the battle folds, so the picks read the order of losses the fold records, as the battle's Units list
 * passes them on. Each test keeps its picks under its own list.
 */
function table(scope: string) {
  const fielded = normalisePicks([{ entryId: 'warriors' }, { entryId: 'cryptek', attachedTo: 0 }, { entryId: 'noble', attachedTo: 0 }])
  const priced = fielded.map(({ entryId }, key) => ({ key, entryId }))
  const commands: [string, Command][] = [
    [ALICE, necrons],
    [BOB, roster('Death Guard')],
    [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
  ]
  const units = () => reduceBattle(PLAYERS, log(...commands)).players.find((player) => player.id === ALICE)!.units
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // A visitor, whose picks this browser keeps.
  queryClient.setQueryData(meQuery().queryKey, null)
  for (const destroyed of [[], [0], [1], [2], [0, 1], [0, 2], [1, 2]]) {
    const standing = standingLoadoutPicks(
      fielded,
      fielded.map(({ entryId }, at) => ({ entryId, destroyed: destroyed.includes(at) })),
      priced,
    )
    for (const [pickIndex, { entryId }] of fielded.entries()) {
      // Read as the server does: a destroyed unit other than this one brings none of its rules.
      const inactive = destroyed.filter((index) => index !== pickIndex)
      const key = combatantDatasheetQuery('necrons', entryId, [], standing, pickIndex, inactive, { at: undefined }).queryKey
      queryClient.setQueryData(key, {
        rules: pickIndex === WARRIORS && !inactive.includes(CRYPTEK) ? [routines, rites] : [routines],
        battleChoiceAllowances: [],
      } as never)
    }
  }

  let shown: ReturnType<typeof useBattleChoices> | undefined
  function Unit({ picks, battle, pickIndex }: { picks: readonly RosterPick[]; battle: ChoiceBattle; pickIndex: number }) {
    shown = useBattleChoices({
      scope,
      catalogueId: 'necrons',
      entryId: fielded[pickIndex]!.entryId,
      detachmentIds: [],
      picks,
      battle,
      pickIndex,
      fielded: { at: undefined },
    })
    return null
  }
  const root = createRoot(document.createElement('div'))
  const show = (pickIndex: number) => {
    const now = units()
    const picks = standingLoadoutPicks(fielded, now, priced)
    const battle = loadoutPicksBattle(fielded, now, priced, 1)
    act(() => root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(Unit, { picks, battle, pickIndex }))))
    return shown!
  }
  const mark = (place: number, destroyed: boolean) => commands.push([ALICE, { kind: 'set-unit', unitKey: `u${place}`, destroyed }])
  return {
    rules: (pickIndex: number) => show(pickIndex).choices.map((choice) => choice.rule.name),
    routine: (pickIndex: number) => show(pickIndex).chosen.Routines,
    choose: (pickIndex: number, options: string[]) => {
      const unit = show(pickIndex)
      act(() => unit.choose('Routines', options))
    },
    fall: (place: number) => mark(place, true),
    stand: (place: number) => mark(place, false),
    end: () => act(() => root.unmount()),
  }
}

it('gives each Leader its own pick once their Bodyguard falls, and the Bodyguard brought back the newest', () => {
  const { routine, choose, fall, stand, end } = table('roster:rejoined')
  // Joined, a routine picked on the Cryptek is the whole unit's.
  choose(CRYPTEK, ['Strike Routine'])
  expect(routine(NOBLE)).toEqual(['Strike Routine'])

  // The Warriors fall: each Leader starts from the unit's routine, and clearing or changing one leaves the other's.
  fall(WARRIORS)
  expect([routine(CRYPTEK), routine(NOBLE)]).toEqual([['Strike Routine'], ['Strike Routine']])
  choose(NOBLE, [])
  expect([routine(CRYPTEK), routine(NOBLE)]).toEqual([['Strike Routine'], undefined])
  choose(CRYPTEK, ['Guard Routine'])
  expect([routine(CRYPTEK), routine(NOBLE)]).toEqual([['Guard Routine'], undefined])

  // Marked standing again, the unit rejoined reads the newest routine its Leaders picked rather than the one before the loss.
  stand(WARRIORS)
  expect([routine(WARRIORS), routine(CRYPTEK), routine(NOBLE)]).toEqual([['Guard Routine'], ['Guard Routine'], ['Guard Routine']])
  end()
})

it('keeps a clear made after one Leader falls once the Bodyguard falls too', () => {
  const { routine, choose, fall, end } = table('roster:cleared')
  choose(WARRIORS, ['Strike Routine'])
  // The Cryptek falls, and the player clears the routine of the Warriors and Noble left.
  fall(CRYPTEK)
  expect(routine(NOBLE)).toEqual(['Strike Routine'])
  choose(WARRIORS, [])
  expect(routine(NOBLE)).toBeUndefined()
  // The Warriors fall: the Noble keeps the clear rather than the fallen Cryptek's routine.
  fall(WARRIORS)
  expect(routine(NOBLE)).toBeUndefined()
  end()
})

it('keeps the Warriors’ clear when the Noble falls and the Cryptek is marked standing again', () => {
  const { routine, choose, fall, stand, end } = table('roster:restored')
  choose(WARRIORS, ['Strike Routine'])
  // The Cryptek falls, and the player clears the routine of the Warriors and Noble left; then the Noble falls too.
  fall(CRYPTEK)
  choose(WARRIORS, [])
  fall(NOBLE)
  expect(routine(WARRIORS)).toBeUndefined()
  // The Cryptek is marked standing again: it rejoins the Warriors, who keep their clear rather than the unit's old routine.
  stand(CRYPTEK)
  expect([routine(WARRIORS), routine(CRYPTEK)]).toEqual([undefined, undefined])
  end()
})

it('keeps the routine the rejoined unit showed when the Noble who picked it falls (#3320)', () => {
  const { routine, choose, fall, stand, end } = table('roster:restore-then-loss')
  choose(WARRIORS, ['Strike Routine'])
  // The Warriors fall, and the Noble, on its own, picks Guard Routine.
  fall(WARRIORS)
  choose(NOBLE, ['Guard Routine'])
  // The Warriors are marked standing again: the whole unit shows Guard Routine.
  stand(WARRIORS)
  expect([routine(WARRIORS), routine(CRYPTEK), routine(NOBLE)]).toEqual([['Guard Routine'], ['Guard Routine'], ['Guard Routine']])
  // The Noble falls: the Warriors and Cryptek keep what the unit showed, not the routine from before the first loss.
  fall(NOBLE)
  expect([routine(WARRIORS), routine(CRYPTEK)]).toEqual([['Guard Routine'], ['Guard Routine']])
  end()
})

it('gives both Leaders the routine the rejoined unit showed when its Warriors fall again', () => {
  const { routine, choose, fall, stand, end } = table('roster:loss-again')
  choose(WARRIORS, ['Strike Routine'])
  fall(WARRIORS)
  choose(NOBLE, ['Guard Routine'])
  // The loss corrected, the unit shows the Noble's routine; recorded again, each Leader starts from that.
  stand(WARRIORS)
  fall(WARRIORS)
  expect([routine(CRYPTEK), routine(NOBLE)]).toEqual([['Guard Routine'], ['Guard Routine']])
  end()
})

it('hands a routine one Leader picked alone to the other Leader once the unit rejoins and the first falls', () => {
  const { routine, choose, fall, stand, end } = table('roster:overlap')
  choose(WARRIORS, ['Strike Routine'])
  // While the Warriors are down, the Cryptek picks Guard Routine; the rejoined unit shows it.
  fall(WARRIORS)
  choose(CRYPTEK, ['Guard Routine'])
  stand(WARRIORS)
  // The Cryptek falls: the Warriors and Noble, who never shared a group with it alone, keep what the unit showed.
  fall(CRYPTEK)
  expect([routine(WARRIORS), routine(NOBLE)]).toEqual([['Guard Routine'], ['Guard Routine']])
  end()
})

it('offers no choice from a unit once it is destroyed', () => {
  const { rules, fall, stand, end } = table('roster:fallen-source')
  expect(rules(WARRIORS)).toEqual(['Routines', 'Rites'])
  fall(CRYPTEK)
  expect(rules(WARRIORS)).toEqual(['Routines'])
  stand(CRYPTEK)
  expect(rules(WARRIORS)).toEqual(['Routines', 'Rites'])
  end()
})
