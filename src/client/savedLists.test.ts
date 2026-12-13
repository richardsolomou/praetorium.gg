import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { savedListKeysQuery } from './queries'
import { undoSavedKey, writeSavedKey } from './savedLists'

const list = { source: 'community', id: 'list' } as const
const keys = (client: QueryClient) => client.getQueryData<string[]>(savedListKeysQuery().queryKey)

describe('a failed save', () => {
  it('turns its key back while the cache still holds what it wrote', () => {
    const client = new QueryClient()
    client.setQueryData(savedListKeysQuery().queryKey, ['community:other'])
    const written = writeSavedKey(client, list, true)
    expect(keys(client)).toEqual(['community:other', 'community:list'])

    undoSavedKey(client, list, true, written)

    expect(keys(client)).toEqual(['community:other'])
  })

  it('leaves another account’s keys alone, even when they match what it wrote', () => {
    const client = new QueryClient()
    const written = writeSavedKey(client, list, true)
    // Sign-out removes the keys (reconcileAppAccount), and the next account's load happens to be equal.
    client.removeQueries({ queryKey: savedListKeysQuery().queryKey })
    client.setQueryData(savedListKeysQuery().queryKey, ['community:list'])

    undoSavedKey(client, list, true, written)

    expect(keys(client)).toEqual(['community:list'])
  })
})
