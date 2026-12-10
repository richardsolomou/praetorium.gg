import { expect, test } from 'vitest'
import { discoverySearch } from './rosterDiscovery'
import { inDiscoveryScope, namedArmyIds } from './rosterDiscoveryScope'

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

test('a search by army name finds a list saved on the bare book ID the index leaves out', () => {
  // The index advertises a base edition's book only under its rules version's ID; a list moved off a retired version keeps the bare one.
  const index = [{ id: 'mfm-1-7~470a-6daa-9014-12df', displayName: 'Dark Angels', detachments: [] }]
  const found = discoverySearch({ q: 'dark angels', ...namedArmyIds('dark angels', index) })
  expect(found({ ownerId: 'owner', catalogueId: '470a-6daa-9014-12df', detachmentIds: [], name: 'Tuesday list' })).toBe(true)
})
