import { describe, expect, it } from 'vitest'
import { parseRuleMarkup, type RuleInline } from './ruleMarkup'

const text = (content: RuleInline[]): string =>
  content.map((inline) => (inline.kind === 'text' || inline.kind === 'reference' ? inline.text : text(inline.children))).join('')

const paragraphs = (markup: string) => parseRuleMarkup(markup).flatMap((block) => (block.kind === 'paragraph' ? [text(block.content)] : []))

describe('reading a rule’s prose', () => {
  it.each([
    {
      reads: 'a line break as a new paragraph',
      source: 'The first thing.\n\nThe second thing.',
      prose: ['The first thing.', 'The second thing.'],
    },
    {
      reads: 'one newline as a new paragraph',
      source: 'The first thing.\nThe second thing.',
      prose: ['The first thing.', 'The second thing.'],
    },
    {
      reads: 'a line wrapped inside emphasis whole',
      source: 'You <b>must make a\nroll</b> for it.',
      prose: ['You must make a roll for it.'],
    },
    { reads: 'words in angle brackets as printed', source: 'Make a <move type> move.', prose: ['Make a <move type> move.'] },
    { reads: 'a tag it does not know as printed', source: 'A <span>plain</span> sentence.', prose: ['A <span>plain</span> sentence.'] },
    { reads: 'a tag left open as closed', source: 'An <b>unfinished sentence.', prose: ['An unfinished sentence.'] },
    {
      reads: 'through a tag that only marks where a rule is written down',
      source: 'One of: <appref><b>Leap to Defend</b></appref>: do it.',
      prose: ['One of: Leap to Defend: do it.'],
    },
  ])('reads $reads', ({ source, prose }) => {
    expect(paragraphs(source)).toEqual(prose)
  })

  it('reads emphasis as emphasis rather than as the tag around it', () => {
    const [block] = parseRuleMarkup('Units that <b>remain stationary</b> do <u>not</u> move.')
    expect(block).toEqual({
      kind: 'paragraph',
      content: [
        { kind: 'text', text: 'Units that ' },
        { kind: 'strong', children: [{ kind: 'text', text: 'remain stationary' }] },
        { kind: 'text', text: ' do ' },
        { kind: 'underline', children: [{ kind: 'text', text: 'not' }] },
        { kind: 'text', text: ' move.' },
      ],
    })
  })

  it('reads a keyword as a keyword', () => {
    const [block] = parseRuleMarkup('An <k>[ASSAULT]</k> weapon.')
    expect(block).toMatchObject({ content: [{}, { kind: 'keyword', children: [{ kind: 'text', text: '[ASSAULT]' }] }, {}] })
  })

  it('reads nested emphasis without losing either', () => {
    const [block] = parseRuleMarkup('<i><b>Example:</b> a model moves.</i>')
    expect(block).toEqual({
      kind: 'paragraph',
      content: [
        {
          kind: 'emphasis',
          children: [
            { kind: 'strong', children: [{ kind: 'text', text: 'Example:' }] },
            { kind: 'text', text: ' a model moves.' },
          ],
        },
      ],
    })
  })

  it('reads nothing from nothing', () => {
    expect(parseRuleMarkup('')).toEqual([])
  })
})

describe('the Markdown the source mixes into its tags', () => {
  it('reads bold', () => {
    const [block] = parseRuleMarkup('The **Designer’s Note:** applies.')
    expect(block).toMatchObject({ content: [{}, { kind: 'strong', children: [{ text: 'Designer’s Note:' }] }, {}] })
  })

  it('reads italic', () => {
    const [block] = parseRuleMarkup('Rolls are *modified* first.')
    expect(block).toMatchObject({ content: [{}, { kind: 'emphasis', children: [{ text: 'modified' }] }, {}] })
  })

  it('reads emphasis inside emphasis, which is how it writes its examples', () => {
    const [block] = parseRuleMarkup('Five ***attack dice*** are gathered.')
    expect(block).toEqual({
      kind: 'paragraph',
      content: [
        { kind: 'text', text: 'Five ' },
        { kind: 'strong', children: [{ kind: 'emphasis', children: [{ kind: 'text', text: 'attack dice' }] }] },
        { kind: 'text', text: ' are gathered.' },
      ],
    })
  })

  it('reads each of a run of emphasised terms on one line', () => {
    expect(paragraphs('Unit ***A*** is ***fully visible*** to unit ***E***.')).toEqual(['Unit A is fully visible to unit E.'])
    const [block] = parseRuleMarkup('Unit ***A*** is ***fully visible*** to unit ***E***.')
    expect(block?.kind === 'paragraph' && block.content.filter((inline) => inline.kind === 'strong')).toHaveLength(3)
  })

  it('reads emphasis beside the tags the source also uses', () => {
    const [block] = parseRuleMarkup('This <k>Vehicle</k> has a ***starting strength*** of 1.')
    expect(block).toMatchObject({ content: [{}, { kind: 'keyword' }, {}, { kind: 'strong' }, {}] })
  })

  it.each([
    { marker: 'a footnote', source: '* The unit limit for Battleline units is double.' },
    { marker: 'a lone marker inside a sentence', source: 'Both models here can move a ** of 6".' },
    { marker: 'a marker that opens with two and closes with one', source: '**In addition, you can gain a maximum of 20VP per card.*' },
  ])('leaves $marker as printed', ({ source }) => {
    expect(paragraphs(source)).toEqual([source])
  })

  it('never pairs markers across the lines between them', () => {
    expect(paragraphs('** Moves 6" in a straight line\n\n** Rotates')).toEqual(['** Moves 6" in a straight line', '** Rotates'])
  })

  it('reads consecutive bullet lines as one list', () => {
    const blocks = parseRuleMarkup('That unit:\n\n- Must make one hazard roll.\n- Must make a battle-shock roll.')
    expect(blocks.map((block) => block.kind)).toEqual(['paragraph', 'list'])
    expect(blocks[1]).toMatchObject({ items: [[{ content: [{ text: 'Must make one hazard roll.' }] }], [{}]] })
  })

  it('reads a bullet whose line carries a tag as well', () => {
    const [, list] = parseRuleMarkup('That unit:\n- Must make one <b>hazard roll</b> for each model.')
    expect(list).toMatchObject({ kind: 'list', items: [[{ content: [{ text: 'Must make one ' }, { kind: 'strong' }, {}] }]] })
  })

  it('reads lines the source opens with a square as bullets', () => {
    const blocks = parseRuleMarkup('That unit:\n▫ Must make one hazard roll.\n■ Must make a battle-shock roll.')
    expect(blocks[1]).toMatchObject({ kind: 'list', items: [[{ content: [{ text: 'Must make one hazard roll.' }] }], [{}]] })
  })

  it.each([
    { square: 'run into its words', source: 'Each player:\n\n■First, gain the VP.' },
    { square: 'followed by a tag', source: 'One of these:\n▫ <b>Remain stationary</b> (09.04)' },
  ])('reads a square $square as a bullet', ({ source }) => {
    expect(parseRuleMarkup(source).map((block) => block.kind)).toEqual(['paragraph', 'list'])
  })

  it('leaves a dash inside a sentence out of it', () => {
    expect(parseRuleMarkup('Rapid - Tactical Disembark: 3"').map((block) => block.kind)).toEqual(['paragraph'])
  })
})

