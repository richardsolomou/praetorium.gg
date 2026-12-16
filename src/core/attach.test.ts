import { describe, expect, it } from 'vitest'
import {
  admitsHost,
  armyIds,
  attachmentErrors,
  attachmentLimitsOf,
  attachmentOf,
  attachmentPartyOf,
  attachmentRefusals,
  attachmentRoleInArmy,
  attachmentRoles,
  beforeHostChoices,
  catalogueHostNames,
  inArmy,
  listAttachmentErrors,
  type OwnSelections,
  type UpgradeClaim,
  type VsAttachment,
  referenceAttachmentOf,
  referenceTargetsOf,
  vsDecidesHost,
} from './attach'
import { attachedUnit } from './attachedUnits'
import {
  type Association,
  buildIndex,
  type Catalogue,
  type CatalogueFile,
  type Condition,
  type ConditionGroup,
  type Constraint,
  type Modifier,
} from './catalogue'
import { textToken } from './sourceText'
import { factsKey, type TextFacts } from './textFacts'

const system: CatalogueFile = { gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: 'pts', name: 'pts' }] } }

const indexOf = (catalogue: Partial<Catalogue>) =>
  buildIndex([system, { catalogue: { id: 'cat', name: 'Test catalogue', ...catalogue } }], 'test-revision')

const ability = (name: string, text: string) => ({ id: `${name}-profile`, name, characteristics: [{ name: 'Description', $text: text }] })

describe('a character that can join a unit', () => {
  it('is a leader when the ability is titled Leader', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'overlord',
          name: 'Overlord',
          type: 'model',
          infoGroups: [
            {
              id: 'g',
              name: 'Leader',
              profiles: [ability('Leader', 'This model can be attached to the following units:\n■ IMMORTALS\n■ LYCHGUARD')],
            },
          ],
        },
      ],
    })
    expect(attachmentOf(index.definitions.get('overlord')!, index)).toEqual({ kind: 'leader', targets: ['IMMORTALS', 'LYCHGUARD'] })
  })

  it('is supporting when the ability is titled after the model', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'plasmancer',
          name: 'Plasmancer',
          type: 'model',
          profiles: [ability('Plasmancer', 'This model can be attached to the following units:\n■ IMMORTALS')],
        },
      ],
    })
    expect(attachmentOf(index.definitions.get('plasmancer')!, index)).toEqual({ kind: 'support', targets: ['IMMORTALS'] })
  })

  it('reads a single attachment target', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'ancient',
          name: 'Bladeguard Ancient',
          type: 'model',
          profiles: [ability('Support', 'This model can be attached to the following unit:\n■ BLADEGUARD VETERAN SQUAD')],
        },
      ],
    })
    expect(attachmentOf(index.definitions.get('ancient')!, index)).toEqual({
      kind: 'support',
      targets: ['BLADEGUARD VETERAN SQUAD'],
    })
  })

  it('reads a leader requirement before an inline target list', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'ancient',
          name: 'Ancient',
          type: 'model',
          profiles: [
            ability(
              'Support',
              'This SUPPORT model can be attached to the following units (which already have a Leader): Assault Intercessor Squad, Hellblaster Squad.',
            ),
          ],
        },
      ],
    })

    expect(attachmentOf(index.definitions.get('ancient')!, index)).toEqual({
      kind: 'support',
      targets: ['Assault Intercessor Squad', 'Hellblaster Squad'],
      requiresLeader: true,
    })
  })

  it('reads the comma-separated form the data also uses', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'geomancer',
          name: 'Geomancer',
          type: 'model',
          profiles: [
            ability(
              'Geomancer',
              'This model can be attached to the following units: ^^**Canoptek Macrocytes, Immortals, Necron Warriors**^^',
            ),
          ],
        },
      ],
    })
    expect(attachmentOf(index.definitions.get('geomancer')!, index)?.targets).toEqual([
      'Canoptek Macrocytes',
      'Immortals',
      'Necron Warriors',
    ])
  })

  it('stops after a target with the inverted emphasis closer', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'surgeon',
          name: 'Surgeon',
          type: 'model',
          profiles: [
            ability(
              'Leader',
              'This model can be attached to the following unit: ^^**Marines^^**\n*You can attach this model even if another Leader is attached.*',
            ),
          ],
        },
      ],
    })

    expect(attachmentOf(index.definitions.get('surgeon')!, index)).toEqual({ kind: 'leader', targets: ['Marines'] })
  })

  it('keeps attachment footnotes out of target identities', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'surgeon',
          name: 'Surgeon',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following unit: ^^**Marines†\n†An attachment exception.**^^')],
        },
      ],
    })

    expect(attachmentOf(index.definitions.get('surgeon')!, index)).toEqual({ kind: 'leader', targets: ['Marines'] })
  })

  it('reads hyphenated attachment lists', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following units:\n- Custodian Guard\n- Custodian Wardens')],
        },
      ],
    })
    expect(attachmentOf(index.definitions.get('captain')!, index)).toEqual({
      kind: 'leader',
      targets: ['Custodian Guard', 'Custodian Wardens'],
    })
  })

  it('expands inline category targets to matching units', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'inquisitor',
          name: 'Inquisitor',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following units: IMPERIUM BATTLELINE INFANTRY, EXACTION SQUAD')],
        },
        {
          id: 'guard',
          name: 'Custodian Guard',
          type: 'unit',
          categoryLinks: [
            { id: 'imperium-link', targetId: 'imperium', name: 'Imperium' },
            { id: 'battleline-link', targetId: 'battleline', name: 'Battleline' },
            { id: 'infantry-link', targetId: 'infantry', name: 'Infantry' },
          ],
        },
      ],
    })

    expect(attachmentOf(index.definitions.get('inquisitor')!, index)?.targets).toEqual([
      'IMPERIUM BATTLELINE INFANTRY',
      'Custodian Guard',
      'EXACTION SQUAD',
    ])
  })

  const inquisitorAndScions = () =>
    indexOf({
      sharedSelectionEntries: [
        {
          id: 'inquisitor',
          name: 'Inquisitor',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following units: IMPERIUM BATTLELINE INFANTRY')],
        },
        { id: 'scions', name: 'Tempestus Scions', type: 'unit' },
      ],
    })

  it('joins a unit that holds the named keywords in this list', () => {
    expect(
      attachmentErrors(
        [{ entryId: 'inquisitor', attachedTo: 1 }, { entryId: 'scions' }],
        inquisitorAndScions(),
        [],
        [[], ['Faction: Imperium', 'Battleline', 'Infantry']],
      ),
    ).toEqual([])
  })

  it('refuses a unit missing one of the named keywords in this list', () => {
    expect(
      attachmentErrors(
        [{ entryId: 'inquisitor', attachedTo: 1 }, { entryId: 'scions' }],
        inquisitorAndScions(),
        [],
        [[], ['Imperium', 'Infantry']],
      ),
    ).toEqual([{ entryId: 'inquisitor', entryName: 'Inquisitor', message: 'cannot be attached to Tempestus Scions' }])
  })

  it('reads an ability the entry links to rather than holds', () => {
    const index = indexOf({
      sharedInfoGroups: [
        {
          id: 'shared-leader',
          name: 'Leader',
          profiles: [ability('Leader', 'This model can be attached to the following units:\n■ IMMORTALS')],
        },
      ],
      sharedSelectionEntries: [{ id: 'lord', name: 'Lord', type: 'model', infoLinks: [{ id: 'l', targetId: 'shared-leader' }] }],
    })
    expect(attachmentOf(index.definitions.get('lord')!, index)?.targets).toEqual(['IMMORTALS'])
  })

  it('includes units that explicitly substitute for a named attachment target', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'captain',
          name: 'Captain in Terminator Armour',
          type: 'model',
          infoGroups: [
            {
              id: 'leader-group',
              name: 'Leader',
              profiles: [ability('Leader', 'This model can be attached to the following units:\n■ TERMINATOR SQUAD')],
            },
          ],
        },
        {
          id: 'deathwing',
          name: 'Deathwing Terminator Squad',
          type: 'unit',
          profiles: [
            ability(
              'Attached Unit',
              'If a Character unit from your army with the Leader ability can be attached to a Terminator Squad, it can be attached to this unit instead.',
            ),
          ],
        },
      ],
    })

    expect(attachmentOf(index.definitions.get('captain')!, index)?.targets).toEqual(['TERMINATOR SQUAD', 'Deathwing Terminator Squad'])
  })

  const murdermindIndex = () =>
    indexOf({
      sharedSelectionEntries: [
        {
          id: 'chronomancer',
          name: 'Chronomancer',
          type: 'model',
          profiles: [ability('Support', 'This model can be attached to the following units:\n■ IMMORTALS')],
          selectionEntries: [{ id: 'murdermind', name: 'Murdermind', type: 'upgrade' }],
          associations: [
            {
              name: 'Supporting',
              childId: 'unit',
              action: 'group',
              conditionGroups: [
                {
                  type: 'or',
                  conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'self', childId: 'immortals' }],
                  conditionGroups: [
                    {
                      type: 'and',
                      conditions: [
                        {
                          type: 'atLeast',
                          value: 1,
                          field: 'selections',
                          scope: 'self',
                          childId: 'murdermind',
                          includeChildSelections: true,
                          queryFromSelf: true,
                        },
                      ],
                      conditionGroups: [
                        {
                          type: 'or',
                          conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'self', childId: 'heavy-destroyers' }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        { id: 'immortals', name: 'Immortals', type: 'unit' },
        { id: 'heavy-destroyers', name: 'Lokhust Heavy Destroyers', type: 'unit' },
      ],
      entryLinks: [
        { id: 'immortals-link', name: 'Immortals', type: 'selectionEntry', targetId: 'immortals' },
        { id: 'heavy-link', name: 'Lokhust Heavy Destroyers', type: 'selectionEntry', targetId: 'heavy-destroyers' },
      ],
    })

  it('adds targets unlocked by a selected enhancement', () => {
    const index = murdermindIndex()
    const chronomancer = index.definitions.get('chronomancer')!

    expect(attachmentOf(chronomancer, index, { id: 'chronomancer' })?.targets).toEqual(['IMMORTALS'])
    expect(attachmentOf(chronomancer, index, { id: 'chronomancer', selections: [{ id: 'murdermind' }] })?.targets).toEqual([
      'IMMORTALS',
      'Lokhust Heavy Destroyers',
    ])
  })

  it("keeps a host its own selection unlocks where VS Data's record says nothing of that selection", () => {
    const index = {
      ...murdermindIndex(),
      attachments: { chronomancer: { kind: 'support' as const, targets: ['Immortals'], named: ['Immortals'] } },
      attachmentHosts: ['Immortals', 'Lokhust Heavy Destroyers'],
    }
    const chronomancer = index.definitions.get('chronomancer')!

    expect(attachmentOf(chronomancer, index, { id: 'chronomancer', selections: [{ id: 'murdermind' }] })?.targets).toContain(
      'Lokhust Heavy Destroyers',
    )
  })

  it('shows a datasheet page its ability text rather than wider association targets', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'chronomancer',
          name: 'Chronomancer',
          type: 'model',
          profiles: [ability('Support', 'This model can be attached to the following units:\n■ IMMORTALS')],
          associations: [
            {
              name: 'Supporting',
              childId: 'unit',
              action: 'group',
              conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'self', childId: 'heavy-destroyers' }],
            },
          ],
        },
        { id: 'heavy-destroyers', name: 'Lokhust Heavy Destroyers', type: 'unit' },
      ],
      entryLinks: [{ id: 'heavy-link', name: 'Lokhust Heavy Destroyers', type: 'selectionEntry', targetId: 'heavy-destroyers' }],
    })

    expect(referenceAttachmentOf(index.definitions.get('chronomancer')!, index)?.targets).toEqual(['IMMORTALS'])
  })

  it("shows only VS Data's hosts on a datasheet page whose associations name one it has no unit for", () => {
    const index = {
      ...indexOf({
        sharedSelectionEntries: [
          {
            id: 'agent',
            name: 'Martial Agent',
            type: 'model',
            associations: [
              {
                name: 'Leading',
                childId: 'unit',
                action: 'group',
                conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'self', childId: 'tacticals' }],
              },
            ],
          },
          { id: 'tacticals', name: 'Tactical Squad', type: 'unit' },
        ],
        entryLinks: [{ id: 'tactical-link', name: 'Tactical Squad', type: 'selectionEntry', targetId: 'tacticals' }],
      }),
      attachments: { agent: { kind: 'leader' as const, targets: ['Crusaders'], named: ['Crusaders'] } },
    }

    expect(referenceAttachmentOf(index.definitions.get('agent')!, index)?.targets).toEqual(['Crusaders'])
  })

  it('leaves a host ruled out of a datasheet off its page, however the catalogue spells it', () => {
    const index = {
      ...indexOf({
        sharedSelectionEntries: [
          {
            id: 'champion',
            name: 'Exalted Champion',
            type: 'model',
            profiles: [ability('Leader', 'This model can be attached to the following units:\n■ CHOSEN\n■ RAIDERS')],
          },
          { id: 'chosen', name: 'Chosen', type: 'unit' },
          { id: 'raider', name: 'Raider', type: 'unit' },
        ],
        entryLinks: [
          { id: 'chosen-link', name: 'Chosen', type: 'selectionEntry', targetId: 'chosen' },
          { id: 'raider-link', name: 'Raider', type: 'selectionEntry', targetId: 'raider' },
        ],
      }),
      attachments: {
        champion: { kind: 'leader' as const, targets: ['Chosen'], named: ['Chosen'], catalogueHosts: true as const, refused: ['Raider'] },
      },
    }

    expect(referenceAttachmentOf(index.definitions.get('champion')!, index)?.targets).toEqual(['Chosen'])
  })

  it('names each host on a datasheet page as its datasheet is named', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'lieutenant',
          name: 'Lieutenant',
          type: 'model',
          profiles: [ability('Support', 'This model can be attached to the following unit:\n■ CRUSADER SQUAD')],
        },
        { id: 'crusaders', name: 'Crusader Squad', type: 'unit' },
      ],
      entryLinks: [{ id: 'crusader-link', name: 'Crusader Squad', type: 'selectionEntry', targetId: 'crusaders' }],
    })

    expect(referenceAttachmentOf(index.definitions.get('lieutenant')!, index)?.targets).toEqual(['Crusader Squad'])
  })

  it('reads a keyword host on a datasheet page as units of that keyword', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'inquisitor',
          name: 'Inquisitor',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following unit:\n■ BATTLELINE IMPERIUM INFANTRY')],
        },
      ],
    })

    expect(referenceAttachmentOf(index.definitions.get('inquisitor')!, index)?.targets).toEqual(['BATTLELINE IMPERIUM INFANTRY units'])
  })

  it('lists on a datasheet page every datasheet a host names the start of', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'leader',
          name: 'Acolyte Iconward',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following unit:\n■ ACOLYTE HYBRIDS')],
        },
        { id: 'pistols', name: 'Acolyte Hybrids with Autopistols', type: 'unit' },
        { id: 'flamers', name: 'Acolyte Hybrids with Hand Flamers', type: 'unit' },
      ],
      entryLinks: [
        { id: 'pistols-link', name: 'Acolyte Hybrids with Autopistols', type: 'selectionEntry', targetId: 'pistols' },
        { id: 'flamers-link', name: 'Acolyte Hybrids with Hand Flamers', type: 'selectionEntry', targetId: 'flamers' },
      ],
    })

    expect(referenceAttachmentOf(index.definitions.get('leader')!, index)?.targets).toEqual([
      'Acolyte Hybrids with Autopistols',
      'Acolyte Hybrids with Hand Flamers',
    ])
  })

  it('offers a unit association only datasheets that are units', () => {
    const index = indexOf({
      categoryEntries: [{ id: 'tacticus', name: 'Tacticus' }],
      sharedSelectionEntries: [
        {
          id: 'champion',
          name: 'Champion of the Chapter',
          type: 'model',
          associations: [
            {
              name: 'Leading',
              childId: 'unit',
              action: 'group',
              conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'self', childId: 'tacticus' }],
            },
          ],
        },
        {
          id: 'captain',
          name: 'Captain',
          type: 'model',
          categoryLinks: [{ id: 'captain-tacticus', name: 'Tacticus', targetId: 'tacticus' }],
        },
        {
          id: 'intercessors',
          name: 'Intercessor Squad',
          type: 'unit',
          categoryLinks: [{ id: 'intercessor-tacticus', name: 'Tacticus', targetId: 'tacticus' }],
        },
      ],
      entryLinks: [
        { id: 'captain-link', name: 'Captain', type: 'selectionEntry', targetId: 'captain' },
        { id: 'intercessors-link', name: 'Intercessor Squad', type: 'selectionEntry', targetId: 'intercessors' },
      ],
    })

    expect(attachmentOf(index.definitions.get('champion')!, index, { id: 'champion' })?.targets).toEqual(['Intercessor Squad'])
  })

  it("reads a candidate unit's keywords from its models too", () => {
    const index = indexOf({
      categoryEntries: [
        { id: 'tacticus', name: 'Tacticus' },
        { id: 'character', name: 'Character' },
      ],
      sharedSelectionEntries: [
        {
          id: 'champion',
          name: 'Champion of the Chapter',
          type: 'model',
          associations: [
            {
              name: 'Leading',
              childId: 'unit',
              action: 'group',
              conditionGroups: [
                {
                  type: 'and',
                  conditions: [
                    { type: 'instanceOf', value: 1, field: 'selections', scope: 'self', childId: 'tacticus' },
                    { type: 'notInstanceOf', value: 1, field: 'selections', scope: 'self', childId: 'character' },
                  ],
                },
              ],
            },
          ],
        },
        {
          id: 'grimaldus',
          name: 'Chaplain Grimaldus',
          type: 'unit',
          categoryLinks: [{ id: 'grimaldus-tacticus', name: 'Tacticus', targetId: 'tacticus' }],
          selectionEntries: [
            {
              id: 'grimaldus-model',
              name: 'Chaplain Grimaldus',
              type: 'model',
              categoryLinks: [{ id: 'grimaldus-character', name: 'Character', targetId: 'character' }],
            },
          ],
        },
        {
          id: 'intercessors',
          name: 'Intercessor Squad',
          type: 'unit',
          categoryLinks: [{ id: 'intercessor-tacticus', name: 'Tacticus', targetId: 'tacticus' }],
          selectionEntries: [{ id: 'intercessor', name: 'Intercessor', type: 'model' }],
        },
      ],
      entryLinks: [
        { id: 'grimaldus-link', name: 'Chaplain Grimaldus', type: 'selectionEntry', targetId: 'grimaldus' },
        { id: 'intercessors-link', name: 'Intercessor Squad', type: 'selectionEntry', targetId: 'intercessors' },
      ],
    })

    expect(attachmentOf(index.definitions.get('champion')!, index, { id: 'champion' })?.targets).toEqual(['Intercessor Squad'])
  })

  describe('through an association that counts the keywords a unit holds', () => {
    const keywords = ['vanguard', 'veteran', 'elite']
    const units = [
      { id: 'levy', name: 'Levy', holding: [] },
      { id: 'vanguard-squad', name: 'Vanguard Squad', holding: ['vanguard'] },
      { id: 'veteran-vanguard', name: 'Veteran Vanguard', holding: ['vanguard', 'veteran'] },
      { id: 'elite-vanguard', name: 'Elite Veteran Vanguard', holding: keywords },
    ]
    const hostsOf = (association: Partial<Association>) => {
      const index = indexOf({
        categoryEntries: keywords.map((id) => ({ id, name: id })),
        sharedSelectionEntries: [
          {
            id: 'warden',
            name: 'Warden',
            type: 'model',
            associations: [{ name: 'Leading', childId: 'unit', action: 'group', ...association }],
          },
          ...units.map(({ id, name, holding }) => ({
            id,
            name,
            type: 'unit' as const,
            categoryLinks: holding.map((keyword) => ({ id: `${id}-${keyword}`, name: keyword, targetId: keyword })),
          })),
        ],
        entryLinks: units.map(({ id, name }) => ({ id: `${id}-link`, name, type: 'selectionEntry', targetId: id })),
      })
      return attachmentOf(index.definitions.get('warden')!, index, { id: 'warden' })?.targets ?? []
    }
    const held = keywords.map((childId) => ({ type: 'instanceOf' as const, value: 1, field: 'selections', scope: 'self', childId }))

    it.each<[string, ConditionGroup, string[]]>([
      ['exactly two, between a minimum and a maximum', { type: 'count', min: 2, max: 2, conditions: held }, ['Veteran Vanguard']],
      ['at least two, with no maximum', { type: 'count', min: 2, conditions: held }, ['Veteran Vanguard', 'Elite Veteran Vanguard']],
      ['at most one, with no minimum', { type: 'count', max: 1, conditions: held }, ['Levy', 'Vanguard Squad']],
      ['at least two, by value', { type: 'atLeast', value: 2, conditions: held }, ['Veteran Vanguard', 'Elite Veteran Vanguard']],
      ['at most one, by value', { type: 'atMost', value: 1, conditions: held }, ['Levy', 'Vanguard Squad']],
      ['exactly two, by value', { type: 'equalTo', value: 2, conditions: held }, ['Veteran Vanguard']],
      [
        'at least one, with no value',
        { type: 'atLeast', conditions: held },
        ['Vanguard Squad', 'Veteran Vanguard', 'Elite Veteran Vanguard'],
      ],
      ['none, at most with no value', { type: 'atMost', conditions: held }, ['Levy']],
      [
        'every nested group, in a group of groups alone',
        { type: 'and', conditionGroups: [{ type: 'or', conditions: held }] },
        ['Vanguard Squad', 'Veteran Vanguard', 'Elite Veteran Vanguard'],
      ],
      ['nothing, in a group that asks nothing', { type: 'and' }, []],
      ['nothing, in a group of a type it does not know', { type: 'unknown', conditions: held } as unknown as ConditionGroup, []],
    ])('takes the units holding %s', (_, group, hosts) => {
      expect(hostsOf({ conditionGroups: [group] })).toEqual(hosts)
    })

    it('takes no unit when the association asks nothing', () => {
      expect(hostsOf({})).toEqual([])
    })
  })

  describe('through an association named after its own ability', () => {
    const indexWithJoin = (min: number) =>
      indexOf({
        categoryEntries: [{ id: 'command-squad-category', name: 'Command Squad' }],
        sharedSelectionEntries: [
          {
            id: 'ogryn-bodyguard',
            name: 'Ogryn Bodyguard',
            type: 'model',
            associations: [
              {
                name: 'Loyal Protector',
                childId: 'unit',
                action: 'group',
                min,
                conditionGroups: [
                  {
                    type: 'or',
                    conditions: [{ type: 'instanceOf', value: 1, field: 'selections', scope: 'self', childId: 'command-squad-category' }],
                  },
                ],
              },
            ],
          },
          {
            id: 'cadian-command-squad',
            name: 'Cadian Command Squad',
            type: 'unit',
            categoryLinks: [{ id: 'command-link', name: 'Command Squad', targetId: 'command-squad-category' }],
          },
        ],
        entryLinks: [{ id: 'command-squad-link', name: 'Cadian Command Squad', type: 'selectionEntry', targetId: 'cadian-command-squad' }],
      })

    it('supports the matching units when the join is required', () => {
      const index = indexWithJoin(1)

      expect(attachmentOf(index.definitions.get('ogryn-bodyguard')!, index, { id: 'ogryn-bodyguard' })).toEqual({
        kind: 'support',
        targets: ['Cadian Command Squad'],
      })
    })

    it('stays unattachable when the join is optional', () => {
      const index = indexWithJoin(0)

      expect(attachmentOf(index.definitions.get('ogryn-bodyguard')!, index, { id: 'ogryn-bodyguard' })).toBeNull()
    })
  })

  it('does not broaden substitutions limited to a named kind of character', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'model',
          infoGroups: [
            {
              id: 'leader-group',
              name: 'Leader',
              profiles: [ability('Leader', 'This model can be attached to the following units:\n■ TACTICAL SQUAD')],
            },
          ],
        },
        {
          id: 'death-company',
          name: 'Death Company Marines',
          type: 'unit',
          profiles: [
            ability(
              'Attached Unit',
              'If a Chaplain model from your army with the Leader ability can be attached to a Tactical Squad, it can be attached to this unit instead.',
            ),
          ],
        },
      ],
    })

    expect(attachmentOf(index.definitions.get('captain')!, index)?.targets).toEqual(['TACTICAL SQUAD'])
  })

  it('is nothing at all for a character whose ability says no such thing', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'trazyn',
          name: 'Trazyn',
          type: 'model',
          profiles: [ability('Trazyn', 'Once per battle, this model may do something else entirely.')],
        },
      ],
    })
    expect(attachmentOf(index.definitions.get('trazyn')!, index)).toBeNull()
  })

  it('is nothing when the claim is made but no unit is named', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        { id: 'vague', name: 'Vague', type: 'model', profiles: [ability('Vague', 'This model can be attached to the following units:')] },
      ],
    })
    expect(attachmentOf(index.definitions.get('vague')!, index)).toBeNull()
  })
})

