import { productActions, signedInAction } from '../productActions'
import { NO_ROSTER_TAGS, rosterTagChangeSchema } from '../../core/rosterTags'
import { offlineActionSchemas } from '../../contracts/offlineActions'
import { groupCollection } from '../../core/collection'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { randomToken } from '../random'
import { getRequest, getRequestHeaders } from '@tanstack/react-start/server'
import {
  collectionPhotoIdSchema,
  collectionPhotoLikeSchema,
  collectionPhotoReportSchema,
  collectionPhotoSchema,
} from '../../contracts/collection'
import { collectionPhotoReportEmail } from '../collectionPhotos'
import { COLLECTION_PHOTO_QUESTIONS, recordScreening } from '../photoScreening'
import { reportServerFailure } from '../serverTelemetry'
import { app } from '../app'
import { captureMutation } from '../mutationTelemetry'
import { configuredAuthProviders, githubLinkConfigured, offeredAuthProviders, verifiedNativeSignIn } from '../authProviders'
import { currentUser, currentUserId, forSignedIn, requireUser, requireUserId } from '../playerSession'
import { fixedWindowRateLimit } from '../rateLimit'
import { mutationRpc, rpc } from '../rpc'
import { unlinkSignInMethod } from '../signInMethods'
import {
  battleChoiceScopeInputSchema,
  battleChoicesInputSchema,
  listFilterPreferencesSchema,
  playerDefaultsSchema,
  favouriteDetachmentSchema,
  favouriteFactionSchema,
  friendSchema,
  onboardingUpdateSchema,
  friendInviteSchema,
  playerSearchSchema,
  ownedSchema,
  collectionModelsSchema,
  collectionImportSchema,
  collectionProgressSchema,
  collectionWantedSchema,
  collectionWishMoveSchema,
  collectionCountsAsSchema,
  favouriteDatasheetSchema,
  userSchema,
  setOwnPasswordSchema,
  unlinkOwnAccountSchema,
} from '../../contracts/schemas'
import { onboardingAnswer } from '../../contracts/onboarding'
import { NATIVE_USER_AGENT_PRODUCT } from '../../contracts/nativeBridge'
import { servedFactionIds } from '../preferenceIds'

/** Favourites and remembered pairings under the IDs the faction index advertises (`servedFactionIds`). */
const servedFactions = async () => servedFactionIds((await app().factionsFor())?.factions ?? [])

export const me = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => {
    const player = await currentUser()
    if (!player) return null
    const opening = !player.impersonatedBy && (getRequest().headers.get('user-agent') ?? '').includes(`${NATIVE_USER_AGENT_PRODUCT}/`)
    // It only decides whether Home offers the app, so a failure here must not read as being signed out.
    const usesApp = await app()
      .repository.usesApp(player.id, opening)
      .catch((error: unknown) => {
        reportServerFailure({ event: 'app_use_failed', error }, 'warn')
        return false
      })
    return { ...player, usesApp }
  }),
)

export const onboardingProgress = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => onboardingAnswer(await app().repository.onboardingProgress(await requireUserId()))),
)

export const updateOnboardingProgress = createServerFn({ method: 'POST' })
  .validator(onboardingUpdateSchema)
  .handler(({ data }) => signedInAction(productActions.updateOnboardingProgress, data))

/** The filters a player keeps in each list's bar, on every device they sign in on. */
export const listFilterPreferences = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn({}, (id) => app().repository.listFilterPreferences(id))),
)

export const setListFilterPreferences = createServerFn({ method: 'POST' })
  .validator(listFilterPreferencesSchema)
  .handler(({ data }) =>
    mutationRpc(async () => app().repository.setListFilterPreferences(await requireUserId(), data.scope, data.preferences, Date.now())),
  )

/** What the player picked for Orders and the like in one list or battle, on every device they sign in on. */
export const battleChoices = createServerFn({ method: 'GET' })
  .validator(battleChoiceScopeInputSchema)
  .handler(({ data }) => rpc(() => forSignedIn(null, (id) => app().repository.battleChoices(id, data.scope))))

export const setBattleChoices = createServerFn({ method: 'POST' })
  .validator(battleChoicesInputSchema)
  .handler(({ data }) =>
    mutationRpc(async () => app().repository.setBattleChoices(await requireUserId(), data.scope, data.picks, Date.now())),
  )

/** What this player's new rosters and battles start with. */
export const playerDefaults = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => app().repository.playerDefaults(await requireUserId())),
)

/** A tab opened before tags reads its folders here, as they were; it cannot change them. */
export const rosterFolders = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn({ folders: [], filed: {} }, (id) => app().repository.rosterFolders(id))),
)

export const rosterTags = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn(NO_ROSTER_TAGS, (id) => app().repository.rosterTags(id))),
)

