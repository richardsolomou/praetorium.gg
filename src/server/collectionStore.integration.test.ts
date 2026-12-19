import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MAX_DATASHEET_PHOTOS } from '../core/collectionPhotos'
import { freshDatabase } from '../db/testDatabase'
import { ProductOperator } from './productOperator'

describe.skipIf(!process.env.DATABASE_URL)('collection store', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  it('publishes model counts and revokes them on account deletion', async () => {
    const operator = new ProductOperator(fresh.database)
    const owner = randomUUID()
    const other = randomUUID()
    await operator.setCollectionModels({ userId: owner, entryId: 'warriors', models: 100, now: Date.now() })
    expect((await operator.collectionProfile(owner, null))?.entries).toEqual([{ entryId: 'warriors', models: 100, built: 0, painted: 0 }])
    await operator.setCollectionModels({ userId: owner, entryId: 'overlord', models: 2, now: Date.now() })
    expect((await operator.collectionProfile(owner, other))?.entries).toEqual(
      expect.arrayContaining([
        { entryId: 'warriors', models: 100, built: 0, painted: 0 },
        { entryId: 'overlord', models: 2, built: 0, painted: 0 },
      ]),
    )
    await operator.deleteUserData(owner)
    expect((await operator.collectionProfile(owner, null))?.entries).toEqual([])
  })

  it('moves wanted models onto the shelf in one write, refusing a move past the cap or beyond the wish and changing neither list', async () => {
    const operator = new ProductOperator(fresh.database)
    const owner = randomUUID()
    const lists = async () => ({
      shelf: (await operator.collectionByUser(owner)).map((row) => [row.entryId, row.models]),
      wishes: (await operator.collectionWishesByUser(owner)).map((row) => [row.entryId, row.wanted]),
    })
    await operator.setCollectionWanted({ userId: owner, entryId: 'immortals', wanted: 5, now: 1 })
    await operator.moveCollectionWishes({ userId: owner, entryId: 'immortals', models: 2, now: 2 })
    expect(await lists()).toEqual({ shelf: [['immortals', 2]], wishes: [['immortals', 3]] })

    await operator.setCollectionModels({ userId: owner, entryId: 'immortals', models: 9_999, now: 3 })
    await expect(operator.moveCollectionWishes({ userId: owner, entryId: 'immortals', models: 2, now: 4 })).rejects.toThrow(
      'Only 1 more model fits on your shelf',
    )
    await expect(operator.moveCollectionWishes({ userId: owner, entryId: 'immortals', models: 4, now: 4 })).rejects.toThrow(
      'Only 3 models are on your wishlist',
    )
    expect(await lists()).toEqual({ shelf: [['immortals', 9_999]], wishes: [['immortals', 3]] })

    await operator.moveCollectionWishes({ userId: owner, entryId: 'immortals', models: 1, now: 5 })
    expect(await lists()).toEqual({ shelf: [['immortals', 10_000]], wishes: [['immortals', 2]] })
  })

  it('keeps several photos per collection row, in order and up to the limit, and leaves every dropped photo for deletion', async () => {
    const operator = new ProductOperator(fresh.database)
    const [owner, other] = [randomUUID(), randomUUID()]
    const photos: string[] = Array.from({ length: MAX_DATASHEET_PHOTOS + 1 }, () => randomUUID())
    const [first, second] = photos as [string, string, ...string[]]
    for (const [index, photoId] of photos.slice(0, MAX_DATASHEET_PHOTOS).entries())
      await operator.setCollectionPhoto({ userId: owner, entryId: 'warriors', photoId, now: index + 1 })
    expect((await operator.collectionProfile(owner, null))?.entries).toEqual([
      { entryId: 'warriors', models: 1, built: 0, painted: 0, photoIds: photos.slice(0, MAX_DATASHEET_PHOTOS) },
    ])
    await expect(
      operator.setCollectionPhoto({ userId: owner, entryId: 'warriors', photoId: photos.at(-1)!, now: Date.now() }),
    ).rejects.toThrow(`up to ${MAX_DATASHEET_PHOTOS} photos`)

    await operator.removeCollectionPhoto(other, first)
    await operator.removeCollectionPhoto(owner, second)
    expect([await operator.collectionPhoto(first, null), await operator.collectionPhoto(second, null)]).toEqual([
      { userId: owner, entryId: 'warriors' },
      null,
    ])
    expect(await operator.collectionPhotoDeletions(1_000)).toContain(second)

    await operator.removeFromCollection(owner, 'warriors')
    await operator.setCollectionPhoto({ userId: owner, entryId: 'overlord', photoId: photos.at(-1)!, now: Date.now() })
    await operator.deleteUserData(owner)
    const dropped = await operator.collectionPhotoDeletions(1_000)
    expect(photos.every((photoId) => dropped.includes(photoId))).toBe(true)

    await operator.clearCollectionPhotoDeletions(photos)
    expect((await operator.collectionPhotoDeletions(1_000)).some((photoId) => photos.includes(photoId))).toBe(false)
  })

  it('lists a datasheet’s photos newest first until an administrator removes one', async () => {
    const operator = new ProductOperator(fresh.database)
    const entryId = `gallery-${randomUUID()}`
    const [shared, other] = [randomUUID(), randomUUID()]
    const [sharedPhoto, otherPhoto] = [randomUUID(), randomUUID()]
    for (const [userId, photoId, at] of [
      [shared, sharedPhoto, 1],
      [other, otherPhoto, 2],
    ] as const) {
      await operator.setCollectionModels({ userId, entryId, models: 1, now: at })
      await operator.setCollectionPhoto({ userId, entryId, photoId, now: at })
    }
    expect((await operator.datasheetPhotos(entryId, null, 12)).map((row) => row.photoId)).toEqual([otherPhoto, sharedPhoto])
    await operator.removeCollectionPhotoById(sharedPhoto)
    expect([
      (await operator.datasheetPhotos(entryId, null, 12)).map((row) => row.photoId),
      await operator.collectionPhotoDeletions(1_000),
    ]).toEqual([[otherPhoto], expect.arrayContaining([sharedPhoto])])
  })

  it('ranks a datasheet’s photos by likes, counting each reader once and withdrawing a deleted reader’s like', async () => {
    const operator = new ProductOperator(fresh.database)
    const entryId = `likes-${randomUUID()}`
    const [older, newer, reader] = [randomUUID(), randomUUID(), randomUUID()]
    const [olderPhoto, newerPhoto] = [randomUUID(), randomUUID()]
    const gallery = async (viewerId: string | null) =>
      (await operator.datasheetPhotos(entryId, viewerId, 12)).map(({ photoId, likes, liked }) => [photoId, likes, liked])
    for (const [userId, photoId, at] of [
      [older, olderPhoto, 1],
      [newer, newerPhoto, 2],
    ] as const) {
      await operator.setCollectionModels({ userId, entryId, models: 1, now: at })
      await operator.setCollectionPhoto({ userId, entryId, photoId, now: at })
    }
    await expect(operator.setCollectionPhotoLike({ userId: older, photoId: olderPhoto, liked: true, now: 3 })).rejects.toThrow(
      'your own photo',
    )
    await operator.setCollectionPhotoLike({ userId: reader, photoId: olderPhoto, liked: true, now: 3 })
    await operator.setCollectionPhotoLike({ userId: reader, photoId: olderPhoto, liked: true, now: 4 })
    expect(await gallery(reader)).toEqual([
      [olderPhoto, 1, true],
      [newerPhoto, 0, false],
    ])
    await operator.deleteUserData(reader)
    expect(await gallery(null)).toEqual([
      [newerPhoto, 0, false],
      [olderPhoto, 0, false],
    ])
  })

  it('holds a reported photo from everyone but its owner and administrators until one keeps it, then only flags it', async () => {
    const operator = new ProductOperator(fresh.database)
    const entryId = `held-${randomUUID()}`
    const [owner, reader] = [randomUUID(), randomUUID()]
    const photoId = randomUUID()
    const shown = async (viewerId: string | null) => (await operator.datasheetPhotos(entryId, viewerId, 12)).map((row) => row.photoId)
    const held = async () => (await operator.heldCollectionPhotos(1_000)).find((row) => row.photoId === photoId)?.shown ?? null
    await operator.setCollectionModels({ userId: owner, entryId, models: 1, now: 1 })
    await operator.setCollectionPhoto({ userId: owner, entryId, photoId, now: 1 })
    await expect(operator.reportCollectionPhoto({ userId: owner, photoId })).rejects.toThrow('your own photo')
    await operator.reportCollectionPhoto({ userId: reader, photoId })
    expect([await shown(null), await shown(reader), await shown(owner), await operator.collectionPhoto(photoId, reader)]).toEqual([
      [],
      [],
      [photoId],
      null,
    ])
    expect([await held(), await operator.collectionPhotoForAdmin(photoId)]).toEqual([false, { userId: owner, entryId }])
    expect([(await operator.collectionProfile(owner, reader))?.entries, (await operator.collectionProfile(owner, owner))?.entries]).toEqual(
      [[{ entryId, models: 1, built: 0, painted: 0 }], [{ entryId, models: 1, built: 0, painted: 0, photoIds: [photoId] }]],
    )
    await expect(operator.setCollectionPhotoLike({ userId: reader, photoId, liked: true, now: 2 })).rejects.toThrow('no longer shown')
    await operator.keepCollectionPhoto(photoId)
    expect([await shown(null), await held()]).toEqual([[photoId], null])
    await operator.reportCollectionPhoto({ userId: randomUUID(), photoId })
    expect([await shown(null), await held()]).toEqual([[photoId], true])
    await operator.keepCollectionPhoto(photoId)
    expect(await held()).toBeNull()
  })

  it('pages the newest photos for administrators, leaving out those awaiting review', async () => {
    const operator = new ProductOperator(fresh.database)
    const entryId = `recent-${randomUUID()}`
    const [owner, other, reader] = [randomUUID(), randomUUID(), randomUUID()]
    const [older, newer, reported, flagged, others] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()]
    const now = Date.now()
    await operator.setCollectionModels({ userId: owner, entryId, models: 4, now })
    await operator.setCollectionModels({ userId: other, entryId, models: 1, now })
    await operator.setCollectionPhoto({ userId: owner, entryId, photoId: older, now })
    await operator.setCollectionPhoto({ userId: owner, entryId, photoId: newer, now: now + 1 })
    await operator.setCollectionPhoto({ userId: owner, entryId, photoId: reported, now: now + 2 })
    await operator.setCollectionPhoto({ userId: owner, entryId, photoId: flagged, now: now + 3 })
    await operator.setCollectionPhoto({ userId: other, entryId, photoId: others, now: now + 4 })
    await operator.reportCollectionPhoto({ userId: reader, photoId: reported })
    await operator.keepCollectionPhoto(flagged)
    await operator.reportCollectionPhoto({ userId: reader, photoId: flagged })
    const everyone = await operator.adminCollectionPhotos({ before: null, limit: 100 })
    expect(everyone.photos.filter((row) => row.entryId === entryId).map((row) => row.photoId)).toEqual([others, newer, older])
    const after = await operator.adminCollectionPhotos({ before: { at: now + 4, id: others }, limit: 100 })
    expect(after.photos.filter((row) => row.entryId === entryId).map((row) => row.photoId)).toEqual([newer, older])
  })
})
