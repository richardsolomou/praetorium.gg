import { expect, it } from 'vitest'
import type { AccountRepository } from '../accountRepository'
import type { LoadedRules } from '../../shared/rules'
import type { ProductOperator } from '../productOperator'
import type { RepositoryPort } from '../productRepository'
import { SealedEventService } from '../services/sealedEventService'
import { RepositoryArea } from './area'
import { withSealedEvents } from './sealedEvents'

/** A private group's game, as anyone reaches it from one of its public battles: by the game's token alone. */
const record = {
  kind: 'group',
  token: 'invite',
  tournament: null,
  group: { token: 'invite', name: 'Group' },
  event: { token: 'game', format: '1v1', rosterLimit: 2000, revealedAt: 1, revealedBy: null, teamSize: null, teamScoring: null },
  privateTo: ['member'],
  organizerIds: [],
  entries: [],
  teams: [],
  teamWarlords: [],
  pairings: [],
  squads: [],
  squadMatches: [],
  squadPicks: [],
  battlefields: [],
}

const repository = new (withSealedEvents(RepositoryArea))(
  { profilesByIds: async () => new Map() } as unknown as AccountRepository,
  { sealedEventByToken: async () => record } as unknown as ProductOperator,
)

it('opens a private group’s game to its members alone', async () => {
  const opens = (viewerId: string | null) => repository.sealedEventByToken('game', viewerId).then(Boolean)
  expect([await opens('member'), await opens('stranger'), await opens(null)]).toEqual([true, false, false])
})

it('opens a private group’s revealed lists to its members alone', async () => {
  const opens = (viewerId: string | null) => repository.sealedRosters('game', undefined, viewerId).then(Boolean)
  expect([await opens('member'), await opens('stranger'), await opens(null)]).toEqual([true, false, false])
})

it('offers a private group’s table battlefields to its members alone', async () => {
  const service = new SealedEventService(repository as unknown as RepositoryPort, () => 1, { notify: () => {} })
  const rules = { terrainLayouts: [], missions: new Map() } as unknown as LoadedRules
  const reads = (viewerId: string | null) => service.tableBattlefields('game', undefined, viewerId, 0, 0, null, rules)
  expect(await reads('member')).toEqual({ matchupIds: [], options: [] })
  for (const viewerId of ['stranger', null]) await expect(reads(viewerId)).rejects.toMatchObject({ status: 404 })
  // Setting one tells a stranger nothing about what would fit the table, where a member learns that nothing does.
  const rolls = (viewerId: string) => service.setTableBattlefield('game', 'game', viewerId, 0, 0, null, 'roll', rules)
  await expect(rolls('member')).rejects.toMatchObject({ status: 409 })
  await expect(rolls('stranger')).rejects.toMatchObject({ status: 404 })
})
