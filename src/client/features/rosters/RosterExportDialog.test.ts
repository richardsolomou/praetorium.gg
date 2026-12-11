import { Window } from 'happy-dom'
import { expect, it } from 'vitest'
import type { RuleSummary } from '../../../contracts/rules'
import type { RosterFileDescription } from '../../../shared/battleScribeXml'
import type { VsDataUnits } from '../../../shared/vsData'
import { type RosterFileSources, summariseRosterFile } from './RosterExportDialog'

const summary = (text: string): RuleSummary => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })

// Two datasheets print one ability profile under the same ID; VS Data's alias for it names the first unit's record, and
// the second unit has no record of its own.
const units = {
  units: {
    alpha: { id: 'host.alpha', sizes: [1], models: [], options: [] },
    beta: { id: 'host.beta', sizes: [1], models: [], options: [] },
  },
  abilities: { 'host.alpha.protocols': summary('Alpha reanimates.') },
  aliases: { protocols: 'host.alpha.protocols' },
} satisfies VsDataUnits

const sources: RosterFileSources = {
  catalogueId: 'necrons',
  unitsOf: () => units,
  current: null,
  core: {},
  printedOf: () => [],
}

const unit = (entryId: string) =>
  `<selection entryId="${entryId}" name="${entryId}"><profiles><profile id="protocols" name="Protocols" typeName="Abilities">` +
  '<characteristics><characteristic name="Description"></characteristic></characteristics></profile></profiles></selection>'

/** The descriptions of a downloaded file made from units of these entries, with these records, by unit. */
function downloaded(entries: string[], descriptions: RosterFileDescription[] | undefined, from = sources) {
  const xml = `<roster><forces><force catalogueId="necrons"><selections>${entries.map(unit).join('')}</selections></force></forces></roster>`
  const file = new new Window().DOMParser().parseFromString(xml, 'application/xml') as unknown as Document
  summariseRosterFile(file, descriptions, from)
  return [...file.querySelectorAll('force > selections > selection')].map((selection) => [
    selection.getAttribute('entryId'),
    selection.querySelector('characteristic')?.textContent,
  ])
}

const record = (owner: string): RosterFileDescription => ({ catalogueId: 'necrons', owner, id: 'protocols', name: 'Protocols' })

it('leaves a unit with no record of its own without the summary another unit’s alias names', () => {
  expect(downloaded(['alpha', 'beta'], [record('alpha'), record('beta')])).toEqual([
    ['alpha', 'Alpha reanimates.'],
    ['beta', '—'],
  ])
})

it('reads records naming other units than the file’s as an answer that named none', () => {
  // Swapped records match the file's IDs and names but not its units, so the file is read by name as before.
  expect(downloaded(['alpha', 'beta'], [record('beta'), record('alpha')])).toEqual(downloaded(['alpha', 'beta'], undefined))
})

it('reads only exact records where the unit’s book is unanswered, never the first unit a description’s text names', () => {
  // The text prints a string another unit's record holds; with no units to say whose it is, it is no answer for this one.
  const unanswered: RosterFileSources = {
    ...sources,
    unitsOf: () => null,
    printedOf: () => [{ id: 'ability:host.alpha.protocols', summary: summary('Alpha reanimates.') }],
  }
  expect(downloaded(['beta'], [record('beta')], unanswered)).toEqual([['beta', '—']])
})

it('leads a description with the condition its record names, as the models alone that have the ability', () => {
  expect(
    downloaded(
      ['alpha', 'beta'],
      [
        { ...record('alpha'), condition: 'on 1 of 3 models' },
        { ...record('beta'), condition: 'while Techmarine applies' },
      ],
    ),
  ).toEqual([
    ['alpha', 'Only on 1 of 3 models. Alpha reanimates.'],
    ['beta', 'Only while Techmarine applies.'],
  ])
})
