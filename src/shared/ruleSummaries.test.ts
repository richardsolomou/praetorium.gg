import { expect, it } from 'vitest'
import { abilityKeysNamed, summaryPlainText } from './ruleSummaries'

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
