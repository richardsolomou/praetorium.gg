import { describe, expect, it } from 'vitest'
import { baseSizeText } from '../../../../shared/vsDataBaseSizes'
import type { VsDataUnit } from '../../../../shared/vsData'
import { printedBases } from './printedBases'

const read = (bases: VsDataUnit['bases']) => printedBases(baseSizeText(bases))

describe('printedBases', () => {
  it.each([
    { diameter: 28.5 },
    { diameter: 50, approximate: true },
    { diameter: 60, flying: true },
    { length: 60, width: 35.5 },
    { length: 105, width: 70, approximate: true },
    { flyingBase: 'large', diameter: 60 },
    { flyingBase: 'small', diameter: 32 },
    'hull',
    'unique',
  ] as const)('reads back the size the sheet prints for %j', (size) => {
    expect(read([{ size }])).toEqual([{ count: null, sizes: [size], who: null }])
  })

  it('gives everyone else the base no wargear names', () => {
    expect(
      read([{ size: { size: { diameter: 25 }, withWargear: [{ wargear: ['Transuranic arquebus'], size: { length: 60, width: 35.5 } }] } }]),
    ).toEqual([
      { count: null, sizes: [{ diameter: 25 }], who: 'Everyone else' },
      { count: null, sizes: [{ length: 60, width: 35.5 }], who: 'Transuranic arquebus' },
    ])
  })

  it('lists each size once with everyone who takes it', () => {
    expect(printedBases('Ancient Gadriel: 40mm\nGaius Silva: 28.5mm\nVeteran Sergeant Metaurus: 40mm')).toEqual([
      { count: null, sizes: [{ diameter: 40 }], who: 'Ancient Gadriel, Veteran Sergeant Metaurus' },
      { count: null, sizes: [{ diameter: 28.5 }], who: 'Gaius Silva' },
    ])
  })
})