describe('attachment legality', () => {
  it('requires a valid attached leader even when support precedes it', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following units: SQUAD')],
        },
        {
          id: 'ancient',
          name: 'Ancient',
          type: 'model',
          profiles: [ability('Support', 'This model can be attached to the following units (which already have a Leader): SQUAD')],
        },
        { id: 'squad', name: 'SQUAD', type: 'unit' },
        { id: 'tank', name: 'Tank', type: 'unit' },
      ],
    })
    const support = { entryId: 'ancient', attachedTo: 3 }
    const host = { entryId: 'squad' }

    expect(attachmentErrors([support, { entryId: 'captain', attachedTo: 3 }, { entryId: 'tank' }, host], index)).toEqual([])
    expect(attachmentErrors([support, { entryId: 'captain' }, { entryId: 'tank' }, host], index)[0]?.message).toBe(
      'cannot support SQUAD without an attached Leader',
    )
    expect(attachmentErrors([support, { entryId: 'captain', attachedTo: 2 }, { entryId: 'tank' }, host], index)[0]?.message).toBe(
      'cannot support SQUAD without an attached Leader',
    )
  })

  it('rejects an incompatible host', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'leader',
          name: 'Leader',
          type: 'model',
          infoGroups: [
            { id: 'g', name: 'Leader', profiles: [ability('Leader', 'This model can be attached to the following units:\n■ SQUAD')] },
          ],
        },
        { id: 'tank', name: 'Tank', type: 'unit' },
      ],
    })
    expect(attachmentErrors([{ entryId: 'leader', attachedTo: 1 }, { entryId: 'tank' }], index)[0]?.message).toBe(
      'cannot be attached to Tank',
    )
  })

  it('says why a character the data never fields alone is illegal on its own', () => {
    // A Judiciar has no Leader ability of its own; the catalogue writes "must be
    // attached" as a minimum on `associations`, and says in the constraint which
    // units will take it.
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'judiciar',
          name: 'Judiciar',
          type: 'model',
          constraints: [
            {
              id: 'joined',
              type: 'min',
              value: 1,
              field: 'associations',
              scope: 'self',
              message: '{this} must be attached to a Bodyguard unit.',
            },
          ],
          infoGroups: [
            { id: 'g', name: 'Leader', profiles: [ability('Leader', 'This model can be attached to the following units:\n■ SQUAD')] },
          ],
        },
        { id: 'squad', name: 'SQUAD', type: 'unit' },
      ],
    })
    expect({
      alone: attachmentErrors([{ entryId: 'judiciar' }, { entryId: 'squad' }], index),
      joined: attachmentErrors([{ entryId: 'judiciar', attachedTo: 1 }, { entryId: 'squad' }], index),
    }).toEqual({
      alone: [{ entryId: 'judiciar', entryName: 'Judiciar', message: 'must be attached to a Bodyguard unit' }],
      joined: [],
    })
  })

  describe('a character the data never fields alone, by its constraint', () => {
    const aloneErrors = (constraint: Partial<Constraint>) => {
      const index = indexOf({
        sharedSelectionEntries: [
          {
            id: 'judiciar',
            name: 'Judiciar',
            type: 'model',
            constraints: [{ id: 'joined', type: 'min', value: 1, field: 'associations', scope: 'self', ...constraint }],
            profiles: [ability('Leader', 'This model can be attached to the following units:\n■ SQUAD')],
          },
          { id: 'squad', name: 'SQUAD', type: 'unit' },
        ],
      })
      return attachmentErrors([{ entryId: 'judiciar' }, { entryId: 'squad' }], index).map((error) => error.message)
    }

    it.each<[string, Partial<Constraint>, string]>([
      ['a plain sentence when the constraint gives none', {}, 'must be attached to another unit'],
      ['its own name wherever the message names it', { message: 'Each {this} must lead a unit.' }, 'Each Judiciar must lead a unit'],
      [
        'only the final full stop',
        { message: '{this} must be attached. A lone {this} is illegal.' },
        'must be attached. A lone Judiciar is illegal',
      ],
      ['every space after a leading name', { message: '{this}  must be attached.' }, 'must be attached'],
    ])('says %s', (_, constraint, said) => {
      expect(aloneErrors(constraint)).toEqual([said])
    })

    it('stands alone where the constraint is no minimum of one on associations', () => {
      expect({
        zero: aloneErrors({ value: 0 }),
        selections: aloneErrors({ field: 'selections', message: '{this} must take one model.' }),
      }).toEqual({ zero: [], selections: [] })
    })
  })

  describe('a Support unit on its own', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following units: SQUAD')],
        },
        {
          id: 'ancient',
          name: 'Ancient',
          type: 'model',
          profiles: [ability('Support', 'This model can be attached to the following units: SQUAD')],
        },
        { id: 'squad', name: 'SQUAD', type: 'unit' },
      ],
    })

    it('is illegal, because every Support unit joins a Bodyguard unit', () => {
      expect(attachmentErrors([{ entryId: 'ancient' }, { entryId: 'squad' }], index)).toEqual([
        { entryId: 'ancient', entryName: 'Ancient', message: 'must be attached to a Bodyguard unit' },
      ])
    })

    it('is legal once attached', () => {
      expect(attachmentErrors([{ entryId: 'ancient', attachedTo: 1 }, { entryId: 'squad' }], index)).toEqual([])
    })

    it('differs from a Leader, which may stand alone', () => {
      expect(attachmentErrors([{ entryId: 'captain' }, { entryId: 'squad' }], index)).toEqual([])
    })
  })

  it('accepts a named host', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'leader',
          name: 'Leader',
          type: 'model',
          infoGroups: [
            { id: 'g', name: 'Leader', profiles: [ability('Leader', 'This model can be attached to the following units:\n■ SQUAD')] },
          ],
        },
        { id: 'squad', name: 'SQUAD', type: 'unit' },
      ],
    })
    expect(attachmentErrors([{ entryId: 'leader', attachedTo: 1 }, { entryId: 'squad' }], index)).toEqual([])
  })

  it('allows the number of leaders declared by the bodyguard', () => {
    const leader = (id: string, name: string) => ({
      id,
      name,
      type: 'model' as const,
      profiles: [ability('Leader', 'This model can be attached to the following unit: CADIAN SHOCK TROOPS')],
    })
    const index = indexOf({
      entryLinks: [{ id: 'shock-troops-link', name: 'Cadian Shock Troops', type: 'selectionEntry', targetId: 'shock-troops' }],
      sharedSelectionEntries: [
        leader('ursula-creed', 'Ursula Creed'),
        {
          ...leader('command-squad', 'Cadian Command Squad'),
          categoryLinks: [{ id: 'command-squad-link', targetId: 'command-squad-category', name: 'Command Squad' }],
        },
        leader('castellan', 'Cadian Castellan'),
        {
          id: 'shock-troops',
          name: 'Cadian Shock Troops',
          type: 'unit',
          constraints: [
            {
              id: 'leader-limit',
              childName: 'Leader',
              field: 'associations',
              scope: 'self',
              type: 'max',
              value: 2,
            },
            {
              id: 'command-squad-limit',
              childId: 'command-squad-category',
              childName: 'Command Squad',
              field: 'associations',
              scope: 'self',
              type: 'max',
              value: 1,
            },
          ],
        },
      ],
    })
    const twoLeaders = [
      { entryId: 'ursula-creed', attachedTo: 2 },
      { entryId: 'command-squad', attachedTo: 2 },
      { entryId: 'shock-troops-link' },
    ]

    expect(attachmentLimitsOf(index.definitions.get('shock-troops-link')!, index).leader).toBe(2)
    expect(attachmentErrors(twoLeaders, index)).toEqual([])
    expect(attachmentErrors([...twoLeaders, { entryId: 'castellan', attachedTo: 2 }], index)[0]?.message).toBe(
      'cannot lead Cadian Shock Troops, which already has 2 Leaders',
    )
    expect(
      attachmentErrors(
        [{ entryId: 'command-squad', attachedTo: 2 }, { entryId: 'command-squad', attachedTo: 2 }, { entryId: 'shock-troops-link' }],
        index,
      )[0]?.message,
    ).toBe('cannot be attached to Cadian Shock Troops, which already has 1 Command Squad')
  })

  it("reads a bodyguard's limits from its own association constraints alone", () => {
    const self = (id: string, childName: string, value: number, type: 'max' | 'min' = 'max') => ({
      id,
      childName,
      field: 'associations',
      scope: 'self',
      type,
      value,
    })
    const attached = (childId: string) => ({ childId, field: 'associations', scope: 'self', type: 'atLeast' as const, value: 1 })
    const models = (value: number, scope = 'self', childId = 'model') => ({
      childId,
      field: 'selections',
      scope,
      type: 'greaterThan' as const,
      value,
    })
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'boyz',
          name: 'Boyz',
          type: 'unit',
          constraints: [
            self('leaders', 'Leader', 2),
            self('leader', 'Leader', 1),
            self('support', 'Support', 1),
            self('warbosses', 'Warboss', 1),
            self('fewest', 'Leader', 0, 'min'),
            { ...self('roster', 'Leader', 0), field: 'selections' },
            { ...self('parent', 'Leader', 0), scope: 'parent' },
          ],
          modifiers: [
            { field: 'leader', type: 'increment', value: 1, conditions: [models(9)] },
            { field: 'leader', type: 'increment', value: 3, conditions: [models(4, 'parent')] },
            { field: 'leader', type: 'increment', value: 3, conditions: [models(4, 'self', 'unit')] },
            { field: 'leader', type: 'increment', value: 3, conditions: [models(4), models(5)] },
            {
              field: 'leader',
              type: 'increment',
              value: 3,
              conditions: [models(4)],
              conditionGroups: [{ type: 'and', conditions: [models(5)] }],
            },
            { field: 'support', type: 'set', value: 2, conditions: [attached('painboy-category')] },
            { field: 'support', type: 'decrement', value: 1, conditions: [attached('runtherd-category')] },
          ],
        },
      ],
    })
    expect(attachmentLimitsOf(index.definitions.get('boyz')!, index)).toEqual({
      leader: 1,
      support: 1,
      categories: { 'name:warboss': { name: 'Warboss', maximum: 1 } },
      raises: [{ kind: 'support', maximum: 2, when: ['id:painboy-category'] }],
      growths: [{ kind: 'leader', models: 10, more: 1 }],
    })
  })

  it('reads the Support limit apart from the Leader one, and raises or grows a limit only by a number', () => {
    const models = { childId: 'model', field: 'selections', scope: 'self', type: 'atLeast' as const, value: 10 }
    const attached = { childId: 'painboy-category', field: 'associations', scope: 'self', type: 'atLeast' as const, value: 1 }
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'boyz',
          name: 'Boyz',
          type: 'unit',
          constraints: [{ id: 'support', childName: 'Support', field: 'associations', scope: 'self', type: 'max', value: 2 }],
          modifiers: [
            { field: 'support', type: 'set', value: 3, conditions: [models] },
            { field: 'support', type: 'set', value: '3', conditions: [attached] },
            { field: 'support', type: 'increment', value: '1', conditions: [models] },
          ],
        },
      ],
    })
    expect(attachmentLimitsOf(index.definitions.get('boyz')!, index)).toEqual({ leader: 1, support: 2, categories: {} })
  })

  it('refuses every attachment of a datasheet whose catalogue allows it none', () => {
    const leader = (id: string, name: string, constraints: { type: 'max'; field: string; scope: string; value: number }[]) => ({
      id,
      name,
      type: 'model' as const,
      constraints: constraints.map((constraint, at) => ({ id: `${id}-${at}`, ...constraint })),
      profiles: [ability('Leader', 'This model can be attached to the following units: SQUAD')],
    })
    const index = indexOf({
      sharedSelectionEntries: [
        leader('bound', 'Bound Champion', [
          { type: 'max', field: 'associations', scope: 'self', value: 0 },
          { type: 'max', field: 'associations', scope: 'self', value: 1 },
        ]),
        leader('captain', 'Captain', [
          { type: 'max', field: 'associations', scope: 'self', value: 1 },
          { type: 'max', field: 'selections', scope: 'roster', value: 0 },
        ]),
        { id: 'squad', name: 'SQUAD', type: 'unit' },
      ],
    })
    expect(
      attachmentErrors(
        [{ entryId: 'bound', attachedTo: 2 }, { entryId: 'captain', attachedTo: 3 }, { entryId: 'squad' }, { entryId: 'squad' }],
        index,
      ),
    ).toEqual([{ entryId: 'bound', entryName: 'Bound Champion', message: 'allows no attachments' }])
  })

  it('refuses a unit attached to itself or to a unit the list does not hold', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following units: SQUAD')],
        },
      ],
    })
    // A unit no catalogue datasheet stands for is named by its entry where the list gives no name.
    expect(
      attachmentErrors(
        [
          { entryId: 'vs:ghost', attachedTo: 0 },
          { entryId: 'captain', attachedTo: 5 },
        ],
        index,
      ),
    ).toEqual([
      { entryId: 'vs:ghost', entryName: 'vs:ghost', message: 'cannot be attached to itself' },
      { entryId: 'captain', entryName: 'Captain', message: 'names a missing attachment target' },
    ])
  })

  it('swaps the role only for a rename that waits on whether the army holds one unit', () => {
    const rename = (value: string, conditions: Condition[], more: Partial<Modifier> = {}) => ({
      field: 'name',
      type: 'set' as const,
      value,
      conditions,
      ...more,
    })
    const army = (childId: string, more: Partial<Condition> = {}): Condition => ({
      childId,
      field: 'selections',
      scope: 'force',
      type: 'atLeast',
      value: 1,
      ...more,
    })
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'cato',
          name: 'Cato Sicarius',
          type: 'model',
          profiles: [
            {
              ...ability('Support', 'This model can be attached to the following units: VICTRIX HONOUR GUARD'),
              // Each rename but the last waits on something else, on a unit no army here holds.
              modifiers: [
                rename('Leader', [army('other', { scope: 'roster' })]),
                rename('Leader', [army('other', { field: 'forces' })]),
                rename('Leader', [army('other', { value: 2 })]),
                rename('Leader', [army('other', { type: 'lessThan', value: 2 })]),
                rename('Leader', [army('other', { type: 'atMost' })]),
                rename('Leader', [army('other'), army('calgar')]),
                rename('Leader', [army('other')], { conditionGroups: [{ type: 'and', conditions: [army('calgar')] }] }),
                rename('Leader', [army('other')], { field: 'description' }),
                rename('Leader', [army('other')], { type: 'append' }),
                rename('Bodyguard', [army('other')]),
                rename('Leader', [army('calgar')]),
              ],
            },
          ],
        },
      ],
    })
    const attachment = attachmentOf(index.definitions.get('cato')!, index)
    expect([inArmy(attachment, new Set(['calgar']))?.kind, inArmy(attachment, new Set())?.kind]).toEqual(['leader', 'support'])
  })

  it('tells a unit that must be attached from a link the list refuses', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following units: SQUAD')],
        },
        {
          id: 'ancient',
          name: 'Ancient',
          type: 'model',
          profiles: [ability('Support', 'This model can be attached to the following units: SQUAD')],
        },
      ],
    })
    // A grouped import drops only the links the list refuses, not a unit left on its own.
    expect(
      listAttachmentErrors([{ entryId: 'ancient' }, { entryId: 'captain', attachedTo: 0 }], index).map(({ position, kind }) => ({
        position,
        kind,
      })),
    ).toEqual([
      { position: 0, kind: 'unattached' },
      { position: 1, kind: 'link' },
    ])
  })

  describe('a character whose role depends on the army', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'cato',
          name: 'Cato Sicarius',
          type: 'model',
          profiles: [
            {
              ...ability('Support', 'This model can be attached to the following units: VICTRIX HONOUR GUARD'),
              modifiers: [
                {
                  field: 'name',
                  type: 'set',
                  value: 'Leader',
                  conditions: [{ childId: 'calgar-keyword', field: 'selections', scope: 'force', type: 'lessThan', value: 1 }],
                },
              ],
            },
          ],
        },
        {
          id: 'konorius',
          name: 'Kaius Konorius',
          type: 'model',
          profiles: [ability('Support', 'This model can be attached to the following units: VICTRIX HONOUR GUARD')],
        },
        { id: 'calgar', name: 'Marneus Calgar', type: 'model', categoryLinks: [{ id: 'calgar-link', targetId: 'calgar-keyword' }] },
        { id: 'victrix', name: 'VICTRIX HONOUR GUARD', type: 'unit' },
      ],
    })
    const together = [{ entryId: 'cato', attachedTo: 2 }, { entryId: 'konorius', attachedTo: 2 }, { entryId: 'victrix' }]

    it('leads beside a support unit when the army has no Marneus Calgar', () => {
      expect(attachmentErrors(together, index)).toEqual([])
    })

    it('supports once the army includes Marneus Calgar', () => {
      expect(attachmentErrors([...together, { entryId: 'calgar' }], index).map((error) => error.message)).toEqual([
        'cannot support VICTRIX HONOUR GUARD, which is already supported by Cato Sicarius',
      ])
    })

    it('takes every role some army gives it, and in a host the one its army gives it', () => {
      const victrix = { name: 'VICTRIX HONOUR GUARD' }
      const recorded = {
        ...index,
        attachments: { 'vs:aspirant': { kind: 'leader' as const, targets: ['Victrix Honour Guard'], named: [] } },
      }
      const role = (...entryIds: string[]) => attachmentRoleInArmy('cato', index, undefined, armyIds(entryIds, index), victrix)
      expect([
        attachmentRoles(attachmentOf(index.definitions.get('cato')!, index)!),
        attachmentRoles(attachmentOf(index.definitions.get('konorius')!, index)!),
        role('cato'),
        role('cato', 'calgar'),
        attachmentRoleInArmy('victrix', index, undefined, new Set(), victrix),
        attachmentRoleInArmy('vs:aspirant', recorded, undefined, new Set(), victrix),
      ]).toEqual([['support', 'leader'], ['support'], 'leader', 'support', null, 'leader'])
    })
  })

  describe('a unit that takes a second leader at full strength', () => {
    const shaper = (id: string) => ({
      id,
      name: id,
      type: 'model' as const,
      profiles: [ability('Leader', 'This model can be attached to the following units: KROOT CARNIVORES')],
    })
    const index = indexOf({
      sharedSelectionEntries: [
        shaper('war-shaper'),
        shaper('flesh-shaper'),
        {
          id: 'carnivores',
          name: 'KROOT CARNIVORES',
          type: 'unit',
          constraints: [{ id: 'leader-limit', childName: 'Leader', field: 'associations', scope: 'self', type: 'max', value: 1 }],
          modifiers: [
            {
              field: 'leader-limit',
              type: 'increment',
              value: 1,
              conditions: [{ childId: 'model', field: 'selections', scope: 'self', type: 'atLeast', value: 20 }],
            },
          ],
          selectionEntries: [{ id: 'carnivore', name: 'Carnivore', type: 'model' }],
        },
      ],
    })
    const twoShapers = [{ entryId: 'war-shaper', attachedTo: 2 }, { entryId: 'flesh-shaper', attachedTo: 2 }, { entryId: 'carnivores' }]
    const fielding = (count: number) => [undefined, undefined, { id: 'carnivores', selections: [{ id: 'carnivore', count }] }]

    it('takes two leaders at twenty models', () => {
      expect(attachmentErrors(twoShapers, index, fielding(20))).toEqual([])
    })

    it('takes one leader below twenty models', () => {
      expect(attachmentErrors(twoShapers, index, fielding(10)).map((error) => error.message)).toEqual([
        'cannot lead KROOT CARNIVORES, which is already led by war-shaper',
      ])
    })
  })

  describe('a unit whose second leader takes a pair or alternatives', () => {
    const leader = (id: string) => ({
      id,
      name: id,
      type: 'model' as const,
      profiles: [ability('Leader', 'This model can be attached to the following units: GUARDIAN DEFENDERS')],
    })
    const attached = (childId: string) => ({ childId, field: 'associations', scope: 'self', type: 'atLeast' as const, value: 1 })
    const index = indexOf({
      sharedSelectionEntries: [
        leader('visarch'),
        leader('yvraine'),
        leader('farseer'),
        leader('autarch'),
        {
          id: 'conclave',
          name: 'conclave',
          type: 'model' as const,
          profiles: [ability('Support', 'This unit can be attached to the following units: GUARDIAN DEFENDERS')],
        },
        {
          id: 'guardians',
          name: 'GUARDIAN DEFENDERS',
          type: 'unit',
          constraints: [{ id: 'leader-limit', childName: 'Leader', field: 'associations', scope: 'self', type: 'max', value: 1 }],
          modifiers: [
            {
              field: 'leader-limit',
              type: 'increment',
              value: 1,
              conditionGroups: [
                {
                  type: 'or',
                  conditions: [attached('conclave')],
                  conditionGroups: [{ type: 'and', conditions: [attached('visarch'), attached('yvraine')] }],
                },
              ],
            },
          ],
        },
      ],
    })
    const messages = (first: string, second: string) =>
      attachmentErrors([{ entryId: first, attachedTo: 2 }, { entryId: second, attachedTo: 2 }, { entryId: 'guardians' }], index).map(
        (error) => error.message,
      )

    it('takes both of a pair', () => {
      expect(messages('visarch', 'yvraine')).toEqual([])
    })

    it('takes a second leader beside the alternative listed after both leaders, as the official app lists support last', () => {
      const units = [
        { entryId: 'farseer', attachedTo: 3 },
        { entryId: 'autarch', attachedTo: 3 },
        { entryId: 'conclave', attachedTo: 3 },
        { entryId: 'guardians' },
      ]
      expect(attachmentErrors(units, index)).toEqual([])
    })

    it('refuses half a pair beside another leader', () => {
      expect(messages('visarch', 'farseer')).toEqual(['cannot lead GUARDIAN DEFENDERS, which is already led by visarch'])
    })
  })

  describe('a leader that joins a unit already led', () => {
    const leader = (id: string, name: string, categoryLinks?: { id: string; targetId: string; name: string }[]) => ({
      id,
      name,
      type: 'model' as const,
      ...(categoryLinks ? { categoryLinks } : {}),
      profiles: [ability('Leader', 'This model can be attached to the following units: POXWALKERS, PLAGUE MARINES')],
    })
    const raisedBy = (childId: string) => ({
      id: 'poxwalkers',
      name: 'POXWALKERS',
      type: 'unit' as const,
      constraints: [{ id: 'leader-limit', childName: 'Leader', field: 'associations', scope: 'self', type: 'max' as const, value: 1 }],
      modifiers: [
        {
          field: 'leader-limit',
          type: 'set' as const,
          value: 2,
          conditions: [{ childId, field: 'associations', scope: 'self', type: 'atLeast' as const, value: 1 }],
        },
      ],
    })
    const index = indexOf({
      sharedSelectionEntries: [
        leader('typhus', 'Typhus'),
        leader('blightbringer', 'Noxious Blightbringer', [
          { id: 'blightbringer-category-link', targetId: 'blightbringer-category', name: 'Noxious Blightbringer' },
        ]),
        leader('plaguecaster', 'Malignant Plaguecaster'),
        raisedBy('blightbringer'),
        { ...raisedBy('blightbringer-category'), id: 'plague-marines', name: 'PLAGUE MARINES' },
      ],
    })
    const messages = (units: { entryId: string; attachedTo?: number }[]) =>
      attachmentErrors(units, index).map((error) => `${error.entryName}: ${error.message}`)

    it('takes a second leader beside it', () => {
      expect(
        messages([{ entryId: 'typhus', attachedTo: 2 }, { entryId: 'blightbringer', attachedTo: 2 }, { entryId: 'poxwalkers' }]),
      ).toEqual([])
    })

    it('takes a second leader before it', () => {
      expect(
        messages([{ entryId: 'blightbringer', attachedTo: 2 }, { entryId: 'typhus', attachedTo: 2 }, { entryId: 'poxwalkers' }]),
      ).toEqual([])
    })

    it('is named by its keyword too', () => {
      const units = [{ entryId: 'typhus', attachedTo: 2 }, { entryId: 'blightbringer', attachedTo: 2 }, { entryId: 'plague-marines' }]
      expect(attachmentErrors(units, index)).toEqual([])
    })

    it('leaves two other leaders refused', () => {
      expect(
        messages([{ entryId: 'typhus', attachedTo: 2 }, { entryId: 'plaguecaster', attachedTo: 2 }, { entryId: 'poxwalkers' }]),
      ).toEqual(['Malignant Plaguecaster: cannot lead POXWALKERS, which is already led by Typhus'])
    })

    it('cannot join beside another of itself', () => {
      expect(
        messages([{ entryId: 'blightbringer', attachedTo: 2 }, { entryId: 'blightbringer', attachedTo: 2 }, { entryId: 'poxwalkers' }]),
      ).toEqual(['Noxious Blightbringer: cannot lead POXWALKERS, which is already led by Noxious Blightbringer'])
    })

    it('makes room for only one more', () => {
      expect(
        messages([
          { entryId: 'typhus', attachedTo: 3 },
          { entryId: 'blightbringer', attachedTo: 3 },
          { entryId: 'plaguecaster', attachedTo: 3 },
          { entryId: 'poxwalkers' },
        ]),
      ).toEqual(['Malignant Plaguecaster: cannot lead POXWALKERS, which already has 2 Leaders'])
    })
  })

  it('allows one leader and one support, then refuses another of either kind', () => {
    const leader = (id: string, name: string) => ({
      id,
      name,
      type: 'model' as const,
      infoGroups: [
        {
          id: `${id}-g`,
          name: 'Leader',
          profiles: [ability('Leader', 'This model can be attached to the following units:\n■ SQUAD')],
        },
      ],
    })
    const index = indexOf({
      sharedSelectionEntries: [
        leader('overlord', 'Overlord'),
        leader('lord', 'Lord'),
        {
          id: 'ancient',
          name: 'Ancient',
          type: 'model',
          infoGroups: [
            {
              id: 'ancient-g',
              name: 'Ancient',
              profiles: [ability('Ancient', 'This model can be attached to the following units:\n■ SQUAD')],
            },
          ],
        },
        {
          id: 'apothecary',
          name: 'Apothecary',
          type: 'model',
          infoGroups: [
            {
              id: 'apothecary-g',
              name: 'Apothecary',
              profiles: [ability('Apothecary', 'This model can be attached to the following units:\n■ SQUAD')],
            },
          ],
        },
        { id: 'squad', name: 'SQUAD', type: 'unit' },
      ],
    })

    const one = [
      { entryId: 'overlord', attachedTo: 4 },
      { entryId: 'ancient', attachedTo: 4 },
      { entryId: 'lord' },
      { entryId: 'apothecary', attachedTo: 5 },
      { entryId: 'squad' },
      { entryId: 'squad' },
    ]
    expect(attachmentErrors(one, index)).toEqual([])

    const twoOfEach = [
      { entryId: 'overlord', attachedTo: 4 },
      { entryId: 'ancient', attachedTo: 4 },
      { entryId: 'lord', attachedTo: 4 },
      { entryId: 'apothecary', attachedTo: 4 },
      { entryId: 'squad' },
    ]
    expect(attachmentErrors(twoOfEach, index).map((error) => `${error.entryName}: ${error.message}`)).toEqual([
      'Lord: cannot lead SQUAD, which is already led by Overlord',
      'Apothecary: cannot support SQUAD, which is already supported by Ancient',
    ])
  })
})

