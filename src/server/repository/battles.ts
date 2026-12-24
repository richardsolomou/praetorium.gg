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
 * `keptOff`, an administrator's decision, and `imported` are known only to a battle read by its token, which is how every
 * screen reads one. Neither leaves the server: a screen says only what `saysOffLeaderboard` answers.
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

/** Battles, their guest seats and the feeds that list them. */
export function withBattles<B extends RepositoryBase>(Base: B) {
  return class BattleRepository extends forwarding([
    'seatBattlePlayer',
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
    /** The battle as created, which for a draft may be the untouched one its creator already had. */
    async createBattle(...args: Parameters<ProductOperator['createBattle']>) {
      return (await this.product.createBattle(...args)).battle
    }

    async battleHistoryByInvite(invite: string) {
      const snapshot = await this.product.battleByInvite(invite)
      return snapshot ? this.battleHistory(snapshot) : undefined
    }

    async draftsByUser(userId: string): Promise<BattleCard[]> {
      const rows = await this.product.draftsByUser(userId)
      const profiles = await this.seatProfiles(rows)
      return rows.map((row) => ({
        battle: row.battle,
        at: row.at,
        players: row.seats.map((seat) => seatPlayer(profiles, seat)),
        digest: row.digest,
      }))
    }

    async battleByToken(token: string) {
      const snapshot = await this.product.battleSeatsByToken(token)
      return snapshot ? this.battleSeats(snapshot) : undefined
    }

    async battleHistoryByToken(token: string) {
      const snapshot = await this.product.battleByToken(token)
      return snapshot ? this.battleHistory(snapshot) : undefined
    }

    private async battleSeats(snapshot: Pick<Snapshot, 'battle' | 'seats'>) {
      const profiles = await this.seatProfiles([snapshot])
      return { battle: snapshot.battle, players: snapshot.seats.map((seat) => seatPlayer(profiles, seat)) }
    }

    /** Accounts come from the auth database; a guest seat carries the only name it has. */
    private seatProfiles(snapshots: readonly Pick<Snapshot, 'seats'>[]) {
      return this.accounts.profilesByIds(
        snapshots.flatMap((row) => row.seats.filter((seat) => seat.guestName === undefined).map((seat) => seat.id)),
      )
    }

    private async battleHistory(snapshot: Snapshot): Promise<BattleHistory> {
      return {
        ...(await this.battleSeats(snapshot)),
        log: snapshot.log,
        ...(snapshot.keptOff ? { keptOff: true } : {}),
        ...(snapshot.imported ? { imported: true } : {}),
      }
    }

    private async feed(input: Parameters<ProductOperator['battleFeed']>[0], shared = true) {
      const page = await this.product.battleFeed(input, shared)
      const profiles = await this.seatProfiles(page.battles)
      // `revision` is the battle's `battle_changes` revision, which every change to its log or seats moves.
      const battles: (BattleCard & { revision: number })[] = page.battles.map((row) => ({
        battle: row.battle,
        at: row.at,
        players: row.seats.map((seat) => seatPlayer(profiles, seat)),
        digest: row.digest,
        // A page the previous release cached names none; -1 matches no stored summary, so its armies are priced live.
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

    /** Every battle a group's league fixtures started, which one page always holds. */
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

    /** The battles whose log or seats changed after a revision, deleted ones included, and the revision read up to. */

    /** Those of these battles still held, as a list reads them, at most 500. */
    async battleCardsByIds(battleIds: readonly string[]): Promise<BattleCard[]> {
      const rows = await this.product.battleCardsForOperator(battleIds)
      const profiles = await this.seatProfiles(rows)
      return rows.map(({ battle, at, seats, digest }) => ({ battle, at, digest, players: seats.map((seat) => seatPlayer(profiles, seat)) }))
    }

    /** The battles still held among these ids, at most 500. */
    async battlesByIds(battleIds: readonly string[]): Promise<BattleHistory[]> {
      const snapshots = await this.product.battlesForOperator(battleIds)
      const profiles = await this.seatProfiles(snapshots)
      return snapshots.map((row) => ({ battle: row.battle, players: row.seats.map((seat) => seatPlayer(profiles, seat)), log: row.log }))
    }

    /** Those of these battles the public feed still shows `viewerId` as played, rechecked as their logs are read, at most 500. */
    /** With each battle's `battle_changes` revision, read with its log. */
    async playedBattlesByIds(battleIds: readonly string[], viewerId: string | null): Promise<(BattleHistory & { revision: number })[]> {
      const snapshots = await this.product.playedBattlesForOperator(battleIds, viewerId)
      const profiles = await this.seatProfiles(snapshots)
      return snapshots.map((row) => ({
        battle: row.battle,
        players: row.seats.map((seat) => seatPlayer(profiles, seat)),
        log: row.log,
        revision: row.revision,
      }))
    }

    async battlesSeatedBy(userId: string, limit: number, viewerId: string | null) {
      return (await this.feed({ scope: 'profile', userId, viewerId, limit })).battles
    }

    battlesInProfile(userId: string, viewerId: string | null, page: { limit: number; before?: BattlesCursor | null; order?: BattleOrder }) {
      return this.feed({ scope: 'profile', userId, viewerId, before: page.before, order: page.order, limit: page.limit })
    }
  }
}
