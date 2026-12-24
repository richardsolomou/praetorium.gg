import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { connect } from '../db/database'
import { app } from './app'
import { sharedCacheAt } from './sharedCache'

vi.mock('../db/database', () => ({ databaseUrl: () => 'postgres://server/app', connect: vi.fn(() => ({})) }))
vi.mock('./sharedCache', () => ({ sharedCacheAt: vi.fn(() => ({})) }))
vi.mock('./auth', () => ({
  createAuth: () => {
    throw new Error('AUTH_SECRET is required')
  },
}))

// What the process keeps by key (`globalSingleton`), which the test files after this one share.
const kept = () => (globalThis as Record<symbol, Map<string, unknown> | undefined>)[Symbol.for('praetorium.singletons')]
let before: Set<string>
let directory: string
let silenced: { mockRestore: () => void }

beforeEach(() => {
  vi.clearAllMocks()
  silenced = vi.spyOn(console, 'error').mockImplementation(() => {})
  before = new Set(kept()?.keys())
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-app-'))
  vi.stubEnv('CATALOGUE_DIR', directory)
  vi.stubEnv('VALKEY_URL', 'redis://cache')
})
afterEach(() => {
  for (const key of [...(kept()?.keys() ?? [])]) if (!before.has(key)) kept()!.delete(key)
  fs.rmSync(directory, { recursive: true, force: true })
  vi.unstubAllEnvs()
  silenced.mockRestore()
})

it('opens nothing for catalogue data it cannot serve, however often a health check creates the application again', () => {
  fs.writeFileSync(path.join(directory, 'composition.json'), '{ "half": ')
  for (let probe = 0; probe < 3; probe++) expect(() => app()).toThrow(SyntaxError)
  expect(vi.mocked(connect)).not.toHaveBeenCalled()
})

it('opens one database pool and one cache connection when creating the application fails later each time', () => {
  for (let probe = 0; probe < 3; probe++) expect(() => app()).toThrow('AUTH_SECRET is required')
  expect([vi.mocked(connect).mock.calls.length, vi.mocked(sharedCacheAt).mock.calls.length]).toEqual([1, 1])
})
