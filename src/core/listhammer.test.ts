import { describe, expect, it } from 'vitest'
import { isListhammerLink } from './listhammer'

describe('Listhammer links', () => {
  it.each([
    ['https://listhammer.info/list/a1b2c3', true],
    [' listhammer.info/list/a1b2c3 ', true],
    ['https://www.listhammer.info/', true],
    // Listhammer sends its lists to Praetorium as import links, which name it only as the sender.
    ['https://praetorium.gg/rosters#d=PR2.abc&src=listhammer', false],
    ['Listhammer list (2,000 points)', false],
  ])('tells a link to the site from a list or an import link that names it: %s', (input, link) => {
    expect(isListhammerLink(input)).toBe(link)
  })
})
