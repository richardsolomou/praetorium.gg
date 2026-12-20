import fs from 'node:fs'
import { expect, it } from 'vitest'
import { summaryPlainText } from '../shared/ruleSummaries'
import { completeSteps } from '../shared/steps'
import { vsRecordFactsOf } from '../shared/vsDataLegality'
import { ruleSummaryFinder } from './referenceSummaries'
import { vsDataSummariesSteps } from './vsDataSummaries'
import { intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded, vsOnlySnapshot } from './vsOnly.fixtures'

/** An Intercessor Squad rule VS Data publishes with its summary and a typed CP gain, and no BSData profile behind it. */
const id = `${intercessorSquad.unit}.squad-command`
const summary = 'At the start of your Command phase, you gain 1CP.'
const rule = {
  kind: 'ability',
  id,
  aliases: [],
  name: 'Squad Command',
  summary,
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

it('reads a rule’s summary by its VS Data record from a snapshot with no definitions', () => {
  const directory = vsOnlySnapshot({ rules: [rule] })
  try {
    const found = ruleSummaryFinder(completeSteps(vsDataSummariesSteps(directory, []))).byId(spaceMarines.catalogueId, id)

    expect(found && { text: summaryPlainText(found), record: found.record }).toEqual({ text: summary, record: { kind: 'ability', id } })
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
