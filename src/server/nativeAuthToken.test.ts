import { describe, expect, it } from 'vitest'
import { nativeAuthProofRequest } from './nativeAuthToken'

describe('native authentication proof requests', () => {
  const page = 'https://praetorium.gg/sign-in?next=%2Frosters'

  it.each<[string, Record<string, string>, string | null]>([
    ['/native-auth-token/exchange', { referer: page }, 'https://praetorium.gg'],
    ['/native-auth-token/consume', { origin: 'null', referer: page }, 'https://praetorium.gg'],
    ['/native-auth-token/exchange', { 'sec-fetch-site': 'same-origin' }, 'https://praetorium.gg'],
    ['/native-auth-token/start', {}, null],
  ])('normalizes the origin for %s from %o', (endpoint, sent, expected) => {
    const headers = new Headers({ cookie: 'better-auth.session_token=webview-cookie', ...sent })
    const request = new Request(`https://praetorium.gg/api/auth${endpoint}`, { method: 'POST', headers, body: '{}' })

    expect(nativeAuthProofRequest(request, 'https://praetorium.gg/api/auth').headers.get('origin')).toBe(expected)
  })

  it.each<Record<string, string>>([
    { origin: 'https://example.com' },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site' },
    // An older browser posting another site's form, which asked for no referrer, sends none of the three.
    {},
    { origin: 'null' },
    { referer: 'https://example.com/form' },
    { origin: 'null', referer: 'https://example.com/form' },
  ])('refuses a proof another site posts: %o', (headers) => {
    const request = new Request('https://praetorium.gg/api/auth/native-auth-token/exchange', { method: 'POST', headers, body: '{}' })
    expect(nativeAuthProofRequest(request, 'https://praetorium.gg/api/auth')).toHaveProperty('status', 403)
  })

  it('refuses a one-time session token another site posts', () => {
    const request = new Request('https://praetorium.gg/api/auth/one-time-token/verify', {
      method: 'POST',
      headers: { 'sec-fetch-site': 'cross-site' },
      body: '{}',
    })
    expect(nativeAuthProofRequest(request, 'https://praetorium.gg/api/auth')).toHaveProperty('status', 403)
  })

  it('reconstructs a request supplied by another server runtime', async () => {
    const body = new TextEncoder().encode('{"proof":true}')
    const request = {
      body: new Response(body).body,
      headers: new Headers({ cookie: 'better-auth.session_token=webview-cookie', referer: 'https://praetorium.gg/sign-in' }),
      method: 'POST',
      url: 'https://praetorium.gg/api/auth/native-auth-token/exchange',
    } as Request

    const normalized = nativeAuthProofRequest(request, 'https://praetorium.gg/api/auth')

    expect(await normalized.text()).toBe('{"proof":true}')
  })
})
