import { hash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PROFILE_IMAGE_MAX_LENGTH } from '../authConfig'
import { isStoredProfileImageUrl, storeProfileImage, storeProfileImageFromUrl } from './avatarStorage'

const PUBLIC_BASE_URL = 'https://s3.praetorium.gg'

const { configuredObjectStore, putIfAbsent, publicAssetsBaseUrl } = vi.hoisted(() => ({
  configuredObjectStore: vi.fn(),
  putIfAbsent: vi.fn(),
  publicAssetsBaseUrl: vi.fn(() => 'https://s3.praetorium.gg'),
}))

vi.mock('./objectStorage', () => ({ configuredObjectStore, putIfAbsent, publicAssetsBaseUrl }))

const STORE = { publicBaseUrl: PUBLIC_BASE_URL, head: vi.fn(), put: vi.fn() }
const WEBP_BYTES = Buffer.from('RIFF\0\0\0\0WEBP')
const WEBP = `data:image/webp;base64,${WEBP_BYTES.toString('base64')}`

beforeEach(() => configuredObjectStore.mockReturnValue(STORE))
afterEach(() => vi.clearAllMocks())

describe('storeProfileImage', () => {
  it.each([
    ['a format outside the allowed raster types', 'data:image/svg+xml;base64,PHN2Zy8+'],
    ['bytes that do not match the declared format', 'data:image/webp;base64,YXZhdGFy'],
  ])('rejects %s', async (_case, dataUrl) => {
    await expect(storeProfileImage(dataUrl)).rejects.toThrow('Choose a JPEG, PNG or WebP profile picture.')
    expect(putIfAbsent).not.toHaveBeenCalled()
  })

  it('rejects a payload over the configured length before touching storage', async () => {
    await expect(storeProfileImage(`data:image/png;base64,${'a'.repeat(PROFILE_IMAGE_MAX_LENGTH)}`)).rejects.toThrow(
      'Choose a JPEG, PNG or WebP profile picture.',
    )
    expect(configuredObjectStore).not.toHaveBeenCalled()
  })

  it('fails clearly when the instance has no object storage configured', async () => {
    configuredObjectStore.mockReturnValue(null)
    await expect(storeProfileImage(WEBP)).rejects.toThrow('Profile picture uploads are not available.')
  })

  it('uploads under a content-addressed key and returns its public URL', async () => {
    const key = `avatars/${hash('sha256', WEBP_BYTES)}.webp`
    expect(await storeProfileImage(WEBP)).toBe(`${PUBLIC_BASE_URL}/${key}`)
    expect(putIfAbsent).toHaveBeenCalledWith(STORE, key, WEBP_BYTES, 'image/webp')
  })
})

describe('storeProfileImageFromUrl', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('returns null when the instance has no object storage configured, without fetching', async () => {
    configuredObjectStore.mockReturnValue(null)
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    expect(await storeProfileImageFromUrl('https://avatars.githubusercontent.com/avatar.png')).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('only contacts provider avatar origins', async () => {
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    await storeProfileImageFromUrl('https://example.test/avatar.png')
    expect(request).not.toHaveBeenCalled()
  })

  it('downloads and uploads under a content-addressed key', async () => {
    const bytes = Buffer.from('89504e470d0a1a0a', 'hex')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(bytes, { status: 200, headers: { 'content-type': 'image/png' } })),
    )
    const url = await storeProfileImageFromUrl('https://avatars.githubusercontent.com/avatar.png')
    expect(fetch).toHaveBeenCalledWith(
      new URL('https://avatars.githubusercontent.com/avatar.png'),
      expect.objectContaining({ redirect: 'error' }),
    )
    expect(url).toMatch(/^https:\/\/s3\.praetorium\.gg\/avatars\/[0-9a-f]{64}\.png$/)
    expect(putIfAbsent).toHaveBeenCalledWith(STORE, expect.stringContaining('avatars/'), bytes, 'image/png')
  })

  it.each([
    ['a fetch that fails outright', () => Promise.reject(new Error('network error'))],
    ['a non-OK response', async () => new Response(null, { status: 404 })],
    [
      'a content type outside the allowed raster types',
      async () => new Response('<svg/>', { status: 200, headers: { 'content-type': 'image/svg+xml' } }),
    ],
  ])('returns null for %s', async (_case, answer) => {
    vi.stubGlobal('fetch', answer)
    expect(await storeProfileImageFromUrl('https://avatars.githubusercontent.com/avatar.png')).toBeNull()
    expect(putIfAbsent).not.toHaveBeenCalled()
  })
})

describe('isStoredProfileImageUrl', () => {
  const key = 'a'.repeat(64)

  it.each([
    ['accepts a URL this module could have produced', `${PUBLIC_BASE_URL}/avatars/${key}.webp`, true],
    ['accepts a legacy avatar URL saved profiles still hold', `https://s3.praetorium.gg/praetorium/avatars/${key}.webp`, true],
    ['rejects a data URL, which is a fresh upload', 'data:image/webp;base64,YXZhdGFy', false],
    ['rejects a URL under a different origin, however plausible its path looks', `https://evil.example/avatars/${key}.webp`, false],
    ['rejects a same-origin URL whose key is not a content hash', `${PUBLIC_BASE_URL}/avatars/not-a-hash.webp`, false],
  ])('%s', (_case, url, stored) => {
    expect(isStoredProfileImageUrl(url)).toBe(stored)
  })
})
