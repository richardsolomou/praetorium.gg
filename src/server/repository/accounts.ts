import type { AdminUserPage, AdminUsersRequest } from '../../admin'
import type { AccountRepository } from '../accountRepository'
import type { KofiSupporter } from '../kofiSupporters'
import { forwarding, profileOf, type RepositoryBase } from './area'

export function withAccounts<B extends RepositoryBase>(Base: B) {
  return class AccountArea extends forwarding([
    'syncReceipt',
    'linkExternalAccount',
    'externalAccountLinkState',
    'externalAccountsByUser',
    'practiceOpponentIds',
  ])(Base) {
    userById(id: string) {
      return this.accounts.userById(id)
    }

    admins() {
      return this.accounts.admins()
    }

    async adminUsers(input: Partial<AdminUsersRequest> = {}): Promise<AdminUserPage> {
      const { users, total } = await this.accounts.adminUserRows(input, await this.product.practiceOpponentIds())
      const stats = await this.product.productStats(users.map((row) => row.id))
      return {
        users: users.map((row) => {
          const { rosterCount = 0, battleCount = 0 } = stats.get(row.id) ?? {}
          return { ...row, rosterCount, battleCount }
        }),
        total,
      }
    }

    unlinkAccount(...args: Parameters<AccountRepository['unlinkAccount']>) {
      return this.accounts.unlinkAccount(...args)
    }

    profileByUserId(id: string) {
      return this.accounts.profileByUserId(id)
    }

    isAdmin(id: string) {
      return this.accounts.isAdmin(id)
    }

    usesApp(userId: string, opening: boolean) {
      return this.accounts.usesApp(userId, opening)
    }

    rosterUpdatesSeenAt(userId: string) {
      return this.accounts.rosterUpdatesSeenAt(userId)
    }

    async clearRosterUpdates(userId: string, at: number) {
      await this.accounts.clearRosterUpdates(userId, at)
      // The mark lives in the auth database, so no product write signals the player's other open devices.
      await this.product.signalPlayer(userId, 'rosters')
    }

    githubSponsorship(userId: string) {
      return this.accounts.githubSponsorship(userId)
    }

    kofiSupport(userId: string, now: number) {
      return this.accounts.kofiSupport(userId, now)
    }

    recordKofiSupporter(supporter: KofiSupporter) {
      return this.accounts.recordKofiSupporter(supporter)
    }

    namesByIds(ids: readonly string[]) {
      return this.accounts.namesByIds(ids)
    }

    profilesByIds(ids: readonly string[]) {
      return this.accounts.profilesByIds(ids)
    }

    async searchPlayers(userId: string, query: string) {
      const [relationships, practiceIds] = await Promise.all([this.product.friendshipsByUser(userId), this.product.practiceOpponentIds()])
      const excluded = new Set([
        ...practiceIds,
        ...relationships.map((row) => (row.requesterId === userId ? row.addresseeId : row.requesterId)),
      ])
      const found: Awaited<ReturnType<AccountRepository['searchPlayerRows']>> = []
      let after: { name: string; id: string } | null = null
      for (let page = 0; page < 12 && found.length < 20; page++) {
        const rows = await this.accounts.searchPlayerRows(userId, query, after, 100)
        found.push(...rows.filter((row) => !excluded.has(row.id)).slice(0, 20 - found.length))
        const last = rows.at(-1)
        if (rows.length < 100 || !last) break
        after = { name: last.name, id: last.id }
      }
      return found
    }

    async playerIdsNamed(query: string, viewerId: string | null) {
      return (await this.accounts.searchPlayerRows(viewerId ?? '', query, null, 100)).map((row) => row.id)
    }

    async practiceOpponents() {
      const ids = await this.product.practiceOpponentIds()
      const profiles = await this.accounts.profilesByIds(ids)
      return ids.map((id) => profileOf(profiles, id, 'Practice opponent'))
    }
  }
}
