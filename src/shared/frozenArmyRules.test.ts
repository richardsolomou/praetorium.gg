import { describe, expect, it } from 'vitest'
import { frozenArmyRulesSchema } from '../core/commands'
import { fieldedArmyVersion, frozenArmyRules, frozenDetachmentRules, frozenVersionGone } from './frozenArmyRules'

type Arguments = Parameters<typeof frozenArmyRules>
const faction = {
  id: 'mfm-1-5~cat',
  slug: 'death-guard',
  name: 'Death Guard',
  displayName: 'Death Guard',
  icon: null,
  edition: { id: 'mfm-1-5', name: 'MFM 1.5', description: 'version words', status: 'retired' },
  armyRules: [{ name: 'Nurgle’s Gift', description: 'army words' }],
  detachments: [
    {
      id: 'd1',
      slug: 'flyblown-host',
      name: 'Flyblown Host',
      points: null,
      dispositions: [],
      exclusiveWith: [],
      vsDataId: 'death-guard.flyblown-host',
    },
  ],
} as unknown as Arguments[0]
const cloud = { key: 'death-guard.flyblown-host.cloud', name: 'Cloud', cp: 1, limit: 'phase' as const }
const reroll = { key: 'gdc-reroll', name: 'Command Re-roll', cp: 1, limit: 'phase' as const }
const selected: Arguments[1] = {
  dataslate: null,
  stratagems: [cloud],
  core: [reroll],
  written: [{ key: cloud.key, type: 'Battle Tactic', description: 'card words' }],
  keywordRules: [{ name: 'Contagion', description: 'keyword words' }],
}
const frozen = frozenArmyRulesSchema.parse(frozenArmyRules(faction, selected))

it('keeps no words of any rule', () => {
  expect(JSON.stringify(frozen)).not.toMatch(/words/)
})

it('names a Stratagem by its VS Data ID only where its card was found', () => {
  expect(frozen.stratagems.map((stratagem) => stratagem.vsDataId)).toEqual([cloud.key, undefined])
})

it('reads a frozen army’s core Stratagems apart from its Detachment’s', () => {
  expect(frozenDetachmentRules(frozen).core).toEqual([reroll])
})

const EDITIONS = new Map([
  ['marine-points-1013', 'retired'],
  ['legacy-rosters', 'retired'],
  ['mfm-1-6', 'served'],
] as const)

it('leaves an army fielded on the current rules version under its version’s own ID unfrozen', () => {
  expect(fieldedArmyVersion({ catalogueId: 'mfm-1-6~1f19-6509-d906-ca10' }, 1_792_067_002_000, EDITIONS)).toEqual({ kind: 'current' })
})

it('freezes an army a plain book ID fielded before its rules version retired, on that version', () => {
  expect(fieldedArmyVersion({ catalogueId: '1f19-6509-d906-ca10' }, 1_792_067_001_999, EDITIONS)).toEqual({
    kind: 'retired',
    catalogueId: 'marine-points-1013~1f19-6509-d906-ca10',
  })
})

it('leaves an army a plain book ID fielded on the current rules version unfrozen', () => {
  expect(fieldedArmyVersion({ catalogueId: '1f19-6509-d906-ca10' }, 1_792_067_002_000, EDITIONS)).toEqual({ kind: 'current' })
})

it('freezes an army whose plain book ID only its Detachment dates to a retired rules version', () => {
  expect(
    fieldedArmyVersion({ catalogueId: '470a-6daa-9014-12df', detachmentIds: ['3caf-c168-c372-51b1'] }, 1_790_941_627_279, EDITIONS),
  ).toEqual({ kind: 'retired', catalogueId: 'legacy-rosters~470a-6daa-9014-12df' })
})

it('refuses to guess at an army on a rules version the snapshot does not know', () => {
  expect(fieldedArmyVersion({ catalogueId: 'gone~470a-6daa-9014-12df' }, 1_790_941_627_279, EDITIONS)).toEqual({ kind: 'unknown' })
})

describe("whether a frozen army's rules version is gone", () => {
  const index = (...editions: string[]) => ({ factions: editions.map((edition) => ({ id: `${edition}~cat`, edition: { id: edition } })) })
  it('is gone only once a faction index the device read holds no faction of that version', () =>
    expect([
      frozenVersionGone(true, 'mfm-1-5~cat', index('mfm-1-6')),
      frozenVersionGone(true, 'mfm-1-5~cat', index('mfm-1-5', 'mfm-1-6')),
    ]).toEqual([true, false]))
  it('proves nothing from a failed index, a live army or a plain book ID', () =>
    expect([
      frozenVersionGone(true, 'mfm-1-5~cat', undefined),
      frozenVersionGone(false, 'mfm-1-5~cat', index('mfm-1-6')),
      frozenVersionGone(true, 'cat', index('mfm-1-6')),
    ]).toEqual([false, false, false]))
})
