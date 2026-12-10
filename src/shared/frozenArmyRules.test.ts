import { describe, expect, it } from 'vitest'
import type { Command } from '../core/battle'
import { builtRoster } from '../core/battle.fixtures'
import { frozenArmyRulesSchema } from '../core/commands'
import { type BattleDetachmentData, selectedBattleDetachmentData } from './battleDetachmentData'
import { fieldedArmyVersion, frozenArmyRules, frozenDetachmentRules, replacedRulesVersion } from './frozenArmyRules'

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

// The freezer reads the pool as the battle does, by the bought Detachment's VS Data record, so a borrowed Detachment
// whose cards its own book doesn't print freezes, and plays once frozen, with the limit and windows VS Data types.
it('freezes a bought borrowed Detachment’s recorded Stratagems as they played, and none of one stored but not bought', () => {
  const shroud = {
    key: 'chaos-daemons.blood-legion.shroud',
    name: 'Shroud',
    cp: 1,
    limit: 'battle' as const,
    windows: [{ phase: 'shooting' as const, turn: 'opponent-turn' as const }],
  }
  const rot = { key: 'chaos-daemons.plague-legion.rot', name: 'Rot', cp: 1, limit: 'phase' as const }
  const data: BattleDetachmentData = {
    index: { rules: new Map() },
    options: { blood: 'Blood Legion', plague: 'Plague Legion' },
    records: {
      blood: { stratagems: [shroud], written: [{ id: shroud.key, type: 'Battle Tactic', description: null }] },
      plague: { stratagems: [rot], written: [] },
    },
    live: new Map(),
    details: new Map(),
    core: [reroll],
    coreDetails: [],
    dataslate: null,
  }
  const borrowed = frozenArmyRulesSchema.parse(
    frozenArmyRules(faction, selectedBattleDetachmentData(data, ['Blood Legion'], ['plague', 'blood'])),
  )
  expect(frozenDetachmentRules(borrowed)).toMatchObject({ stratagems: [shroud], core: [reroll] })
  expect(borrowed.stratagems.find((stratagem) => stratagem.key === shroud.key)).toMatchObject({
    vsDataId: shroud.key,
    type: 'Battle Tactic',
  })
})

// A card only the VS Data releases type has no written words, but its record's ID still names its published summary.
it('freezes the VS Data ID of a recorded Stratagem no rules card writes', () => {
  const unfiled = { key: 'death-guard.flyblown-host.unfiled', name: 'Unfiled', cp: 2, limit: 'battle' as const }
  const data: BattleDetachmentData = {
    index: { rules: new Map() },
    options: { d1: 'Flyblown Host' },
    records: { d1: { stratagems: [unfiled], written: [{ id: unfiled.key, type: null, description: null }] } },
    live: new Map(),
    details: new Map(),
    core: [],
    coreDetails: [],
    dataslate: null,
  }
  const rules = frozenArmyRulesSchema.parse(frozenArmyRules(faction, selectedBattleDetachmentData(data, ['Flyblown Host'], ['d1'])))
  expect(rules.stratagems).toEqual([{ ...unfiled, type: null, core: false, vsDataId: unfiled.key }])
})

const EDITIONS = new Map([
  ['retired', 'retired'],
  ['mfm-1-6', 'served'],
] as const)

it('leaves an army fielded on the current rules version under its version’s own ID unfrozen', () => {
  expect(fieldedArmyVersion({ catalogueId: 'mfm-1-6~1f19-6509-d906-ca10', revision: 'r' }, EDITIONS)).toEqual({
    kind: 'current',
  })
})

it('freezes an army fielded on a retired rules version, on that version', () => {
  expect(fieldedArmyVersion({ catalogueId: 'retired~470a-6daa-9014-12df', revision: 'r' }, EDITIONS)).toEqual({
    kind: 'retired',
    catalogueId: 'retired~470a-6daa-9014-12df',
  })
})

