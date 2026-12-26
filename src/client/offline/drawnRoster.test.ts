import { QueryClient } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { emptyLocalState } from '../../contracts/localState'
import { saveRosterSchema } from '../../contracts/schemas'
import { rosterAccessKey } from '../queries/queryKeys'
import { savingAtOnce } from './localState.fixtures'

const mocks = vi.hoisted(() => {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: false })
  vi.stubGlobal('location', { pathname: '/rosters/army' })
  return { storage: vi.fn() }
})
vi.mock('../../server/functions', () => ({}))
vi.mock('../../server/functions/offline', () => ({ syncRoster: vi.fn(), syncAction: vi.fn(), syncBattleCommand: vi.fn() }))
vi.mock('./localStorage', () => ({ localStateStorage: () => savingAtOnce(mocks.storage()) }))
vi.mock('./construction', () => ({ builtConstruction: () => null, localConstruction: () => null, hasLocalConstruction: () => false }))
vi.mock('../nativeBridge', () => ({ nativeBridgeVersion: () => undefined }))
import { configureLocalRuntime } from './localRuntime'
import { saveRoster } from './rosterFunctions'

it('builds the first edit of a page the server drew on the version it drew, over an older copy on the device', async () => {
  const draft = saveRosterSchema.parse({
    id: 'army',
    name: 'Renamed elsewhere',
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 2000,
    picks: [],
    prep: null,
  })
  let state = emptyLocalState('alice')
  state.documents['roster:army'] = { data: { ...draft, name: 'Older', createdAt: 1, updatedAt: 1 }, serverVersion: 1 }
  mocks.storage.mockReturnValue({
    read: async () => state,
    change: async (update: (current: typeof state) => typeof state) => (state = update(state)),
  })
  const client = new QueryClient()
  client.setQueryData(['me'], { id: 'alice' })
  client.setQueryData(rosterAccessKey('army'), { editable: true, roster: { ...draft, createdAt: 1, updatedAt: 2 } })
  configureLocalRuntime(client, () => {})

  await saveRoster({ data: { ...draft, limit: 1000 } })
  expect(state.documents['roster:army']!.serverVersion).toBe(2)
})
