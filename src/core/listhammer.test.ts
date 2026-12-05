import { describe, expect, it } from 'vitest'
import { isListhammerLink } from './listhammer'
import { encodeImportLinkText } from './rosterExchange'

describe('Listhammer links', () => {
  it.each([
    ['https://listhammer.info/list/a1b2c3', true],
    [' listhammer.info/list/a1b2c3 ', true],
    ['https://www.listhammer.info/', true],
    ['Listhammer list (2,000 points)', false],
  ])('tells a link to the site from a list that names it: %s', (input, link) => {
    expect(isListhammerLink(input)).toBe(link)
  })

  it('leaves the import link Listhammer sends to Praetorium, which names it only as the sender', async () => {
    const hash = new URLSearchParams({
      d: await encodeImportLinkText('Listhammer list (2,000 points)\n\nNecrons\nAwakened Dynasty\nStrike Force (2,000 points)'),
      src: 'listhammer',
      listname: 'Listhammer list',
    })
    expect(isListhammerLink(`https://praetorium.gg/rosters#${hash}`)).toBe(false)
  })
})