describe('the unit an attachment makes', () => {
  // A Leader and a supporting character on one bodyguard unit: all three are one
  // unit, so each of them counts the other two.
  const attached = [{}, { attachedTo: 0 }, { attachedTo: 0 }]

  it('counts the host and everything else joined to it', () => {
    expect(attachedUnit(attached, 1)).toEqual([0, 2])
    expect(attachedUnit(attached, 2)).toEqual([0, 1])
  })

  it('counts everything joined to a host, from the host', () => {
    expect(attachedUnit(attached, 0)).toEqual([1, 2])
  })

  it('leaves a unit standing on its own alone', () => {
    expect(attachedUnit([{}, { attachedTo: 0 }, {}], 2)).toEqual([])
  })

  // A Loyal Protector joins a Command Squad, which can then lead its bodyguard unit.
  const protected_ = [{}, { attachedTo: 0 }, { attachedTo: 1 }]

  it('counts a character joined to an attached character with the whole unit', () => {
    expect(attachedUnit(protected_, 2)).toEqual([0, 1])
  })

  it('counts a character joined to an attached character from the bodyguard', () => {
    expect(attachedUnit(protected_, 0)).toEqual([1, 2])
  })
})

describe('a datasheet VS Data records the hosts of', () => {
  const lord = ability('Leader', 'This model can be attached to the following units:\n■ CHOSEN\n■ CULTIST MOB')
  const index = {
    ...indexOf({
      sharedSelectionEntries: [
        { id: 'lord', name: 'Chaos Lord', type: 'model', infoGroups: [{ id: 'g', name: 'Leader', profiles: [lord] }] },
        { id: 'chosen', name: 'Chosen', type: 'unit' },
        { id: 'cultists', name: 'Cultist Mob', type: 'unit' },
        { id: 'terminators', name: 'Chaos Terminator Squad', type: 'unit' },
      ],
    }),
    attachments: {
      lord: {
        kind: 'leader' as const,
        targets: ['Chaos Terminator Squad'],
        conditional: [
          { kind: 'leader' as const, targets: ['Chosen'], excludes: ['pactbound'] },
          { kind: 'leader' as const, targets: ['Chosen'], requires: [['pactbound']], shared: 'KHORNE' },
        ],
        named: ['Chaos Terminator Squad', 'Chosen'],
      },
    },
  }
  const leading = (host: string) => [{ entryId: 'lord', attachedTo: 1 }, { entryId: host }]
  const messages = (host: string, keywords: (string[] | undefined)[] = [], detachments: string[] = []) =>
    attachmentErrors(leading(host), index, [], keywords, detachments).map((error) => error.message)

  it('joins a host VS Data adds', () => {
    expect(messages('terminators')).toEqual([])
  })

  it('refuses a host only the catalogue names', () => {
    expect(messages('cultists')).toEqual(['cannot be attached to Cultist Mob'])
  })

  it('joins a host outside the Detachment that limits it', () => {
    expect(messages('chosen', [[], []])).toEqual([])
  })

  it('refuses a host in the Detachment without the keyword both must hold', () => {
    expect(messages('chosen', [['Khorne'], ['Nurgle']], ['pactbound'])).toEqual(['cannot be attached to Chosen'])
  })

  it('joins a host in the Detachment that holds the keyword it holds', () => {
    expect(messages('chosen', [['Khorne'], ['Khorne']], ['pactbound'])).toEqual([])
  })

  it('does not refuse a host for keywords no one knows', () => {
    expect(messages('chosen', [], ['pactbound'])).toEqual([])
  })

  it('refuses a host in the Detachment that holds the keyword it does not', () => {
    expect(messages('chosen', [['Nurgle'], ['Khorne']], ['pactbound'])).toEqual(['cannot be attached to Chosen'])
  })

  it('shows every host some army lets it join', () => {
    expect(referenceAttachmentOf(index.definitions.get('lord')!, index)?.targets).toEqual(['Chaos Terminator Squad', 'Chosen'])
  })
})

