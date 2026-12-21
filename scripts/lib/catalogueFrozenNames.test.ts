import fs from 'node:fs'
import { expect, it } from 'vitest'
import { vsOnlySnapshot } from '../../src/server/vsOnly.fixtures'
import { checkFrozenNames, staleNames } from './catalogueFrozenNames'

const named = (names: Record<string, string>) => (id: string) => names[id]

it('finds a mapped entry the catalogue defines and the frozen names lack', () => {
  expect(staleNames('mfm-1-6', named({ landSpeeder: 'Land Speeder' }), named({}), ['landSpeeder'])).toEqual([
    { version: 'mfm-1-6', id: 'landSpeeder', catalogue: 'Land Speeder', frozen: null },
  ])
})

it('finds a mapped entry the catalogue spells otherwise than its frozen name', () => {
  expect(staleNames('mfm-1-6', named({ atv: 'Invader ATVs' }), named({ atv: 'Invader ATV' }), ['atv'])).toEqual([
    { version: 'mfm-1-6', id: 'atv', catalogue: 'Invader ATVs', frozen: 'Invader ATV' },
  ])
})

it('passes a snapshot with no BSData tree, whose entries VS Data names only by the frozen names', () => {
  const directory = vsOnlySnapshot()
  try {
    expect(() => checkFrozenNames(directory)).not.toThrow()
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
