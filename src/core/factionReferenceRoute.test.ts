import { expect, it } from 'vitest'
import { factionReferenceHref, versionlessFactionPath } from './factionReferenceRoute'

it('gives every rules version of a faction the same version-free path', () => {
  const base = { id: 'book', displayName: 'Adeptus Custodes', isDefault: true }
  const preview = { ...base, id: 'custodes-preview~book', edition: { id: 'custodes-preview', slug: 'custodes-codex' }, isDefault: false }
  expect([
    factionReferenceHref(base, '/datasheets/allarus-custodians'),
    factionReferenceHref(preview, '/datasheets/allarus-custodians'),
  ]).toEqual(['/factions/adeptus-custodes/datasheets/allarus-custodians', '/factions/adeptus-custodes/datasheets/allarus-custodians'])
})

it.each([
  ['/factions/necrons/rules/mfm-1-6/datasheets/immortals', '/factions/necrons/datasheets/immortals'],
  ['/factions/necrons/rules/mfm-1-5/detachments/awakened-dynasty', '/factions/necrons/detachments/awakened-dynasty'],
  ['/factions/necrons/rules/not-a-version/datasheets', '/factions/necrons/datasheets'],
  ['/factions/necrons/rules/mfm-1-6/', '/factions/necrons'],
  ['/factions/necrons/rules/mfm-1-6', '/factions/necrons'],
  ['/factions/necrons/rules', '/factions/necrons'],
  ['/factions/necrons/Rules/mfm-1-6/datasheets', '/factions/necrons/datasheets'],
])('drops the rules version from %s', (from, to) => {
  expect(versionlessFactionPath(from)).toBe(to)
})
