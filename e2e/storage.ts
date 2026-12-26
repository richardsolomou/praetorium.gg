import { expect, type Page } from '@playwright/test'
import type { LocalState } from '../src/contracts/localState'
import type { Command } from '../src/core/battle'
import { hash, randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { connect, type AppDatabase } from '../src/db/database'
import { realtimePublisher } from '../src/server/realtime'
import { ProductOperator } from '../src/server/productOperator'
import { SHARED_SCOPES } from '../src/server/productOperator/client'
import { sharedCacheAt, type SharedCache } from '../src/server/sharedCache'
import { root } from './stackEnv'

export async function savedWork(page: Page) {
  return page.evaluate(
    () =>
      new Promise<LocalState | null>((resolve, reject) => {
        const opened = indexedDB.open('praetorium-work')
        opened.onerror = () => reject(opened.error)
        opened.onsuccess = () => {
          const database = opened.result
          const request = database.transaction('state').objectStore('state').getAll()
          request.onerror = () => {
            database.close()
            reject(request.error)
          }
          request.onsuccess = () => {
            database.close()
            resolve(request.result.find((entry: { state?: LocalState }) => entry.state)?.state ?? null)
          }
        }
      }),
  )
}

export const guestDraft = (page: Page) => page.evaluate(() => localStorage.getItem('praetorium.guest-draft') ?? '')

/** A device that never saved any work does not pass. */
export async function expectWorkSynced(
  page: Page,
  { timeout, work = savedWork }: { timeout?: number; work?: (page: Page) => Promise<LocalState | null> } = {},
) {
  await expect.poll(async () => (await work(page))?.operations.length, { timeout }).toBe(0)
}

type Value = string | number | boolean | Date | null

const stackServices = async (directory: string) =>
  JSON.parse(await readFile(path.join(directory, 'services.json'), 'utf8')) as NodeJS.ProcessEnv

const databases = new Map<string, Promise<AppDatabase>>()

function stackDatabase(directory = root) {
  let database = databases.get(directory)
  if (!database) {
    database = stackServices(directory).then((services) => connect(services.DATABASE_URL!))
    databases.set(directory, database)
  }
  return database
}

const caches = new Map<string, Promise<SharedCache>>()

function stackCache(directory = root) {
  let cache = caches.get(directory)
  if (!cache) {
    cache = stackServices(directory).then((services) => sharedCacheAt(services.VALKEY_URL!))
    caches.set(directory, cache)
  }
  return cache
}

/** A script that stops its own stack calls this first, or the Valkey client reconnects forever and keeps it from exiting. */
export async function closeStackClients(directory = root) {
  const database = databases.get(directory)
  const cache = caches.get(directory)
  databases.delete(directory)
  caches.delete(directory)
  ;(await cache?.catch(() => undefined))?.close()
  await (await database?.catch(() => undefined))?.$client.end({ timeout: 5 })
}

/** The stack's operator, which invalidates the server's shared answers as the server's own writes do. */
export async function productOperator(directory = root) {
  return new ProductOperator(await stackDatabase(directory), realtimePublisher(await stackServices(directory)), await stackCache(directory))
}

/** A raw write signals nothing, so it drops every shared answer the server holds. */
export const sqlIn =
  (directory: string) =>
  async <T extends Record<string, unknown> = Record<string, unknown>>(parts: TemplateStringsArray, ...values: Value[]): Promise<T[]> => {
    const rows = [...(await (await stackDatabase(directory)).$client<T[]>(parts, ...values))]
    if (!/^\s*SELECT\b/i.test(parts[0])) await (await stackCache(directory)).invalidate(SHARED_SCOPES)
    return rows
  }

export const productSql = sqlIn(root)

/** Written as the server writes it: the newest session of `userId`, under `challenge` for the shell's verifier to collect. */
export async function nativeSignInProof(userId: string, asked: { challenge: string; next: string; provider: string }, directory = root) {
  const id = randomBytes(24).toString('base64url')
  const token = randomBytes(32).toString('base64url')
  // The code the verified https return carries, which collecting the answer also takes.
  const code = randomBytes(32).toString('base64url')
  const sql = sqlIn(directory)
  const [session] = await sql<{ token: string }>`SELECT token FROM session WHERE "userId" = ${userId} ORDER BY "createdAt" DESC LIMIT 1`
  if (!session) throw new Error('The fixture account has no session to hand to the shell.')
  const answer = { action: 'sign-in', ...asked, sessionToken: session.token, userId, returnDigest: hash('sha256', code, 'base64url') }
  await sql`INSERT INTO verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt") VALUES (${randomUUID()}, ${`native-auth:${id}:${hash('sha256', token, 'base64url')}`}, ${JSON.stringify(answer)}, now() + interval '3 minutes', now(), now())`
  return { id, token, code }
}

export const lastPathSegment = (url: string | URL) => new URL(url).pathname.split('/').at(-1)!

export async function userIdFor(email: string, directory = root) {
  const [user] = await sqlIn(directory)<{ id: string }>`SELECT id FROM "user" WHERE email = ${email}`
  if (!user) throw new Error(`No account exists for ${email}.`)
  return user.id
}

type RosterInput = Parameters<ProductOperator['saveRoster']>[0]

export async function seedRoster(
  email: string,
  roster: Omit<RosterInput, 'id' | 'userId' | 'prep' | 'tags' | 'waivedRules' | 'visibility' | 'source' | 'now'> & Partial<RosterInput>,
) {
  const operator = await productOperator()
  const id = roster.id ?? crypto.randomUUID()
  const outcome = await operator.saveRoster({
    id,
    userId: await userIdFor(email),
    prep: null,
    tags: '[]',
    waivedRules: '[]',
    visibility: 'private',
    source: 'editable',
    now: Date.now(),
    printedDefaults: true,
    ...roster,
  })
  return { id, operator, outcome }
}

export async function userIdNamed(name: string, directory = root) {
  const [user] = await sqlIn(directory)<{ id: string }>`SELECT id FROM "user" WHERE name = ${name}`
  if (!user) throw new Error(`No account is named ${name}.`)
  return user.id
}

export async function battleIdFor(token: string) {
  const [battle] = await productSql<{ id: string }>`SELECT id FROM battles WHERE token = ${token}`
  if (!battle) throw new Error(`No battle has the token ${token}.`)
  return battle.id
}

export async function seatsBySide(battleId: string) {
  const seats = await productSql<{ user_id: string; side: number }>`SELECT user_id, side FROM battle_users WHERE battle_id = ${battleId}`
  return seats.toSorted((left, right) => left.side - right.side).map((seat) => seat.user_id)
}

export async function battleCommands(battleId: string) {
  const rows = await productSql<{
    seq: number
    user_id: string
    body: string
  }>`SELECT seq, user_id, body FROM commands WHERE battle_id = ${battleId}`
  return rows
    .toSorted((left, right) => left.seq - right.seq)
    .map((row) => ({ seq: row.seq, by: row.user_id, body: JSON.parse(row.body) as Command }))
}

/**
 * Unchecked, so a journey can write a game no rules would accept; the summary and standings follow as after a player's command.
 */
export async function appendCommand(battleId: string, by: string, body: object) {
  for (let attempt = 1; ; attempt += 1) {
    const seq =
      Math.max(...(await productSql<{ seq: number }>`SELECT seq FROM commands WHERE battle_id = ${battleId}`).map((row) => row.seq)) + 1
    try {
      await productSql`INSERT INTO commands (key, battle_id, seq, user_id, at, body) VALUES (${JSON.stringify([battleId, seq])}, ${battleId}, ${seq}, ${by}, ${Date.now() + seq}, ${JSON.stringify(body)})`
      break
    } catch (error) {
      if (attempt >= 5 || !String(error).includes('duplicate key value')) throw error
    }
  }
  await productSql`DELETE FROM battle_summaries WHERE battle_id = ${battleId}`
  await productSql`WITH last AS (SELECT coalesce(max(revision), 0) + 1 AS revision FROM battle_changes) INSERT INTO battle_changes (battle_id, revision) SELECT ${battleId}, revision FROM last ON CONFLICT (battle_id) DO UPDATE SET revision = excluded.revision`
  await (await productOperator()).refreshBattleSummaries()
}

export async function battleLog(page: Page) {
  const id = await battleIdFor(lastPathSegment(page.url()))
  const begun = (await battleCommands(id)).map(({ body }) => body).find((body) => body.kind === 'begin-battle')
  if (!begun?.firstPlayerId) throw new Error('Battle did not start')
  const [second] = await productSql<{
    user_id: string
  }>`SELECT user_id FROM battle_users WHERE battle_id = ${id} AND user_id <> ${begun.firstPlayerId}`
  if (!second) throw new Error('Battle seats are incomplete')
  return {
    id,
    first: begun.firstPlayerId,
    second: second.user_id,
    append: (by: string, body: object) => appendCommand(id, by, body),
  }
}
