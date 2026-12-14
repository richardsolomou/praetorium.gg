import { and, asc, count, desc, eq, exists, gt, inArray, isNull, lt, ne, not, notInArray, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { AppDatabase } from '../db/database'
import { account, discordSupporterGrant, githubSponsor, kofiSupporter, user } from '../db/authSchema'
import { byId, remember } from '../core/collections'
import { DAY_MS } from '../core/listFilter'
import type { GithubSponsor } from './githubSponsors'
import type { DiscordRoleGrant } from './discordSupporterRole'
import type { KofiSupporter } from './kofiSupporters'
import { ADMIN_USER_ROLES, type AdminUser, type AdminUserCountSort, type AdminUserSort, type AdminUsersRequest } from '../admin'

const APP_USE_WINDOW_MS = 30 * DAY_MS

type UnlinkAccountResult =
  | { status: 'removed'; account: { accessToken: string | null; refreshToken: string | null } }
  | { status: 'missing' | 'two-factor' | 'last-method' }

function contains(query: string) {
  return `%${query.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
}

type AdminUserQuery = Partial<Pick<AdminUsersRequest, 'query' | 'role' | 'descending'>>
type AccountSort = Exclude<AdminUserSort, AdminUserCountSort>

const adminUserColumns = {
  id: user.id,
  name: user.name,
  email: user.email,
  image: user.image,
  colour: user.colour,
  role: user.role,
  emailVerified: user.emailVerified,
  twoFactorEnabled: user.twoFactorEnabled,
  createdAt: user.createdAt,
  lastSeenAt: user.lastSeenAt,
}

function adminUserWhere(input: AdminUserQuery, practiceIds: readonly string[]) {
  if (practiceIds.length > 100) throw new Error('Too many practice opponents')
  const query = input.query?.trim().toLowerCase()
  return and(
    practiceIds.length ? notInArray(user.id, [...practiceIds]) : undefined,
    query ? or(sql`${user.name} ilike ${contains(query)} escape '\\'`, sql`${user.email} ilike ${contains(query)} escape '\\'`) : undefined,
    input.role?.length ? inArray(user.role, input.role) : undefined,
  )
}

export class AccountRepository {
  private readonly database: AppDatabase

  constructor(database: AppDatabase) {
    this.database = database
  }

  async userById(id: string) {
    const [row] = await this.database.select().from(user).where(eq(user.id, id)).limit(1)
    return row
  }

  async profileByUserId(id: string) {
    const [row] = await this.database
      .select({ id: user.id, name: user.name, image: user.image, colour: user.colour })
      .from(user)
      .where(eq(user.id, id))
      .limit(1)
    return row
  }

  admins() {
    return this.database.select({ id: user.id, email: user.email }).from(user).where(eq(user.role, 'admin'))
  }

  async isAdmin(id: string) {
    const [row] = await this.database.select({ role: user.role }).from(user).where(eq(user.id, id)).limit(1)
    return row?.role === 'admin'
  }

  /** Whether the player has opened the mobile app in the past month; `opening` says this request came from it. */
  async usesApp(userId: string, opening: boolean, now = new Date()) {
    const [row] = await this.database.select({ at: user.lastNativeAppAt }).from(user).where(eq(user.id, userId)).limit(1)
    const elapsed = row?.at ? now.getTime() - row.at.getTime() : Infinity
    if (opening && elapsed >= DAY_MS) await this.database.update(user).set({ lastNativeAppAt: now }).where(eq(user.id, userId))
    return opening || elapsed < APP_USE_WINDOW_MS
  }

  /** When the newest data update the player cleared from their lists' notice was recorded, in milliseconds. */
  async rosterUpdatesSeenAt(userId: string) {
    const [row] = await this.database.select({ at: user.rosterUpdatesSeenAt }).from(user).where(eq(user.id, userId)).limit(1)
    return row?.at ? row.at.getTime() : null
  }

  /** Clears the notice up to the update recorded `at`; never moves back, so a server holding older history clears nothing. */
  async clearRosterUpdates(userId: string, at: number) {
    await this.database
      .update(user)
      .set({ rosterUpdatesSeenAt: new Date(at) })
      .where(and(eq(user.id, userId), or(isNull(user.rosterUpdatesSeenAt), lt(user.rosterUpdatesSeenAt, new Date(at)))))
  }

  async namesByIds(ids: readonly string[]) {
    if (!ids.length) return new Map<string, { id: string; name: string; colour: string | null }>()
    const rows = await this.database
      .select({ id: user.id, name: user.name, colour: user.colour })
      .from(user)
      .where(inArray(user.id, [...new Set(ids)]))
    return byId(rows)
  }

  /** How the player's linked GitHub account sponsors the project, or null when it does not or none is linked. */
  async githubSponsorship(userId: string): Promise<'public' | 'private' | null> {
    const [row] = await this.database
      .select({ public: githubSponsor.public })
      .from(account)
      .innerJoin(githubSponsor, eq(githubSponsor.githubId, account.accountId))
      .where(and(eq(account.userId, userId), eq(account.providerId, 'github')))
      .limit(1)
    if (!row) return null
    return row.public ? 'public' : 'private'
  }

  async replaceGithubSponsors(sponsors: readonly GithubSponsor[]) {
    await this.database.transaction(async (transaction) => {
      await transaction.delete(githubSponsor)
      if (sponsors.length) await transaction.insert(githubSponsor).values([...sponsors])
    })
  }

  /** The player's unexpired Ko-fi support through their linked Discord account at `now`, or null when there is none. */
  async kofiSupport(userId: string, now: number): Promise<{ public: boolean; expiresAt: number } | null> {
    const [row] = await this.database
      .select({ public: kofiSupporter.public, expiresAt: kofiSupporter.expiresAt })
      .from(account)
      .innerJoin(kofiSupporter, eq(kofiSupporter.discordId, account.accountId))
      .where(and(eq(account.userId, userId), eq(account.providerId, 'discord'), gt(kofiSupporter.expiresAt, now)))
      .limit(1)
    return row ?? null
  }

  /**
   * Records a Ko-fi payment. Visibility follows the latest payment by when it was
   * made, and an earlier payment that still runs longer keeps its expiry, so a
   * late or repeated delivery changes nothing.
   */
  async recordKofiSupporter(supporter: KofiSupporter) {
    await this.database
      .insert(kofiSupporter)
      .values(supporter)
      .onConflictDoUpdate({
        target: kofiSupporter.discordId,
        set: {
          public: sql`case when excluded."paidAt" >= ${kofiSupporter.paidAt} then excluded."public" else ${kofiSupporter.public} end`,
          paidAt: sql`greatest(${kofiSupporter.paidAt}, excluded."paidAt")`,
          expiresAt: sql`greatest(${kofiSupporter.expiresAt}, excluded."expiresAt")`,
        },
      })
  }

  /** Discord user IDs of every public supporter at `now`: GitHub sponsors through their linked Discord account, and Ko-fi supporters. */
  async publicSupporterDiscordIds(now: number): Promise<string[]> {
    const github = alias(account, 'githubAccount')
    const [sponsors, kofi] = await Promise.all([
      this.database
        .selectDistinct({ discordId: account.accountId })
        .from(account)
        .innerJoin(github, and(eq(github.userId, account.userId), eq(github.providerId, 'github')))
        .innerJoin(githubSponsor, and(eq(githubSponsor.githubId, github.accountId), eq(githubSponsor.public, true)))
        .where(eq(account.providerId, 'discord')),
      this.database
        .select({ discordId: kofiSupporter.discordId })
        .from(kofiSupporter)
        .where(and(eq(kofiSupporter.public, true), gt(kofiSupporter.expiresAt, now))),
    ])
    return [...new Set([...sponsors, ...kofi].map((row) => row.discordId))]
  }

  async discordSupporterGrants() {
    return this.database.select().from(discordSupporterGrant)
  }

  async recordDiscordSupporterGrant(grant: DiscordRoleGrant) {
    await this.database
      .insert(discordSupporterGrant)
      .values(grant)
      .onConflictDoUpdate({ target: discordSupporterGrant.discordId, set: { grantedAt: sql`excluded."grantedAt"` } })
  }

  /** Forgets the grant only if no sync renewed it since it was read. */
  async forgetDiscordSupporterGrant({ discordId, grantedAt }: DiscordRoleGrant) {
    await this.database
      .delete(discordSupporterGrant)
      .where(and(eq(discordSupporterGrant.discordId, discordId), eq(discordSupporterGrant.grantedAt, grantedAt)))
  }

  async profilesByIds(ids: readonly string[]) {
    if (!ids.length) return new Map<string, { id: string; name: string; image: string | null; colour: string | null }>()
    const rows = await this.database
      .select({ id: user.id, name: user.name, image: user.image, colour: user.colour })
      .from(user)
      .where(inArray(user.id, [...new Set(ids)]))
    return byId(rows)
  }

  /** One page of players in an order the account database can sort by itself. */
  async adminUserRows(input: AdminUserQuery & { sort?: AccountSort; page?: number; pageSize?: number }, practiceIds: readonly string[]) {
    const pageSize = Math.min(Math.max(input.pageSize ?? 25, 1), 100)
    const ordered = { name: sql`lower(${user.name})`, email: user.email, joined: user.createdAt, seen: user.lastSeenAt }[
      input.sort ?? 'joined'
    ]
    const descending = input.descending ?? true
    const direction = descending ? desc : asc
    const where = adminUserWhere(input, practiceIds)
    const [rows, total] = await Promise.all([
      this.database
        .select(adminUserColumns)
        .from(user)
        .where(where)
        // Never-seen players lead the oldest-first order and trail the newest-first one.
        .orderBy(sql`${ordered} ${sql.raw(descending ? 'desc nulls last' : 'asc nulls first')}`, direction(user.id))
        .limit(pageSize)
        .offset((input.page ?? 0) * pageSize),
      this.database.$count(user, where),
    ])
    return { users: await this.withSignInMethods(rows), total }
  }

  /** Every matching player, newest first, for orders decided outside the account database. */
  async adminUserIds(input: AdminUserQuery, practiceIds: readonly string[]) {
    const rows = await this.database
      .select({ id: user.id })
      .from(user)
      .where(adminUserWhere(input, practiceIds))
      .orderBy(desc(user.createdAt), desc(user.id))
    return rows.map((row) => row.id)
  }

  /** How many players each role holds under the search, whichever roles are chosen. */
  async adminUserRoleCounts(input: AdminUserQuery, practiceIds: readonly string[]): Promise<Record<AdminUser['role'], number>> {
    const rows = await this.database
      .select({ role: user.role, players: count() })
      .from(user)
      .where(adminUserWhere({ ...input, role: undefined }, practiceIds))
      .groupBy(user.role)
    return Object.fromEntries(ADMIN_USER_ROLES.map((role) => [role, rows.find((row) => row.role === role)?.players ?? 0])) as Record<
      AdminUser['role'],
      number
    >
  }

  /** The given players, in the given order. */
  async adminUsersByIds(ids: readonly string[]) {
    if (ids.length > 100) throw new Error('Too many players')
    const rows = ids.length
      ? await this.database
          .select(adminUserColumns)
          .from(user)
          .where(inArray(user.id, [...ids]))
      : []
    const found = byId(rows)
    return this.withSignInMethods(ids.flatMap((id) => found.get(id) ?? []))
  }

  private async withSignInMethods<Row extends { id: string }>(rows: Row[]) {
    const ids = rows.map((row) => row.id)
    const methods = ids.length
      ? await this.database
          .select({ userId: account.userId, providerId: account.providerId, linkedAt: account.createdAt })
          .from(account)
          .where(inArray(account.userId, ids))
          .orderBy(asc(account.createdAt))
      : []
    const methodsByUser = new Map<string, Map<string, Date>>()
    for (const method of methods) {
      const providers = remember(methodsByUser, method.userId, () => new Map<string, Date>())
      if (!providers.has(method.providerId)) providers.set(method.providerId, method.linkedAt)
    }
    return rows.map((entry) => ({
      ...entry,
      signInMethods: [...(methodsByUser.get(entry.id) ?? [])].map(([providerId, linkedAt]) => ({ providerId, linkedAt })),
    }))
  }

  async searchPlayerRows(userId: string, query: string, after: { name: string; id: string } | null, limit: number) {
    if (limit < 1 || limit > 100) throw new Error('Invalid player search limit')
    return this.database
      .select({ id: user.id, name: user.name, image: user.image, colour: user.colour })
      .from(user)
      .where(
        and(
          ne(user.id, userId),
          sql`${user.name} ilike ${contains(query.toLowerCase())} escape '\\'`,
          after ? or(sql`${user.name} > ${after.name}`, and(eq(user.name, after.name), sql`${user.id} > ${after.id}`)) : undefined,
        ),
      )
      .orderBy(asc(user.name), asc(user.id))
      .limit(limit)
  }

  async unlinkAccount(userId: string, providerId: string, availableProviders: readonly string[]): Promise<UnlinkAccountResult> {
    // The player's row lock serialises their unlinks, so two at once cannot each leave the other as the last method.
    return this.database.transaction(async (transaction) => {
      await transaction.select({ id: user.id }).from(user).where(eq(user.id, userId)).for('update')
      const other = alias(account, 'other_account')
      const removable =
        availableProviders.length > 0 &&
        exists(
          transaction
            .select({ one: sql`1` })
            .from(other)
            .where(and(eq(other.userId, userId), ne(other.providerId, providerId), inArray(other.providerId, [...availableProviders]))),
        )
      if (removable) {
        const [removed] = await transaction
          .delete(account)
          .where(
            and(
              eq(account.userId, userId),
              eq(account.providerId, providerId),
              removable,
              providerId === 'credential'
                ? not(
                    exists(
                      transaction
                        .select({ one: sql`1` })
                        .from(user)
                        .where(and(eq(user.id, userId), eq(user.twoFactorEnabled, true))),
                    ),
                  )
                : undefined,
            ),
          )
          .returning({ accessToken: account.accessToken, refreshToken: account.refreshToken })
        if (removed) return { status: 'removed', account: removed }
      }
      const [owner, methods] = await Promise.all([
        transaction.select({ twoFactorEnabled: user.twoFactorEnabled }).from(user).where(eq(user.id, userId)).limit(1),
        transaction.select({ providerId: account.providerId }).from(account).where(eq(account.userId, userId)),
      ])
      if (!methods.some((method) => method.providerId === providerId)) return { status: 'missing' }
      if (providerId === 'credential' && owner[0]?.twoFactorEnabled) return { status: 'two-factor' }
      return { status: 'last-method' }
    })
  }
}