/** A folder change from a tab opened before tags, which is refused with a call to update. */
export const changeRosterFolders = createServerFn({ method: 'POST' })
  .validator(offlineActionSchemas.changeRosterFolders)
  .handler(({ data }) => signedInAction(productActions.changeRosterFolders, data))

export const changeRosterTags = createServerFn({ method: 'POST' })
  .validator(({ expectedOwner, ...change }: z.input<typeof rosterTagChangeSchema> & { expectedOwner?: string }) => ({
    expectedOwner: z.string().optional().parse(expectedOwner),
    change: rosterTagChangeSchema.parse(change),
  }))
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      if (data.expectedOwner !== undefined && data.expectedOwner !== userId)
        throw new Error('Another account signed in, so that tag change was not saved.')
      return productActions.changeRosterTags(userId, data.change)
    }),
  )

export const setPlayerDefaults = createServerFn({ method: 'POST' })
  .validator(playerDefaultsSchema)
  .handler(({ data }) => signedInAction(productActions.setPlayerDefaults, data))

/** The player's calendar feed token, or null while they have none or an administrator is impersonating them. */
export const calendarFeedToken = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => {
    const player = await currentUser()
    return player && !player.impersonatedBy ? app().repository.calendarFeedByUser(player.id) : null
  }),
)

/** Gives the player a new calendar feed address, which retires any address they had. */
export const replaceCalendarFeed = createServerFn({ method: 'POST' }).handler(() =>
  mutationRpc(async () => {
    const player = await requireUser()
    // The address keeps working after impersonation ends, so an administrator must not take one away.
    if (player.impersonatedBy) throw new Response('stop impersonating to change the calendar feed', { status: 403 })
    const replaced = (await app().repository.calendarFeedByUser(player.id)) !== null
    const token = randomToken()
    await app().repository.replaceCalendarFeed(player.id, token, Date.now())
    captureMutation(player.id, 'calendar_feed_created', { replaced })
    return token
  }),
)

export const removeCalendarFeed = createServerFn({ method: 'POST' }).handler(() =>
  mutationRpc(async () => {
    const userId = await requireUserId()
    if (await app().repository.removeCalendarFeed(userId)) captureMutation(userId, 'calendar_feed_removed')
    return null
  }),
)

export const accountMethods = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => {
    const userId = await requireUserId()
    const [linked, authoritative] = await Promise.all([
      app().auth.api.listUserAccounts({ headers: getRequestHeaders() }),
      app().service.userById(userId),
    ])
    return {
      linked: linked.map((entry) => entry.providerId),
      availableProviders: configuredAuthProviders(),
      emailDelivery: Boolean(app().email),
      emailVerified: Boolean(authoritative?.emailVerified),
    }
  }),
)

/** Whether this player's linked GitHub account sponsors the project, for their own settings. */
export const githubSponsorship = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => {
    const userId = await requireUserId()
    const instance = app()
    const [linked, sponsorship] = await Promise.all([
      instance.auth.api.listUserAccounts({ headers: getRequestHeaders() }),
      instance.repository.githubSponsorship(userId),
    ])
    return {
      available: githubLinkConfigured() && instance.githubSponsors.configured,
      linked: linked.some((entry) => entry.providerId === 'github'),
      sponsorship,
    }
  }),
)

/** Whether this player's linked Discord account supports the project on Ko-fi, for their own settings. */
export const kofiSupport = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => {
    const userId = await requireUserId()
    const instance = app()
    const [linked, support] = await Promise.all([
      instance.auth.api.listUserAccounts({ headers: getRequestHeaders() }),
      instance.repository.kofiSupport(userId, Date.now()),
    ])
    return {
      available: configuredAuthProviders().includes('discord') && Boolean(process.env.KOFI_VERIFICATION_TOKEN?.trim()),
      linked: linked.some((entry) => entry.providerId === 'discord'),
      support,
    }
  }),
)

export const checkGithubSponsorship = createServerFn({ method: 'POST' }).handler(() =>
  mutationRpc(async () => {
    const userId = await requireUserId()
    const instance = app()
    try {
      await instance.githubSponsors.refresh()
    } catch (error) {
      reportServerFailure({ event: 'github_sponsor_refresh_failed', error })
      throw new Response('GitHub could not be reached', { status: 502 })
    }
    const sponsorship = await instance.repository.githubSponsorship(userId)
    instance.telemetry.posthog.capture({
      distinctId: userId,
      event: 'github_sponsorship_checked',
      properties: { sponsorship: sponsorship ?? 'none' },
    })
    return sponsorship
  }),
)

export const setOwnPassword = createServerFn({ method: 'POST' })
  .validator(setOwnPasswordSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const linked = await app().auth.api.listUserAccounts({ headers: getRequestHeaders() })
      if (linked.some((entry) => entry.providerId === 'credential'))
        throw new Response('this account already has a password', { status: 409 })
      await app().auth.api.setPassword({ body: { newPassword: data.password }, headers: getRequestHeaders() })
      captureMutation(userId, 'sign_in_method_added', { provider: 'password' })
      return null
    }),
  )

