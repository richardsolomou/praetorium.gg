import { expect, it } from 'vitest'
import { bookOf, categories } from './catalogue.fixtures'
import type { LoadedRules } from '../shared/rules'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { combatRuleChoices } from '../core/combatRules'
import type { CombatFacts } from '../core/combatReading'
import { vsRosterData } from '../shared/vsDataLegality'

const profile = (id: string, name: string, typeName: string, values: Record<string, string>) => ({
  id,
  name,
  typeName,
  characteristics: Object.entries(values).map(([characteristic, $text]) => ({ name: characteristic, $text })),
})
const unit = (id: string, name: string, ability?: { kind: string; text: string }) => ({
  id,
  name,
  type: 'model' as const,
  profiles: [
    profile(`${id}-stats`, name, 'Unit', { T: '4', Sv: '3+', W: '2' }),
    profile(`${id}-weapon`, 'Rifle', 'Ranged Weapons', { A: '1', BS: '3+', S: '4', AP: '0', D: '1' }),
    ...(ability ? [profile(`${id}-attachment`, ability.kind, 'Abilities', { Description: ability.text })] : []),
  ],
})
const loaded = bookOf({
  selectionEntries: [
    {
      ...unit('squad', 'Squad'),
      profiles: [
        ...unit('squad', 'Squad').profiles,
        profile('squad-reroll', 'Accuracy', 'Abilities', {
          Description: 'Each time a model in this unit makes an attack, re-roll a Wound roll of 1.',
        }),
      ],
    },
    {
      ...unit('leader', 'Leader', { kind: 'Leader', text: 'This model can be attached to the following units:\n■ Squad' }),
      categoryLinks: categories('Character'),
      profiles: [
        ...unit('leader', 'Leader', { kind: 'Leader', text: 'This model can be attached to the following units:\n■ Squad' }).profiles,
        profile('leader-defence', 'Resilience', 'Abilities', {
          Description: 'Each time an attack is allocated to this model, subtract 1 from the Damage characteristic of that attack.',
        }),
      ],
    },
    unit('support', 'Support', { kind: 'Support', text: 'This model can be attached to the following units:\n■ Squad' }),
    unit('alternate', 'Alternate Leader', { kind: 'Leader', text: 'This model can be attached to the following units:\n■ Squad' }),
    unit('other', 'Other'),
  ],
})
const request = { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'squad' }], pickIndex: 0 }

it('offers legal leader and support choices without adding unrelated units', () => {
  expect(rosterCombatant(loaded, null, request)?.attachmentOptions).toEqual([
    { entryId: 'leader', catalogueId: 'cat', factionSlug: 'test-catalogue', name: 'Leader', kind: 'leader' },
    { entryId: 'alternate', catalogueId: 'cat', factionSlug: 'test-catalogue', name: 'Alternate Leader', kind: 'leader' },
    { entryId: 'support', catalogueId: 'cat', factionSlug: 'test-catalogue', name: 'Support', kind: 'support' },
  ])
})

it('offers replacements for an occupied member while keeping the other attachment slots occupied', () => {
  const result = rosterCombatant(loaded, null, {
    ...request,
    picks: [...request.picks, { entryId: 'leader', attachedTo: 0 }, { entryId: 'support', attachedTo: 0 }],
  })!
  expect(result.attachmentReplacements[1]).toEqual([
    { entryId: 'leader', catalogueId: 'cat', factionSlug: 'test-catalogue', name: 'Leader', kind: 'leader' },
    { entryId: 'alternate', catalogueId: 'cat', factionSlug: 'test-catalogue', name: 'Alternate Leader', kind: 'leader' },
  ])
})

it('offers the squad a standalone leader can join', () => {
  expect(rosterCombatant(loaded, null, { ...request, picks: [{ entryId: 'leader' }] })?.attachmentOptions).toEqual([
    { entryId: 'squad', catalogueId: 'cat', factionSlug: 'test-catalogue', name: 'Squad', kind: 'bodyguard' },
  ])
})

