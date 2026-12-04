import { afterEach, expect, it, vi } from 'vitest'
import { seedPreview } from './seedPreview'

afterEach(() => vi.unstubAllEnvs())

it('refuses to seed without a database', async () => {
  vi.stubEnv('PRAETORIUM_SEED_PREVIEW', 'true')
  vi.stubEnv('DATABASE_URL', '')
  await expect(seedPreview()).rejects.toThrow('Preview seed requires DATABASE_URL and AUTH_SECRET')
})
