// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import type { RuleSummary } from '../../contracts/rules'
import { ruleAbilitySummariesQuery } from '../queries/references'
import { UnitKeywords } from './Keyword'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('opens the core keyword a reference datasheet prints, but not a core ability its name keyword shares a name with', async () => {
  const summary = { blocks: [] } as unknown as RuleSummary
  const client = new QueryClient()
  const { queryKey } = ruleAbilitySummariesQuery()
  client.setQueryDefaults(queryKey, { staleTime: Infinity })
  client.setQueryData(queryKey, {
    'core-keyword:mobile': summary,
    'core-ability:infiltrators': summary,
  })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  // A reference sheet is built with no list, so it names no grant: only VS Data's record can explain MOBILE.
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <UnitKeywords sheet={{ keywords: ['Infantry', 'Infiltrators', 'Mobile'], keywordRules: [] }} />
      </QueryClientProvider>,
    ),
  )
  expect([...container.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['Mobile'])
  await act(async () => root.unmount())
  container.remove()
})