it('does not offer a squad to support that requires an existing leader', () => {
  const book = bookOf({
    selectionEntries: [
      unit('squad', 'Squad'),
      unit('support', 'Support', {
        kind: 'Support',
        text: 'This model can be attached to the following units (which already have a Leader):\n■ Squad',
      }),
    ],
  })
  expect(rosterCombatant(book, null, { ...request, picks: [{ entryId: 'support' }] })?.attachmentOptions).toEqual([])
})

it('does not add attacks for an unattached nearby unit', () => {
  expect(rosterCombatant(loaded, null, { ...request, picks: [...request.picks, { entryId: 'leader' }] })?.companions).toEqual([])
})

it('includes both attached members with distinct weapon identities', () => {
  const result = rosterCombatant(loaded, null, {
    ...request,
    picks: [...request.picks, { entryId: 'leader', attachedTo: 0 }, { entryId: 'support', attachedTo: 0 }],
  })!
  expect(result.companions.map((member) => [member.selected.name, member.carriers[0]!.weapons[0]!.profileIds])).toEqual([
    ['Leader', ['attached:1:leader-weapon']],
    ['Support', ['attached:2:support-weapon']],
  ])
})

it('shares squad abilities with the leader while retaining the leader’s personal protection', () => {
  const result = rosterCombatant(loaded, null, { ...request, picks: [...request.picks, { entryId: 'leader', attachedTo: 0 }] })!
  expect([result.rules.map((rule) => rule.name), result.companions[0]!.rules.map((rule) => rule.name)]).toEqual([
    ['Accuracy'],
    ['Resilience', 'Accuracy'],
  ])
})

it('keeps transferred unit abilities calculated for attached members', () => {
  const result = rosterCombatant(loaded, null, { ...request, picks: [...request.picks, { entryId: 'leader', attachedTo: 0 }] })!
  expect(
    result.companions[0]!.rules.find((rule) => rule.name === 'Accuracy') &&
      combatRuleChoices(result.companions[0]!.rules.find((rule) => rule.name === 'Accuracy')!)[0]?.effects,
  ).toEqual([{ role: 'attacker', phases: ['ranged', 'melee'], options: { woundReroll: 'ones' } }])
})

it('removes occupied leader slots while still offering support', () => {
  expect(
    rosterCombatant(loaded, null, { ...request, picks: [...request.picks, { entryId: 'leader', attachedTo: 0 }] })?.attachmentOptions,
  ).toEqual([{ entryId: 'support', catalogueId: 'cat', factionSlug: 'test-catalogue', name: 'Support', kind: 'support' }])
})

it('excludes inactive attached models and their rules', () => {
  expect(
    rosterCombatant(loaded, null, { ...request, picks: [...request.picks, { entryId: 'leader', attachedTo: 0 }], inactivePicks: [1] })
      ?.companions,
  ).toEqual([])
})

it('reports illegal attachments restored from a link', () => {
  expect(
    rosterCombatant(loaded, null, { ...request, picks: [...request.picks, { entryId: 'other', attachedTo: 0 }] })?.attachmentErrors,
  ).toEqual([{ entryId: 'other', entryName: 'Other', message: 'cannot be attached to another unit' }])
})

it('offers no unit the list already holds, even standing apart', () => {
  expect(
    rosterCombatant(loaded, null, { ...request, picks: [...request.picks, { entryId: 'leader' }] })?.attachmentOptions?.map(
      (option) => option.entryId,
    ),
  ).toEqual(['alternate', 'support'])
})

it('offers replacements for the members attached to the unit alone, never for the unit they join', () => {
  const result = rosterCombatant(loaded, null, {
    ...request,
    picks: [...request.picks, { entryId: 'leader', attachedTo: 0 }, { entryId: 'support', attachedTo: 0 }],
  })!
  expect(Object.keys(result.attachmentReplacements)).toEqual(['1', '2'])
})

