import { expect, it } from 'vitest'
import { catalogueDetachmentRules } from './catalogueDescriptions'

it('lists no rule of the catalogue’s own that the rules version marks absent under the Detachment, nor one twice', () => {
  const catalogueRules = [
    { name: 'Armoured Wrath', description: 'wrath' },
    { name: 'Ironstorm Auto-targeters', description: 'targeters' },
    { name: 'Ironstorm Auto-targetters', description: 'misspelt' },
  ]
  expect([
    catalogueDetachmentRules(catalogueRules, ['armoured-wrath']).map((rule) => rule.description),
    catalogueDetachmentRules(catalogueRules).map((rule) => rule.description),
  ]).toEqual([['targeters'], ['wrath', 'targeters']])
})
