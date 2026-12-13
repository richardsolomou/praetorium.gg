import { expect, it } from 'vitest'
import { publishedFacts, textToken, withRuleSummaries } from './sourceText'

const token = textToken({ file: '0000000a', transform: 'prose', hash: '1'.repeat(16) })

it('gives a record that lost text the summary found for it, and no pointer to the words', () => {
  expect(withRuleSummaries({ id: 'ability-1', name: 'Ability', description: token }, () => 'by text')).toEqual({
    id: 'ability-1',
    name: 'Ability',
    description: '',
    ruleSummary: 'by text',
  })
})

it('leaves a record that lost text and has no summary with its facts alone', () => {
  expect(withRuleSummaries({ id: 'ability-1', name: 'Ability', description: token }, () => null)).toEqual({
    id: 'ability-1',
    name: 'Ability',
    description: '',
  })
})

it('leaves a record that lost no text as it was', () => {
  expect(withRuleSummaries({ id: 'unit', name: 'Unit' }, () => 'by text')).toEqual({ id: 'unit', name: 'Unit' })
})

it('drops the labels and headings that framed withheld words', () => {
  expect(publishedFacts(`### Singularity Matrix\n\n${token}\n\n**When:** ${token}\n\n**Effect:** ${token}`)).toBe('')
})

it('keeps the facts a withheld text leaves', () => {
  expect(publishedFacts(`**When:** ${token}\n\n1 CP`)).toBe('**When:** \n\n1 CP')
})

it('finds no summary by its text for a rule whose owner has none', () => {
  expect(withRuleSummaries({ id: 'ability-1', description: token, ruleSummary: null }, () => 'by text')).toEqual({
    id: 'ability-1',
    description: '',
  })
})