export const unlinkOwnAccount = createServerFn({ method: 'POST' })
  .validator(unlinkOwnAccountSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const status = await unlinkSignInMethod(userId, data.provider)
      if (status === 'missing') {
        throw new Response('this sign-in method is not linked', { status: 404 })
      } else if (status === 'two-factor') {
        throw new Response('disable two-factor authentication before removing your password', { status: 409 })
      } else if (status === 'last-method') {
        throw new Response('another available sign-in method must stay linked', { status: 409 })
      }
      captureMutation(userId, 'sign_in_method_removed', { provider: data.provider })
      return null
    }),
  )

export const userProfile = createServerFn({ method: 'GET' })
  .validator(userSchema)
  .handler(({ data }) => rpc(() => app().service.profileService.userProfile(data.userId)))

export const opponents = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], (id) => app().service.socialService.opponents(id))),
)

export const friendships = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn({ friends: [], incoming: [], outgoing: [] }, (id) => app().service.socialService.friendships(id))),
)

export const activeFriendInvite = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn(null, (id) => app().service.socialService.activeFriendInvite(id))),
)

export const friendInvite = createServerFn({ method: 'GET' })
  .validator(friendInviteSchema)
  .handler(({ data }) => rpc(() => app().service.socialService.friendInvite(data.token)))

export const createFriendInvite = createServerFn({ method: 'POST' }).handler(() => signedInAction(productActions.createFriendInvite, {}))

export const cancelFriendInvite = createServerFn({ method: 'POST' }).handler(() => signedInAction(productActions.cancelFriendInvite, {}))

export const acceptFriendInvite = createServerFn({ method: 'POST' })
  .validator(friendInviteSchema)
  .handler(({ data }) => signedInAction(productActions.acceptFriendInvite, data))

/** The players a name could mean, for someone with a friend to add. */
export const searchPlayers = createServerFn({ method: 'GET' })
  .validator(playerSearchSchema)
  .handler(({ data }) => rpc(async () => app().service.socialService.searchPlayers(await requireUserId(), data.query)))

export const requestFriend = createServerFn({ method: 'POST' })
  .validator(friendSchema)
  .handler(({ data }) => signedInAction(productActions.requestFriend, data))

export const acceptFriend = createServerFn({ method: 'POST' })
  .validator(friendSchema)
  .handler(({ data }) => signedInAction(productActions.acceptFriend, data))

export const rejectFriend = createServerFn({ method: 'POST' })
  .validator(friendSchema)
  .handler(({ data }) => signedInAction(productActions.rejectFriend, data))

export const removeFriend = createServerFn({ method: 'POST' })
  .validator(friendSchema)
  .handler(({ data }) => signedInAction(productActions.removeFriend, data))

export const collection = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], (id) => app().service.rosterService.collection(id))),
)

export const setOwned = createServerFn({ method: 'POST' })
  .validator(ownedSchema)
  .handler(({ data }) => signedInAction(productActions.setOwned, data))

export const collectionCounts = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn({}, (id) => app().service.rosterService.collectionCounts(id))),
)

export const fieldedDatasheets = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], (id) => app().service.profileService.fieldedDatasheets(id))),
)

export const setCollectionModels = createServerFn({ method: 'POST' })
  .validator(collectionModelsSchema)
  .handler(({ data }) => signedInAction(productActions.setCollectionModels, data))

export const collectionProgress = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn({}, (id) => app().service.rosterService.collectionProgress(id))),
)

export const setCollectionProgress = createServerFn({ method: 'POST' })
  .validator(collectionProgressSchema)
  .handler(({ data }) => signedInAction(productActions.setCollectionProgress, data))

export const collectionCountsAs = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn({}, (id) => app().service.rosterService.collectionCountsAs(id))),
)

export const setCollectionCountsAs = createServerFn({ method: 'POST' })
  .validator(collectionCountsAsSchema)
  .handler(({ data }) => signedInAction(productActions.setCollectionCountsAs, data))

export const collectionWishes = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn({}, (id) => app().service.rosterService.collectionWishes(id))),
)

export const setCollectionWanted = createServerFn({ method: 'POST' })
  .validator(collectionWantedSchema)
  .handler(({ data }) => signedInAction(productActions.setCollectionWanted, data))

export const moveCollectionWishes = createServerFn({ method: 'POST' })
  .validator(collectionWishMoveSchema)
  .handler(({ data }) => signedInAction(productActions.moveCollectionWishes, data))

export const importCollection = createServerFn({ method: 'POST' })
  .validator(collectionImportSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const result = await app().service.rosterService.importCollection(userId, data.rows, data.replace)
      captureMutation(userId, 'player_collection_imported', { rows: data.rows.length, replace: data.replace, ...result })
      return result
    }),
  )

