import { expect, it } from 'vitest'
import { vsRecordFactsOf } from '../shared/vsDataLegality'
import { squadCommand, squadCommandRecords, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

it('reads a rule’s facts by its VS Data record on a catalogue with no definitions', () => {
  const loaded = vsOnlyCatalogue(vsOnlyLoaded(squadCommandRecords))

  expect(vsRecordFactsOf(loaded, `ability:${squadCommand}`)?.cpGain).toEqual({
    timing: { moment: 'phase-start', phase: 'command', turn: 'your-turn' },
  })
})
