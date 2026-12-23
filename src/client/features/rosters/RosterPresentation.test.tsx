import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { gameReferencesQuery } from '../../queries'
import { RosterHeader } from './RosterPresentation'

it('names a Force disposition its faction no longer lists as the pack does, and never shows an ID the pack does not name', () => {
  const client = new QueryClient()
  client.setQueryData<unknown>(gameReferencesQuery().queryKey, { dispositions: [{ id: 'take-and-hold', name: 'Take and Hold' }] })
  const text = (disposition: string) =>
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <RosterHeader name="Host" limit={2000} disposition={disposition} />
      </QueryClientProvider>,
    ).replaceAll(/<[^>]*>/g, ' ')
  expect(text('take-and-hold')).toContain('Take and Hold')
  expect(text('retired-card')).not.toContain('retired-card')
})
