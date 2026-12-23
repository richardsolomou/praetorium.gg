import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { RosterHeader } from './RosterPresentation'

it('names a Force disposition its faction no longer offers as unavailable, never by its ID, once the faction is read', () => {
  const masthead = (factionLoading: boolean) =>
    renderToStaticMarkup(<RosterHeader name="Host" limit={2000} factionLoading={factionLoading} disposition="retired-disposition" />)
  const text = (markup: string) => markup.replaceAll(/<[^>]*>/g, ' ')
  expect(text(masthead(false))).toContain('Unavailable disposition')
  expect(text(masthead(false))).not.toContain('retired-disposition')
  expect(text(masthead(true))).not.toMatch(/disposition/i)
})