// A loadout search reads no attachments, a member already attached has its own place, and a list of eight units offers
// none; a Leader alone picks its bodyguard, never once the list holds another unit.
it('offers no attachments to a loadout search, an attached member, a list of eight units, or a Leader beside another unit', () => {
  const offered = (picks: { entryId: string; attachedTo?: number }[], pickIndex = 0, attachmentChoices?: boolean) =>
    rosterCombatant(loaded, null, { ...request, picks, pickIndex }, undefined, { attachmentChoices })
  const searched = offered(request.picks, 0, false)
  expect([
    searched?.attachmentOptions,
    searched?.attachmentReplacements,
    offered([...request.picks, { entryId: 'leader', attachedTo: 0 }], 1)?.attachmentOptions,
    offered([...request.picks, ...Array.from({ length: 7 }, () => ({ entryId: 'other' }))])?.attachmentOptions,
    offered([{ entryId: 'leader' }, { entryId: 'other' }])?.attachmentOptions,
  ]).toEqual([[], {}, [], [], []])
})

it('reports an attached member that cannot be projected instead of omitting it silently', () => {
  expect(
    rosterCombatant(loaded, null, { ...request, picks: [...request.picks, { entryId: 'missing', attachedTo: 0 }] })?.attachmentErrors,
  ).toContainEqual({ entryId: 'missing', entryName: 'missing', message: 'attached unit could not be loaded', unloaded: true })
})

// A list places a pick of an entry its book holds, though not as a datasheet, as a saved pick of one a catalogue update
// turned into wargear; it has no datasheet to field.
it('reports an attached member its book holds no datasheet for as one that cannot be loaded', () => {
  const book = bookOf({ selectionEntries: [unit('squad', 'Squad'), { id: 'kit', name: 'Kit', type: 'upgrade' }] })
  expect(
    rosterCombatant(book, null, { ...request, picks: [...request.picks, { entryId: 'kit', attachedTo: 0 }] })?.attachmentErrors,
  ).toContainEqual({ entryId: 'kit', entryName: 'kit', message: 'attached unit could not be loaded', unloaded: true })
})

const characterRules = {
  factionKeys: new Map(),
  byDetachment: new Map(),
  detachmentDetails: new Map(),
  core: [{ key: 'core.epic-challenge', name: 'Epic Challenge', cp: 1, limit: 'phase' }],
  coreDetails: [],
} as Partial<LoadedRules> as LoadedRules
// A core Stratagem reads its VS Data record, as a Detachment's does; this one admits a CHARACTER unit alone.
const epicChallenge: { combat: CombatFacts } = {
  combat: { judging: { target: { allowed: [['CHARACTER']], excluded: [] } }, readings: {}, leaves: [] },
}
const withRecords = {
  ...loaded,
  vsRoster: {
    ...vsRosterData(
      { release: 'test', rulesVersion: { edition: '11th', update: 'test' }, unavailable: [], points: [], definitions: {} },
      { books: {}, detachments: {}, units: {}, enhancements: {} },
      null,
      () => undefined,
    ),
    facts: { 'ability:core.epic-challenge': epicChallenge },
  },
} as typeof loaded

it('uses the attached unit’s Character keyword for stratagem eligibility without changing model keywords', () => {
  const result = rosterCombatant(withRecords, characterRules, {
    ...request,
    picks: [...request.picks, { entryId: 'leader', attachedTo: 0 }],
  })!
  expect(result.rules.find((rule) => rule.id === 'stratagem:core.epic-challenge')?.vsDataId).toBe('core.epic-challenge')
  expect(result.selected.keywords).not.toContain('Character')
})

it('does not gain Character stratagem eligibility from an unattached model', () => {
  expect(
    rosterCombatant(withRecords, characterRules, { ...request, picks: [...request.picks, { entryId: 'leader' }] })?.rules.some(
      (rule) => rule.id === 'stratagem:core.epic-challenge',
    ),
  ).toBe(false)
})
