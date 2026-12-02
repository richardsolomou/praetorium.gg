import { expect, it } from 'vitest'
import { keepAcrossSwitch, keptAcrossSwitch } from './variantSwitch'

it('gives the opened list the scroll, search and filters of the list that opened it, and nothing to any other', () => {
  keepAcrossSwitch({ target: 'variant-3', scrollTop: 400, query: 'Gaunt', filters: ['fit'], at: 1_000 })
  expect(keptAcrossSwitch('variant-3', 2_000)).toMatchObject({ scrollTop: 400, query: 'Gaunt', filters: ['fit'] })
  expect(keptAcrossSwitch('variant-2', 2_000)).toBeNull()
  expect(keptAcrossSwitch('variant-3', 20_000)).toBeNull()
})
