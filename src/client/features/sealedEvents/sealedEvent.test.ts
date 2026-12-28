import { expect, it } from 'vitest'
import { sealedEventAllowances } from './sealedEvent'

it('names custom units among what lists may bring, not among the restrictions switched off', () => {
  expect(sealedEventAllowances({ format: '1v1', rosterLimit: 2_000, allowances: ['custom-units', 'warlord', 'crucible'] })).toBe(
    'Crucible and Custom units allowed · Restrictions off: Warlord',
  )
})
