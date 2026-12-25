import { describe, expect, it } from 'vitest'
import { isSignedOut, SIGN_IN_REQUIRED } from './session'

describe('isSignedOut', () => {
  it('recognises the refusal a server function throws', () => {
    expect(isSignedOut(new Response(SIGN_IN_REQUIRED, { status: 401 }))).toBe(true)
  })

  it('recognises the same refusal once it has crossed the wire', () => {
    expect(isSignedOut(new Error(SIGN_IN_REQUIRED))).toBe(true)
  })

  it.each([
    ['another refusal', new Response('admin access required', { status: 403 })],
    ['another refusal that crossed the wire', new Error('admin access required')],
    ['an error with no message', new Error('')],
    ['a rejection that is only text', SIGN_IN_REQUIRED],
    ['null', null],
    ['undefined', undefined],
  ])('leaves %s alone', (_title, rejection) => {
    expect(isSignedOut(rejection)).toBe(false)
  })
})
