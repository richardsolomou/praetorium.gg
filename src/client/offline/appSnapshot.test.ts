import { QueryClient } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { MAX_APP_SNAPSHOT_BYTES, parseAppSnapshot } from '../../contracts/appSnapshot'
import { captureAppSnapshot, restoreAppSnapshot, reconcileAppAccount } from './appSnapshot'

it('restores the saved home and paginated battles before a network request is needed', () => {
  const first = new QueryClient()
  first.setQueryData(['me'], { id: 'alice', impersonatedBy: null })
  first.setQueryData(['home-rosters'], { count: 1, rosters: [{ name: 'My army' }] })
  first.setQueryData(['battles'], { pages: [{ battles: [{ token: 'game' }] }], pageParams: [null] })
  const reopened = new QueryClient()
  restoreAppSnapshot(reopened, captureAppSnapshot(first)!)
  expect(reopened.getQueryData(['battles'])).toEqual({ pages: [{ battles: [{ token: 'game' }] }], pageParams: [null] })
})

it('leaves out a saved response once a refresh grows it past the size limit', () => {
  const client = new QueryClient()
  client.setQueryData(['me'], { id: 'alice', impersonatedBy: null })
  client.setQueryData(['home-rosters'], { rosters: [] })
  captureAppSnapshot(client)
  client.setQueryData(['home-rosters'], { rosters: ['x'.repeat(MAX_APP_SNAPSHOT_BYTES)] })
  expect(captureAppSnapshot(client)!.queries.map((query) => query.key)).toEqual([['me']])
})

it('does not persist account methods, sessions, administration or mutation state', () => {
  const client = new QueryClient()
  client.setQueryData(['me'], { id: 'alice', impersonatedBy: null })
  for (const key of ['account-methods', 'admin', 'sign-in-options', 'friend-invite']) client.setQueryData([key], 'secret')
  expect(captureAppSnapshot(client)!.queries.map((query) => query.key)).toEqual([['me']])
})

it('rejects a snapshot whose private data belongs to another account', () => {
  expect(parseAppSnapshot({ version: 1, owner: 'bob', queries: [{ key: ['me'], data: { id: 'alice' }, updatedAt: 1 }] })).toBeNull()
})

it('restores a snapshot an earlier release saved with reference queries, leaving those to the download', () => {
  const saved = {
    version: 1,
    owner: 'alice',
    queries: [
      { key: ['me'], data: { id: 'alice' }, updatedAt: 1 },
      { key: ['home-rosters'], data: [], updatedAt: 1 },
      { key: ['reference-changes', 'datasheet', 'necrons', 'warriors'], data: [], updatedAt: 1 },
    ],
  }
  expect(parseAppSnapshot(saved)?.queries.map((query) => query.key[0])).toEqual(['me', 'home-rosters'])
})

it('restores a snapshot an earlier release saved with the retired battle audience, dropping that query', () => {
  const saved = {
    version: 1,
    owner: 'alice',
    queries: [
      { key: ['me'], data: { id: 'alice' }, updatedAt: 1 },
      { key: ['battle-audience'], data: 'friends', updatedAt: 1 },
    ],
  }
  expect(parseAppSnapshot(saved)?.queries.map((query) => query.key[0])).toEqual(['me'])
})

it('restores a snapshot an earlier release saved with the retired text sources, dropping that query', () => {
  const saved = {
    version: 1,
    owner: 'alice',
    queries: [
      { key: ['me'], data: { id: 'alice' }, updatedAt: 1 },
      { key: ['text-sources'], data: {}, updatedAt: 1 },
    ],
  }
  expect(parseAppSnapshot(saved)?.queries.map((query) => query.key[0])).toEqual(['me'])
})

it('does not save an impersonated account', () => {
  const client = new QueryClient()
  client.setQueryData(['me'], { id: 'alice', impersonatedBy: 'admin' })
  expect(captureAppSnapshot(client)).toBeNull()
})

it('removes previous private queries when the server reports another account', () => {
  const client = new QueryClient()
  client.setQueryData(['me'], { id: 'alice' })
  client.setQueryData(['home-rosters'], { rosters: ['Alice army'] })
  client.setQueryData(['rule-index'], { documents: ['Core rules'] })
  reconcileAppAccount(client, { id: 'bob' })
  expect(client.getQueryData(['home-rosters'])).toBeUndefined()
})

it('keeps the public reference when an account signs out', () => {
  const client = new QueryClient()
  client.setQueryData(['me'], { id: 'alice' })
  client.setQueryData(['rule-index'], { documents: ['Core rules'] })
  reconcileAppAccount(client, null)
  expect(client.getQueryData(['rule-index'])).toEqual({ documents: ['Core rules'] })
})

it('never restores an older saved response over fresher server data', () => {
  const client = new QueryClient()
  client.setQueryData(['me'], { id: 'alice' }, { updatedAt: 10 })
  client.setQueryData(['home-rosters'], 'New army', { updatedAt: 20 })
  restoreAppSnapshot(client, { version: 1, owner: 'alice', queries: [{ key: ['home-rosters'], data: 'Old army', updatedAt: 1 }] })
  expect(client.getQueryData(['home-rosters'])).toBe('New army')
})

it('keeps the last successful data after a background refresh fails', async () => {
  const client = new QueryClient()
  client.setQueryData(['me'], { id: 'alice' })
  client.setQueryData(['home-rosters'], 'My army')
  await client.query({ queryKey: ['home-rosters'], staleTime: 0, queryFn: () => Promise.reject(new Error('Offline')) }).catch(() => {})
  expect(captureAppSnapshot(client)!.queries.find((query) => query.key[0] === 'home-rosters')?.data).toBe('My army')
})

