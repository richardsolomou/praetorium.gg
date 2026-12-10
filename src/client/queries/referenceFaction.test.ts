import { QueryClient } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { cachedFaction, factionIndexQuery, factionQuery, loadReferenceFaction } from './references'
import type { faction, factionIndex } from '../../server/functions'

const current: NonNullable<Awaited<ReturnType<typeof faction>>> = {
  id: 'book',
  slug: 'adeptus-custodes',
  baseCatalogueId: 'book',
  displayName: 'Adeptus Custodes',
  name: 'Adeptus Custodes',
  bookNames: [],
  vsFaction: null,
  icon: null,
  edition: null,
  isDefault: true,
  references: [],
  detachments: [],
  armyRules: [],
  referenceDetachmentIds: [],
}

it('makes a readable faction load available to components keyed by its catalogue ID', async () => {
  const client = new QueryClient()
  const index: NonNullable<Awaited<ReturnType<typeof factionIndex>>> = { revision: 'rev', factions: [current] }
  client.setQueryData(factionIndexQuery().queryKey, index)
  client.setQueryData(factionQuery(current.slug).queryKey, current)

  await loadReferenceFaction(client, current.slug)

  expect(client.getQueryData(factionQuery(current.id).queryKey)).toBe(current)
  client.clear()
})

it('finds a faction read by catalogue id from its route slug', () => {
  const client = new QueryClient()
  client.setQueryData(factionQuery(current.id).queryKey, current)

  expect(cachedFaction(client, 'adeptus-custodes')).toBe(current)
})
