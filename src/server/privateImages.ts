import { notFound } from './notFound'
import { objectsIn, privateR2Client } from './r2Client'

const DATA_URL_START = /^data:image\/(png|jpeg|webp);base64,/
const NOT_BASE64 = /[^A-Za-z0-9+/]/
const FORMATS = {
  png: { contentType: 'image/png', matches: (bytes: Buffer) => bytes.subarray(0, 4).toString('hex') === '89504e47' },
  jpeg: { contentType: 'image/jpeg', matches: (bytes: Buffer) => bytes.subarray(0, 3).toString('hex') === 'ffd8ff' },
  webp: {
    contentType: 'image/webp',
    matches: (bytes: Buffer) => bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP',
  },
}

type ImageFormat = keyof typeof FORMATS

export const sniffedImageType = (bytes: Buffer) => Object.values(FORMATS).find((format) => format.matches(bytes))?.contentType

/** Null unless the bytes match the declared format and that format is one of `formats`. */
export function parseImageDataUrl(image: string, formats: readonly ImageFormat[] = ['png', 'jpeg', 'webp']) {
  // One pattern for the whole URL can overflow the stack on a payload of several megabytes, so the payload is only searched.
  const start = DATA_URL_START.exec(image)
  const format = start?.[1] as ImageFormat | undefined
  if (!start || !format || !formats.includes(format)) return null
  const payload = image.slice(start[0].length)
  const digits = payload.endsWith('==') ? payload.slice(0, -2) : payload.endsWith('=') ? payload.slice(0, -1) : payload
  if (!digits || NOT_BASE64.test(digits)) return null
  const bytes = Buffer.from(digits, 'base64')
  return FORMATS[format].matches(bytes) ? { format, contentType: FORMATS[format].contentType, bytes } : null
}

export type PrivateObjects = {
  head: (key: string) => Promise<boolean>
  put: (key: string, body: Uint8Array, contentType: string) => Promise<void>
  get: (key: string) => Promise<Uint8Array | null>
  /** Succeeds when the object is already gone. */
  delete: (key: string) => Promise<void>
}

/**
 * Null where the private bucket is not configured, as in previews; local stacks keep objects on disk, where only
 * allowlisted public keys are served.
 */
export function privateObjects(environment: NodeJS.ProcessEnv = process.env): PrivateObjects | null {
  const objects = objectsIn(environment, privateR2Client)
  return objects && { ...objects, put: (key, body, contentType) => objects.put(key, body, { 'content-type': contentType }) }
}

/** Never cached, because access can be revoked. */
export async function privateImageResponse(objects: PrivateObjects | null, key: string) {
  if (!objects) return new Response('image storage is not available', { status: 503, headers: { 'Cache-Control': 'no-store' } })
  const stored = await objects.get(key)
  const bytes = stored && Buffer.from(stored)
  const contentType = bytes && sniffedImageType(bytes)
  if (!bytes || !contentType) return notFound()
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
