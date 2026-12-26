import { type PropsWithChildren, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { RuleText, ruleMarkdown, ruleSegments } from './RuleText'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: PropsWithChildren) => createElement('a', null, children),
}))

it('renders nested Markdown lists indented with non-breaking spaces', () => {
  const markup = renderToStaticMarkup(createElement(RuleText, { text: '- First step\n \u00a0  - Nested step', authored: true }))
  expect([...markup.matchAll(/<ul\b/g)]).toHaveLength(2)
})

it('never shows a source’s words the app did not write', () => {
  expect(renderToStaticMarkup(createElement(RuleText, { text: 'Re-roll a Hit roll of 1.' }))).toBe('')
})

it('shows words the app writes to every reader', () => {
  expect(renderToStaticMarkup(createElement(RuleText, { text: 'Score 2 VP.', authored: true }))).toContain('Score 2 VP.')
})

it.each([
  {
    reads: 'words the catalogue underlined without printing the tag',
    source: '- <ins>Or:</ins> With -2 to that **battle-shock roll**.',
    markdown: '- Or: With -2 to that **battle-shock roll**.',
  },
  {
    reads: 'lines the source opens with a square as bullets',
    source: 'Within range:\n\n■ Take the test on 3D6.\n▫ Add 1 to Strength.',
    markdown: 'Within range:\n\n- Take the test on 3D6.\n- Add 1 to Strength.',
  },
  {
    reads: 'squares written along one line as bullets',
    source: 'Replace it with one of the following:  ◦ 1 heavy bolter ◦ 1 meltagun',
    markdown: 'Replace it with one of the following:\n- 1 heavy bolter\n- 1 meltagun',
  },
  {
    reads: 'a square written straight after a sentence as a bullet',
    source: '选择以下一个选项：◦ 1 火箭发射器',
    markdown: '选择以下一个选项：\n- 1 火箭发射器',
  },
  {
    reads: 'an indented square under the bullet above it',
    source: '▪ All of the following apply:\n  ▪ That unit is within a terrain area.',
    markdown: '- All of the following apply:\n  - That unit is within a terrain area.',
  },
  {
    reads: 'a list of squares as ending at the first line that is not one',
    source: '■ **0-1 Way Seeker**\n**Every model is equipped with:** shuriken pistol.',
    markdown: '- **0-1 Way Seeker**\n\n**Every model is equipped with:** shuriken pistol.',
  },
  {
    reads: 'a square the source opens a quote or bold run with as a bullet',
    source: 'Change to:\n‘• That unit is battle-shocked.\n**■ Profile –** Change M to 12".',
    markdown: 'Change to:\n- ‘That unit is battle-shocked.\n- **Profile –** Change M to 12".',
  },
  { reads: 'a square with nothing after it as it is', source: '▪\u00a0', markdown: '▪\u00a0' },
  {
    reads: 'a bracketed weapon ability as marked, so the page can link it',
    source: 'Ranged weapons have [LETHAL HITS].',
    markdown: 'Ranged weapons have **[LETHAL HITS]**.',
  },
  {
    reads: 'a bracketed weapon ability with a target restriction as marked',
    source: 'Attacks have [SUSTAINED HITS 1: non-MONSTER/VEHICLE].',
    markdown: 'Attacks have **[SUSTAINED HITS 1: non-MONSTER/VEHICLE]**.',
  },
])('reads $reads', ({ source, markdown }) => {
  expect(ruleMarkdown(source)).toBe(markdown)
})

it('keeps a table whole and reads the words around it as markdown', () => {
  expect(ruleSegments('Roll one D6:\n<table>\n<tr><td>D6</td><td>Result</td></tr>\n</table>\nThen **fight**.')).toEqual([
    { kind: 'markdown', text: 'Roll one D6:\n' },
    { kind: 'table', text: '<table>\n<tr><td>D6</td><td>Result</td></tr>\n</table>' },
    { kind: 'markdown', text: '\nThen **fight**.' },
  ])
})
