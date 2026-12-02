import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { localAuthDatabase } from '../src/server/localAuthDatabase'
import { createSqliteAuth } from '../src/server/sqliteAuth'
import { importAuthSqlite } from './nodeAuthSqlite'
import { previewAccountId, seedPreview } from './seedPreview'
import { PREVIEW_PLAYER_NAME } from './lib/previewPeople'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('refuses to seed without the hosted storage configuration', async () => {
  vi.stubEnv('PRAETORIUM_SEED_PREVIEW', 'true')
  vi.stubEnv('SPACETIME_URL', '')
  await expect(seedPreview()).rejects.toThrow('Preview seed requires SpacetimeDB and auth configuration')
})

it('recreates preview accounts with the same IDs in a fresh auth database', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'praetorium-preview-accounts-'))
  const ids: string[] = []
  try {
    for (const name of ['first', 'replacement']) {
      const file = path.join(directory, `${name}.sqlite`)
      await importAuthSqlite(path.resolve('drizzle-auth/0000_curly_gambit.sql'), file)
      const local = localAuthDatabase(file)
      try {
        const auth = createSqliteAuth(local.database, 'preview-auth-test-secret', {
          environment: {
            APP_URL: 'https://pr-599.praetorium.gg',
            AUTH_RATE_LIMIT: 'off',
            SPACETIME_AUDIENCE: 'praetorium-pr-599',
          },
          userIdForNewAccount: (email) => previewAccountId('praetorium-pr-599', email),
          deleteUserData: async () => {},
          revokeSessionAccess: async () => {},
          storeSocialAvatar: async () => null,
          updateProfile: async (data) => ({ ok: true, data }),
        })
        const created = await auth.api.signUpEmail({
          body: { email: 'preview@praetorium.gg', password: 'preview-preview-preview', name: PREVIEW_PLAYER_NAME },
        })
        ids.push(created.user.id)
      } finally {
        local.client.close()
      }
    }
    expect(ids[1]).toBe(ids[0])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

it.each(['praetorium-production', 'praetorium-staging', 'praetorium'])(
  'never clears the preview accounts of %s when SpacetimeDB cannot confirm a write',
  async (database) => {
    const directory = await mkdtemp(path.join(tmpdir(), 'praetorium-preview-wipe-'))
    const file = path.join(directory, 'auth.sqlite')
    await importAuthSqlite(path.resolve('drizzle-auth/0000_curly_gambit.sql'), file)
    for (const [name, value] of Object.entries({
      PRAETORIUM_SEED_PREVIEW: 'true',
      SPACETIME_URL: 'http://127.0.0.1:3999',
      SPACETIME_DATABASE: database,
      SPACETIME_AUDIENCE: database,
      SPACETIME_OPERATOR_TOKEN: 'operator',
      APP_URL: 'http://127.0.0.1:8799',
      AUTH_SECRET: 'preview-wipe-test-secret',
      AUTH_RATE_LIMIT: 'off',
      AUTH_SQLITE_PATH: file,
    }))
      vi.stubEnv(name, value)
    const called: string[] = []
    vi.stubGlobal('fetch', async (input: URL | RequestInfo) => {
      called.push(input instanceof Request ? input.url : input.toString())
      return new Response('durability confirmation timed out; outcome unknown, do not retry without deduplication', { status: 500 })
    })
    try {
      await expect(seedPreview(new Map())).rejects.toThrow('outcome unknown')
      expect(called.filter((url) => url.endsWith('/call/delete_user_data'))).toEqual([])
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  },
)
