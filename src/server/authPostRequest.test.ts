import { expect, it } from 'vitest'
import { authPostRequest } from './authPostRequest'

it.each([
  ['/api/auth/native-auth-token/start', 8192],
  ['/api/auth/native-auth-token/exchange', 8192],
  ['/api/auth/sign-up/email', 1024 * 1024],
])('bounds the body before parsing %s', async (path, limit) => {
  const request = new Request(new URL(path, 'https://praetorium.gg'), { method: 'POST', body: new Uint8Array(limit + 1) })
  expect(await authPostRequest(request)).toBeNull()
})
