import { expect, it } from 'vitest'
import { conversionLine, conversionShown } from './RosterConversionChanges'

const record = {
  convertedAt: 100,
  pointsBefore: 445,
  pointsAfter: 650,
  dispositionBefore: 'Take and Hold',
  dispositionAfter: null,
  repick: {
    units: [{ name: 'Sagittarum Custodians' }],
    enhancements: [{ pick: 0, name: 'Auric Mantle' }],
    detachments: [],
    warlord: null,
  },
}
const unitName = (pick: number) => ['Shield-Captain'][pick]
const text = (line: ReturnType<typeof conversionLine>) => line.map((part) => part.text).join('')

it('says which rules version the list moved to', () => {
  expect(text(conversionLine(record, 'MFM 1.6', unitName))).toMatch(/^Moved to MFM 1\.6\. /)
})

it('names a unit no longer available as one to pick again', () => {
  expect(text(conversionLine(record, 'MFM 1.6', unitName))).toContain('Re-pick: Sagittarum Custodians')
})

it('names an Enhancement to pick again with the unit holding it', () => {
  expect(text(conversionLine(record, 'MFM 1.6', unitName))).toContain('Shield-Captain’s Auric Mantle')
})

it('points an Enhancement to pick again at the unit holding it', () => {
  expect(conversionLine(record, 'MFM 1.6', unitName).find((part) => part.text.includes('Auric Mantle'))?.pick).toBe(0)
})

it('counts the re-picks past five rather than naming them', () => {
  const units = ['A', 'B', 'C', 'D', 'E', 'F'].map((name) => ({ name }))
  const many = { ...record, repick: { ...record.repick, units, enhancements: [] } }
  expect(text(conversionLine(many, 'MFM 1.6', unitName))).toContain('E, and 1 more.')
})

it('says a force disposition the move cleared is now none', () => {
  expect(text(conversionLine(record, 'MFM 1.6', unitName))).toContain('Force disposition: Take and Hold → none.')
})

it('stops showing once the list is saved after the move', () => {
  expect(conversionShown(record, 101)).toBe(false)
})
