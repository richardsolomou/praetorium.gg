import { createServerFn } from '@tanstack/react-start'
import { app } from '../app'
import type { AdminAction } from '../../admin'
import { requireAdmin } from '../playerSession'
import { mutationRpc, rpc } from '../rpc'
import { adminUsersSchema, userSchema } from '../../contracts/schemas'
import { adminCollectionPhotosSchema, collectionPhotoIdSchema } from '../../contracts/collection'
import { collectionDatasheets } from '../../core/collection'

const track = (actorId: string, action: AdminAction) =>
  app().telemetry.posthog.capture({ distinctId: actorId, event: 'admin_action', properties: { action } })

/** Counted only once the action has succeeded. */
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

export const adminUsers = createServerFn({ method: 'GET' })
  .validator(adminUsersSchema)
  .handler(({ data }) => adminRead(() => app().repository.adminUsers(data)))

export const deleteUserAsAdmin = createServerFn({ method: 'POST' })
  .validator(userSchema)
  .handler(({ data }) =>
    adminAction('user-deleted', async (adminId) => {
      const result = await app().auth.deleteUserAsAdmin(adminId, data.userId)
      if (result === 'forbidden') throw new Response('admin access required', { status: 403 })
      if (result === 'self') throw new Response('delete your own account from your profile', { status: 409 })
      if (result === 'admin') throw new Response('remove the administrator role before deleting the account', { status: 409 })
      if (result === 'missing') throw new Response('the user does not exist', { status: 404 })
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

/** Names even a datasheet the current rules no longer have, as the collection does. */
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
