import { createServerFn } from '@tanstack/react-start'
import { app } from '../app'
import type { AdminAction } from '../../admin'
import { requireAdmin } from '../playerSession'
import { mutationRpc, rpc } from '../rpc'
import {
  adminBattleRankingSchema,
  adminBattleReviewSchema,
  adminBattleSchema,
  adminConnectionSchema,
  adminLeaderboardChecksSchema,
  adminPlayerBattlesSchema,
  adminPlayerRankingSchema,
  adminRenameSchema,
  adminSessionSchema,
  adminUnlinkSchema,
  adminUsersSchema,
  setAdminRoleSchema,
  userSchema,
} from '../../contracts/schemas'
import { unlinkSignInMethod } from '../signInMethods'
import { adminCollectionPhotosSchema, collectionPhotoIdSchema } from '../../contracts/collection'
import { collectionDatasheets } from '../../core/collection'

/** Every administrator action is counted under one event, named by what was done. */
const track = (actorId: string, action: AdminAction) =>
  app().telemetry.posthog.capture({ distinctId: actorId, event: 'admin_action', properties: { action } })

/** Refuses anyone but an administrator, then counts the action once it has succeeded. */
const adminAction = (action: AdminAction, work: (adminId: string) => Promise<unknown>) =>
  mutationRpc(async () => {
    const adminId = await requireAdmin()
    await work(adminId)
    track(adminId, action)
    return null
  })

const adminRead = <T>(read: () => Promise<T>) =>
  rpc(async () => {
    await requireAdmin()
    return read()
  })

function found<T>(value: T | null | undefined | false, what = 'the user does not exist'): T {
  if (!value) throw new Response(what, { status: 404 })
  return value
}

export const adminUsers = createServerFn({ method: 'GET' })
  .validator(adminUsersSchema)
  .handler(({ data }) => adminRead(() => app().repository.adminUsers(data)))

export const setAdminRole = createServerFn({ method: 'POST' })
  .validator(setAdminRoleSchema)
  .handler(({ data }) =>
    adminAction('role-changed', async (adminId) => {
      const result = await app().auth.changeUserRole(adminId, data.userId, data.role)
      if (result === 'forbidden') throw new Response('admin access required', { status: 403 })
      if (result === 'self') throw new Response('you cannot change your own administrator role', { status: 409 })
      if (result === 'last-admin') throw new Response('at least one administrator must remain', { status: 409 })
      found(result !== 'missing')
    }),
  )

export const deleteUserAsAdmin = createServerFn({ method: 'POST' })
  .validator(userSchema)
  .handler(({ data }) =>
    adminAction('user-deleted', async (adminId) => {
      const result = await app().auth.deleteUserAsAdmin(adminId, data.userId)
      if (result === 'forbidden') throw new Response('admin access required', { status: 403 })
      if (result === 'self') throw new Response('delete your own account from your profile', { status: 409 })
      if (result === 'admin') throw new Response('remove the administrator role before deleting the account', { status: 409 })
      found(result !== 'missing')
    }),
  )

export const adminUserSessions = createServerFn({ method: 'GET' })
  .validator(userSchema)
  .handler(({ data }) => adminRead(() => app().auth.userSessions(data.userId)))

export const revokeSessionAsAdmin = createServerFn({ method: 'POST' })
  .validator(adminSessionSchema)
  .handler(({ data }) =>
    adminAction('session-revoked', async () => {
      found(await app().auth.revokeUserSession(data.userId, data.sessionId), 'that session has already ended')
    }),
  )

export const revokeSessionsAsAdmin = createServerFn({ method: 'POST' })
  .validator(userSchema)
  .handler(({ data }) =>
    adminAction('sessions-revoked', async () => {
      await app().auth.revokeAllUserSessions(data.userId)
    }),
  )

export const renameUserAsAdmin = createServerFn({ method: 'POST' })
  .validator(adminRenameSchema)
  .handler(({ data }) =>
    adminAction('profile-renamed', async () => {
      found(await app().service.userById(data.userId))
      const result = await app().auth.moderateProfile(data.userId, { name: data.name })
      if (!result.ok) throw new Response(result.error, { status: 400 })
    }),
  )

export const removeUserImageAsAdmin = createServerFn({ method: 'POST' })
  .validator(userSchema)
  .handler(({ data }) =>
    adminAction('profile-image-removed', async () => {
      const result = await app().auth.moderateProfile(data.userId, { image: null })
      if (!result.ok) throw new Response(result.error, { status: 404 })
    }),
  )

export const markEmailVerifiedAsAdmin = createServerFn({ method: 'POST' })
  .validator(userSchema)
  .handler(({ data }) =>
    adminAction('email-verified', async () => {
      found(await app().auth.markEmailVerified(data.userId))
    }),
  )

export const sendVerificationEmailAsAdmin = createServerFn({ method: 'POST' })
  .validator(userSchema)
  .handler(({ data }) =>
    adminAction('verification-sent', async () => {
      if (!app().email) throw new Response('this instance does not send email', { status: 409 })
      found(await app().auth.sendVerificationEmailTo(data.userId))
    }),
  )

