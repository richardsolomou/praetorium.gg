import { expect, it } from 'vitest'
import { rulesVersionChoices } from './rulesVersionChoices'

const book = '470a-6daa-9014-12df'
const retired = { id: `mfm-1-6~${book}`, edition: { status: 'retired' as const } }
const current = { id: book, edition: { status: 'released' as const }, isDefault: true }
const folded = { id: `mfm-1-4-2026-09-30~${book}`, edition: { status: 'retired' as const } }
const otherArmy = { id: 'e0af-67df-9d63-8fb7', edition: { status: 'released' as const }, isDefault: true }
const options = [retired, folded, otherArmy, current]

it('offers a retired rules version only as the one the list is saved on, the latest first', () => {
  expect(rulesVersionChoices(options, book, undefined, retired.id)).toEqual([current, retired])
  expect(rulesVersionChoices(options, book, undefined, book)).toEqual([current])
})

it('reads a copy as saved on its source’s rules version', () => {
  expect(rulesVersionChoices(options, book, retired.id, book)).toEqual([current, retired])
})