export const collectionPhotos = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn({}, (id) => app().service.rosterService.collectionPhotos(id))),
)

/** Photos filed under another datasheet the entry's models count as, by photo id. */
export const collectionPhotoShows = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn({}, (id) => app().service.rosterService.collectionPhotoShows(id))),
)

const photoRateLimit = fixedWindowRateLimit('too many photo uploads', 12)

export const uploadCollectionPhoto = createServerFn({ method: 'POST' })
  .validator(collectionPhotoSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      const limited = photoRateLimit(getRequest())
      if (limited) throw limited
      const photoId = await app().collectionPhotos.upload(userId, data.entryId, data.image, data.shows)
      captureMutation(userId, 'collection_photo_uploaded')
      void recordScreening(app().photoScreening, data.image, COLLECTION_PHOTO_QUESTIONS, (properties) =>
        app().telemetry.posthog.capture({ distinctId: userId, event: 'collection_photo_screened', properties: properties }),
      )
      return photoId
    }),
  )

export const removeCollectionPhoto = createServerFn({ method: 'POST' })
  .validator(collectionPhotoIdSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().collectionPhotos.remove(userId, data.photoId)
      captureMutation(userId, 'collection_photo_removed')
      return null
    }),
  )

export const datasheetPhotos = createServerFn({ method: 'GET' })
  .validator(collectionPhotoSchema.pick({ entryId: true }))
  .handler(({ data }) => rpc(async () => app().collectionPhotos.gallery(data.entryId, await currentUserId())))

export const likeCollectionPhoto = createServerFn({ method: 'POST' })
  .validator(collectionPhotoLikeSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const userId = await requireUserId()
      await app().collectionPhotos.like(userId, data.photoId, data.liked)
      captureMutation(userId, 'collection_photo_liked', { liked: data.liked })
      return null
    }),
  )

const reportRateLimit = fixedWindowRateLimit('too many photo reports', 3)

/** Holds a photo the reporter can see for review and emails every administrator, where this instance sends email. */
export const reportCollectionPhoto = createServerFn({ method: 'POST' })
  .validator(collectionPhotoReportSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const reporter = await requireUser()
      const limited = reportRateLimit(getRequest())
      if (limited) throw limited
      const photo = await app().collectionPhotos.visibleTo(data.photoId, reporter.id)
      if (!photo) throw new Response('that photo is no longer shown', { status: 404 })
      await app().collectionPhotos.report(reporter.id, data.photoId)
      const delivery = app().email
      if (delivery && process.env.APP_URL) {
        const email = collectionPhotoReportEmail({ ...data, ownerId: photo.userId }, reporter, process.env.APP_URL)
        const admins = await app().repository.admins()
        await Promise.all(admins.map(({ id, email: to }) => delivery.send({ to, distinctId: id, ...email })))
      }
      captureMutation(reporter.id, 'collection_photo_reported')
      return null
    }),
  )

export const favouriteFactions = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], async (id) => app().service.rosterService.favouriteFactions(id, await servedFactions()))),
)

export const setFavouriteFaction = createServerFn({ method: 'POST' })
  .validator(favouriteFactionSchema)
  .handler(({ data }) => signedInAction(productActions.setFavouriteFaction, data))

export const favouriteDatasheets = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], (id) => app().service.rosterService.favouriteDatasheets(id))),
)

export const setFavouriteDatasheet = createServerFn({ method: 'POST' })
  .validator(favouriteDatasheetSchema)
  .handler(({ data }) => signedInAction(productActions.setFavouriteDatasheet, data))

export const favouriteDetachments = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], async (id) => app().service.rosterService.favouriteDetachments(id, await servedFactions()))),
)

export const setFavouriteDetachment = createServerFn({ method: 'POST' })
  .validator(favouriteDetachmentSchema)
  .handler(({ data }) => signedInAction(productActions.setFavouriteDetachment, data))

export const signInOptions = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => {
    const userAgent = getRequest().headers.get('user-agent')
    return {
      providers: offeredAuthProviders(userAgent),
      passwordReset: Boolean(app().email),
      verifiedNative: verifiedNativeSignIn(userAgent),
    }
  }),
)

export const collectionProfile = createServerFn({ method: 'GET' })
  .validator(userSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const profileCollection = await app().repository.collectionProfile(data.userId, await currentUserId())
      if (!profileCollection) return null
      const factions = await app().collectionUnitsFor()
      return {
        ...profileCollection,
        groups: groupCollection(profileCollection.entries, factions),
        wishlist: groupCollection(
          profileCollection.wishes.map((wish) => ({ entryId: wish.entryId, models: wish.wanted })),
          factions,
        ),
      }
    }),
  )