it('refuses to guess at an army on a rules version the snapshot does not know', () => {
  expect(fieldedArmyVersion({ catalogueId: 'gone~470a-6daa-9014-12df', revision: 'r' }, EDITIONS)).toEqual({
    kind: 'unknown',
  })
})

describe('an army on a plain book ID, once a new base replaced the version it named', () => {
  const replaced = { edition: 'retired', until: 1_796_810_400_000, revisions: new Set(['recorded']) }
  const served = new Map([
    ['old-pin', 'retired'],
    ['new-pin', 'mfm-1-6'],
    ['dropped-pin', 'gone'],
  ])
  const plain = (revision: string) => fieldedArmyVersion({ catalogueId: '5108-f98-63c2-53cb', revision }, EDITIONS, replaced, served)

  // An old server fielding during the deploy, on a pin no server-timed army recorded before the release (only an offline one).
  it('freezes one on a pin of the replaced version on that version', () => {
    expect(plain('old-pin')).toEqual({ kind: 'retired', catalogueId: 'retired~5108-f98-63c2-53cb' })
  })

  it('freezes one on a revision no pin records that a server recorded before the release', () => {
    expect(plain('recorded')).toEqual({ kind: 'retired', catalogueId: 'retired~5108-f98-63c2-53cb' })
  })

  it('freezes one on the pin of a base the snapshot no longer holds on the replaced version, which it has read as since', () => {
    expect(plain('dropped-pin')).toEqual({ kind: 'retired', catalogueId: 'retired~5108-f98-63c2-53cb' })
  })

  // Dated by revision alone, so a device clock that reads before the release can't move it.
  it('leaves one on a pin of the new base unfrozen', () => {
    expect(plain('new-pin')).toEqual({ kind: 'current' })
  })

  it('refuses one on a revision nothing places', () => {
    expect(plain('live')).toEqual({ kind: 'unknown' })
  })
})

describe('the rules version a new base replaced', () => {
  const release = (at: number, status: 'preview' | 'released' | 'retired') => ({ at, status })
  const editions = [
    { base: true, edition: { id: 'new', status: 'released', releases: [release(50, 'preview'), release(100, 'released')] } },
    { edition: { id: 'older', status: 'retired', releases: [release(1, 'released'), release(10, 'retired')] } },
    { edition: { id: 'old', status: 'retired', releases: [release(10, 'released'), release(100, 'retired')] } },
  ]
  const army = (revision: string) => {
    const command = builtRoster('Army', ['Plague Marines']) as Extract<Command, { kind: 'attach-roster' }>
    return { ...command, roster: { ...command.roster, built: { ...command.roster.built!, revision } } }
  }
  const attached = (at: number, revision: string) => ({ at, body: JSON.stringify(army(revision)) })
  const sealed = (at: number, revision: string) => ({ at, snapshot: JSON.stringify(army(revision).roster) })

  // A base promoted from a preview replaced the version retired at its release, not at its preview.
  it('is the one retired as the base was released, served on every revision the server recorded before then', () => {
    expect(
      replacedRulesVersion(
        editions,
        [
          attached(99, 'fielded'),
          attached(100, 'new-base'),
          { at: 1, body: JSON.stringify({ kind: 'advance' }) },
          // Synced from a device whose clock was behind: its time is the device's, its revision the new base's.
          { at: 99, body: JSON.stringify({ ...army('device-clock'), $sync: { operationId: 'op', fingerprint: 'f', at: 99 } }) },
        ],
        [sealed(99, 'sealed'), sealed(100, 'sealed-late'), { at: 1, snapshot: null }],
      ),
    ).toEqual({ edition: 'old', until: 100, revisions: new Set(['fielded', 'sealed']) })
  })

  it('is none while the base has no release', () => {
    expect(
      replacedRulesVersion([{ ...editions[0]!, edition: { ...editions[0]!.edition, releases: [release(50, 'preview')] } }], [], []),
    ).toBeUndefined()
  })
})