export const sendPasswordResetAsAdmin = createServerFn({ method: 'POST' })
  .validator(userSchema)
  .handler(({ data }) =>
    adminAction('password-reset-sent', async () => {
      if (!app().email) throw new Response('this instance does not send email', { status: 409 })
      found(await app().auth.sendPasswordResetTo(data.userId))
    }),
  )

export const unlinkSignInMethodAsAdmin = createServerFn({ method: 'POST' })
  .validator(adminUnlinkSchema)
  .handler(({ data }) =>
    adminAction('sign-in-method-unlinked', async () => {
      const status = await unlinkSignInMethod(data.userId, data.provider)
      found(status !== 'missing', 'that sign-in method is not linked')
      if (status === 'two-factor')
        throw new Response('the player must turn off two-factor before their password is removed', { status: 409 })
      if (status === 'last-method') throw new Response('another available sign-in method must stay linked', { status: 409 })
    }),
  )

export const adminUserConnections = createServerFn({ method: 'GET' })
  .validator(userSchema)
  .handler(({ data }) => adminRead(() => app().auth.mcpConnectionsFor(data.userId)))

export const revokeConnectionAsAdmin = createServerFn({ method: 'POST' })
  .validator(adminConnectionSchema)
  .handler(({ data }) =>
    adminAction('connection-revoked', async () => {
      await app().auth.revokeMcpConsent(data.userId, data.connectionId)
    }),
  )

export const adminPlayerBattles = createServerFn({ method: 'GET' })
  .validator(adminPlayerBattlesSchema)
  .handler(({ data }) => adminRead(() => app().service.adminLeaderboardService.playerBattles(data.userId, data.before)))

export const adminLeaderboardChecks = createServerFn({ method: 'GET' })
  .validator(adminLeaderboardChecksSchema)
  .handler(({ data }) => adminRead(() => app().service.adminLeaderboardService.checks(data.page)))

export const adminLeaderboardExclusions = createServerFn({ method: 'GET' }).handler(() =>
  adminRead(() => app().service.adminLeaderboardService.exclusions()),
)

export const rankBattleAsAdmin = createServerFn({ method: 'POST' })
  .validator(adminBattleRankingSchema)
  .handler(({ data }) =>
    adminAction(data.counts ? 'battle-put-back-on-leaderboard' : 'battle-kept-off-leaderboard', async (adminId) => {
      found(await app().service.adminLeaderboardService.rankBattle(data.battle, data.counts, adminId), 'that battle does not exist')
    }),
  )

export const reviewBattleAsAdmin = createServerFn({ method: 'POST' })
  .validator(adminBattleReviewSchema)
  .handler(({ data }) =>
    adminAction(data.reasons.length ? 'battle-marked-fine' : 'battle-checked-again', async (adminId) => {
      found(await app().service.adminLeaderboardService.reviewBattle(data.battle, data.reasons, adminId), 'that battle does not exist')
    }),
  )

export const rankPlayerAsAdmin = createServerFn({ method: 'POST' })
  .validator(adminPlayerRankingSchema)
  .handler(({ data }) =>
    adminAction(data.counts ? 'player-put-back-on-leaderboard' : 'player-kept-off-leaderboard', async (adminId) => {
      found(await app().service.adminLeaderboardService.rankPlayer(data.userId, data.counts, adminId))
    }),
  )

export const deleteBattleAsAdmin = createServerFn({ method: 'POST' })
  .validator(adminBattleSchema)
  .handler(({ data }) =>
    adminAction('battle-deleted', async () => {
      found(await app().service.deleteBattleAsAdmin(data.battle), 'that battle does not exist')
    }),
  )

export const heldCollectionPhotos = createServerFn({ method: 'GET' }).handler(() =>
  adminRead(async () => withDatasheetNames(await app().collectionPhotos.held())),
)

export const adminCollectionPhotos = createServerFn({ method: 'GET' })
  .validator(adminCollectionPhotosSchema)
  .handler(({ data }) =>
    adminRead(async () => {
      const page = await app().collectionPhotos.browse(data.before)
      return { ...page, photos: await withDatasheetNames(page.photos) }
    }),
  )

/** Names each photo's datasheet and faction, as the collection names one the current rules no longer have. */
async function withDatasheetNames<Photo extends { entryId: string }>(photos: Photo[]) {
  const sheets = collectionDatasheets(await app().collectionUnitsFor())
  return photos.map((photo) => {
    const sheet = sheets.get(photo.entryId)
    return {
      ...photo,
      name: sheet?.name ?? 'A datasheet from earlier rules',
      sheet: sheet ? { catalogueId: sheet.catalogueId, slug: sheet.slug, faction: sheet.faction } : null,
    }
  })
}

export const keepCollectionPhotoAsAdmin = createServerFn({ method: 'POST' })
  .validator(collectionPhotoIdSchema)
  .handler(({ data }) =>
    adminAction('collection-photo-kept', async () => {
      await app().collectionPhotos.keep(data.photoId)
    }),
  )

export const removeCollectionPhotoAsAdmin = createServerFn({ method: 'POST' })
  .validator(collectionPhotoIdSchema)
  .handler(({ data }) =>
    adminAction('collection-photo-removed', async () => {
      await app().collectionPhotos.removeById(data.photoId)
    }),
  )
