import { type PropsWithChildren, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import type { Datasheet } from '../../../contracts/catalogue'
import { ruleUnitsQuery } from '../../queries/references'
import type { VsDataUnits } from '../../../shared/vsData'
import { RosterPrintDatasheet } from './RosterPrintDatasheet'

// Summaries link to the core rules they name.
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: PropsWithChildren) => createElement('a', null, children),
}))

it('prints VS Data’s summary of an ability a VS pick holds by its VS Data id alone', () => {
  const client = new QueryClient()
  client.setQueryData(ruleUnitsQuery(null).queryKey, {
    units: {},
    abilities: { 'host.gunship.strafing-run': { blocks: [{ paragraph: [{ text: 'It strafes as it moves.' }] }], questions: [] } },
    aliases: {},
  } satisfies VsDataUnits)
  const sheet = {
    id: 'vs:host.gunship',
    slug: '',
    referenceRoute: null,
    name: 'Gunship',
    points: null,
    keywords: [],
    profiles: [],
    abilities: [
      {
        id: 'vs:host.gunship.strafing-run',
        name: 'Strafing Run',
        description: null,
        kind: 'wargear',
        vsDataId: 'host.gunship.strafing-run',
      },
    ],
    composition: [],
    loadout: null,
    wargearOptions: [],
    baseSize: null,
    transport: null,
    costs: [],
    attachments: [],
    leaders: [],
    supporters: [],
    keywordRules: [],
  } satisfies Datasheet
  const shown = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(RosterPrintDatasheet, { sheet, catalogueId: 'cat', summaryOf: () => null }),
    ),
  )
  expect(shown).toContain('It strafes as it moves.')
})
