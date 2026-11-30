import { expect, test } from 'vitest'
import { inDiscoveryScope } from './rosterDiscoveryScope'

const factions = new Map([
  ['daemons', { id: 'daemons', detachments: [{ id: 'blood' }, { id: 'excess' }] }],
  ['knights', { id: 'knights', detachments: [{ id: 'traitoris' }] }],
])
const detachment = { in: ['blood', 'excess', 'traitoris'], out: [], all: true }

test('asking for every detachment asks a list only for those of its own faction', () => {
  expect(inDiscoveryScope({ catalogueId: 'knights', detachmentIds: ['traitoris'] }, { detachment }, factions)).toBe(true)
})

test('asking for every detachment still needs each of its own faction', () => {
  expect(inDiscoveryScope({ catalogueId: 'daemons', detachmentIds: ['blood'] }, { detachment }, factions)).toBe(false)
})