it('drops in-flight responses from the previous account', async () => {
  const client = new QueryClient()
  client.setQueryData(['me'], { id: 'alice' })
  let resolve!: (data: string) => void
  const fetching = client
    .query({
      queryKey: ['home-rosters'],
      queryFn: () =>
        new Promise<string>((done) => {
          resolve = done
        }),
    })
    .catch(() => {})
  reconcileAppAccount(client, { id: 'bob' })
  resolve('Alice army')
  await fetching
  expect(client.getQueryData(['home-rosters'])).toBeUndefined()
})

it('clears non-persisted private reads as well as saved ones on account changes', () => {
  const client = new QueryClient()
  client.setQueryData(['me'], { id: 'alice' })
  client.setQueryData(['admin', 'sessions'], 'Alice sessions')
  reconcileAppAccount(client, null)
  expect(client.getQueryData(['admin', 'sessions'])).toBeUndefined()
})

it('restores even a just-saved response as one to fetch again, since a write before the page closed may not be in it', () => {
  const saved = new QueryClient()
  saved.setQueryData(['me'], { id: 'alice' })
  saved.setQueryData(['saved-roster-page', 'army'], { points: 0 })
  const opened = new QueryClient()
  restoreAppSnapshot(opened, parseAppSnapshot(JSON.parse(JSON.stringify(captureAppSnapshot(saved))))!)
  expect(opened.getQueryState(['saved-roster-page', 'army'])?.isInvalidated).toBe(true)
})

const savedRoster = (updatedAt: number, picks: unknown[]) => ({
  version: 1 as const,
  owner: 'alice',
  queries: [
    { key: ['me'], data: { id: 'alice' }, updatedAt: 1 },
    { key: ['roster-access', 'army'], data: { roster: { id: 'army', updatedAt, picks } }, updatedAt: 5 },
  ],
})

it('leaves out a saved roster older than the copy this device saved since', () => {
  const client = new QueryClient()
  restoreAppSnapshot(client, savedRoster(1, []), { 'roster:army': { data: { id: 'army', updatedAt: 2 }, serverVersion: 2 } })
  expect(client.getQueryData(['roster-access', 'army'])).toBeUndefined()
})

it('takes back a saved roster it restored before this device saved a newer copy', () => {
  const client = new QueryClient()
  const snapshot = savedRoster(1, [])
  restoreAppSnapshot(client, snapshot)
  restoreAppSnapshot(client, snapshot, { 'roster:army': { data: { id: 'army', updatedAt: 2 }, serverVersion: 2 } })
  expect(client.getQueryData(['roster-access', 'army'])).toBeUndefined()
})

it('restores the settings this device saved rather than an older saved screen of them', () => {
  const client = new QueryClient()
  const snapshot = {
    version: 1 as const,
    owner: 'alice',
    queries: [
      { key: ['me'], data: { id: 'alice' }, updatedAt: 1 },
      { key: ['player-defaults'], data: { rosterVisibility: 'private' }, updatedAt: 5 },
    ],
  }
  restoreAppSnapshot(client, snapshot, { 'query:["player-defaults"]': { data: { rosterVisibility: 'public' }, serverVersion: null } })
  expect(client.getQueryData(['player-defaults'])).toEqual({ rosterVisibility: 'public' })
})

it("opens a roster an older release saved in its snapshot as an older app's copy, so the builder's saves say so", () => {
  const roster = { id: 'army', updatedAt: 1, picks: [{ entryId: 'captain' }] }
  const saved = {
    version: 1,
    owner: 'alice',
    queries: [
      { key: ['me'], data: { id: 'alice' }, updatedAt: 1 },
      { key: ['roster-access', 'army'], data: { roster, editable: true }, updatedAt: 5 },
      { key: ['roster-bootstrap', 'army'], data: { roster, editable: true, changes: [] }, updatedAt: 5 },
    ],
  }
  const client = new QueryClient()
  restoreAppSnapshot(client, parseAppSnapshot(saved)!)
  expect([client.getQueryData(['roster-access', 'army']), client.getQueryData(['roster-bootstrap', 'army'])]).toMatchObject([
    { olderCopy: true },
    { olderCopy: true },
  ])
})

it('opens a device copy a release before this one left in its snapshot as one without the abilities taken away', () => {
  const roster = { id: 'army', updatedAt: 1, picks: [{ entryId: 'captain' }], customUnits: true }
  const saved = {
    version: 1,
    owner: 'alice',
    queries: [
      { key: ['me'], data: { id: 'alice' }, updatedAt: 1 },
      { key: ['roster-access', 'army'], data: { roster, editable: true, olderCopy: false }, updatedAt: 5 },
    ],
  }
  const client = new QueryClient()
  restoreAppSnapshot(client, parseAppSnapshot(saved)!)
  expect(client.getQueryData(['roster-access', 'army'])).toMatchObject({ olderCopy: 'removed' })
})

it("restores a roster this release read from the server as no older app's copy", () => {
  const saved = new QueryClient()
  saved.setQueryData(['me'], { id: 'alice' })
  saved.setQueryData(['roster-access', 'army'], { roster: { id: 'army', updatedAt: 1, picks: [] }, editable: true })
  const opened = new QueryClient()
  restoreAppSnapshot(opened, parseAppSnapshot(JSON.parse(JSON.stringify(captureAppSnapshot(saved))))!)
  expect(opened.getQueryData(['roster-access', 'army'])).toMatchObject({ olderCopy: false })
})
