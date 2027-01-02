import { expect, it } from 'vitest'
import { unitAddressing } from './unitAddress'

// The Lists filter names a unit by its page's address, which holds a dash for an accented letter: Khârn the Betrayer is
// kh-rn-the-betrayer. The plain spelling reads as that unit too, and one two units share reads as neither.
const kharn = { id: 'kharn-entry', slug: 'kh-rn-the-betrayer', name: 'Khârn the Betrayer' }
const kahl = { id: 'kahl-entry', slug: 'k-hl-kahl-ent', name: 'Kâhl' }
const otherKahl = { id: 'kahl-other', slug: 'k-hl-kahl-oth', name: 'Kåhl' }
const units = [kharn, kahl, otherKahl]
const read = (unit: string) => unitAddressing(units).read({ unit }).unit

it('reads a unit filter by the plain spelling of an accented name', () => {
  expect(read('kharn-the-betrayer')).toBe('kharn-entry')
})

it('reads a loadout address by the plain spelling as by its own address', () => {
  expect(read('kharn-the-betrayer.size-1')).toBe(read('kh-rn-the-betrayer.size-1'))
})

it('leaves a plain spelling two units share as it was typed', () => {
  expect(read('kahl')).toBe('kahl')
})

it('reads the plain name two copies of one unit share as the row the book lists, and one two units share as neither', () => {
  const listed = { id: '28f3-a24d-0739-681c', slug: 'wolf-guard-headtakers-28f3-a24', name: 'Wolf Guard Headtakers' }
  const copy = { id: '3e0e-a813-a6ff-e8e9', slug: 'wolf-guard-headtakers-3e0e-a81', name: listed.name, listedAs: listed.id }
  const lords = ['a1a1-0000', 'b2b2-0000'].map((id) => ({ id: `${id}-0000-0000`, slug: `wolf-lord-${id.slice(0, 8)}`, name: 'Wolf Lord' }))
  const readIn = (unit: string) => unitAddressing([copy, listed, ...lords]).read({ unit }).unit
  expect(['wolf-guard-headtakers', listed.slug, copy.slug, 'wolf-lord'].map(readIn)).toEqual([listed.id, listed.id, listed.id, 'wolf-lord'])
})
