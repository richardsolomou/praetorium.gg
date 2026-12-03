import { boundedBody } from './boundedBody'

/** Better Auth parses POST bodies before running endpoint middleware, so the size bound comes first. */
export async function authPostRequest(request: Request) {
  const limit = new URL(request.url).pathname.startsWith('/api/auth/native-auth-token/') ? 8 * 1024 : 1024 * 1024
  const body = await boundedBody(request, limit)
  return body && new Request(request.url, { method: 'POST', headers: request.headers, body, signal: request.signal })
}
