import { describe, expect, it } from 'vitest'
import { builtAsVsPicks, fitSections, headlineIn, headlineMarker, reasonOf, type Section } from './progress'

describe('the reason a datasheet is not done', () => {
  it('names the first check it differs on with its first detail', () => {
    expect(reasonOf({ wargear: ['only BSData Big shoota'], keywords: ['BSData FLY'] })).toBe('wargear: only BSData Big shoota (+1 more)')
  })

  it('cuts a long detail to one short line', () => {
    expect(reasonOf({ wargear: ['x'.repeat(300)] })!.length).toBe(140)
  })

  it('keeps a detail from breaking the Markdown around it', () => {
    expect(reasonOf({ sizes: ['5 | 10 <b>\nmodels'] })).toBe('sizes: 5 \\| 10 \\<b\\> models')
  })

  it('gives none for a datasheet that differs on nothing', () => {
    expect(reasonOf({})).toBeUndefined()
  })
})

describe('the units built as VS picks', () => {
  it('counts a unit the picker offers only by a `vs:` entry, and a unit both ways once', () => {
    const built = builtAsVsPicks(['orks.boyz', 'orks.mek'], { vsOnly: ['orks.squiggoth', 'orks.mek'] })
    expect([...built].toSorted()).toEqual(['orks.boyz', 'orks.mek', 'orks.squiggoth'])
  })
})

const section = (title: string, count: number, done: number): Section => ({
  title,
  groups: [
    {
      label: 'Datasheets',
      items: Array.from({ length: count }, (_, at) => ({ name: `${title} unit ${at}`, done: at < done, reason: 'sizes: 5 and 10' })),
    },
  ],
})

describe('an issue body too long for GitHub', () => {
  const sections = [section('Orks', 200, 190), section('Necrons', 20, 5)]

  it('keeps every item when it fits', () => {
    expect(fitSections('head', sections, 100_000)).toContain('Orks unit 0')
  })

  it('lists only what is left in the longest section first', () => {
    const full = fitSections('head', sections, 100_000)
    const fitted = fitSections('head', sections, full.length - 1)
    expect([fitted.includes('Orks unit 0'), fitted.includes('Orks unit 195'), fitted.includes('Necrons unit 0')]).toEqual([
      false,
      true,
      true,
    ])
  })

  it('never passes the limit, even where the counts alone do not fit', () => {
    expect(fitSections('head', sections, 600).length).toBeLessThanOrEqual(600)
  })
})

describe('the headline a run leaves in the body', () => {
  it('reads back what the last run wrote', () => {
    expect(headlineIn(`text\n${headlineMarker({ total: 194, bsdata: 187 })}\nmore`)).toEqual({ total: 194, bsdata: 187 })
  })
})
