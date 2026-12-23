import { describe, expect, it } from 'vitest'
import { isNativeAuthCallback, nativeAuthCallbackUrl } from '../../src/contracts/nativeAuth'
import { authSessionEnd, nativeAuthConsumeScript, nativeAuthStartUrl, parseNativeAuthCallback, parseNativeAuthRequest } from './nativeAuth'

describe('native authentication bridge', () => {
  const proof = { challenge: 'c'.repeat(43), verifier: 'v'.repeat(43) }
  const request = {
    version: 2,
    type: 'native-auth',
    action: 'sign-in',
    provider: 'google',
    next: '/battles/abc?seat=def',
    requestSignUp: false,
    ...proof,
  }
  const callback = {
    kind: 'success' as const,
    token: 'secret-token-1234',
    id: 'exchange-id-123456789012345678901',
    provider: 'google' as const,
    action: 'sign-in' as const,
    next: '/rosters',
    ...proof,
  }

  it('accepts a bounded first-party request', () => {
    expect(parseNativeAuthRequest(JSON.stringify(request))).toEqual({
      action: 'sign-in',
      provider: 'google',
      next: '/battles/abc?seat=def',
      requestSignUp: false,
      ...proof,
    })
  })

  it('accepts Apple through the current shell bridge', () => {
    expect(parseNativeAuthRequest(JSON.stringify({ ...request, version: 3, provider: 'apple' }))).toMatchObject({
      action: 'sign-in',
      provider: 'apple',
    })
  })

  it('accepts GitHub sign-in and its bound callback', () => {
    const requestResult = parseNativeAuthRequest(JSON.stringify({ ...request, version: 3, provider: 'github' }))
    const callbackResult = parseNativeAuthCallback(
      `praetorium://auth?version=3&challenge=${proof.challenge}&id=${'i'.repeat(32)}&token=${'t'.repeat(32)}&provider=github&action=sign-in&next=%2Frosters`,
      proof,
    )

    expect([requestResult?.provider, callbackResult.kind === 'success' ? callbackResult.provider : null]).toEqual(['github', 'github'])
  })

  it('requires a one-time session token when linking', () => {
    expect(parseNativeAuthRequest(JSON.stringify({ ...request, action: 'link' }))).toBeNull()
    expect(parseNativeAuthRequest(JSON.stringify({ ...request, action: 'link', sessionToken: 'a'.repeat(32) }))).toMatchObject({
      action: 'link',
      sessionToken: 'a'.repeat(32),
    })
  })

  it('rejects unsupported providers and external redirects', () => {
    expect(parseNativeAuthRequest(JSON.stringify({ ...request, provider: 'other' }))).toBeNull()
    expect(parseNativeAuthRequest(JSON.stringify({ ...request, next: '//example.com' }))).toBeNull()
    expect(parseNativeAuthRequest(JSON.stringify({ ...request, next: '/rosters?__native_auth=reserved' }))).toBeNull()
  })

  it('keeps a linking session token out of the HTTP request', () => {
    const url = new URL(
      nativeAuthStartUrl({
        action: 'link',
        provider: 'discord',
        next: '/profile',
        requestSignUp: false,
        sessionToken: 'secret-token',
        ...proof,
      }),
    )
    expect(url.searchParams.has('session')).toBe(false)
    expect(url.searchParams.get('bridge')).toBe('3')
    expect(url.searchParams.get('challenge')).toBe(proof.challenge)
    expect(new URLSearchParams(url.hash.slice(1)).get('session')).toBe('secret-token')
  })

  it('accepts only the configured callback scheme', () => {
    expect(
      parseNativeAuthCallback(
        `praetorium://auth?version=2&challenge=${proof.challenge}&id=${'i'.repeat(32)}&token=${'t'.repeat(32)}&provider=google&action=sign-in&next=%2Frosters`,
        proof,
      ),
    ).toEqual({
      kind: 'success',
      id: 'i'.repeat(32),
      token: 't'.repeat(32),
      provider: 'google',
      action: 'sign-in',
      next: '/rosters',
      ...proof,
    })
    expect(parseNativeAuthCallback('https://example.com/?token=1234567890123456&provider=google&action=sign-in&next=%2Frosters')).toEqual({
      kind: 'error',
    })
    expect(
      parseNativeAuthCallback(
        `praetorium://auth?version=2&challenge=${proof.challenge}&id=${'i'.repeat(32)}&token=${'t'.repeat(32)}&provider=google&action=sign-in&next=%2Frosters`,
        { ...proof, challenge: 'x'.repeat(43) },
      ),
    ).toEqual({ kind: 'error' })
  })

  it('reads back the address the sign-in page hands the shell, success or failure', () => {
    const handoff = { action: 'sign-in', next: '/rosters', provider: 'google', version: 3 }
    const success = nativeAuthCallbackUrl(handoff, { id: 'i'.repeat(32), token: 't'.repeat(32) }, proof.challenge)
    const failure = nativeAuthCallbackUrl(handoff, undefined, proof.challenge)

    expect([isNativeAuthCallback(success), isNativeAuthCallback(failure)]).toEqual([true, true])
    expect(parseNativeAuthCallback(success, proof)).toMatchObject({ kind: 'success', id: 'i'.repeat(32), next: '/rosters' })
    expect(parseNativeAuthCallback(failure, proof)).toEqual({ kind: 'error' })
  })

  const failedCallback = nativeAuthCallbackUrl(
    { action: 'sign-in', next: '/rosters', provider: 'google', version: 3 },
    undefined,
    proof.challenge,
  )

  it.each([
    {
      returned: 'the callback, even a failed one',
      result: { type: 'success', url: failedCallback },
      end: { kind: 'callback', url: failedCallback },
    },
    {
      returned: 'a lookalike of the callback',
      result: { type: 'success', url: 'praetorium://authx?token=receipt' },
      end: { kind: 'failed' },
    },
    { returned: 'a cancel', result: { type: 'cancel' }, end: { kind: 'closed' } },
    { returned: 'a cancel with the null address iOS sends', result: { type: 'cancel', url: null }, end: { kind: 'closed' } },
    { returned: 'a dismissal', result: { type: 'dismiss' }, end: { kind: 'closed' } },
    { returned: 'a locked browser', result: { type: 'locked' }, end: { kind: 'failed' } },
  ] as const)('ends a provider session that returned $returned as $end.kind', ({ result, end }) => {
    expect(authSessionEnd(result)).toEqual(end)
  })

  it('acknowledges the same exchange proof after native persistence succeeds', () => {
    const script = nativeAuthConsumeScript(callback)

    expect(script).toContain("fetch('/api/auth/native-auth-token/consume'")
    expect(script).toContain("sessionStorage.removeItem('praetorium.native-auth.exchange')")
    expect(script).toContain('then(() => location.reload(), () => location.reload())')
    expect(script).toContain('exchange-id-123456789012345678901')
    expect(script).toContain(proof.verifier)
  })
})