describe('a number one rule quotes in another', () => {
  it('marks the number apart from the sentence', () => {
    const [block] = parseRuleMarkup('Units can shoot using assault shooting (10.05).')
    expect(block).toEqual({
      kind: 'paragraph',
      content: [
        { kind: 'text', text: 'Units can shoot using assault shooting ' },
        { kind: 'reference', text: '(10.05)' },
        { kind: 'text', text: '.' },
      ],
    })
  })

  it('marks a clarification’s longer number too', () => {
    const [block] = parseRuleMarkup('See rules sequencing (01.03.02).')
    expect(block).toMatchObject({ content: [{}, { kind: 'reference', text: '(01.03.02)' }, {}] })
  })

  it('leaves a bracketed number that is not a rule alone', () => {
    expect(paragraphs('Roll one D6 (1).')).toEqual(['Roll one D6 (1).'])
  })
})

describe('a list a rule prints', () => {
  it('reads each bullet as its own item', () => {
    const [list] = parseRuleMarkup('<ul><li>Through friendly models.</li><li>Not through enemy models.</li></ul>')
    expect(list).toEqual({
      kind: 'list',
      items: [
        [{ kind: 'paragraph', content: [{ kind: 'text', text: 'Through friendly models.' }] }],
        [{ kind: 'paragraph', content: [{ kind: 'text', text: 'Not through enemy models.' }] }],
      ],
    })
  })

  it('keeps the prose before a list apart from the list', () => {
    expect(parseRuleMarkup('Stated:<ul><li>One</li></ul>').map((block) => block.kind)).toEqual(['paragraph', 'list'])
  })

  it('reads a list inside a bullet as a list', () => {
    const [list] = parseRuleMarkup('<ul><li>Either:<ul><li>This</li></ul></li></ul>')
    expect(list).toMatchObject({ items: [[{ kind: 'paragraph' }, { kind: 'list' }]] })
  })

  it('reads a sub-list written beside its bullet as part of that bullet', () => {
    const [list] = parseRuleMarkup('<ul><li>Each time it attacks:</li><ul><li>Subtract 1.</li></ul></ul>')
    expect(list).toMatchObject({ items: [[{ kind: 'paragraph' }, { kind: 'list', items: [[{ kind: 'paragraph' }]] }]] })
  })

  it('reads a sentence the source left loose in a list it never closed', () => {
    expect(paragraphs('<ul><li>A bullet.</li>\n\nA sentence after it.')).toEqual(['A sentence after it.'])
  })
})

describe('a table a rule prints', () => {
  it('reads a header row as headings', () => {
    const [table] = parseRuleMarkup('<table><tr><th>D6</th><th>Result</th></tr><tr><td>1</td><td>Nothing</td></tr></table>')
    expect(table).toEqual({
      kind: 'table',
      rows: [
        [
          { header: true, content: [{ kind: 'text', text: 'D6' }] },
          { header: true, content: [{ kind: 'text', text: 'Result' }] },
        ],
        [
          { header: false, content: [{ kind: 'text', text: '1' }] },
          { header: false, content: [{ kind: 'text', text: 'Nothing' }] },
        ],
      ],
    })
  })

  it('reads the rows of a table written with a body', () => {
    const [table] = parseRuleMarkup('<table>\n  <tbody>\n    <tr>\n      <td>1</td>\n    </tr>\n  </tbody>\n</table>')
    expect(table).toMatchObject({ rows: [[{ header: false, content: [{ kind: 'text', text: '1' }] }]] })
  })
})