describe('a Leader whose own wargear VS Data says changes its hosts', () => {
  // As the Champion of Titan: Strike Squads without Terminator Armour, Paladin Squads with it.
  const index = {
    ...indexOf({
      sharedSelectionEntries: [
        {
          id: 'champion',
          name: 'Champion of Titan',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following unit:\n■ STRIKE SQUAD')],
        },
        { id: 'strike', name: 'Strike Squad', type: 'unit' },
        { id: 'paladins', name: 'Paladin Squad', type: 'unit' },
        { id: 'armour', name: 'Terminator Armour', type: 'upgrade' },
      ],
    }),
    attachments: {
      champion: {
        targets: [],
        conditional: [
          { kind: 'leader' as const, targets: ['Strike Squad'], withoutWargear: ['Terminator Armour'] },
          { kind: 'leader' as const, targets: ['Paladin Squad'], wargear: ['Terminator Armour'] },
        ],
        named: ['Strike Squad', 'Paladin Squad'],
      },
    },
  }
  const armoured = { id: 'champion', selections: [{ id: 'armour' }] }
  const bare = { id: 'champion' }
  const messages = (host: string, champion?: NonNullable<Parameters<typeof attachmentErrors>[2]>[number]) =>
    attachmentErrors([{ entryId: 'champion', attachedTo: 1 }, { entryId: host }], index, [champion, undefined]).map(
      (error) => error.message,
    )

  it('joins a host its wargear gives only while it carries that wargear', () => {
    expect([messages('paladins', bare), messages('paladins', armoured)]).toEqual([['cannot be attached to Paladin Squad'], []])
  })

  it('no longer joins a host its wargear takes away', () => {
    expect([messages('strike', bare), messages('strike', armoured)]).toEqual([[], ['cannot be attached to Strike Squad']])
  })

  it("reads a VS pick's own carried wargear", () => {
    const carrying = (names: string[]) => ({ models: () => 1, carries: () => names })
    expect([messages('paladins', carrying(['Terminator Armour'])), messages('strike', carrying(['Terminator Armour']))]).toEqual([
      [],
      ['cannot be attached to Strike Squad'],
    ])
  })

  it('does not refuse a host for wargear no one knows', () => {
    expect(inArmy(attachmentOf(index.definitions.get('champion')!, index), new Set())?.targets).toEqual(['Strike Squad', 'Paladin Squad'])
  })
})

