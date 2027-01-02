import { eq } from 'drizzle-orm'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../src/core/rosterLibrary'
import { rosterDiscoveryQuerySchema } from '../src/core/rosterDiscovery'
import { user } from '../src/db/authSchema'
import { connect } from '../src/db/database'
import { AccountRepository } from '../src/server/accountRepository'
import { createAuth } from '../src/server/auth'
import { ProductOperator } from '../src/server/productOperator'
import { ProductRepository } from '../src/server/productRepository'
import { randomToken } from '../src/server/random.ts'
import { rosterRow } from '../src/server/rosterPersistence'
import { PraetoriumService } from '../src/server/service'
import { isEntryPoint } from './lib/entryPoint.ts'
import { PREVIEW_ACCOUNTS, PREVIEW_EMAIL, PREVIEW_ROSTERS, SEEDED_CROWD, type PreviewRoster } from './lib/seedPreview/accounts'
import {
  seedCasualBattles,
  seedCrowdBattles,
  seedStrangerBattles,
  seedStrangerHistory,
  seedStrangerRecord,
} from './lib/seedPreview/battles'
import { seedCrowdGroup, seedGroupLeagues, seedGroups } from './lib/seedPreview/groups'
import { type PreviewSeeder, previewSeeder } from './lib/seedPreview/seeder'
import { previewSnapshots, type PreviewSnapshots } from './lib/seedPreview/snapshots'

export { PREVIEW_ACCOUNTS, PREVIEW_EMAIL, PREVIEW_PASSWORD } from './lib/seedPreview/accounts'

export async function seedPreview(providedSnapshots?: PreviewSnapshots) {
  if (process.env.PRAETORIUM_SEED_PREVIEW !== 'true') throw new Error('Refusing to seed a database without the preview flag')
  if (!process.env.DATABASE_URL || !process.env.AUTH_SECRET) throw new Error('Preview seed requires DATABASE_URL and AUTH_SECRET')
  const { fielded, snapshots } = providedSnapshots
    ? { fielded: (roster: PreviewRoster) => roster, snapshots: providedSnapshots }
    : await previewSnapshots()
  const database = connect(process.env.DATABASE_URL)
  // Nobody is connected to a database being seeded, so nothing is published.
  const product = new ProductOperator(database)
  const auth = createAuth(database, process.env.AUTH_SECRET, {
    environment: process.env,
    deleteUserData: (userId) => product.deleteUserData(userId),
    storeSocialAvatar: async () => null,
    updateProfile: async (data) => ({ ok: true, data }),
  })
  const repository = new ProductRepository(new AccountRepository(database), product)
  let clock = Date.now() - 1_000
  const now = () => ++clock
  const userIdByEmail = async (email: string) => {
    const [row] = await database.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1)
    return row?.id
  }
  try {
    const ids = new Map<string, string>()
    for (const account of PREVIEW_ACCOUNTS) {
      const { email, password, name, rosters } = account
      // Browser-test stacks have no crowd, so the tests about Discover still find only what they publish.
      const visibility = SEEDED_CROWD.some((player) => player === account) ? 'public' : 'private'
      if (!(await userIdByEmail(email))) await auth.api.signUpEmail({ body: { email, password, name } })
      const userId = await userIdByEmail(email)
      if (!userId) throw new Error(`${name} account was not created`)
      ids.set(email, userId)
      for (const roster of rosters) {
        if (await repository.roster(roster.id)) continue
        const row = rosterRow({ ...fielded(roster), prep: null })
        await repository.saveRoster({ ...row, userId, visibility, source: 'editable', now: now() })
      }
    }
    const accountId = (email: string) => ids.get(email)!
    const seeder = previewSeeder(repository, snapshots, now, accountId)
    await seedFriends(seeder)
    await seedFavourites(seeder)
    await seedCrowdBattles(seeder, accountId)
    await seedStrangerHistory(seeder)
    await seedStrangerRecord(seeder)
    await seedStrangerBattles(seeder)
    await seedCasualBattles(seeder)
    await seedGroups(seeder)
    await seedGroupLeagues(seeder)
    await seedCrowdGroup(seeder, accountId)
    await database.update(user).set({ role: 'admin' }).where(eq(user.email, PREVIEW_EMAIL))
    await readBack(repository, product, [...ids.values()])
  } finally {
    await database.$client.end({ timeout: 5 })
  }
}

