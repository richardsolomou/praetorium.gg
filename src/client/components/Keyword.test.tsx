// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import type { RuleSummary } from '../../contracts/rules'
import { ruleAbilitySummariesQuery } from '../queries/references'
import { UnitKeywords } from './Keyword'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const summary = (text: string): RuleSummary => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })

it('opens the core keyword a reference datasheet prints, but not a core ability its name keyword shares a name with', async () => {
  const client = new QueryClient()
  const { queryKey } = ruleAbilitySummariesQuery()
  client.setQueryDefaults(queryKey, { staleTime: Infinity })
  client.setQueryData(queryKey, {
    'core-keyword:mobile': summary('MOBILE models pass through dense terrain features horizontally.'),
    'core-ability:infiltrators': summary('Deploy anywhere more than 9" from the enemy.'),
  })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  // A reference sheet is built with no list, so it names no grant: only VS Data's record can explain MOBILE.
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <UnitKeywords sheet={{ keywords: ['Infantry', 'Infiltrators', 'Mobile'], keywordRules: [], abilities: [] }} />
      </QueryClientProvider>,
    ),
  )
  const chips = [...container.querySelectorAll('button')]
  expect(chips.map((chip) => chip.textContent)).toEqual(['Mobile'])
  await act(async () => chips[0]!.click())
  expect(document.querySelector('[role=tooltip]')?.textContent).toContain('MOBILE models pass through dense terrain features')
  await act(async () => root.unmount())
  container.remove()
})

it('prints the keywords a VS Data sheet gives in capitals in the case a datasheet prints them', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <UnitKeywords sheet={{ keywords: ['EPIC HERO', 'VOIDSMEN-AT-ARMS', 'UR-025'], keywordRules: [], abilities: [] }} />
      </QueryClientProvider>,
    ),
  )
  expect(container.textContent).toContain('Epic Hero')
  expect(container.textContent).toContain('Voidsmen-at-Arms')
  expect(container.textContent).toContain('UR-025')
  expect(container.textContent).not.toContain('EPIC HERO')
  await act(async () => root.unmount())
  container.remove()
})

it('explains a faction keyword VS Data marks by the rule the datasheet names for the faction alone', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const rule = { name: 'Anathema Psykana', description: 'Each time an attack targets this unit, subtract 1 from the Wound roll.' }
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <UnitKeywords sheet={{ keywords: ['Faction: Anathema Psykana', 'Infantry'], keywordRules: [rule], abilities: [] }} />
      </QueryClientProvider>,
    ),
  )
  // A keyword with a rule to explain it is a chip that opens it; one with none is plain text.
  expect([...container.querySelectorAll('button')].map((chip) => chip.textContent)).toEqual(['Faction: Anathema Psykana'])
  await act(async () => root.unmount())
  container.remove()
})
