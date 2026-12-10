import { expect, it } from 'vitest'
import { rulesetCatalogueIds } from './vsDataNames'

const ORKS = 'a55f-b7b3-6c65-a05f'

it('reads a ruleset an earlier export named by its VS Data faction back as that book', () => {
  expect(rulesetCatalogueIds('orks')).toContain(ORKS)
})