it('admits a host whose condition the army or the unit meets through any one of its alternatives, and only then', () => {
  const attachment = {
    kind: 'leader' as const,
    targets: [],
    conditional: [
      { kind: 'leader' as const, targets: ['Chosen'], requires: [['raiders', 'zealots']] },
      { kind: 'leader' as const, targets: ['Termagants'], bearerKeywords: ['INFANTRY', 'MOUNTED'] },
      { kind: 'leader' as const, targets: ['Paladin Squad'], wargear: ['Terminator Armour', 'Cataphractii Armour'] },
    ],
  }
  expect([
    inArmy(attachment, new Set(['zealots']), ['Infantry'], ['Terminator Armour']).targets,
    inArmy(attachment, new Set(['warband']), ['Monster'], ['Power Armour']).targets,
  ]).toEqual([['Chosen', 'Termagants', 'Paladin Squad'], []])
})

describe('an attachment settled in its army', () => {
  const cultists = { kind: 'support' as const, targets: ['Cultist Mob'] }

  it('keeps its own role where it names hosts or keywords of its own, whatever role the conditions that hold give', () => {
    expect([
      inArmy({ kind: 'leader' as const, targets: ['Chosen'], conditional: [cultists] }, new Set()),
      inArmy({ kind: 'leader' as const, targets: [], keywords: ['BATTLELINE'], conditional: [cultists] }, new Set()),
    ]).toEqual([
      { kind: 'leader', targets: ['Chosen'] },
      { kind: 'leader', targets: [], keywords: ['BATTLELINE'] },
    ])
  })

  it("keeps its own role where it names no hosts and a condition of that role holds, taking only that condition's hosts", () => {
    const chosen = { kind: 'leader' as const, targets: ['Chosen'] }
    expect(inArmy({ kind: 'leader' as const, targets: [], conditional: [cultists, chosen] }, new Set())).toEqual({
      kind: 'leader',
      targets: ['Chosen'],
    })
  })

  it('admits hosts by keywords, or beside a keyword both units share, only through the conditions that name them', () => {
    const attachment = {
      kind: 'leader' as const,
      targets: ['Chosen'],
      conditional: [
        { kind: 'leader' as const, keywords: ['INFANTRY'], excludedKeywords: ['VEHICLE'] },
        { kind: 'leader' as const, targets: ['Legionaries'], keywords: ['CULTISTS'], shared: 'KHORNE' },
      ],
    }
    expect(inArmy(attachment, new Set())).toEqual({
      kind: 'leader',
      targets: ['Chosen'],
      holding: [{ keywords: ['INFANTRY'], excluded: ['VEHICLE'] }],
      sharing: [{ keyword: 'KHORNE', targets: ['Legionaries'], keywords: ['CULTISTS'] }],
    })
  })

  it('admits, before a host is fielded, the keywords a shared condition names though it names no hosts', () => {
    const settled = inArmy(
      {
        kind: 'leader' as const,
        targets: ['Chosen'],
        conditional: [
          { kind: 'leader' as const, keywords: ['CULTISTS'], shared: 'KHORNE' },
          { kind: 'leader' as const, targets: ['Legionaries'], shared: 'SLAANESH' },
        ],
      },
      new Set(),
    )
    expect([settled, beforeHostChoices(settled)]).toEqual([
      {
        kind: 'leader',
        targets: ['Chosen'],
        sharing: [
          { keyword: 'KHORNE', targets: [], keywords: ['CULTISTS'] },
          { keyword: 'SLAANESH', targets: ['Legionaries'] },
        ],
      },
      { kind: 'leader', targets: ['Chosen', 'Legionaries'], holding: [{ keywords: ['CULTISTS'] }] },
    ])
  })

  it('admits, before its army is known, a host holding every keyword a condition names and none it excludes', () => {
    const conditional = [{ kind: 'leader' as const, keywords: ['IMPERIUM', 'INFANTRY'], excludedKeywords: ['VEHICLE'] }]
    const inquisitor = { kind: 'leader' as const, targets: [], conditional }
    expect([
      admitsHost(inquisitor, 'Cadian Shock Troops', ['Faction: Imperium', 'Infantry']),
      admitsHost(inquisitor, 'Sentinels', ['Imperium', 'Infantry', 'Vehicle']),
      admitsHost(inquisitor, 'Boyz', ['Infantry']),
    ]).toEqual([true, false, false])
  })
})

describe('the hosts a VS Data rule a unit holds adds, with no catalogue association to give them', () => {
  // Each bearer's VS Data attachment record names its role and hosts, as v0.18.29's do: the Warboss leads Boyz, the
  // Technomancer supports Necron Warriors and the Lokhust Lord leads Lokhust Destroyers. No catalogue association gives the
  // hosts an Enhancement adds, as once the catalogue is gone.
  const index = {
    ...indexOf({
      sharedSelectionEntries: [
        { id: 'warboss', name: 'Warboss', type: 'model' },
        { id: 'det-warboss', name: 'Kult Warboss', type: 'model' },
        { id: 'technomancer', name: 'Technomancer', type: 'model' },
        { id: 'lokhust-lord', name: 'Lokhust Lord', type: 'model' },
        { id: 'boyz', name: 'Boyz', type: 'unit' },
        { id: 'gitz', name: 'Flash Gitz', type: 'unit' },
        { id: 'warriors', name: 'Necron Warriors', type: 'unit' },
        { id: 'destroyers', name: 'Lokhust Destroyers', type: 'unit' },
        { id: 'overlord', name: 'Overlord', type: 'model' },
        { id: 'servitors', name: 'Servitors', type: 'unit' },
        { id: 'plasmancer', name: 'Plasmancer', type: 'model' },
        // A Support unit that joins only a unit with a Leader, by its catalogue text, as VS Data names no such need.
        {
          id: 'warden',
          name: 'Royal Warden',
          type: 'model',
          profiles: [
            ability('Royal Warden', 'This model can be attached to the following units (which already have a Leader):\n■ NECRON WARRIORS'),
          ],
        },
      ],
    }),
    attachments: {
      warboss: { kind: 'leader' as const, targets: ['Boyz'], named: ['Boyz'] },
      overlord: { kind: 'leader' as const, targets: ['Necron Warriors'], named: ['Necron Warriors'] },
      // A unit that joins Necron Warriors as part of them, outside the Leader and Support places.
      servitors: { targets: [], named: [], joins: [{ targets: ['Necron Warriors'] }] },
      technomancer: { kind: 'support' as const, targets: ['Necron Warriors'], named: ['Necron Warriors'] },
      // A unit with hosts only under conditions: it supports Lokhust Destroyers beside an Overlord, else leads Necron Warriors.
      plasmancer: {
        targets: [],
        conditional: [
          { kind: 'support' as const, targets: ['Lokhust Destroyers'], requires: [['overlord']] },
          { kind: 'leader' as const, targets: ['Necron Warriors'], excludes: ['overlord'] },
        ],
        named: ['Lokhust Destroyers', 'Necron Warriors'],
      },
      'lokhust-lord': { kind: 'leader' as const, targets: ['Lokhust Destroyers'], named: ['Lokhust Destroyers'] },
      // A Warboss that leads Boyz anywhere and Flash Gitz only in one Detachment, to which an Enhancement adds Flash Gitz too.
      'det-warboss': {
        kind: 'leader' as const,
        targets: ['Boyz'],
        conditional: [{ kind: 'leader' as const, targets: ['Flash Gitz'], requires: [['kult']] }],
        named: ['Boyz', 'Flash Gitz'],
      },
    },
    attachmentHosts: ['Boyz', 'Flash Gitz', 'Necron Warriors', 'Lokhust Destroyers'],
  }
  const holding = (claims: readonly UpgradeClaim[]) => ({ models: () => 1, claims: () => claims })
  const errors = (units: Parameters<typeof attachmentErrors>[0], held: Parameters<typeof attachmentErrors>[2]) =>
    attachmentErrors(units, index, held).map((error) => error.message)

  it("leads the units a held Enhancement's rule adds, beside those its record gives (Kaptin's Hat)", () => {
    const hat = holding([{ claim: { names: ['Flash Gitz'] }, enhancement: true }])
    expect([
      errors([{ entryId: 'warboss', attachedTo: 1 }, { entryId: 'gitz' }], [hat]),
      errors([{ entryId: 'warboss', attachedTo: 1 }, { entryId: 'boyz' }], [hat]),
      errors([{ entryId: 'warboss', attachedTo: 1 }, { entryId: 'gitz' }], [holding([])]),
    ]).toEqual([[], [], ['cannot be attached to Flash Gitz']])
  })

  it("adds no host for a held rule that isn't the unit's selected Enhancement's", () => {
    // A unit ability adding hosts its attachment record allows only in some armies leaves them to that record.
    const unitRule = holding([{ claim: { names: ['Flash Gitz'] } }])
    expect(errors([{ entryId: 'warboss', attachedTo: 1 }, { entryId: 'gitz' }], [unitRule])).toEqual(['cannot be attached to Flash Gitz'])
  })

  it("keeps the condition on a host the bearer's record names only in some armies, though its Enhancement adds it", () => {
    const hat = holding([{ claim: { names: ['Flash Gitz'] }, enhancement: true }])
    expect(errors([{ entryId: 'det-warboss', attachedTo: 1 }, { entryId: 'gitz' }], [hat])).toEqual(['cannot be attached to Flash Gitz'])
  })

  it("keeps that condition though a replacing rule clears the bearer's hosts first", () => {
    // A replacing rule (Boyz only) sets aside the record's conditional Flash Gitz; the Enhancement's Flash Gitz is still
    // checked against the record's own conditions, so it can't make them a host outside the Detachment.
    const replacedWithHat = holding([
      { claim: { names: ['Boyz'], replaces: true } },
      { claim: { names: ['Flash Gitz'] }, enhancement: true },
    ])
    expect([
      errors([{ entryId: 'det-warboss', attachedTo: 1 }, { entryId: 'gitz' }], [replacedWithHat]),
      errors([{ entryId: 'det-warboss', attachedTo: 1 }, { entryId: 'boyz' }], [replacedWithHat]),
    ]).toEqual([['cannot be attached to Flash Gitz'], []])
  })

  it('joins the units a held rule names in the role it names, beside their Leader (Murdermind)', () => {
    // The Lokhust Lord's record makes it a Leader; a rule naming its role lets it support Necron Warriors, as Murdermind's
    // `supports` does, so it takes their Support place beside the Overlord leading them, and is refused as their Support.
    const mind = holding([{ kind: 'support', claim: { names: ['Necron Warriors'], kind: 'support' } }])
    const beside = (entryId: string) => [{ entryId: 'warriors' }, { entryId, attachedTo: 0 }, { entryId: 'lokhust-lord', attachedTo: 0 }]
    expect([
      errors(beside('overlord'), [undefined, undefined, mind]),
      errors(beside('technomancer'), [undefined, undefined, mind]),
      errors([{ entryId: 'warriors' }, { entryId: 'lokhust-lord', attachedTo: 0 }], [undefined, holding([])]),
    ]).toEqual([
      [],
      ['cannot support Necron Warriors, which is already supported by Technomancer'],
      ['cannot be attached to Necron Warriors'],
    ])
  })

  it('counts a Support unit holding a rule that makes it Leader of the unit as the Leader another Support unit needs', () => {
    const leading = holding([{ kind: 'leader', claim: { names: ['Necron Warriors'], kind: 'leader' } }])
    const units = [{ entryId: 'warriors' }, { entryId: 'technomancer', attachedTo: 0 }, { entryId: 'warden', attachedTo: 0 }]
    expect([errors(units, [undefined, leading]), errors(units, [undefined, holding([])])[0]]).toEqual([
      [],
      'cannot support Necron Warriors without an attached Leader',
    ])
  })

  it('keeps the role a conditional unit takes in its army, though a held rule names other hosts in its default role', () => {
    // The Plasmancer's first condition makes it Support by default; a held `supports` rule for Boyz must not stop it
    // leading Necron Warriors in an army without an Overlord, as its record lets it.
    const held = holding([{ kind: 'support', claim: { names: ['Boyz'], kind: 'support' } }])
    expect([
      errors([{ entryId: 'warriors' }, { entryId: 'plasmancer', attachedTo: 0 }], [undefined, held]),
      errors([{ entryId: 'boyz' }, { entryId: 'plasmancer', attachedTo: 0 }], [undefined, held]),
    ]).toEqual([[], []])
  })

  it('keeps the one-Leader limit for a joining unit holding a rule that makes it Leader of the unit', () => {
    const leading = holding([{ kind: 'leader', claim: { names: ['Necron Warriors'], kind: 'leader' } }])
    expect([
      errors(
        [{ entryId: 'warriors' }, { entryId: 'overlord', attachedTo: 0 }, { entryId: 'servitors', attachedTo: 0 }],
        [undefined, undefined, leading],
      ),
      errors([{ entryId: 'warriors' }, { entryId: 'servitors', attachedTo: 0 }], [undefined, leading]),
      errors(
        [{ entryId: 'warriors' }, { entryId: 'overlord', attachedTo: 0 }, { entryId: 'servitors', attachedTo: 0 }],
        [undefined, undefined, holding([])],
      ),
    ]).toEqual([['cannot lead Necron Warriors, which is already led by Overlord'], [], []])
  })

  it('gives a unit with no attachment of its own the role of the first held rule naming one, else the Leader role', () => {
    const gitz = index.definitions.get('gitz')!
    const named = holding([
      { claim: { names: ['Boyz'] }, enhancement: true },
      { kind: 'support', claim: { names: ['Necron Warriors'], kind: 'support' } },
    ])
    expect([
      attachmentOf(gitz, index, named),
      attachmentOf(gitz, index, holding([{ claim: { names: ['Boyz'] }, enhancement: true }])),
    ]).toEqual([
      { kind: 'support', targets: ['Boyz'], roles: [{ kind: 'support', targets: ['Necron Warriors'] }] },
      { kind: 'leader', targets: ['Boyz'] },
    ])
  })
})

