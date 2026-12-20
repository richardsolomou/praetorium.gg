import { expect, it } from 'vitest'
import { vsRecordFactsOf } from '../shared/vsDataLegality'
import { intercessorSquad, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

/** An Intercessor Squad rule VS Data publishes with its summary and a typed CP gain, and no BSData profile behind it. */
const id = `${intercessorSquad.unit}.squad-command`
const rule = {
  kind: 'ability',
  id,
  aliases: [],
  name: 'Squad Command',
  summary: 'At the start of your Command phase, you gain 1CP.',
  data: {
    facts: {
      format: 'vs-data-facts',
      version: '1',
      fields: { cpGain: { timing: { at: 'phase-start', phase: 'command', turn: 'own' } } },
    },
  },
}

it('reads a rule’s facts by its VS Data record on a catalogue with no definitions', () => {
  const loaded = vsOnlyCatalogue(vsOnlyLoaded({ rules: [rule] }))

  expect(vsRecordFactsOf(loaded, `ability:${id}`)?.cpGain).toEqual({
    timing: { moment: 'phase-start', phase: 'command', turn: 'your-turn' },
  })
})
