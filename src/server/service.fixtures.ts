import type { Command } from '../core/battle'
import { user } from '../db/authSchema'
import type { AppDatabase } from '../db/database'
import { AccountRepository } from './accountRepository'
import type { Signals } from './product/runtime'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { PraetoriumService } from './service'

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

/** The service on the real store of `database`, and the notices it sends. It draws `randomIndex` of what it picks from. */
export function serviceOn(
  database: AppDatabase,
  { randomIndex = () => 0, publish }: { randomIndex?: (limit: number) => number; publish?: (signals: Signals) => void } = {},
) {
  const operator = new ProductOperator(database, publish)
  const repository = new ProductRepository(new AccountRepository(database), operator)
  const notices: unknown[] = []
  const service = new PraetoriumService(repository, () => Date.now(), randomIndex, {
    notify: (sent: readonly unknown[]) => void notices.push(...sent),
  })
  return { operator, repository, service, notices }
}
