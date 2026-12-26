import { beforeEach, expect, it, vi } from 'vitest'

const updates = vi.hoisted(() => ({ updateId: null as string | null, createdAt: null as Date | null }))
vi.mock('expo-updates', () => updates)

beforeEach(() => vi.resetModules())

it('names the running update and when it was made', async () => {
  Object.assign(updates, { updateId: '01a2ae11-4191-761d-a6a9-e6028daf57d2', createdAt: new Date('2026-12-25T16:38:00.000Z') })
  const { RUNNING_UPDATE } = await import('./runningUpdate')
  expect(RUNNING_UPDATE).toEqual({ app_update: '01a2ae11-4191-761d-a6a9-e6028daf57d2', app_update_at: '2026-12-25T16:38:00.000Z' })
})

it('names none where updates are off', async () => {
  Object.assign(updates, { updateId: null, createdAt: null })
  const { RUNNING_UPDATE } = await import('./runningUpdate')
  expect(RUNNING_UPDATE).toBeNull()
})
