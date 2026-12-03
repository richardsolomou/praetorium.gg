import { describe, expect, it } from 'vitest'
import { type SummaryPart, shownSummary } from './variantSummary'

const setup: SummaryPart = { tone: 'changed', text: 'Detachment: + Hypercrypt Legion' }
const added = (text: string, units = 1): SummaryPart => ({ tone: 'added', text: `+ ${text}`, units, datasheet: text })
const removed = (text: string, units = 1): SummaryPart => ({ tone: 'removed', text: `− ${text}`, units, datasheet: text })
const changed: SummaryPart = { tone: 'changed', text: 'Immortals', said: 'Immortals changed', units: 1, datasheet: 'Immortals' }

describe('the summary a variant row shows', () => {
  it('names every part while three or fewer name units', () => {
    const parts = [setup, added('Lychguard'), removed('Wraiths', 2), changed]
    expect(shownSummary(parts)).toEqual(parts)
  })

  it('names a datasheet once however many parts it changes in', () => {
    const squad = (models: string): SummaryPart => ({ tone: 'changed', text: `Immortals ${models}`, units: 1, datasheet: 'Immortals' })
    const parts = [added('Lychguard'), removed('Wraiths'), squad('5 → 10 models'), squad('5 → 6 models')]
    expect(shownSummary(parts)).toBe(parts)
  })

  it('counts the units of a bigger rewrite by tone, still naming its setup', () => {
    const parts = [
      setup,
      added('Lychguard'),
      added('Wraiths', 2),
      removed('Immortals', 4),
      removed('Warriors'),
      removed('Overlord'),
      changed,
    ]
    expect(shownSummary(parts)).toEqual([
      setup,
      { tone: 'added', text: '+3 units' },
      { tone: 'removed', text: '−6 units' },
      { tone: 'changed', text: '1 changed' },
    ])
  })
})
