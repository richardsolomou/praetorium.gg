import { describe, expect, it, vi } from 'vitest'
import { profileUpdate } from './profile'

const STORED_URL = 'https://s3.praetorium.gg/praetorium/avatars/stored.webp'

const { storeProfileImage } = vi.hoisted(() => ({
  storeProfileImage: vi.fn(async (dataUrl: string) => {
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(dataUrl)) throw new Error('Choose a JPEG, PNG or WebP profile picture.')
    return STORED_URL
  }),
}))

vi.mock('./avatarStorage', () => ({
  storeProfileImage,
  isStoredProfileImageUrl: (url: string) => url === STORED_URL,
}))

describe('profileUpdate', () => {
  it('trims the display name', async () => {
    expect(await profileUpdate({ name: '  Alice  ' })).toEqual({ ok: true, data: { name: 'Alice' } })
  })

  it.each([
    ['an empty display name', { name: '   ' }, 'Enter a display name.'],
    ['a player colour outside the palette', { colour: 'gold' }, 'Choose one of the offered colours.'],
    [
      'an arbitrary URL that never went through an upload',
      { image: 'https://evil.example/tracker.png' },
      'Choose a JPEG, PNG or WebP profile picture.',
    ],
    ['an image that is not a string', { image: 42 }, 'Choose a JPEG, PNG or WebP profile picture.'],
  ])('rejects %s', async (_case, update, error) => {
    expect(await profileUpdate(update)).toEqual({ ok: false, error })
  })

  it('accepts a name change that leaves the picture undefined', async () => {
    expect(await profileUpdate({ name: 'Alice', image: undefined })).toEqual({ ok: true, data: { name: 'Alice', image: undefined } })
  })

  it('stores a raster image and keeps only its URL', async () => {
    expect(await profileUpdate({ image: 'data:image/webp;base64,YXZhdGFy' })).toEqual({
      ok: true,
      data: { image: STORED_URL },
      uploaded: 'data:image/webp;base64,YXZhdGFy',
    })
  })

  it('passes an unchanged, already-stored URL through without storing it again', async () => {
    storeProfileImage.mockClear()
    expect(await profileUpdate({ image: STORED_URL })).toEqual({ ok: true, data: { image: STORED_URL } })
    expect(storeProfileImage).not.toHaveBeenCalled()
  })

  it('leaves a cleared image alone', async () => {
    expect(await profileUpdate({ image: null })).toEqual({ ok: true, data: { image: null } })
  })
})
