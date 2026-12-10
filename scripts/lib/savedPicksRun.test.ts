import { describe, expect, it } from 'vitest'
import { runTranslations, rulesVersionOf } from './savedPicksRun'

it('reads the translations of a translator run', () => {
  const vs = { models: { 'space-marines.intercessor': 10 }, options: {} }
  const run = {
    copiedAt: '2026-11-30T00:00:00.000Z',
    rulesVersion: 'mfm-1-6',
    live: [],
    disputed: [],
    translations: { format: 'praetorium.saved-picks.v1', picks: { '0123456789abcdef': vs } },
  }
  expect(runTranslations(run)('0123456789abcdef')).toEqual(vs)
})

describe('rulesVersionOf', () => {
  it('stops a run whose list on a named rules version loads as another', () => {
    expect(() => rulesVersionOf('older~book', {}, 'mfm-1-6')).toThrow()
  })

  it('stops a run whose list does not load at all', () => {
    expect(() => rulesVersionOf('book', null, 'mfm-1-6')).toThrow()
  })
})
