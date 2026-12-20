import { boundedBody } from './boundedBody'
import { ingestPath, type PostHogEnvironment } from '../contracts/posthog'

// A same-origin request carries the application's session cookie and any bearer token, and PostHog reads neither. Its
// Referer is the full address of the page, such as a password reset link with its token, which the SDK masks in the
// event itself.
const credentialHeaders = ['cookie', 'authorization', 'referer']
// `fetch` sets these itself: the upstream host, a body length, and only the encodings it can decode.
const transportHeaders = [
  'host',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'te',
  'trailer',
  'content-length',
  'accept-encoding',
]

/**
 * Forwards a request under `ingestPath` to PostHog: `static/` and `array/` paths to the assets host, everything else
 * to the ingestion host.
 */
export async function forwardToPostHog(request: Request, environment: Pick<PostHogEnvironment, 'host' | 'assetsHost'>) {
  const url = new URL(request.url)
  const path = url.pathname.slice(ingestPath.length) || '/'
  const upstream = /^\/(?:static|array)\//.test(path) ? environment.assetsHost : environment.host

  const dropped = new Set([...credentialHeaders, ...transportHeaders])
  const headers = new Headers([...request.headers].filter(([name]) => !dropped.has(name) && !name.startsWith('cf-')))

  const body = await boundedBody(request, 4 * 1024 * 1024)
  if (!body) return new Response('Payload too large', { status: 413 })
  const response = await fetch(`${upstream}${path}${url.search}`, {
    method: request.method,
    headers,
    body: request.method === 'GET' || request.method === 'HEAD' ? null : body,
    redirect: 'manual',
  })

  const responseHeaders = new Headers(response.headers)
  // `fetch` has decoded the body already, so its original encoding and length no longer describe it.
  for (const name of ['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive']) responseHeaders.delete(name)
  // A third party must not set cookies on this application's origin.
  responseHeaders.delete('set-cookie')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: responseHeaders })
}
