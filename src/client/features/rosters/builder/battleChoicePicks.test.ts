import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { type BattleChoicePicks, type PicksBattle, unitPicksOf, withUnitPicks } from '../../../../core/battleChoicePicks'
import { battleChoicesQuery } from '../../../queries'

it('shows a part’s pick saved again after an older client’s whole-unit pick, though only the keys’ order changed', () => {
  // A Leader (1) attached to its Bodyguard (0), which falls at seq 5, so the Leader stands alone.
  const fielded = [{}, { attachedTo: 0 }]
  const battle: PicksBattle = { fielded, fielding: 1, changes: [[5]] }
  const alone = [{}, {}]
  // An older client picked for the whole unit after the Leader picked for itself, so the Leader's key is older.
  const stored: BattleChoicePicks = { army: {}, lineUp: '', units: { '[1]@1/5:Order': ['Take Aim!'], '0:Order': ['Move! Move! Move!'] } }
  const client = new QueryClient()
  const query = battleChoicesQuery('roster:list')
  // The screen reads the picks through an observer, which gives the cached query its options.
  const screen = new QueryObserver(client, query)
  client.setQueryData(query.queryKey, stored)

  // The Leader picks the same Order again, as the screen saves it.
  const saved: BattleChoicePicks = { ...stored, units: withUnitPicks(stored.units, alone, 1, 'Order', ['Take Aim!'], battle) }
  client.setQueryData(query.queryKey, saved)
  expect(unitPicksOf(client.getQueryData(query.queryKey)!.units, alone, 1, 'Order', battle)).toEqual(['Take Aim!'])
  screen.destroy()
})
