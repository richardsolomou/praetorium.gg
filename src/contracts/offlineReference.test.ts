import { expect, it } from 'vitest'
import type { TextFacts } from '../core/textFacts'
import { downloadedTextFacts, offlineSummaries, textFactsByKey } from './offlineReference'
import { packRuntimeData, unpackRuntimeData } from './runtimeData'

const facts = new Map<string, TextFacts>([
  ['plain:a', { combat: null, linkedWeapon: true }],
  ['plain:b', { combat: null, linkedWeapon: true }],
  ['plain:c', { combat: null }],
])

it('keeps each distinct facts once in a download', () => {
  expect(downloadedTextFacts(facts).facts).toHaveLength(2)
})

it('reads every key back from a download, and from one saved as a map of every key', () => {
  const saved = (value: unknown) => textFactsByKey(unpackRuntimeData(packRuntimeData(value)))
  expect([saved(downloadedTextFacts(facts)), saved(facts)].map((read) => [...read])).toEqual([[...facts], [...facts]])
})

// A device holds every VS Data summary without the official source and citations it was checked against, which no screen
// shows and which would take the download's parts past their size limit; the server keeps them for the reference API.
it('keeps no summary’s source or citations in a download, but its provisional marker and every other field named source', () => {
  const checked = {
    blocks: [{ paragraph: [{ text: 'Move one unit.' }] }],
    questions: [],
    source: { title: 'An app build', url: 'https://example.com/app' },
    citations: [{ type: 'app', title: 'An app', dataBuild: 995 }],
    provisional: true as const,
  }
  const answer = {
    abilities: { 'necrons.test.phase-shift': checked },
    units: { wyches: { invulnerableSaves: [{ roll: 6, summary: checked }] } },
    datasheet: { abilities: [{ name: 'Phase Shift', source: 'Wargear' }] },
  }
  const plain = { blocks: checked.blocks, questions: [], provisional: true }
  expect(offlineSummaries(answer)).toEqual({
    abilities: { 'necrons.test.phase-shift': plain },
    units: { wyches: { invulnerableSaves: [{ roll: 6, summary: plain }] } },
    datasheet: { abilities: [{ name: 'Phase Shift', source: 'Wargear' }] },
  })
})
