// @vitest-environment happy-dom
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { saveRosterSchema } from '../../contracts/schemas'
import { emptyLocalState } from '../../contracts/localState'

const mocks = vi.hoisted((): { state: unknown; client: unknown } => {
  window.history.replaceState(null, '', '/rosters/army')
  return { state: undefined, client: undefined }
})
vi.mock('../../server/functions', () => ({}))
vi.mock('./actionFunctions', () => ({}))
vi.mock('./construction', () => ({ builtConstruction: () => null, localConstruction: () => null, hasLocalConstruction: () => false }))
vi.mock('./localRuntime', () => ({
  localClient: () => mocks.client,
  localOwner: () => ({ id: 'alice' }),
  localEngine: () => ({ storage: { read: async () => mocks.state } }),
}))
import { projectLocalState } from './rosterFunctions'

it('keeps the copy the server drew until the roster page hydrates, then shows the edit still waiting to sync', async () => {
  const roster = {
    ...saveRosterSchema.parse({
      name: 'Synced',
      catalogueId: 'cat',
      detachmentIds: [],
      disposition: null,
      limit: 2000,
      picks: [],
      prep: null,
    }),
    id: 'army',
    updatedAt: 1,
  }
  const state = emptyLocalState('alice')
  state.documents['roster:army'] = { data: { ...roster, name: 'Edited', updatedAt: 2 }, serverVersion: 1 }
  state.operations = [{ id: 'save', kind: 'saveRoster', input: {}, resource: 'roster:army', createdAt: 2, status: 'pending' }]
  const client = new QueryClient()
  Object.assign(mocks, { state, client })
  const queryKey = ['roster-access', 'army']
  const shown = () => client.getQueryData<{ roster: { name: string } }>(queryKey)?.roster.name
  client.setQueryData(queryKey, { roster })

  projectLocalState(state)
  expect(shown()).toBe('Synced')

  const leave = new QueryObserver(client, { queryKey, enabled: false }).subscribe(() => {})
  await vi.waitFor(() => expect(shown()).toBe('Edited'))
  leave()
})