async function seedFriends({ repository, now, users }: PreviewSeeder) {
  const { preview, opponent, ally, rival, stranger, wanderer } = users
  const befriend = async (leftId: string, rightId: string) => {
    const friendship = async () => (await repository.relationships(leftId)).find((row) => row.otherId === rightId)
    if (!(await friendship())) await repository.requestFriend(leftId, rightId, now())
    const requested = await friendship()
    if (requested?.acceptedAt === null) await repository.acceptFriend(requested.requesterId, requested.addresseeId, now())
  }
  const friends = [preview, opponent, ally, rival]
  for (const [index, left] of friends.entries()) for (const right of friends.slice(index + 1)) await befriend(left, right)
  await befriend(stranger, wanderer)
}

async function seedFavourites({ repository, now, users }: PreviewSeeder) {
  // On a side account, so the libraries the browser tests read keep their shape.
  await repository.changeRosterTags(users.wanderer, { kind: 'add', rosterIds: ['preview-wanderer-orks'], names: ['Orks'] }, now())
  const userId = users.preview
  for (const at of [0, 4, 6]) await repository.addFavouriteFaction({ userId, catalogueId: PREVIEW_ROSTERS[at]!.catalogueId, now: now() })
  for (const { catalogueId, detachmentIds } of [PREVIEW_ROSTERS[0]!, PREVIEW_ROSTERS[1]!, PREVIEW_ROSTERS[6]!])
    for (const detachmentId of detachmentIds) await repository.addFavouriteDetachment({ userId, catalogueId, detachmentId, now: now() })
  for (const { entryId } of PREVIEW_ROSTERS.slice(0, 4).flatMap((roster) => roster.picks.slice(0, 2)))
    await repository.addToCollection({ userId, entryId, now: now() })
}

