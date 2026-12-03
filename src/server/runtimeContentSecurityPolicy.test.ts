import { expect, it } from 'vitest'
import { runtimeContentSecurityPolicy } from './runtimeContentSecurityPolicy'

const base = "default-src 'self'; script-src 'self' 'unsafe-inline'; img-src 'self'"
const imageOrigin = 'https://images.example'

it('allows bundled combat workers without allowing dynamic scripts', () => {
  expect(runtimeContentSecurityPolicy(base, imageOrigin)).toContain("worker-src 'self' blob:")
})

it('preserves existing worker origins', () => {
  expect(runtimeContentSecurityPolicy(`${base}; worker-src https://workers.example`, imageOrigin)).toContain(
    'worker-src https://workers.example blob:',
  )
})

it('does not duplicate runtime allowances', () => {
  const once = runtimeContentSecurityPolicy(base, imageOrigin)
  expect(runtimeContentSecurityPolicy(once, imageOrigin)).toBe(once)
})
