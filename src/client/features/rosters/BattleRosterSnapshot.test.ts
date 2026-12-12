import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import type { Roster } from '../../../core/battle'
import { BattleRosterSnapshot, rosterReading } from './BattleRosterSnapshot'

const unit = (overrides: Partial<NonNullable<Roster['built']>['units'][number]> = {}) => ({
  key: 'a',
  name: 'Lord of Virulence',
  points: 110,
  models: 1,
  group: 'character' as const,
  ...overrides,
})

const built = (overrides: Partial<NonNullable<Roster['built']>> = {}): NonNullable<Roster['built']> => ({
  catalogueId: 'death-guard',
  revision: 'abc',
  limit: 2_000,
  detachment: 'Shamblerot Vectorium',
  disposition: null,
  units: [unit()],
  ...overrides,
})

describe('battle roster snapshot', () => {
  it.each(['linked', 'frozen', 'text'] as const)('retains snapshot version metadata for a %s roster after promotion', async (reading) => {
    for (const hasEdition of [true, false]) {
      const queryClient = new QueryClient()
      const catalogueId = 'codex~death-guard'
      const edition = { id: 'codex', name: 'Death Guard codex', status: 'preview' as const }
      queryClient.setQueryData(['faction', catalogueId], {
        id: catalogueId,
        slug: catalogueId,
        displayName: 'Death Guard',
        name: 'Death Guard',
        icon: null,
        detachments: [],
        edition: { ...edition, status: 'released' },
      })
      const roster = {
        ...(reading === 'linked' ? { id: 'saved' } : {}),
        name: 'Fielded army',
        text: 'Frozen army text',
        built: built({
          catalogueId,
          edition: hasEdition ? edition : undefined,
          picks: [],
          detachmentIds: [],
          units: reading === 'text' ? [unit({ group: undefined })] : [unit()],
        }),
      }
      const routeTree = createRootRoute({ component: () => createElement(BattleRosterSnapshot, { roster }) })
      const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }) })
      await router.load()
      const markup = renderToStaticMarkup(
        createElement(QueryClientProvider, { client: queryClient }, createElement(RouterProvider, { router })),
      )
      if (hasEdition) expect(markup).toContain('aria-label="Rules version: Death Guard codex · Preview"')
      else expect(markup).not.toContain('Death Guard codex')
      queryClient.clear()
    }
  })

  it('names a retired army’s faction without linking to its rules version’s pages, which are gone', async () => {
    const roster = {
      name: 'Retired',
      text: 'Plague Marines',
      built: built({ catalogueId: FROZEN_RULES.faction.id }),
      frozenRules: FROZEN_RULES,
    }
    const routeTree = createRootRoute({ component: () => createElement(BattleRosterSnapshot, { roster }) })
    const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }) })
    await router.load()
    const markup = renderToStaticMarkup(
      createElement(QueryClientProvider, { client: new QueryClient() }, createElement(RouterProvider, { router })),
    )

    expect([markup.includes('Death Guard'), markup.includes('href="/factions')]).toEqual([true, false])
  })

  it('names a retired army’s rules version from its freeze when the list stored none, as one fielded on plain book IDs', async () => {
    const roster = {
      name: 'Retired',
      text: 'Plague Marines',
      built: built({ catalogueId: FROZEN_RULES.faction.id }),
      frozenRules: {
        ...FROZEN_RULES,
        faction: { ...FROZEN_RULES.faction, edition: { id: 'mfm-1-6', name: 'MFM 1.6', status: 'retired' as const } },
      },
    }
    const routeTree = createRootRoute({ component: () => createElement(BattleRosterSnapshot, { roster }) })
    const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }) })
    await router.load()
    const markup = renderToStaticMarkup(
      createElement(QueryClientProvider, { client: new QueryClient() }, createElement(RouterProvider, { router })),
    )

    expect(markup).toContain('aria-label="Rules version: MFM 1.6')
  })

  it('shows a text-only roster without a faction loader', () => {
    const queryClient = new QueryClient()
    const markup = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(BattleRosterSnapshot, { roster: { name: 'Imported roster', text: 'Imported army list' } }),
      ),
    )

    expect(markup).toContain('Imported army list')
    expect(markup).not.toContain('Loading faction')
  })
})

const FROZEN_RULES: NonNullable<Roster['frozenRules']> = {
  faction: {
    id: 'retired~death-guard',
    slug: 'retired~death-guard',
    name: 'Death Guard',
    displayName: 'Death Guard',
    icon: null,
    detachments: [{ id: 'd1', slug: 'shamblerot-vectorium', name: 'Shamblerot Vectorium', points: null, dispositions: [] }],
  },
  stratagems: [],
  keywordRules: [],
  dataslate: null,
}

describe('which reading a fielded roster gets', () => {
  it('reads a list fielded from a saved roster at the total it was fielded with', () => {
    const reading = rosterReading({ id: 'saved', name: 'Fielded', text: '', built: built({ detachmentIds: ['x'], picks: [] }) })

    expect(reading).toMatchObject({ kind: 'roster', frozen: { points: 110 } })
  })

  it('reads a list with no saved roster behind it as the units it was fielded with', () => {
    const reading = rosterReading({
      name: 'Pasted',
      text: '',
      built: built({ units: [unit({ points: 110 }), unit({ key: 'b', points: 90 })] }),
    })

    expect(reading).toEqual({
      kind: 'roster',
      frozen: {
        units: [unit({ points: 110 }), unit({ key: 'b', points: 90 })],
        points: 200,
        detachments: [{ name: 'Shamblerot Vectorium', points: null, id: undefined }],
      },
    })
  })

  it('reads an army whose rules version retired as the units it was fielded with, not its text', () => {
    const reading = rosterReading({ name: 'Retired', text: 'Plague Marines', built: built(), frozenRules: FROZEN_RULES })

    expect(reading).toMatchObject({ kind: 'roster', frozen: { units: [unit()], points: 110 } })
  })

  it('reads a list whose frozen units name no shelf as text', () => {
    const reading = rosterReading({ name: 'Old log', text: 'Imported army list', built: built({ units: [unit({ group: undefined })] }) })

    expect(reading).toEqual({ kind: 'text' })
  })
})