describe('a datasheet VS Data gives a role only in some armies', () => {
  const index = {
    ...indexOf({
      sharedSelectionEntries: [
        { id: 'cato', name: 'Cato Sicarius', type: 'model' },
        { id: 'calgar', name: 'Marneus Calgar', type: 'model' },
        { id: 'victrix', name: 'Victrix Honour Guard', type: 'unit' },
        {
          id: 'lieutenant',
          name: 'Lieutenant',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following units: VICTRIX HONOUR GUARD')],
        },
      ],
    }),
    attachments: {
      cato: {
        targets: [],
        conditional: [
          { kind: 'support' as const, targets: ['Victrix Honour Guard'], requires: [['calgar']] },
          { kind: 'leader' as const, targets: ['Victrix Honour Guard'], excludes: ['calgar'] },
        ],
        named: ['Victrix Honour Guard'],
      },
    },
  }
  const beside = [{ entryId: 'cato', attachedTo: 1 }, { entryId: 'victrix' }, { entryId: 'lieutenant', attachedTo: 1 }]

  it('supports beside the unit its support waits on', () => {
    expect(attachmentErrors([...beside, { entryId: 'calgar' }], index)).toEqual([])
  })

  it('leads without it', () => {
    expect(attachmentErrors(beside, index).map((error) => error.message)).toEqual([
      'cannot lead Victrix Honour Guard, which is already led by Cato Sicarius',
    ])
  })
})

it("takes VS Data's role over the catalogue's", () => {
  const index = {
    ...indexOf({
      sharedSelectionEntries: [
        {
          id: 'priest',
          name: 'Sanguinary Priest',
          type: 'model',
          profiles: [ability('Support', 'This model can be attached to the following unit:\n■ ASSAULT SQUAD')],
        },
      ],
    }),
    attachments: { priest: { kind: 'leader' as const, targets: ['Assault Squad'], named: ['Assault Squad'] } },
  }
  expect(attachmentOf(index.definitions.get('priest')!, index)?.kind).toBe('leader')
})

describe('a joiner VS Data has a record for', () => {
  const captainWith = (record: VsAttachment) => {
    const index = {
      ...indexOf({
        sharedSelectionEntries: [
          {
            id: 'captain',
            name: 'Captain',
            type: 'model',
            profiles: [ability('Leader', 'This model can be attached to the following units:\n■ TACTICAL SQUAD\n■ ASSAULT SQUAD')],
          },
        ],
      }),
      attachments: { captain: record },
      attachmentHosts: ['Intercessor Squad', 'Assault Squad'],
    }
    return attachmentOf(index.definitions.get('captain')!, index)
  }
  const captain = (vsData: Partial<VsAttachment>) =>
    captainWith({ kind: 'leader' as const, targets: ['Intercessor Squad'], named: ['Intercessor Squad'], ...vsData })?.targets

  it('takes only the hosts VS Data names, not one it defines without naming nor one it has no unit for, as a Tactical Squad', () => {
    expect(captain({})).toEqual(['Intercessor Squad'])
  })

  it("keeps the catalogue's reading of only the hosts the record keeps for it", () => {
    expect(captain({ catalogueHosts: ['Assault Squad'] })).toEqual(['ASSAULT SQUAD', 'Intercessor Squad'])
  })

  it("keeps the catalogue's hosts for a joiner whose VS Data hosts are not settled", () => {
    expect(captain({ catalogueHosts: true })).toEqual(['TACTICAL SQUAD', 'ASSAULT SQUAD', 'Intercessor Squad'])
  })

  it('leaves VS Data to decide a host its unsettled record names only in some armies', () => {
    const someArmies = [{ kind: 'leader' as const, targets: ['Tactical Squad'], requires: [['crusade']] }]
    expect(captain({ catalogueHosts: true, targets: [], named: ['Tactical Squad'], conditional: someArmies })).toEqual(['ASSAULT SQUAD'])
  })

  it("keeps the catalogue's reading for a joiner whose record names no hosts of its own", () => {
    expect(captainWith({ targets: [], named: [] })).toEqual({ kind: 'leader', targets: ['TACTICAL SQUAD', 'ASSAULT SQUAD'] })
  })

  it("joins as part of its hosts where the record says so, beside only the catalogue's hosts it keeps, under its exclusivity", () => {
    const joins = [{ anyHost: true as const, exclusive: ['SCOUTS'] }, { keywords: ['INFANTRY'] }]
    const hostUnits = { 'assault squad': ['marines.assault'] }
    expect([
      captainWith({ targets: [], named: [], joins }),
      captainWith({ targets: [], named: [], joins, catalogueHosts: ['Assault Squad'], hostUnits }),
    ]).toEqual([
      { kind: 'support', targets: [], joins },
      { kind: 'support', targets: [], joins: [...joins, { targets: ['ASSAULT SQUAD'], exclusive: ['SCOUTS'] }], hostUnits },
    ])
  })
})

describe('whether VS Data decides a host', () => {
  const index = {
    ...indexOf({ sharedSelectionEntries: [{ id: 'captain', name: 'Captain', type: 'model' }] }),
    attachments: { captain: { kind: 'leader' as const, targets: ['Intercessor Squad'], named: ['Intercessor Squad'] } },
    attachmentHosts: ['Intercessor Squad', 'Assault Squad'],
  }

  it('admits a host VS Data names', () => {
    expect(vsDecidesHost(index, 'captain', 'Intercessor Squad', [])).toBe(true)
  })

  it('refuses a host VS Data defines and does not name', () => {
    expect(vsDecidesHost(index, 'captain', 'Assault Squad', [])).toBe(false)
  })

  it('refuses a host VS Data has no unit for, and leaves the catalogue only one the record keeps for it', () => {
    const keeping = { ...index, attachments: { captain: { ...index.attachments.captain, catalogueHosts: ['Tactical Squad'] } } }
    expect([vsDecidesHost(index, 'captain', 'Tactical Squad', []), vsDecidesHost(keeping, 'captain', 'Tactical Squad', [])]).toEqual([
      false,
      undefined,
    ])
  })

  it('leaves every host but those it refuses to the catalogue for a joiner whose VS Data hosts are not settled', () => {
    const unsettled = (more: object) => ({
      ...index,
      attachments: { captain: { ...index.attachments.captain, catalogueHosts: true as const, ...more } },
    })
    const refusing = unsettled({ refused: ['Assault Squad', 'Devastator Squad'] })
    expect([
      ...['Intercessor Squad', 'ASSAULT SQUAD', 'Tactical Squad'].map((host) => vsDecidesHost(refusing, 'captain', host, [])),
      vsDecidesHost(unsettled({}), 'captain', 'Intercessor Squad', []),
    ]).toEqual([undefined, false, undefined, undefined])
  })

  it("takes only its record's hosts for a datasheet with no text of its own, though the record keeps the catalogue's", () => {
    const unsettled = (record: object) => {
      const keeping = { ...index, attachments: { captain: { ...index.attachments.captain, catalogueHosts: true as const, ...record } } }
      return attachmentOf(keeping.definitions.get('captain')!, keeping)
    }
    const joins = [{ anyHost: true as const }]
    expect([unsettled({}), unsettled({ targets: [], named: [], joins })]).toEqual([
      { kind: 'leader', targets: ['Intercessor Squad'] },
      { kind: 'support', targets: [], joins },
    ])
  })
})

describe('a catalogue host printed apart from its datasheet', () => {
  const index = {
    ...indexOf({
      selectionEntries: [
        { id: 'vanguard', name: 'Vanguard Veteran Squad [Legends]', type: 'unit' },
        { id: 'sternguard', name: 'Sternguard Veteran Squad [Crucible]', type: 'unit' },
        { id: 'plaguebearers', name: 'Plaguebearers', type: 'unit' },
        // Two datasheets one loose name stands for, so a host printed loosely names neither.
        { id: 'wolf-scouts', name: 'Wolf Scouts', type: 'unit' },
        { id: 'wolfscout', name: 'Wolfscout', type: 'unit' },
      ],
      sharedSelectionEntries: [
        {
          id: 'sergeant',
          name: 'Sergeant',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following units:\n■ VANGUARD VETERAN SQUAD\n■ WOLF SCOUT')],
        },
      ],
    }),
    attachments: {
      sergeant: { kind: 'leader' as const, targets: ['Vanguard Veteran Squad [Legends]'], named: ['Vanguard Veteran Squad [Legends]'] },
    },
  }
  const printed = ['VANGUARD VETERAN SQUAD', 'STERNGUARD VETERAN SQUAD', 'PLAGUE BEARERS', 'WOLF SCOUT']

  it('goes by the name of the datasheet it names, with its Legends or Crucible mark or loosely, beside its own', () => {
    expect(printed.map((host) => catalogueHostNames(host, index))).toEqual([
      ['vanguard veteran squad', 'vanguard veteran squad [legends]'],
      ['sternguard veteran squad', 'sternguard veteran squad [crucible]'],
      ['plague bearers', 'plaguebearers'],
      ['wolf scout'],
    ])
    expect(referenceTargetsOf({ kind: 'leader', targets: [] }, printed, index)).toEqual([
      'Vanguard Veteran Squad [Legends]',
      'Sternguard Veteran Squad [Crucible]',
      'Plaguebearers',
      'WOLF SCOUT',
    ])
  })

  it('stays a host where VS Data names the datasheet it names by its mark', () => {
    expect(attachmentOf(index.definitions.get('sergeant')!, index)?.targets).toEqual([
      'VANGUARD VETERAN SQUAD',
      'Vanguard Veteran Squad [Legends]',
    ])
  })
})

