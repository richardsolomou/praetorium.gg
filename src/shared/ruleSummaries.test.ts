import { describe, expect, it } from 'vitest'
import type { RuleSummary } from '../contracts/rules'
import { abilityKeysNamed, recordsPrinting, summaryPlainText, idFirstSummary } from './ruleSummaries'

const summary = (text: string): RuleSummary => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })
const textOf = ([found]: readonly { summary: RuleSummary }[]) =>
  found?.summary.blocks?.[0] && 'paragraph' in found.summary.blocks[0] ? found.summary.blocks[0].paragraph[0]?.text : null
const answer = {
  records: { 'ability:a': summary('First stratagem.'), 'ability:b': summary('Second stratagem.') },
  texts: { shared: ['ability:a', 'ability:b'], own: ['ability:b'] },
  entries: {},
}
const token = (hash: string) => ({ file: 'file', transform: 'prose' as const, hash })

it('finds a stratagem by its own lines when another shares its timing', () => {
  expect(textOf(recordsPrinting([token('shared'), token('own')], new Map([['file', answer]])))).toBe('Second stratagem.')
})

it('reads words several rules print alike as the first one’s summary', () => {
  expect(textOf(recordsPrinting([token('shared')], new Map([['file', answer]])))).toBe('First stratagem.')
})

it('lists every record printing the words alike', () => {
  expect(recordsPrinting([token('shared')], new Map([['file', answer]])).map(({ id }) => id)).toEqual(['ability:a', 'ability:b'])
})

it('names no summary where no rule prints every line', () => {
  expect(recordsPrinting([token('shared'), token('unknown')], new Map([['file', answer]]))).toEqual([])
})

it('reads a summary as plain text, its bold as plain and each list item on a line', () => {
  expect(
    summaryPlainText({
      blocks: [
        { paragraph: [{ text: 'Select ' }, { text: 'one', bold: true }, { text: ':' }] },
        { list: 'unordered', items: [[{ text: 'Advance.' }], [{ text: 'Fall Back.' }]] },
      ],
      questions: [],
    }),
  ).toBe('Select one:\n\n• Advance.\n• Fall Back.')
})

it('names a core ability that takes a value by its name alone too', () => {
  expect(abilityKeysNamed('Feel No Pain 5+')).toContain('core-ability:feel-no-pain')
})

it('names a qualified ability by the ability alone, and one that takes a dice value without it', () => {
  expect(
    [abilityKeysNamed('DEVASTATING WOUNDS: MONSTER/VEHICLE'), abilityKeysNamed('Deadly Demise D6+2')].map((keys) =>
      keys.filter((key) => key.startsWith('core-ability:')),
    ),
  ).toEqual([
    ['core-ability:devastating-wounds-monster-vehicle', 'core-ability:devastating-wounds'],
    ['core-ability:deadly-demise-d6-2', 'core-ability:deadly-demise'],
  ])
})

// An alert's rule is found by its VS Data id before its words, on the phone and the watch alike. A keyed rule falls back
// only to the record its id names; a rule with no key keeps its name lookup, words or none, as a frozen alert's.
describe('idFirstSummary', () => {
  const byId = summary('By id.')
  const same = summary('The record its words print.')
  const unrelated = summary('Another rule of that name.')
  it.each([
    ['its VS Data id’s summary first', { text: 'Some words.', vsDataId: 'x.y' }, byId, null, byId],
    [
      'the record its id names among those its words print, where the id finds none',
      { text: 'Some words.', vsDataId: 'x.y' },
      null,
      same,
      same,
    ],
    ['none where neither its id nor its words name its record', { text: 'Some words.', vsDataId: 'x.y' }, null, null, null],
    ['nothing yet while its id is asked for', { text: 'Some words.', vsDataId: 'x.y' }, undefined, same, undefined],
    ['its name’s and words’ summary where it has no key, words or none', { text: '' }, null, null, unrelated],
  ])('reads %s', (_case, rule, found, record, expected) =>
    expect(
      idFirstSummary(
        rule,
        () => found,
        () => unrelated,
        (key) => (key === 'ability:x.y' ? record : null),
      ),
    ).toBe(expected),
  )
})
