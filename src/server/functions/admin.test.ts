import { beforeEach, expect, it, vi } from 'vitest'
import { adminUsers, deleteUserAsAdmin, heldCollectionPhotos } from './admin'

vi.mock('@tanstack/react-start', () => {
  // Checks what a caller sends as the real one does, before the handler sees it.
  const builder = (schema?: { parse: (data: unknown) => unknown }) => ({
    validator: (next: typeof schema) => builder(next),
    handler: (handler: (input?: { data: unknown }) => unknown) => async (input?: { data: unknown }) =>
      handler(schema && input ? { data: schema.parse(input.data) } : input),
  })
  return { createServerFn: () => builder() }
})
vi.mock('../rpc', () => ({ rpc: (work: () => unknown) => work(), mutationRpc: (work: () => unknown) => work() }))
const { requireAdmin, readUsers, deleteUser, readHeld } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  readUsers: vi.fn(),
  deleteUser: vi.fn(),
  readHeld: vi.fn(),
}))
vi.mock('../playerSession', () => ({ requireAdmin }))
beforeEach(() => void requireAdmin.mockResolvedValue('admin'))
vi.mock('../app', () => ({
  app: () => ({
    repository: { adminUsers: readUsers },
    auth: { deleteUserAsAdmin: deleteUser },
    telemetry: { posthog: { capture: () => {} } },
    collectionPhotos: { held: readHeld },
    // As without the tree: the simulator's shelves hold only what VS Data defines, and the collection files every datasheet.
    collectionUnitsFor: async () => [
      { catalogueId: 'necrons', name: 'Necrons', units: [{ id: 'warriors', slug: 'necron-warriors', name: 'Necron Warriors' }] },
    ],
    combatUnitsFor: async () => [
      {
        catalogueId: 'necrons',
        name: 'Necrons',
        units: [{ id: 'vs-only-scarabs', slug: 'canoptek-scarab-swarms', name: 'Canoptek Scarab Swarms', vs: { pick: 'scarabs' } }],
      },
    ],
  }),
}))

it('names a held photo’s datasheet as the collection files it', async () => {
  readHeld.mockResolvedValueOnce([{ id: 'photo', entryId: 'warriors' }])
  const held = heldCollectionPhotos as unknown as () => Promise<unknown>
  expect(await held()).toEqual([
    {
      id: 'photo',
      entryId: 'warriors',
      name: 'Necron Warriors',
      sheet: { catalogueId: 'necrons', slug: 'necron-warriors', faction: 'Necrons' },
    },
  ])
})

it('refuses anyone but an administrator the players and reported photos, before reading or deleting anything', async () => {
  vi.clearAllMocks()
  requireAdmin.mockRejectedValue(new Response('admin access required', { status: 403 }))
  const calls = [
    [adminUsers, {}],
    [deleteUserAsAdmin, { userId: 'player' }],
    [heldCollectionPhotos, undefined],
  ] as unknown as [(input: { data: unknown }) => Promise<unknown>, unknown][]
  for (const [call, data] of calls) await expect(call({ data })).rejects.toMatchObject({ status: 403 })
  for (const work of [readUsers, deleteUser, readHeld]) expect(work).not.toHaveBeenCalled()
})