it("keeps the keywords, Leader need and army swap of a datasheet's text beside its associations or VS Data's hosts", () => {
  const associated = (kind: string) => [
    {
      name: kind,
      childId: 'unit',
      action: 'group',
      conditions: [{ type: 'instanceOf' as const, value: 1, field: 'selections', scope: 'self', childId: 'squad' }],
    },
  ]
  const calgar = { childId: 'calgar', field: 'selections', scope: 'force', type: 'atLeast' as const, value: 1 }
  const plain = indexOf({
    selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit' }],
    sharedSelectionEntries: [
      {
        id: 'inquisitor',
        name: 'Inquisitor',
        type: 'model',
        profiles: [ability('Leader', 'This model can be attached to the following unit:\n■ BATTLELINE IMPERIUM INFANTRY')],
        associations: associated('Leading'),
      },
      {
        id: 'ancient',
        name: 'Ancient',
        type: 'model',
        profiles: [ability('Support', 'This model can be attached to the following units (which already have a Leader):\n■ ASSAULT SQUAD')],
        associations: associated('Supporting'),
      },
      {
        id: 'cato',
        name: 'Cato Sicarius',
        type: 'model',
        profiles: [
          {
            ...ability('Support', 'This model can be attached to the following unit:\n■ VICTRIX HONOUR GUARD'),
            modifiers: [{ field: 'name', type: 'set' as const, value: 'Leader', conditions: [calgar] }],
          },
        ],
        associations: associated('Supporting'),
      },
    ],
  })
  const recorded = {
    ...plain,
    attachments: {
      inquisitor: { kind: 'leader' as const, targets: ['Acolytes'], named: ['Acolytes'] },
      ancient: { kind: 'support' as const, targets: ['Assault Squad'], named: ['Assault Squad'] },
      cato: { kind: 'support' as const, targets: ['Victrix Honour Guard'], named: ['Victrix Honour Guard'] },
    },
  }
  const ids = ['inquisitor', 'ancient', 'cato']
  const keywords = ['battleline imperium infantry']
  const swap = { kind: 'leader', id: 'calgar', present: true }
  expect(ids.map((id) => attachmentOf(plain.definitions.get(id)!, plain, { id }))).toEqual([
    { kind: 'leader', targets: ['BATTLELINE IMPERIUM INFANTRY', 'Squad'], keywords },
    { kind: 'support', targets: ['ASSAULT SQUAD', 'Squad'], requiresLeader: true },
    { kind: 'support', targets: ['VICTRIX HONOUR GUARD', 'Squad'], swap },
  ])
  expect(ids.map((id) => attachmentOf(recorded.definitions.get(id)!, recorded))).toEqual([
    { kind: 'leader', targets: ['Acolytes'], keywords },
    { kind: 'support', targets: ['ASSAULT SQUAD'], requiresLeader: true },
    { kind: 'support', targets: ['VICTRIX HONOUR GUARD'], swap },
  ])
})

describe("VS Data's attachment rules", () => {
  const unit = (id: string, name: string) => ({ id, name, type: 'unit' as const })
  const index = {
    ...indexOf({
      sharedSelectionEntries: [
        unit('cryptek', 'Cryptek'),
        unit('overlord', 'Overlord'),
        unit('warriors', 'Necron Warriors'),
        unit('thralls', 'Cryptothralls'),
        unit('crawlers', 'Canoptek Tomb Crawlers'),
        unit('wraiths', 'Canoptek Wraiths'),
        unit('bearer', 'Icon Bearer'),
        unit('marines', 'Plague Marines'),
        unit('carnivores', 'Kroot Carnivores'),
        unit('shaper', 'Trail Shaper'),
        unit('shocks', 'Cadian Shock Troops'),
        unit('command', 'Cadian Command Squad'),
        unit('castellan', 'Cadian Castellan'),
        unit('immortals', 'Immortals'),
        unit('plasmancer', 'Plasmancer'),
      ],
    }),
    attachments: {
      cryptek: { kind: 'support' as const, targets: ['Necron Warriors'], named: ['Necron Warriors'] },
      overlord: { kind: 'leader' as const, targets: ['Necron Warriors', 'Plague Marines'], named: ['Necron Warriors', 'Plague Marines'] },
      thralls: { targets: [], named: [], joins: [{ anyHost: true as const, ledBy: ['CRYPTEK'], exclusive: ['CRYPTOTHRALLS'] }] },
      crawlers: { targets: [], named: [], joins: [{ anyHost: true as const, ledBy: ['CRYPTEK'], exclusive: ['CRYPTOTHRALLS'] }] },
      wraiths: { targets: [], named: [], joins: [{ targets: ['Necron Warriors'], ledBy: ['CRYPTEK'], exclusive: ['TOMB CRAWLERS'] }] },
      bearer: {
        kind: 'leader' as const,
        targets: ['Plague Marines'],
        named: ['Plague Marines'],
        besideAnother: [{ targets: ['Plague Marines'], besideKeywords: ['CHARACTER'] }],
      },
      shaper: { kind: 'leader' as const, targets: ['Kroot Carnivores'], named: ['Kroot Carnivores'] },
      carnivores: { targets: [], named: [], capacity: { leader: 2, distinct: true as const } },
      command: { kind: 'leader' as const, targets: ['Cadian Shock Troops'], named: ['Cadian Shock Troops'] },
      castellan: { kind: 'leader' as const, targets: ['Cadian Shock Troops'], named: ['Cadian Shock Troops'] },
      shocks: { targets: [], named: [], capacity: { leader: 2, limits: [{ keywords: ['COMMAND SQUAD'], maximum: 1 }] } },
      plasmancer: { kind: 'support' as const, targets: ['Immortals'], named: ['Immortals'] },
      immortals: { targets: [], named: [], capacity: { support: 2 } },
    },
  }
  const messages = (units: { entryId: string; attachedTo?: number }[], keywords: Record<string, string[]> = {}) =>
    attachmentErrors(
      units,
      index,
      [],
      units.map((entry) => keywords[entry.entryId]),
    ).map((error) => `${error.entryName}: ${error.message}`)
  const at = (entryId: string, host?: number) => ({ entryId, ...(host === undefined ? {} : { attachedTo: host }) })

  it('lets a unit join any unit the character its rule names is attached to', () => {
    expect(messages([at('warriors'), at('cryptek', 0), at('thralls', 0)], { cryptek: ['Cryptek'] })).toEqual([])
  })

  it('refuses a joining unit without the leader it needs', () => {
    expect(messages([at('warriors'), at('overlord', 0), at('thralls', 0)], { overlord: ['Overlord'] })).toEqual([
      'Cryptothralls: cannot join Necron Warriors without the character it needs',
    ])
  })

  it('refuses a second unit an exclusive join shuts out', () => {
    expect(
      messages([at('warriors'), at('cryptek', 0), at('thralls', 0), at('crawlers', 0)], {
        cryptek: ['Cryptek'],
        thralls: ['Cryptothralls'],
        crawlers: ['Tomb Crawlers'],
      }),
    ).toEqual(['Canoptek Tomb Crawlers: cannot join Necron Warriors, which Cryptothralls has already joined'])
  })

  it('refuses a joining unit an earlier join shuts out', () => {
    expect(
      messages([at('warriors'), at('cryptek', 0), at('crawlers', 0), at('thralls', 0)], {
        cryptek: ['Cryptek'],
        thralls: ['Cryptothralls'],
        crawlers: ['Tomb Crawlers'],
      }),
    ).toEqual(['Cryptothralls: cannot join Necron Warriors, which Canoptek Tomb Crawlers has already joined'])
  })

  it('does not ask a joining unit with nothing to join to be attached', () => {
    expect(messages([at('thralls')])).toEqual([])
  })

  it('refuses a joining unit a host none of its joins names', () => {
    expect(messages([at('marines'), at('wraiths', 0)])).toEqual(['Canoptek Wraiths: cannot join Plague Marines'])
  })

  it('refuses a joining unit whose character is attached to another unit', () => {
    expect(messages([at('warriors'), at('warriors'), at('cryptek', 1), at('thralls', 0)], { cryptek: ['Cryptek'] })).toEqual([
      'Cryptothralls: cannot join Necron Warriors without the character it needs',
    ])
  })

  it('lets a joining unit in beside one an exclusive join refused', () => {
    const keywords = { cryptek: ['Cryptek'], thralls: ['Cryptothralls'], crawlers: ['Tomb Crawlers'], wraiths: ['Wraiths'] }
    expect(messages([at('warriors'), at('cryptek', 0), at('thralls', 0), at('crawlers', 0), at('wraiths', 0)], keywords)).toEqual([
      'Canoptek Tomb Crawlers: cannot join Necron Warriors, which Cryptothralls has already joined',
    ])
  })

  it('lets a leader in beside one a full host refused', () => {
    expect(
      messages([at('marines'), at('overlord', 0), at('overlord', 0), at('bearer', 0)], { overlord: ['Character'], bearer: ['Character'] }),
    ).toEqual(['Overlord: cannot lead Plague Marines, which is already led by Overlord'])
  })

  it('lets a leader lead beside another leader of the keyword it names', () => {
    expect(messages([at('marines'), at('overlord', 0), at('bearer', 0)], { overlord: ['Character'], bearer: ['Character'] })).toEqual([])
  })

  it('refuses a leader beside another leader without the keyword it names', () => {
    expect(messages([at('marines'), at('overlord', 0), at('bearer', 0)], { overlord: ['Monster'], bearer: ['Character'] })).toEqual([
      'Icon Bearer: cannot lead Plague Marines, which is already led by Overlord',
    ])
  })

  it("takes the leaders a bodyguard's capacity allows", () => {
    expect(
      messages([at('shocks'), at('command', 0), at('castellan', 0)], { command: ['Command Squad'], castellan: ['Character'] }),
    ).toEqual([])
  })

  it('refuses more attached units of a keyword than its capacity allows', () => {
    expect(messages([at('shocks'), at('command', 0), at('command', 0)], { command: ['Command Squad'] }).at(-1)).toBe(
      'Cadian Command Squad: cannot be attached to Cadian Shock Troops, which already has 1 Command Squad',
    )
  })

  it('counts towards a keyword limit only the attached units known to hold the keyword', () => {
    const units = [at('shocks'), at('castellan', 0), at('command', 0)]
    expect([
      messages(units, { castellan: ['Character'], command: ['Command Squad'] }),
      messages(units, { command: ['Command Squad'] }),
    ]).toEqual([[], []])
  })

  it('lets a leader in beside one a keyword limit refused', () => {
    expect(
      messages([at('shocks'), at('command', 0), at('command', 0), at('castellan', 0)], {
        command: ['Command Squad'],
        castellan: ['Character'],
      }),
    ).toEqual(['Cadian Command Squad: cannot be attached to Cadian Shock Troops, which already has 1 Command Squad'])
  })

  it('refuses two of the same leader where its capacity takes only distinct ones', () => {
    expect(messages([at('carnivores'), at('shaper', 0), at('shaper', 0)])).toEqual([
      'Trail Shaper: cannot lead Kroot Carnivores, which is already led by Trail Shaper',
    ])
  })

  it("counts a Leader the host refuses as holding the host's Leader place", () => {
    expect(messages([at('marines'), at('shaper', 0), at('overlord', 0)])).toEqual([
      'Trail Shaper: cannot be attached to Plague Marines',
      'Overlord: cannot lead Plague Marines, which is already led by Trail Shaper',
    ])
  })

  it('refuses a third Leader, even one that leads beside another, once two lead a host that takes one', () => {
    expect(
      messages([at('marines'), at('overlord', 0), at('bearer', 0), at('bearer', 0)], { overlord: ['Character'], bearer: ['Character'] }),
    ).toEqual(['Icon Bearer: cannot lead Plague Marines, which is already led by Overlord'])
  })

  it("names how many Support units a bodyguard's capacity takes once they are all attached", () => {
    expect(messages([at('immortals'), at('plasmancer', 0), at('plasmancer', 0), at('plasmancer', 0)])).toEqual([
      'Plasmancer: cannot support Immortals, which already has 2 Support units',
    ])
  })
})

