import { hash } from 'node:crypto'
import { PROFILE_IMAGE_MAX_LENGTH } from '../authConfig'
import { configuredObjectStore, type ObjectStore, publicAssetsBaseUrl, putIfAbsent } from './objectStorage'
import { boundedBytes } from './boundedBody'
import { parseImageDataUrl, sniffedImageType } from './privateImages'

const CONTENT_TYPE_EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
const avatarOrigins = new Set(['https://avatars.githubusercontent.com', 'https://lh3.googleusercontent.com', 'https://cdn.discordapp.com'])
const FETCHED_IMAGE_MAX_BYTES = 5_000_000

/**
 * An unmodified save re-sends `user.image`, which must pass straight through, while any other URL is refused, as it
 * could be an attacker's own unbounded `<img>` source.
 */
export function isStoredProfileImageUrl(url: string): boolean {
  return [publicAssetsBaseUrl(), 'https://s3.praetorium.gg/praetorium'].some((base) => {
    const prefix = `${base}/avatars/`
    return url.startsWith(prefix) && /^[0-9a-f]{64}\.(?:jpg|png|webp)$/.test(url.slice(prefix.length))
  })
}

/**
 * `user.image` rides in every session cookie that mirrors it, so a data URL kept there would overflow later requests'
 * headers.
 */
export async function storeProfileImage(dataUrl: string): Promise<string> {
  if (dataUrl.length > PROFILE_IMAGE_MAX_LENGTH) throw new Error('Choose a JPEG, PNG or WebP profile picture.')
  const image = parseImageDataUrl(dataUrl)
  if (!image) throw new Error('Choose a JPEG, PNG or WebP profile picture.')
  const store = configuredObjectStore()
  if (!store) throw new Error('Profile picture uploads are not available.')
  return storeAvatarBytes(store, image.bytes, CONTENT_TYPE_EXTENSION[image.contentType] as string, image.contentType)
}

/**
 * Keeps `user.image` from ever holding a link outside our own object store; returns null instead of throwing, as a
 * broken or slow avatar fetch must not block sign-up or linking.
 */
export async function storeProfileImageFromUrl(url: string): Promise<string | null> {
  const source = URL.parse(url)
  if (!source || !avatarOrigins.has(source.origin) || source.username || source.password) return null
  const store = configuredObjectStore()
  if (!store) return null
  let bytes: Buffer
  try {
    const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(5000) })
    if (!response.ok) return null
    bytes = await boundedBytes(response, FETCHED_IMAGE_MAX_BYTES, 'profile picture too large')
  } catch {
    return null
  }
  const contentType = sniffedImageType(bytes)
  if (!contentType) return null
  return storeAvatarBytes(store, bytes, CONTENT_TYPE_EXTENSION[contentType] as string, contentType)
}

async function storeAvatarBytes(store: ObjectStore, bytes: Buffer, extension: string, contentType: string): Promise<string> {
  const key = `avatars/${hash('sha256', bytes)}.${extension}`
  await putIfAbsent(store, key, bytes, contentType)
  return `${store.publicBaseUrl}/${key}`
}