/** A read the seeded data breaks fails the seed. */
async function readBack(repository: ProductRepository, product: ProductOperator, userIds: readonly string[]) {
  const page = { limit: 100 }
  const service = new PraetoriumService(repository, Date.now, () => 0)
  await product.health()
  await service.standingsService.syncAchievementDefinitions()
  await service.standingsService.standings()
  const [firstUser] = userIds
  if (firstUser) {
    await repository.playerStandings(firstUser, 0)
    await repository.achievementStatus(firstUser)
  }
  await repository.ratingChanges([])
  await repository.battlesByIds((await repository.battleChanges(0)).battleIds.slice(0, 500))
  await product.productStats(userIds)
  await product.pushTargets(userIds)
  await repository.claimLeagueDeadlineReminders()
  await product.webPushTargets(userIds)
  await product.pushRosters('', 100)
  await repository.practiceOpponentIds()
  await repository.publicBattles(page)
  await repository.playedBattleCards((await repository.playedBattleRevisions()).slice(0, 500).map(({ battleId }) => battleId))
  await repository.discoverRosters(rosterDiscoveryQuerySchema.parse({ catalogueIds: null, detachmentIds: null, before: null, limit: 24 }))
  await repository.heldCollectionPhotos(100)
  await repository.adminCollectionPhotos({ before: null, limit: 100 })
  await repository.collectionPhotoDeletions(100)
  for (const photoId of await repository.collectionPhotoIds(null, 100)) await repository.collectionPhotoForAdmin(photoId)
  const sealedEventTokens = new Set<string>()
  const groupTokens = new Set<string>()
  for (const userId of userIds) {
    await repository.relationships(userId)
    await repository.friendInviteByInviter(userId)
    const calendarFeed = await repository.calendarFeedByUser(userId)
    if (calendarFeed) await repository.calendarFeed(calendarFeed)
    else await repository.replaceCalendarFeed(userId, randomToken(), Date.now())
    await repository.onboardingProgress(userId)
    await repository.playerDefaults(userId)
    await repository.rosterTags(userId)
    await repository.sealedEntrySources(userId)
    await repository.setListFilterPreferences(userId, 'battles:mine', { pinned: ['status'] }, Date.now())
    await repository.listFilterPreferences(userId)
    await repository.battleChoices(userId, 'roster:preview-astra-militarum-combined-arms')
    await repository.pushEnabled(userId)
    // Reaches the notice procedures without adding any: a notice never goes to the player who caused it.
    await repository.storeNotices([{ kind: 'friend-accepted', actorId: userId, recipientIds: [userId] }], Date.now())
    await service.preferencesService.notices(userId)
    await repository.markNoticesRead(userId, [], Date.now())
    await repository.deleteNotices(userId, [])
    await repository.deletedNoticeIds(userId, Date.now())
    await repository.recentMatchupsByUser(userId)
    await repository.abilityRemindersByUser(userId)
    await repository.unitLoadoutsByUser(userId)
    await repository.favouriteFactionsByUser(userId)
    await repository.favouriteDetachmentsByUser(userId)
    await repository.favouriteDatasheetsByUser(userId)
    await repository.collectionProfile(userId, userId)
    await repository.achievementFacts(userId)
    await service.standingsService.playerRankings(userId)
    await repository.markAchievementsSeen(
      userId,
      (await service.standingsService.newAchievements(userId)).map((achievement) => achievement.id),
    )
    await repository.collectionWishesByUser(userId)
    for (const entry of await repository.collectionByUser(userId)) await repository.datasheetPhotos(entry.entryId, userId, 100)
    await repository.homeRostersByUser(userId)
    await repository.rostersLentTo(userId)
    await repository.friendSealedEventRosters(userId)
    const rosters = await repository.rosterSummariesByUser(userId)
    await repository.rostersByUser(userId)
    for (let at = 0; at < rosters.length; at += ROSTER_LIBRARY_BATCH_SIZE)
      await repository.rostersByIds(
        userId,
        rosters.slice(at, at + ROSTER_LIBRARY_BATCH_SIZE).map((roster) => roster.id),
      )
    for (const roster of rosters) {
      await repository.rosterGroupByUser(userId, roster.baseRosterId ?? roster.id)
      await repository.rosterLoansByRoster(roster.id, userId)
      await repository.usableRoster(roster.id, userId)
      await repository.outdatedSealedEventEntriesForRoster(userId, roster.id)
    }
    const { battles } = await repository.battlesByUser(userId, page)
    await repository.battlesByFriends(userId, page)
    for (const { battle, players } of battles) {
      await repository.battleGroups(battle.id, userId)
      await service.standingsService.battleRatingChanges(battle.token)
      await product.battleForOperator(battle.id)
      await repository.sealedEventBattleCandidates(
        userId,
        players.map((player) => player.id),
      )
    }
    for (const sealedEvent of await repository.sealedEventsVisibleTo(userId)) {
      sealedEventTokens.add(sealedEvent.token)
      await repository.sealedEventByToken(sealedEvent.token, userId)
      await repository.eventAddress(sealedEvent.token, sealedEvent.eventToken)
      await repository.sealedEventRoster(sealedEvent.token, userId, sealedEvent.eventToken, userId)
      await repository.sealedEventRosterSharing(sealedEvent.token, sealedEvent.eventToken, userId)
    }
    for (const group of await repository.groupsVisibleTo(userId)) {
      groupTokens.add(group.token)
      await repository.groupByToken(group.token)
      await repository.battlesByGroup(group.token, page)
    }
  }
  await repository.sealedEventNames([...sealedEventTokens])
  await repository.groupNames([...groupTokens])
}

if (isEntryPoint(import.meta.url)) await seedPreview()
