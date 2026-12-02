import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { eq, inArray } from 'drizzle-orm'
import { expect, it, vi } from 'vitest'
import type { Roster } from '../src/core/battle'
import { account as authAccount, user } from '../src/db/authSchema'
import { SqliteAccountRepository } from '../src/server/accountRepository'
import { localAuthDatabase } from '../src/server/localAuthDatabase'
import { SpacetimeOperator } from '../src/server/spacetimeOperator'
import { SpacetimeRepository } from '../src/server/spacetimeRepository'
import { importAuthSqlite } from './nodeAuthSqlite'
import { PREVIEW_ACCOUNTS, PREVIEW_EMAIL, seedPreview } from './seedPreview'

const url = process.env.SPACETIME_TEST_URL
const databaseName = process.env.SPACETIME_TEST_DATABASE
const token = process.env.SPACETIME_TEST_OPERATOR_TOKEN

it.skipIf(!url || !databaseName || !token)(
  'seeds the same SpacetimeDB preview after an unconfirmed write partway through a league and after replacing its SQLite auth store',
  { timeout: 180_000 },
  async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'praetorium-preview-spacetime-'))
    const sqlitePath = path.join(directory, 'auth.sqlite')
    const replacementPath = path.join(directory, 'replacement.sqlite')
    await importAuthSqlite(path.resolve('drizzle-auth/0000_curly_gambit.sql'), sqlitePath)
    await importAuthSqlite(path.resolve('drizzle-auth/0000_curly_gambit.sql'), replacementPath)
    const local = localAuthDatabase(sqlitePath)
    const replacement = localAuthDatabase(replacementPath)
    const snapshots = new Map(
      PREVIEW_ACCOUNTS.flatMap((account) =>
        account.rosters.map((saved) => {
          const snapshot: Roster = {
            id: saved.id,
            name: saved.name,
            text: `${saved.limit} pts`,
            built: {
              catalogueId: saved.catalogueId,
              revision: 'preview-test',
              limit: saved.limit,
              detachment: null,
              disposition: saved.disposition,
              units: [
                {
                  key: `${saved.id}-character`,
                  name: `${saved.name} character`,
                  points: 100,
                  models: 1,
                  group: 'character',
                  warlord: true,
                  warlordEligible: true,
                },
              ],
            },
          }
          return [saved.id, snapshot] as const
        }),
      ),
    )
    try {
      vi.stubEnv('SPACETIME_URL', url)
      vi.stubEnv('SPACETIME_DATABASE', databaseName)
      vi.stubEnv('SPACETIME_OPERATOR_TOKEN', token)
      vi.stubEnv('APP_URL', 'http://127.0.0.1:8799')
      vi.stubEnv('SPACETIME_AUDIENCE', 'praetorium-auth-proof')
      vi.stubEnv('AUTH_SECRET', 'praetorium-disposable-preview-secret')
      vi.stubEnv('AUTH_RATE_LIMIT', 'off')
      vi.stubEnv('PRAETORIUM_SEED_PREVIEW', 'true')
      vi.stubEnv('AUTH_SQLITE_PATH', sqlitePath)
      const forward = globalThis.fetch
      let unconfirmed = false
      // SpacetimeDB applies the league's draw, the first of its writes, but can't confirm in time that it reached disk.
      vi.stubGlobal('fetch', async (input: URL | RequestInfo, init?: RequestInit) => {
        const response = await forward(input, init)
        const called = input instanceof Request ? input.url : input.toString()
        const command = called.endsWith('/call/group_command')
          ? (JSON.parse(JSON.parse(init?.body as string)[0]) as { op: string; token: string })
          : null
        if (unconfirmed || command?.op !== 'league-draw' || command.token !== 'preview-group') return response
        unconfirmed = true
        return new Response(
          'The module instance encountered a fatal error: durability confirmation timed out; outcome unknown, do not retry without deduplication: deadline has elapsed',
          { status: 500 },
        )
      })
      await seedPreview(snapshots)
      vi.unstubAllGlobals()
      expect(unconfirmed).toBe(true)
      await seedPreview(snapshots)
      vi.stubEnv('AUTH_SQLITE_PATH', replacementPath)
      await seedPreview(snapshots)
      const accounts = new SqliteAccountRepository(local.database)
      const product = new SpacetimeOperator(url!, databaseName!, token!)
      const repository = new SpacetimeRepository(accounts, product)
      const database = local.database
      const [preview] = await database.select({ id: user.id }).from(user).where(eq(user.email, PREVIEW_EMAIL))
      if (!preview) throw new Error('Preview account missing')
      expect((await repository.adminUsers({ pageSize: 50 })).users.find((row) => row.id === preview.id)?.rosterCount).toBe(41)
      expect((await repository.sealedEventByToken('preview-tournament-doubles', preview.id))?.entries).toHaveLength(4)
      expect((await repository.battleHistoryByToken('preview-tournament-battle-duel'))?.players).toHaveLength(2)
      expect((await repository.battleByToken('preview-group-league-battle'))?.players).toHaveLength(2)
      const replacementRepository = new SpacetimeRepository(new SqliteAccountRepository(replacement.database), product)
      expect((await replacementRepository.battleByToken('preview-casual-incursion'))?.players).toHaveLength(2)
      expect(await product.practiceOpponentIds()).toEqual(['practice-opponent-1', 'practice-opponent-2', 'practice-opponent-3'])
      const practiceCredentials = await database
        .select({ userId: authAccount.userId })
        .from(authAccount)
        .where(inArray(authAccount.userId, ['practice-opponent-1', 'practice-opponent-2', 'practice-opponent-3']))
      expect(practiceCredentials).toEqual([])
    } finally {
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
      const rows = [
        ...(await local.database.select({ id: user.id }).from(user)),
        ...(await replacement.database.select({ id: user.id }).from(user)),
      ]
      const product = new SpacetimeOperator(url!, databaseName!, token!)
      for (const id of new Set(rows.map((row) => row.id))) await product.deleteUserData(id)
      local.client.close()
      replacement.client.close()
      await rm(directory, { recursive: true, force: true })
    }
  },
)
