import { publicRead } from './crawlerRequests'

/**
 * Under the client's 30 second `SSR_STALE_TIME` with room for the page to load, so its hydrated data is still fresh,
 * and short, so a deploy's removed assets are soon unreferenced.
 */
export const SHARED_PAGE_CACHE = 'public, max-age=0, s-maxage=20'

const SIGNED_IN = /(?:^|;\s*)(?:__Secure-)?better-auth\./

/**
 * Any `better-auth.` cookie counts, forged or not: mistaking a forged one for a session only costs an uncached page,
 * while the reverse would share a player's page.
 */
function signedOutPublicRead(request: Request) {
  if (request.headers.has('authorization') || SIGNED_IN.test(request.headers.get('cookie') ?? '')) return false
  return publicRead(request)
}

/**
 * Only pages every signed-out reader receives byte for byte qualify, so never the roster library, which reads the
 * guest's own cookies while rendering.
 */
export function sharedPageCache(request: Request, response: Response) {
  if (response.status !== 200 || response.headers.has('cache-control') || response.headers.has('set-cookie')) return null
  if (!response.headers.get('content-type')?.startsWith('text/html')) return null
  return signedOutPublicRead(request) && new URL(request.url).pathname !== '/rosters' ? SHARED_PAGE_CACHE : null
}
