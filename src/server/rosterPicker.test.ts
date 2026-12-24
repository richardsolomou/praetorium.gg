import { afterEach, expect, it, vi } from 'vitest'
import type { Steps } from '../shared/steps'
import { prepareRecentPickers } from './rosterPicker'

const state = vi.hoisted(() => ({ built: [] as string[], steps: 0, recent: ['necrons', 'on demand', 'broken', 'orks', 'tau'] }))
vi.mock('./app', () => ({
  app: () => ({
    loadsOnDemand: (id: string) => id === 'on demand',
    catalogueFor: async (id: string) => ({ id }),
    rulesFor: async () => null,
  }),
}))
vi.mock('./recentPickers', () => ({ pickersOpened: () => ({ list: () => state.recent.map((catalogueId) => ({ catalogueId })) }) }))
vi.mock('../shared/pickerUnits', () => ({
  *pickerSteps(_: unknown, catalogueId: string): Steps<void> {
    yield
    for (; state.steps > 0; state.steps--) {
      const until = performance.now() + 1
      while (performance.now() < until);
      yield
    }
    if (catalogueId === 'broken') throw new Error('no such book')
    state.built.push(catalogueId)
  },
}))

afterEach(() => {
  state.built.length = 0
  vi.restoreAllMocks()
})

it('builds every recent picker a start can, and logs how many', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  await prepareRecentPickers(() => true)
  expect(state.built).toEqual(['necrons', 'orks', 'tau'])
  expect(log).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^Built 3 recent pickers in \d+ms$/))
})

it('lets a request make its trips to the database between two short turns of a picker nobody waits for', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  state.steps = 100
  const building = prepareRecentPickers(() => state.built.length < 1)
  await new Promise((resolve) => setTimeout(resolve, 1))
  const before = state.steps
  for (let trip = 0; trip < 20; trip++) await new Promise((resolve) => setImmediate(resolve))
  const meanwhile = before - state.steps
  await building
  expect(meanwhile).toBeLessThan(40)
})

it('stops once a newer catalogue replaces the one it builds for', async () => {
  await prepareRecentPickers(() => state.built.length < 1)
  expect(state.built).toEqual(['necrons'])
})
