import { beforeEach, expect, it, vi } from 'vitest'
import type { ReferenceSources } from './referenceCorpus'

type Generation = ReturnType<typeof generation>

const { state } = vi.hoisted(() => {
  const swaps: Array<{ during: string; to: unknown }> = []
  const current: unknown = null
  return { state: { current, swaps } }
})

// A refresh replaces the app's readers while the corpus waits on one of them.
const swapDuring = (read: string) => {
  if (state.swaps[0]?.during === read) state.current = state.swaps.shift()!.to
}

function generation(name: string) {
  return {
    catalogueGeneration: {},
    sync: () => ({ status: 'ready' }),
    catalogue: () => `${name} catalogue`,
    rules: () => `${name} rules`,
    canonicalCatalogue: () => `${name} canonical`,
    catalogueFor: async () => `${name} edition catalogue`,
    rulesFor: async () => `${name} edition rules`,
    canonicalCatalogueFor: async () => {
      await Promise.resolve()
      swapDuring('canonical')
      return `${name} edition canonical`
    },
    factionsFor: async () => ({ factions: `${name} factions` }),
    vsDataSummaries: async () => {
      await Promise.resolve()
      swapDuring('summaries')
      return `${name} summaries`
    },
    textLocations: async () => `${name} text locations`,
  }
}

vi.mock('./app', () => ({ app: () => state.current }))
vi.mock('./referenceCorpus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./referenceCorpus')>()),
  referenceCorpusCooperatively: async (sources: ReferenceSources) => ({
    catalogue: sources.catalogue(),
    rules: sources.rules(),
    canonical: sources.canonicalCatalogue(),
    factions: sources.factions,
    summaries: sources.summaries,
    textLocations: sources.textLocations,
  }),
}))

import { activeReferenceCorpus } from './referenceApi'

const swap = (during: string, to: Generation) => state.swaps.push({ during, to })

beforeEach(() => {
  state.current = generation('first')
  state.swaps = []
})

it('rebuilds a corpus a refresh overtook from the new generation alone', async () => {
  swap('summaries', generation('second'))
  expect(await activeReferenceCorpus()).toEqual({
    catalogue: 'second catalogue',
    rules: 'second rules',
    canonical: 'second canonical',
    factions: 'second factions',
    summaries: 'second summaries',
    textLocations: 'second text locations',
  })
})

it('has no corpus when a second refresh overtakes the retry', async () => {
  swap('summaries', generation('second'))
  swap('summaries', generation('third'))
  expect(await activeReferenceCorpus()).toBeNull()
})

it('rebuilds an edition corpus a refresh overtook while its canonical catalogue was pending', async () => {
  swap('canonical', generation('second'))
  expect(await activeReferenceCorpus('codex~book')).toEqual({
    catalogue: 'second edition catalogue',
    rules: 'second edition rules',
    canonical: 'second edition canonical',
    factions: 'second factions',
    summaries: 'second summaries',
    textLocations: 'second text locations',
  })
})
