import type { Command } from '../core/battle'
import { user } from '../db/authSchema'
import type { AppDatabase } from '../db/database'

/** The status and words of a refusal the service throws as a `Response`, or null when it refuses nothing. */
export const refusal = (pending: Promise<unknown>) =>
  pending.then(
    () => null,
    async (thrown: Response) => ({ status: thrown.status, text: await thrown.text() }),
  )

export const configure = (settings: Partial<Extract<Command, { kind: 'configure-battle' }>> = {}): Command => ({
  kind: 'configure-battle',
  limit: 2000,
  missionPackId: null,
  terrainLayoutId: null,
  twistId: null,
  teamBattle: false,
  playerCount: 2,
  clockLimitMinutes: null,
  ...settings,
})

/** Verified accounts for these players, by name. */
export async function seedAccounts(database: AppDatabase, ids: Record<string, string>) {
  const now = new Date()
  await database.insert(user).values(
    Object.entries(ids).map(([name, id]) => ({
      id,
      name,
      email: `${id}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    })),
  )
}
