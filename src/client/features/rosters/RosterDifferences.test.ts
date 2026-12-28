import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { NamedRosterDifferences } from '../../../core/rosterDifferences'
import { RosterDifferenceLine } from './RosterDifferences'

const none: NamedRosterDifferences = {
  baseId: 'base',
  baseName: 'Dynasty 2K',
  setup: [],
  detachments: { added: [], removed: [], replaced: false },
  added: [],
  removed: [],
  loadouts: 0,
}
const unit = (name: string, count = 1) => ({ name, count })
const detachments: Record<string, string> = { awakened: 'Awakened Dynasty', cursed: 'Cursed Legion', hypercrypt: 'Hypercrypt Legion' }
const setup = { detachmentName: (id: string) => detachments[id], disposition: { id: 'purge-the-foe', name: 'Purge the Foe' } }
describe('the line naming what a version changed', () => {
  // What assistive technology reads, which names every part.
  const line = (differences: Partial<NamedRosterDifferences>) =>
    /<span class="sr-only">([^<]*)<\/span>/.exec(
      renderToStaticMarkup(createElement(RosterDifferenceLine, { differences: { ...none, ...differences }, setup })),
    )?.[1]

  it('names the units added, removed and changed, a changed one by name', () => {
    expect(line({ added: [unit('Broodlord')], removed: [unit('Tyrannofex')], changed: [unit('Hormagaunts')], loadouts: 1 })).toBe(
      '+ Broodlord · − Tyrannofex · Hormagaunts changed',
    )
  })

  it('says a version renamed the list or changed what no difference names, which restoring it puts back', () => {
    const shown = (differences: Partial<NamedRosterDifferences>) =>
      renderToStaticMarkup(createElement(RosterDifferenceLine, { differences: { ...none, ...differences }, setup }))
    expect(line({ renamed: true, edited: true })).toBe('Renamed')
    expect(shown({ edited: true })).toContain('Details changed')
    expect(shown({})).toContain('No changes')
  })
})
