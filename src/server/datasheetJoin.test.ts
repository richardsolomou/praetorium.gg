import { describe, expect, it } from 'vitest'
import { bookOf, card, points, withCards } from './catalogue.fixtures'
import { datacardOf } from '../shared/datasheetJoin'

const book = () =>
  bookOf({
    selectionEntries: [
      { id: 'ctan', name: "Transcendent C'tan", type: 'model', costs: points(295) },
      { id: 'rhino', name: 'Rhino', type: 'model', costs: points(75) },
      { id: 'walker', name: 'Plague Walker', type: 'model', costs: points(100) },
    ],
  })

describe('the join from a datasheet to its card', () => {
  it('keeps archived profile definitions as their original reference authority', () => {
    const loaded = book()
    loaded.factionContents.set('test-catalogue', withCards('Test catalogue', ['Rhino']))
    loaded.datacardExcludedCatalogueIds = new Set(['cat'])
    expect(datacardOf(loaded, 'cat', 'rhino')).toBeNull()
  })

  it('retains normal joins for catalogues outside an archived exclusion', () => {
    const loaded = book()
    loaded.factionContents.set('test-catalogue', withCards('Test catalogue', ['Rhino']))
    loaded.datacardExcludedCatalogueIds = new Set(['other'])
    expect(datacardOf(loaded, 'cat', 'rhino')).not.toBeNull()
  })

  it("reads the book's own file first, apostrophes folded", () => {
    const loaded = book()
    loaded.factionContents.set(
      'test-catalogue',
      withCards('Test catalogue', new Map([['Transcendent C’tan', card({ transport: 'Eighty.' })]])),
    )
    loaded.factionContents.set('other', withCards('Other', new Map([['Transcendent C’tan', card({ transport: 'Sixty.' })]])))

    expect(datacardOf(loaded, 'cat', 'ctan')).toEqual({ details: card({ transport: 'Eighty.' }), own: true })
  })

  it('takes another file’s card when every file that prints the name agrees', () => {
    const loaded = book()
    loaded.factionContents.set('test-catalogue', withCards('Test catalogue', []))
    loaded.factionContents.set('one', withCards('One', new Map([['Rhino', card({ transport: 'Twelve models.' })]])))
    loaded.factionContents.set('two', withCards('Two', new Map([['Rhino', card({ transport: 'Twelve models.' })]])))

    expect(datacardOf(loaded, 'cat', 'rhino')).toEqual({ details: card({ transport: 'Twelve models.' }), own: false })
  })

  it('leaves a name the files disagree on unjoined', () => {
    const loaded = book()
    loaded.factionContents.set('one', withCards('One', new Map([['Rhino', card({ transport: 'Twelve models.' })]])))
    loaded.factionContents.set('two', withCards('Two', new Map([['Rhino', card({ transport: 'Ten models.' })]])))

    expect(datacardOf(loaded, 'cat', 'rhino')).toBeNull()
  })

  it('forgives a trailing plural', () => {
    const loaded = book()
    loaded.factionContents.set('test-catalogue', withCards('Test catalogue', ['Plague Walkers']))

    expect(datacardOf(loaded, 'cat', 'walker')?.own).toBe(true)
  })

  it('normalizes spacing on both sides of a name join', () => {
    const loaded = bookOf({ selectionEntries: [{ id: 'captain', name: 'Space   Marine Captain', type: 'model' }] })
    loaded.factionContents.set('test-catalogue', withCards('Test catalogue', ['Space  Marine Captain']))

    expect(datacardOf(loaded, 'cat', 'captain')).toEqual({ details: card(), own: true })
  })

  it('joins a datacard name that uses a nonbreaking hyphen', () => {
    const loaded = bookOf({ selectionEntries: [{ id: 'bommer', name: 'Blitza-bommer', type: 'model' }] })
    loaded.factionContents.set('test-catalogue', withCards('Test catalogue', new Map([['Blitza‑bommer', card({ transport: 'Twelve.' })]])))

    expect(datacardOf(loaded, 'cat', 'bommer')?.details.transport).toBe('Twelve.')
  })
})
