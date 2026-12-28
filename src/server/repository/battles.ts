import type { BattleDigest } from '../../core/battleDigest'
import type { BattleOrder } from '../../core/battleFilter'
import type { BattlesCursor } from '../../contracts/battles'
import type { AccountRepository } from '../accountRepository'
import type { ProductOperator } from '../productOperator'
import { forwarding, profileOf, type RepositoryBase } from './area'

type Snapshot = NonNullable<Awaited<ReturnType<ProductOperator['battleByToken']>>>
type BattlePlayer = NonNullable<Awaited<ReturnType<AccountRepository['profileByUserId']>>> & { side: number; automated: boolean }

export type BattleSeats = { battle: Snapshot['battle']; players: BattlePlayer[] }
/**
 * `keptOff` and `imported` are known only to a battle read by its token, and neither leaves the server: a screen says only what
 * `saysOffLeaderboard` answers.
 */
export type BattleHistory = BattleSeats & { log: Snapshot['log']; keptOff?: true; imported?: true }
/** A battle as a list reads it, with the digest of its log in place of the log. */
export type BattleCard = BattleSeats & { digest: BattleDigest; at: number }

function seatPlayer(
  profiles: ReadonlyMap<string, Omit<BattlePlayer, 'side' | 'automated'>>,
  seat: Snapshot['seats'][number],
): BattlePlayer {
  const profile =
    seat.guestName === undefined
      ? profileOf(profiles, seat.id, 'Battle seat')
      : { id: seat.id, name: seat.guestName, image: null, colour: null }
  return { ...profile, side: seat.side, automated: seat.automated }
}

export function withBattles<B extends RepositoryBase>(Base: B) {
  return class BattleRepository extends forwarding([
    'seatBattlePlayer',
    'seatBattleGroup',
    'removeBattlePlayer',
    'storeCombatFreeze',
    'refuseCombatFreeze',
    'combatFreeze',
    'pendingCombatFreezes',
    'deferCombatFreeze',
    'battleInvite',
    'stopBattleInvite',
    'battleDraftState',
    'saveScoringDraft',
    'scoringDrafts',
    'battleTokenByGuestInvite',
    'sweepDrafts',
    'claimImportedBattle',
    'importBattle',
    'deleteBattleForOperator',
    'deleteBattle',
    'battleGroups',
    'battleChanges',
    'battleChangesRevision',
    'playedRevisionsForOperator',
    'submit',
  ])(Base) {
    /** For a draft this may be the untouched one its creator already had. */
    async createBattle(...args: Parameters<ProductOperator['createBattle']>) {
      return (await this.product.createBattle(...args)).battle
    }

    async battleHistoryByInvite(invite: string) {
      const snapshot = await this.product.battleByInvite(invite)
      return snapshot ? this.battleHistory(snapshot) : undefined
    }

    async draftsByUser(userId: string): Promise<BattleCard[]> {
      return this.withPlayers(await this.product.draftsByUser(userId))
    }

    async battleByToken(token: string) {
      const snapshot = await this.product.battleSeatsByToken(token)
      return snapshot ? (await this.withPlayers([snapshot]))[0] : undefined
    }

    async battleHistoryByToken(token: string) {
      const snapshot = await this.product.battleByToken(token)
      return snapshot ? this.battleHistory(snapshot) : undefined
    }

    private async battleHistory(snapshot: Snapshot): Promise<BattleHistory> {
      return (await this.withPlayers([snapshot]))[0]!
    }

    /** Names each row's seats in one read of the accounts. */
    private async withPlayers<Row extends Pick<Snapshot, 'seats'>>(rows: readonly Row[]) {
      const profiles = await this.accounts.profilesByIds(
        rows.flatMap((row) => row.seats.filter((seat) => seat.guestName === undefined).map((seat) => seat.id)),
      )
      return rows.map(({ seats, ...row }) => ({ ...row, players: seats.map((seat) => seatPlayer(profiles, seat)) }))
    }

    private async feed(input: Parameters<ProductOperator['battleFeed']>[0], shared = true) {
      const page = await this.product.battleFeed(input, shared)
      const battles: (BattleCard & { revision: number })[] = (await this.withPlayers(page.battles)).map((row) => ({
        ...row,
        // A page an earlier release cached names none; -1 matches no stored summary, so its armies are priced live.
        revision: row.revision ?? -1,
      }))
      return { battles, nextCursor: page.nextCursor }
    }

    async battlesByUser(userId: string, page?: { limit: number; before?: BattlesCursor | null; withUserId?: string; order?: BattleOrder }) {
      return this.feed({
        scope: 'user',
        userId,
        withUserId: page?.withUserId,
        before: page?.before,
        order: page?.order,
        limit: page?.limit ?? 500,
      })
    }

    async battlesBySealedEvent(
      sealedEventToken: string,
      eventToken: string,
      page: { limit: number; before?: BattlesCursor | null; viewerId?: string | null; order?: BattleOrder },
    ) {
      return this.feed({
        scope: 'sealed-event',
        hostToken: sealedEventToken,
        eventToken,
        before: page.before,
        order: page.order,
        limit: page.limit,
        viewerId: page.viewerId,
      })
    }

    async battlesByGroup(groupToken: string, page: { limit: number; before?: BattlesCursor | null; order?: BattleOrder }) {
      return this.feed({ scope: 'group', groupToken, before: page.before, order: page.order, limit: page.limit })
    }

    /** One page always holds every battle a league's fixtures started. */
    async battlesByLeague(groupToken: string, pastLeagueId?: string) {
      return (await this.feed({ scope: 'group-league', groupToken, eventToken: pastLeagueId, limit: 500 })).battles
    }

    /** `shared: false` reads past the shared answer cache (`ProductClient.read`). */
    async publicBattles(
      page: { limit: number; before?: BattlesCursor | null; viewerId?: string | null; order?: BattleOrder },
      shared = true,
    ) {
      return this.feed({ scope: 'public', viewerId: page.viewerId, before: page.before, order: page.order, limit: page.limit }, shared)
    }

    async battlesByFriends(userId: string, page: { limit: number; before?: BattlesCursor | null; order?: BattleOrder }) {
      return this.feed({ scope: 'friends', userId, before: page.before, order: page.order, limit: page.limit })
    }

    /** At most 500, leaving out battles no longer held. */
    async battleCardsByIds(battleIds: readonly string[]): Promise<BattleCard[]> {
      return this.withPlayers(await this.product.battleCardsForOperator(battleIds))
    }

    /** At most 500, leaving out battles no longer held. */
    async battlesByIds(battleIds: readonly string[]): Promise<BattleHistory[]> {
      return this.withPlayers(await this.product.battlesForOperator(battleIds))
    }

    /**
     * At most 500, leaving out battles the public feed no longer shows `viewerId` as played, rechecked as their logs are read.
     */
    async playedBattlesByIds(battleIds: readonly string[], viewerId: string | null): Promise<(BattleHistory & { revision: number })[]> {
      return this.withPlayers(await this.product.playedBattlesForOperator(battleIds, viewerId))
    }

    async battlesSeatedBy(userId: string, limit: number, viewerId: string | null) {
      return (await this.feed({ scope: 'profile', userId, viewerId, limit })).battles
    }

    battlesInProfile(userId: string, viewerId: string | null, page: { limit: number; before?: BattlesCursor | null; order?: BattleOrder }) {
      return this.feed({ scope: 'profile', userId, viewerId, before: page.before, order: page.order, limit: page.limit })
    }
  }
}