describe('why a unit may not join a host, as the attach menus ask', () => {
  const leader = (name: string, keywords?: string[], more: object = {}) => ({
    name,
    attachment: { kind: 'leader' as const, targets: ['Boyz'], ...more },
    ...(keywords ? { keywords } : {}),
  })
  const boyz = (limits: object = {}) => ({
    name: 'Boyz',
    attachment: null,
    attachmentLimits: { leader: 1, support: 1, categories: {}, ...limits },
  })
  const joining = (name: string, keywords: string[], ...joins: object[]) => ({
    name,
    keywords,
    attachment: { kind: 'support' as const, targets: [], joins: joins.length ? joins : [{ anyHost: true as const }] },
  })
  const warriors = { name: 'Necron Warriors', attachment: null }

  it("raises only its own role's limit, and refuses two of the same Leader only where a raise makes the room", () => {
    const warboss = leader('Warboss')
    expect([
      attachmentRefusals(leader('Big Mek'), boyz({ raises: [{ kind: 'support', maximum: 2, when: [] }] }), [warboss]),
      attachmentRefusals(leader('Warboss'), boyz({ leader: 2, raises: [{ kind: 'leader', maximum: 2, when: [] }] }), [warboss]),
    ]).toEqual([[{ rule: 'full', limit: 1, holder: warboss }], []])
  })

  it('leads beside the other Leader its record names, by any name or keyword it gives, on any bodyguard it names', () => {
    const mek = (beside: object) => leader('Big Mek', undefined, { besideAnother: [{ targets: ['Gretchin', 'Boyz'], ...beside }] })
    const judge = (beside: object, partner = leader('Warboss', ['Character'])) => attachmentRefusals(mek(beside), boyz(), [partner])
    expect([
      judge({}),
      judge({ besideNames: ['Warboss'] }),
      judge({ besideKeywords: ['PSYKER', 'CHARACTER'] }),
      judge({ besideNames: ['Weirdboy'] }, leader('Warboss')),
    ]).toEqual([[], [], [], [{ rule: 'full', limit: 1, holder: leader('Warboss') }]])
  })

  it('counts against a keyword limit only the Leaders and Support units holding every keyword, for a unit holding every one', () => {
    const limited = boyz({ leader: 3, keywordLimits: [{ keywords: ['CHARACTER', 'COMMAND SQUAD'], maximum: 1 }] })
    const both = ['Character', 'Command Squad']
    expect([
      attachmentRefusals(leader('Castellan', ['Character']), limited, [leader('Command Squad', both)]),
      attachmentRefusals(leader('Command Squad', both), limited, [leader('Castellan', ['Character'])]),
      attachmentRefusals(leader('Command Squad', both), limited, [joining('Gretchin', both)]),
      attachmentRefusals(leader('Command Squad', both), limited, [leader('Command Squad', both)]),
    ]).toEqual([[], [], [], [{ rule: 'category', name: 'Character Command Squad', maximum: 1 }]])
  })

  it('counts against a category limit only the attached units the category names', () => {
    const painboy = { name: 'Painboy', attachment: { kind: 'support' as const, targets: ['Boyz'] }, attachmentCategories: ['id:painboy'] }
    const limited = boyz({ categories: { 'id:painboy': { name: 'Painboy', maximum: 1 } } })
    expect([
      attachmentRefusals(painboy, limited, [leader('Warboss')]),
      attachmentRefusals(painboy, limited, [{ ...leader('Mad Dok'), attachmentCategories: ['id:painboy'] }]),
    ]).toEqual([[], [{ rule: 'category', name: 'Painboy', maximum: 1 }]])
  })

  it('joins a host its join names only where the host is one of the units its record says that name stands for', () => {
    const wraiths = {
      name: 'Canoptek Wraiths',
      attachment: {
        kind: 'support' as const,
        targets: [],
        joins: [{ targets: ['Necron Warriors'] }],
        hostUnits: { 'necron warriors': ['necrons.warriors'] },
      },
    }
    expect([
      attachmentRefusals(wraiths, { ...warriors, vsUnit: 'necrons.warriors' }, []),
      attachmentRefusals(wraiths, { ...warriors, vsUnit: 'other.warriors' }, []),
    ]).toEqual([[], [{ rule: 'host' }]])
  })

  it('joins as part of a host only once a Leader or Support unit there holds every keyword its join asks for', () => {
    const thralls = joining('Cryptothralls', ['Cryptothralls'], { anyHost: true, ledBy: ['CRYPTEK', 'CHARACTER'] })
    const cryptek = {
      name: 'Cryptek',
      keywords: ['Cryptek', 'Character'],
      attachment: { kind: 'support' as const, targets: ['Necron Warriors'] },
    }
    expect([
      attachmentRefusals(thralls, warriors, [], [{ ...cryptek, keywords: ['Cryptek'] }]),
      attachmentRefusals(thralls, warriors, [], [joining('Canoptek Scarabs', cryptek.keywords), { ...cryptek, attachment: null }]),
      attachmentRefusals(thralls, warriors, [], [cryptek]),
    ]).toEqual([[{ rule: 'leaderless' }], [{ rule: 'leaderless' }], []])
  })

  it('keeps out a unit that a joined unit shuts out by one keyword either names, unless another of its joins is clear', () => {
    const crawlers = joining(
      'Tomb Crawlers',
      ['Tomb Crawlers'],
      { anyHost: true },
      { targets: ['Necron Warriors'], exclusive: ['SCARABS'] },
    )
    expect([
      attachmentRefusals(
        joining('Cryptothralls', ['Cryptothralls'], { anyHost: true, exclusive: ['TOMB CRAWLERS', 'WRAITHS'] }),
        warriors,
        [crawlers],
      ),
      attachmentRefusals(joining('Canoptek Scarabs', ['Scarabs']), warriors, [crawlers]),
      attachmentRefusals(
        joining('Cryptothralls', ['Cryptothralls'], { anyHost: true, exclusive: ['TOMB CRAWLERS'] }, { targets: ['Necron Warriors'] }),
        warriors,
        [crawlers],
      ),
    ]).toEqual([[{ rule: 'exclusive', holder: crawlers }], [{ rule: 'exclusive', holder: crawlers }], []])
  })

  it('refuses a joining unit whose datasheet allows no attachments, beside a host none of its joins names', () => {
    const gretchin = { ...joining('Gretchin', ['Gretchin'], { targets: ['Boyz'] }), unattachable: true as const }
    expect([attachmentRefusals(gretchin, boyz(), []), attachmentRefusals(gretchin, warriors, [])]).toEqual([
      [{ rule: 'unattachable' }],
      [{ rule: 'host' }, { rule: 'unattachable' }],
    ])
  })
})

describe('a bodyguard VS Data defines', () => {
  const joiner = (id: string, name: string) => ({
    id,
    name,
    type: 'unit' as const,
    categoryLinks: [{ id: `${id}-link`, targetId: `${id}-category`, name }],
  })
  const raisedBy = (id: string, name: string, ...childIds: string[]) => ({
    id,
    name,
    type: 'unit' as const,
    constraints: [{ id: `${id}-limit`, childName: 'Leader', field: 'associations', scope: 'self', type: 'max' as const, value: 1 }],
    modifiers: [
      {
        field: `${id}-limit`,
        type: 'set' as const,
        value: 2,
        conditions: childIds.map((childId) => ({ childId, field: 'associations', scope: 'self', type: 'atLeast' as const, value: 1 })),
      },
    ],
  })
  const leads = (...targets: string[]) => ({ kind: 'leader' as const, targets, named: targets })
  const index = {
    ...indexOf({
      selectionEntries: [
        joiner('farseer', 'Farseer'),
        joiner('autarch', 'Autarch'),
        joiner('conclave', 'Warlock Conclave'),
        joiner('commissar', 'Death Rider Commissar'),
        joiner('dreir', 'Lord Marshal Dreir'),
        joiner('judiciar', 'Judiciar'),
        raisedBy('guardians', 'Guardian Defenders', 'conclave-category'),
        raisedBy('riders', 'Death Riders', 'commissar-category', 'dreir-category'),
      ],
    }),
    attachments: {
      farseer: leads('Guardian Defenders'),
      autarch: leads('Guardian Defenders'),
      conclave: { kind: 'support' as const, targets: ['Guardian Defenders'], named: ['Guardian Defenders'] },
      commissar: { ...leads('Death Riders'), catalogueRaises: true as const },
      dreir: leads('Death Riders'),
      judiciar: leads('Guardian Defenders'),
    },
    attachmentHosts: ['Death Riders', 'Guardian Defenders'],
  }
  const messages = (units: { entryId: string; attachedTo?: number }[]) =>
    attachmentErrors(units, index).map((error) => `${error.entryName}: ${error.message}`)

  it('takes no second Leader that only the catalogue allows', () => {
    expect(
      messages([
        { entryId: 'guardians' },
        { entryId: 'farseer', attachedTo: 0 },
        { entryId: 'autarch', attachedTo: 0 },
        { entryId: 'conclave', attachedTo: 0 },
      ]),
    ).toEqual(['Autarch: cannot lead Guardian Defenders, which is already led by Farseer'])
  })

  it("keeps the catalogue's second Leader beside a joiner whose record could not type it", () => {
    expect(messages([{ entryId: 'riders' }, { entryId: 'commissar', attachedTo: 0 }, { entryId: 'dreir', attachedTo: 0 }])).toEqual([])
  })

  it('lets a unit VS Data records as a Leader stand alone, whatever the catalogue requires', () => {
    const required = {
      ...index,
      definitions: new Map(index.definitions).set('judiciar', {
        ...index.definitions.get('judiciar')!,
        constraints: [
          { id: 'joined', type: 'min' as const, value: 1, field: 'associations', scope: 'self', message: '{this} must be attached.' },
        ],
      }),
    }
    expect(attachmentErrors([{ entryId: 'judiciar' }, { entryId: 'guardians' }], required)).toEqual([])
  })
})

it("takes a VS bodyguard's second Leader only at the starting strength its capacity names, beside the catalogue's raises", () => {
  const plain = indexOf({
    selectionEntries: [
      { id: 'shaper', name: 'Trail Shaper', type: 'unit', categoryLinks: [{ id: 'shaper-link', targetId: 'shaper-category' }] },
      {
        id: 'carnivores',
        name: 'Kroot Carnivores',
        type: 'unit',
        constraints: [{ id: 'leaders', childName: 'Leader', field: 'associations', scope: 'self', type: 'max', value: 1 }],
        modifiers: [
          {
            field: 'leaders',
            type: 'set',
            value: 2,
            conditions: [{ childId: 'shaper-category', field: 'associations', scope: 'self', type: 'atLeast', value: 1 }],
          },
        ],
      },
    ],
  })
  const limits = (capacity: VsAttachment['capacity'], models?: number) => {
    const index = { ...plain, attachments: { carnivores: { targets: [], named: [], capacity } }, attachmentHosts: ['Kroot Carnivores'] }
    const selection = models === undefined ? undefined : { models: () => models }
    return attachmentPartyOf(index.definitions.get('carnivores')!, index, selection).attachmentLimits
  }
  const raises = [{ kind: 'leader', maximum: 2, when: ['id:shaper-category'] }]
  const growths = [{ kind: 'leader', models: 20, more: 1 }]
  const grows = { leader: 2, startingStrength: 20 }
  expect([limits(grows, 20), limits(grows, 19), limits(grows), limits({ startingStrength: 20 }, 20), limits({ leader: 2 })]).toEqual([
    { leader: 2, support: 1, categories: {}, raises, growths },
    { leader: 1, support: 1, categories: {}, raises, growths },
    { leader: 1, support: 1, categories: {}, raises, growths },
    { leader: 1, support: 1, categories: {}, raises },
    { leader: 2, support: 1, categories: {}, raises },
  ])
})

describe("an upgrade's VS Data attachment claim", () => {
  const mounted = (facts: TextFacts) => {
    const rule = textToken({ file: 'rules', transform: 'prose', hash: '0123456789abcdef' })
    const index = buildIndex(
      [
        system,
        {
          catalogue: {
            id: 'cat',
            name: 'Test catalogue',
            sharedSelectionEntries: [
              {
                id: 'organism',
                name: 'Node Organism',
                type: 'model',
                profiles: [ability('Leader', 'This model can be attached to the following unit:\n■ TERMAGANTS')],
                selectionEntries: [{ id: 'beast', name: 'Leader-beast', type: 'upgrade', profiles: [ability('Leader-beast', rule)] }],
              },
            ],
          },
        },
      ],
      'test-revision',
      { get: (key: string) => (key === factsKey(rule) ? facts : undefined) },
    )
    return attachmentOf(index.definitions.get('organism')!, index, { id: 'organism', selections: [{ id: 'beast' }] })
  }

  it("replaces the hosts its bearer's datasheet gives", () => {
    expect(mounted({ attachment: { names: ['RAVENERS'], replaces: true } })?.targets).toEqual(['RAVENERS'])
  })

  it("replaces a VS pick's hosts through a rule it holds", () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'organism',
          name: 'Node Organism',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following unit:\n■ TERMAGANTS')],
        },
      ],
    })
    const organism = index.definitions.get('organism')!
    const own: OwnSelections = { models: () => 1, claims: () => [{ claim: { names: ['RAVENERS'], replaces: true } }] }
    expect(attachmentOf(organism, index, own)?.targets).toEqual(['RAVENERS'])
  })

  it('refuses its hosts to a bearer without the keywords it asks for', () => {
    const attachment = mounted({ attachment: { names: ['NEUROGAUNTS'], bearerKeywords: ['INFANTRY'] } })
    expect(inArmy(attachment, new Set(), ['MOUNTED'])?.targets).toEqual(['TERMAGANTS'])
  })

  it("lays a VS pick's held claims over its hosts in its own role, or the role a claim names where it has none", () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'organism',
          name: 'Node Organism',
          type: 'model',
          profiles: [ability('Leader', 'This model can be attached to the following unit:\n■ TERMAGANTS')],
        },
        { id: 'spawn', name: 'Spawn', type: 'model' },
      ],
    })
    const holding = (id: string, ...claims: UpgradeClaim[]) =>
      attachmentOf(index.definitions.get(id)!, index, { models: () => 1, claims: () => claims })
    const replacing = { names: ['GARGOYLES'], replaces: true as const }
    expect([
      holding('organism', { claim: replacing }, { claim: { names: ['NEUROGAUNTS'], bearerKeywords: ['INFANTRY'] } }),
      holding('spawn', { kind: 'support', claim: replacing }),
      holding('spawn', { claim: replacing }),
    ]).toEqual([
      {
        kind: 'leader',
        targets: ['GARGOYLES'],
        conditional: [{ kind: 'leader', targets: ['NEUROGAUNTS'], bearerKeywords: ['INFANTRY'] }],
      },
      { kind: 'support', targets: ['GARGOYLES'] },
      { kind: 'leader', targets: ['GARGOYLES'] },
    ])
  })

  it("keeps a Leader's own need for a Leader where its text names hosts only for a bearer of some keywords", () => {
    const rule = textToken({ file: 'rules', transform: 'prose', hash: 'fedcba9876543210' })
    const facts: TextFacts = { attachment: { names: ['NEUROGAUNTS'], bearerKeywords: ['INFANTRY'], requiresLeader: true } }
    const beast = { id: 'beast', name: 'Leader-beast', type: 'model' as const, profiles: [ability('Leader', rule)] }
    const index = buildIndex(
      [system, { catalogue: { id: 'cat', name: 'Test catalogue', sharedSelectionEntries: [beast] } }],
      'test-revision',
      {
        get: (key: string) => (key === factsKey(rule) ? facts : undefined),
      },
    )
    expect(attachmentOf(index.definitions.get('beast')!, index)).toEqual({
      kind: 'leader',
      targets: [],
      conditional: [{ kind: 'leader', targets: ['NEUROGAUNTS'], bearerKeywords: ['INFANTRY'] }],
      requiresLeader: true,
    })
  })
})
