import { expect, it } from 'vitest'
import { publishedFacts, textToken, withRuleSummaries } from './sourceText'

const token = textToken({ file: '0000000a', transform: 'prose', hash: '1'.repeat(16) })

it('keeps the summary a record carries and drops its words', () => {
  expect(withRuleSummaries({ id: 'ability-1', name: 'Ability', description: token, ruleSummary: 'found' })).toEqual({
    id: 'ability-1',
    name: 'Ability',
    description: '',
    ruleSummary: 'found',
  })
})

it('drops the labels and headings that framed withheld words', () => {
  expect(publishedFacts(`### Singularity Matrix\n\n${token}\n\n**When:** ${token}\n\n**Effect:** ${token}`)).toBe('')
})

it('keeps the facts a withheld text leaves', () => {
  expect(publishedFacts(`**When:** ${token}\n\n1 CP`)).toBe('**When:** \n\n1 CP')
})

it('publishes a summary looked for and not found as none', () => {
  expect(withRuleSummaries({ id: 'ability-1', description: token, ruleSummary: null })).toEqual({
    id: 'ability-1',
    description: '',
  })
})
