import { loopback } from './origins'

/**
 * A host in words, or an app on the same device for a loopback address or one no browser opens; null when it is no
 * address.
 */
export function consentDestination(address: string | null) {
  const parsed = address ? URL.parse(address) : null
  if (!parsed) return null
  const web = parsed.protocol === 'https:' || parsed.protocol === 'http:'
  return web && !loopback(parsed.hostname) ? parsed.hostname : 'an app on this device'
}
