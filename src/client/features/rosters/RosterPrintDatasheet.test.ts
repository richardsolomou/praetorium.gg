import { type PropsWithChildren, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import type { Datasheet } from '../../../contracts/catalogue'
import { ruleUnitsQuery } from '../../queries/references'
import type { VsDataUnits } from '../../../shared/vsData'
import { datasheetFixture } from '../../../core/datasheet.fixtures'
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

it('names a pick on each of the options it prints, so none reads as always active', () => {
  const ability = (id: string, name: string, offers?: string[]) => ({
    id,
    name,
    description: null,
    kind: 'datasheet' as const,
    vsDataId: id,
    ...(offers ? { offers } : {}),
  })
  const sheet = datasheetFixture({
    abilities: [
      ability('altar', 'Column from the Major Altar'),
      ability('relics', 'Temple Relics', ['altar']),
      ability('litany', 'Litanies'),
    ],
  })
  const shown = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(RosterPrintDatasheet, { sheet, catalogueId: 'cat', summaryOf: () => null }),
    ),
  )
  expect([...shown.matchAll(/<dt>(.*?)<\/dt>/g)].map(([, name]) => name)).toEqual([
    'Litanies',
    'Temple Relics',
    'Temple Relics: Column from the Major Altar',
  ])
})
