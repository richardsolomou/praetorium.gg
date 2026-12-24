import { afterEach, expect, it, vi } from 'vitest'
import type { Steps } from '../shared/steps'
import { prepareRecentPickers } from './rosterPicker'

const state = vi.hoisted(() => ({ built: [] as string[], recent: ['necrons', 'on demand', 'broken', 'orks', 'tau'] }))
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

it('stops once a newer catalogue replaces the one it builds for', async () => {
  await prepareRecentPickers(() => state.built.length < 1)
  expect(state.built).toEqual(['necrons'])
})
