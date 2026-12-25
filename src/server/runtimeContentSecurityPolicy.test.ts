import { expect, it } from 'vitest'
import { runtimeContentSecurityPolicy } from './runtimeContentSecurityPolicy'

const base = "default-src 'self'; img-src 'self'; script-src 'self' 'unsafe-inline'"
const imageOrigin = 'https://images.example'

it('allows pictures from the image origin and nothing else', () => {
  expect(runtimeContentSecurityPolicy(base, imageOrigin)).toBe(
    "default-src 'self'; img-src 'self' https://images.example; script-src 'self' 'unsafe-inline'",
  )
})

it('does not duplicate runtime allowances', () => {
  const once = runtimeContentSecurityPolicy(base, imageOrigin)
  expect(runtimeContentSecurityPolicy(once, imageOrigin)).toBe(once)
})
