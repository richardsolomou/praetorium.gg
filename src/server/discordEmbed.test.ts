import { expect, it } from 'vitest'
import { DESCRIPTION_MAX, pageEmbed } from './discordEmbed'

it('leaves out a whole entry that does not fit, keeps the ones after it, and links to the page for the rest', () => {
  const { description } = pageEmbed({
    title: 'Unit',
    url: 'https://praetorium.gg/unit',
    blocks: [{ heading: 'Abilities', entries: ['short', 'x'.repeat(DESCRIPTION_MAX), 'last'] }],
  })
  expect(description).toBe('**Abilities**\nshort\nlast\n\n*1 more entry on [praetorium.gg](https://praetorium.gg/unit)*')
})
