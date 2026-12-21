import { describe, expect, it } from 'vitest'
import { rulesReferencedIn } from '../shared/catalogueRules'
import { abilityNamesIn, contextualAbilityNamesIn, datasheetIn, heldOnlyWhileChosen, referenceAbilitiesIn } from '../shared/catalogue'
import { calculateRosterPrice } from '../shared/pricing'
import { describeDatasheetAbilities } from '../shared/datasheetDescriptions'
import { ability, bookOf, bookWithFacts, points, shelfOf } from './catalogue.fixtures'
import { vsRosterData } from '../shared/vsDataLegality'
import { vsCurrentOf } from '../shared/vsCurrent'
import { textFactsOfVsData } from '../shared/vsDataEffects'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { rosterDatasheetContext } from '../shared/rosterDatasheetContext'
import { rosterDatasheet, rosterLoadoutDatasheets } from '../shared/rosterReads'
import { vsDefinitionsOf } from '../shared/vsDataBuild'
import { keywordsOf as vsKeywordsOf } from '../core/vsDataRoster'
import { type CombatProjection, combatantSnapshot, defaultSnapshot, unitTotal } from '../shared/combatSnapshots'
import { frozenCombatants, frozenCombatIn } from '../shared/frozenCombat'
import { combatUnitTarget } from '../core/combatUnit'
import { combatRuleProfiles, combatRuleSelections, type CombatRuleEffect } from '../core/combatRules'
import type { RosterPick, VsPick } from '../core/roster'
import type { SelectionEntry } from '../core/catalogue'

describe('the abilities and wargear a datasheet lists', () => {
  it('resolves a faction ability linked to a rule declared at the catalogue root', () => {
    const book = bookOf({
      rules: [{ id: 'rally', name: 'Rally!', description: 'Friendly units can advance.' }],
      selectionEntries: [
        {
          id: 'trooper',
          name: 'Trooper',
          type: 'unit',
          infoLinks: [{ id: 'rally-link', name: 'Rally!', type: 'rule', targetId: 'rally' }],
        },
      ],
    })
    expect(datasheetIn(book, 'cat', 'trooper')?.abilities).toContainEqual({
      id: 'rally-link',
      name: 'Rally!',
      kind: 'faction',
      description: 'Friendly units can advance.',
    })
  })

  it('leaves out an ability whose profile link is hidden', () => {
    const book = bookOf({
      sharedProfiles: [ability('aura', 'Lord of Deceit (Aura)')],
      selectionEntries: [
        {
          id: 'swarmlord',
          name: 'Swarmlord',
          type: 'model',
          infoLinks: [{ id: 'aura-link', targetId: 'aura', name: 'Lord of Deceit (Aura)', type: 'profile', hidden: true }],
        },
      ],
    })
    expect(datasheetIn(book, 'cat', 'swarmlord')?.abilities).toEqual([])
  })

  it('lists a psychic power BSData types as a Psychic Abilities profile', () => {
    const power = {
      id: 'soul-sight',
      name: 'Soul Sight',
      typeName: 'Psychic Abilities',
      characteristics: [{ name: 'Descriptions', $text: 'Sight.' }],
    }
    const book = bookOf({ selectionEntries: [{ id: 'librarian', name: 'Librarian', type: 'model', profiles: [power] }] })
    expect(datasheetIn(book, 'cat', 'librarian')?.abilities).toEqual([
      { id: 'soul-sight', name: 'Soul Sight', kind: 'datasheet', description: 'Sight.' },
    ])
  })

  it('separates faction, core, datasheet, rule and wargear abilities', () => {
    const book = bookOf({
      sharedProfiles: [ability('shared-ability', 'My Will Be Done')],
      sharedRules: [
        { id: 'faction-rule', name: 'Reanimation Protocols', description: 'Reanimate.' },
        { id: 'core-rule', name: 'Leader', description: 'Attach this model.' },
      ],
      sharedSelectionEntries: [{ id: 'orb', name: 'Orb', type: 'upgrade', profiles: [ability('orb-ability', 'Resurrection Orb')] }],
      selectionEntries: [
        {
          id: 'lord',
          name: 'Lord',
          type: 'model',
          profiles: [ability('own-ability', 'Translocation Shroud')],
          infoLinks: [
            { id: 'faction-link', targetId: 'faction-rule', name: 'Reanimation Protocols', type: 'rule' },
            { id: 'shared-link', targetId: 'shared-ability', name: 'My Will Be Done', type: 'profile' },
          ],
          infoGroups: [
            {
              id: 'leader-group',
              name: 'Leader',
              profiles: [ability('leader-ability', 'Leader')],
              infoLinks: [{ id: 'core-link', targetId: 'core-rule', name: 'Leader', type: 'rule' }],
            },
          ],
          entryLinks: [{ id: 'orb-link', targetId: 'orb', name: 'Orb', type: 'selectionEntry' }],
        },
      ],
    })

    expect(datasheetIn(book, 'cat', 'lord')?.abilities.map(({ name, kind }) => [name, kind])).toEqual([
      ['Translocation Shroud', 'datasheet'],
      ['Leader', 'rule'],
      ['Leader', 'core'],
      ['Reanimation Protocols', 'faction'],
      ['My Will Be Done', 'datasheet'],
      ['Resurrection Orb', 'wargear'],
    ])
    expect(abilityNamesIn(book, 'cat', 'lord')).toEqual([
      'Translocation Shroud',
      'Leader',
      'Reanimation Protocols',
      'My Will Be Done',
      'Resurrection Orb',
    ])
    const described = describeDatasheetAbilities(book, 'cat', datasheetIn(book, 'cat', 'lord'), null, { reference: true })
    expect(described?.abilities).toContainEqual(expect.objectContaining({ name: 'Resurrection Orb', kind: 'wargear' }))
    expect(datasheetIn(book, 'cat', 'lord', { selections: [{ id: 'lord' }], unitSelectionIndex: 0 })?.abilities).not.toContainEqual(
      expect.objectContaining({ name: 'Resurrection Orb' }),
    )
    expect(
      datasheetIn(book, 'cat', 'lord', {
        selections: [{ id: 'lord', selections: [{ id: 'orb-link' }] }],
        unitSelectionIndex: 0,
      })?.abilities,
    ).toContainEqual(expect.objectContaining({ name: 'Resurrection Orb', kind: 'wargear' }))
  })

  it('shows a unit enhancement ability only when the enhancement is selected', () => {
    const book = bookOf({
      selectionEntries: [
        {
          id: 'immortals',
          name: 'Immortals',
          type: 'unit',
          profiles: [ability('intrinsic', 'Implacable Eradication')],
          selectionEntryGroups: [
            {
              id: 'enhancements',
              name: 'Enhancements',
              selectionEntries: [
                { id: 'tools', name: 'Tools of Dominion', type: 'upgrade', profiles: [ability('tools-ability', 'Tools of Dominion')] },
              ],
            },
          ],
        },
      ],
    })

    expect(datasheetIn(book, 'cat', 'immortals')?.abilities.map(({ name }) => name)).toEqual(['Implacable Eradication'])
    expect(abilityNamesIn(book, 'cat', 'immortals')).toEqual(['Implacable Eradication'])
    expect(
      datasheetIn(book, 'cat', 'immortals', {
        selections: [{ id: 'immortals', selections: [{ id: 'enhancements', selections: [{ id: 'tools' }] }] }],
        unitSelectionIndex: 0,
      })?.abilities.map(({ name }) => name),
    ).toEqual(['Implacable Eradication', 'Tools of Dominion'])
  })

  it('lists an optional model’s wargear ability on the reference page, and on a roster’s sheet only once it fields that model, as the Sisters of Battle Squad’s Simulacrum patch reads it', () => {
    const book = bookOf({
      selectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          profiles: [ability('faith', 'Defenders of the Faith')],
          selectionEntries: [
            { id: 'sister', name: 'Sister', type: 'model' },
            {
              id: 'bearer',
              name: 'Sister with Simulacrum',
              type: 'model',
              selectionEntries: [
                {
                  id: 'simulacrum',
                  name: 'Simulacrum Imperialis',
                  type: 'upgrade',
                  constraints: [
                    { id: 'one-simulacrum', type: 'min', value: 1, field: 'selections', scope: 'parent' },
                    { id: 'only-simulacrum', type: 'max', value: 1, field: 'selections', scope: 'parent' },
                  ],
                  profiles: [ability('simulacrum-ability', 'Simulacrum Imperialis')],
                },
              ],
            },
          ],
        },
      ],
    })
    const abilitiesWith = (models: { id: string; selections?: { id: string }[] }[]) =>
      datasheetIn(book, 'cat', 'squad', { selections: [{ id: 'squad', selections: models }], unitSelectionIndex: 0 })?.abilities.map(
        ({ name }) => name,
      )

    expect(referenceAbilitiesIn(book, 'cat', 'squad').map(({ name }) => name)).toEqual(['Defenders of the Faith', 'Simulacrum Imperialis'])
    expect(abilitiesWith([{ id: 'sister' }])).toEqual(['Defenders of the Faith'])
    expect(abilitiesWith([{ id: 'sister' }, { id: 'bearer', selections: [{ id: 'simulacrum' }] }])).toEqual([
      'Defenders of the Faith',
      'Simulacrum Imperialis',
    ])
  })

  it('leaves out an ability an upgrade the unit takes removes', () => {
    const book = bookWithFacts(
      {
        selectionEntries: [
          {
            id: 'broadside',
            name: 'Broadside',
            type: 'unit',
            profiles: [ability('stealth', 'Stealth')],
            selectionEntryGroups: [
              {
                id: 'upgrades',
                name: 'Upgrades',
                selectionEntries: [
                  { id: 'armour', name: 'Heavy Armour', type: 'upgrade', profiles: [ability('armour-ability', 'Heavy Armour')] },
                ],
              },
            ],
          },
        ],
      },
      { 'Heavy Armour text': { removes: { abilities: [{ ability: 'Stealth', to: 'bearer' }] } } },
    )
    expect(
      datasheetIn(book, 'cat', 'broadside', {
        selections: [{ id: 'broadside', selections: [{ id: 'upgrades', selections: [{ id: 'armour' }] }] }],
        unitSelectionIndex: 0,
      })?.abilities.map(({ name }) => name),
    ).toEqual(['Heavy Armour'])
  })

  it('shows a hidden detachment enhancement on the datasheet only once it is taken', () => {
    const book = bookOf({
      selectionEntries: [
        {
          id: 'nightbringer',
          name: 'Nightbringer',
          type: 'unit',
          profiles: [ability('intrinsic', 'Necrodermis')],
          selectionEntries: [
            {
              id: 'goad',
              name: 'Quantum Goad',
              type: 'upgrade',
              hidden: true,
              costs: points(45),
              profiles: [ability('goad-ability', 'Quantum Goad')],
            },
          ],
        },
      ],
    })

    expect(datasheetIn(book, 'cat', 'nightbringer')?.abilities.map(({ name }) => name)).toEqual(['Necrodermis'])
    expect(
      datasheetIn(book, 'cat', 'nightbringer', {
        selections: [{ id: 'nightbringer', selections: [{ id: 'goad' }] }],
        unitSelectionIndex: 0,
      })?.abilities.map(({ name }) => name),
    ).toEqual(['Necrodermis', 'Quantum Goad'])
  })

  it('shows a detachment ability only when its detachment is selected', () => {
    const book = bookOf({
      sharedProfiles: [
        {
          ...ability('distortion-fields', 'Distortion Fields (Aura)'),
          modifiers: [
            {
              type: 'set',
              field: 'hidden',
              value: true,
              conditions: [
                {
                  type: 'lessThan',
                  value: 1,
                  field: 'selections',
                  scope: 'force',
                  childId: 'pantheon',
                  includeChildSelections: true,
                },
              ],
            },
          ],
        },
      ],
      sharedSelectionEntries: [
        {
          id: 'orb',
          name: 'Resurrection Orb',
          type: 'upgrade',
          profiles: [ability('orb-ability', 'Resurrection Orb')],
        },
        {
          id: 'detachment',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'detachments',
              name: 'Detachment',
              selectionEntries: [
                { id: 'hypercrypt', name: 'Hypercrypt Legion', type: 'upgrade' },
                { id: 'pantheon', name: 'Pantheon of Woe', type: 'upgrade' },
              ],
            },
          ],
        },
      ],
      selectionEntries: [
        {
          id: 'nightbringer',
          name: 'Nightbringer',
          type: 'unit',
          infoLinks: [{ id: 'distortion-fields-link', targetId: 'distortion-fields', type: 'profile' }],
          entryLinks: [{ id: 'orb-link', targetId: 'orb', name: 'Resurrection Orb', type: 'selectionEntry' }],
        },
      ],
    })
    const abilityNames = (detachmentId: string) =>
      datasheetIn(book, 'cat', 'nightbringer', {
        selections: [{ id: detachmentId }, { id: 'nightbringer' }],
        unitSelectionIndex: 1,
      })?.abilities.map(({ name }) => name)

    expect(abilityNames('hypercrypt')).toEqual([])
    expect(abilityNames('pantheon')).toEqual(['Distortion Fields (Aura)'])
    const reference = describeDatasheetAbilities(book, 'cat', datasheetIn(book, 'cat', 'nightbringer'), null, { reference: true })
    expect(reference?.abilities.map(({ name }) => name)).toEqual(['Resurrection Orb'])
  })

  it.each(['Death in the Dark', 'Death in the Dark (Upgrade)'])(
    'identifies a selected detachment unit upgrade spelled %s separately from wargear',
    (catalogueName) => {
      const book = bookOf({
        sharedSelectionEntries: [
          {
            id: 'upgrade',
            name: catalogueName,
            type: 'upgrade',
            profiles: [ability('upgrade-ability', catalogueName)],
          },
          {
            id: 'wrapper',
            name: 'Detachment',
            type: 'upgrade',
            selectionEntryGroups: [
              { id: 'choices', name: 'Detachment', selectionEntries: [{ id: 'subversion', name: 'Subversion Assets', type: 'upgrade' }] },
            ],
          },
        ],
        selectionEntries: [
          {
            id: 'incursors',
            name: 'Incursor Squad',
            type: 'unit',
            selectionEntryGroups: [
              {
                id: 'enhancements',
                name: 'Subversion Assets Enhancements',
                entryLinks: [{ id: 'selected-upgrade', name: 'Death in the Dark', type: 'selectionEntry', targetId: 'upgrade' }],
              },
            ],
          },
        ],
      })
      const selections = [{ id: 'incursors', selections: [{ id: 'enhancements', selections: [{ id: 'selected-upgrade' }] }] }]
      // VS Data's record of the Detachment types Death in the Dark an Upgrade, which a unit takes.
      const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
      const vsRoster = vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            detachment: { 'host.subversion': record('Subversion Assets', { faction: 'host', enhancements: ['host.subversion.death'] }) },
            enhancement: {
              'host.subversion.death': record('Death in the Dark (Upgrade)', {
                detachment: 'host.subversion',
                type: 'upgrade',
                eligibility: { anyOf: [] },
              }),
            },
          },
        },
        { books: { cat: 'host' }, detachments: { subversion: 'host.subversion' }, units: {}, enhancements: {} },
        null,
        () => undefined,
      )
      const sheet = datasheetIn(book, 'cat', 'incursors', { selections, unitSelectionIndex: 0 })

      expect(datasheetIn(book, 'cat', 'incursors', { selections: [{ id: 'incursors' }], unitSelectionIndex: 0 })?.abilities).toEqual([])
      const described = describeDatasheetAbilities({ ...book, vsRoster }, 'cat', sheet, null)
      expect(described?.abilities).toContainEqual(expect.objectContaining({ name: 'Death in the Dark', kind: 'upgrade' }))
    },
  )

  it('classifies game-system rules linked by a datasheet as core abilities', () => {
    const loaded = shelfOf({
      sharedRules: [{ id: 'faction-rule', name: 'Faction rule', description: 'Faction text.' }],
      selectionEntries: [
        {
          id: 'unit',
          name: 'Unit',
          type: 'unit',
          infoLinks: [
            { id: 'core-link', targetId: 'core-rule', name: 'Core rule', type: 'rule' },
            { id: 'faction-link', targetId: 'faction-rule', name: 'Faction rule', type: 'rule' },
          ],
        },
      ],
    })
    loaded.index.rules.set('core-rule', { id: 'core-rule', name: 'Core rule', description: 'Core text.' })
    loaded.index.ruleCatalogueOf.set('core-rule', 'gs')

    expect(datasheetIn(loaded, 'cat', 'unit')?.abilities.map(({ name, kind }) => [name, kind])).toEqual([
      ['Core rule', 'core'],
      ['Faction rule', 'faction'],
    ])
  })

  it('hides core abilities that require an attachment when no attachment is present', () => {
    const loaded = shelfOf({
      selectionEntries: [
        {
          id: 'unit',
          name: 'Unit',
          type: 'unit',
          infoLinks: [
            {
              id: 'conditional-link',
              targetId: 'core-rule',
              name: 'Conditional rule',
              type: 'rule',
              modifiers: [
                {
                  type: 'set',
                  field: 'hidden',
                  value: true,
                  conditions: [{ type: 'lessThan', field: 'associations', scope: 'self', childId: 'leader', value: 1 }],
                },
              ],
            },
          ],
        },
      ],
    })
    loaded.index.rules.set('core-rule', { id: 'core-rule', name: 'Conditional rule', description: 'Conditional text.' })
    loaded.index.ruleCatalogueOf.set('core-rule', 'gs')

    expect(datasheetIn(loaded, 'cat', 'unit')?.abilities).toEqual([])
    expect(abilityNamesIn(loaded, 'cat', 'unit')).toEqual([])
  })

  it('lists the choices available on a datasheet as wargear options', () => {
    const book = bookOf({
      selectionEntries: [
        {
          id: 'unit',
          name: 'Unit',
          type: 'unit',
          selectionEntryGroups: [
            {
              id: 'weapons',
              name: 'Weapons',
              constraints: [{ id: 'weapons-max', type: 'max', scope: 'parent', field: 'selections', value: 1 }],
              selectionEntries: [
                { id: 'rifle', name: 'Rifle', type: 'upgrade' },
                { id: 'pistol', name: 'Pistol', type: 'upgrade' },
              ],
            },
          ],
        },
      ],
    })

    expect(datasheetIn(book, 'cat', 'unit')?.wargearOptions).toEqual(['**Weapons:** Rifle; Pistol.'])
  })

  it('applies values appended to core rule names', () => {
    const book = bookOf({
      sharedRules: [
        { id: 'feel-no-pain', name: 'Feel No Pain', description: 'Ignore wounds.' },
        { id: 'deadly-demise', name: 'Deadly Demise', description: 'Explode.' },
      ],
      selectionEntries: [
        {
          id: 'ctan',
          name: "C'tan Shard",
          type: 'model',
          infoLinks: [
            {
              id: 'feel-no-pain-link',
              targetId: 'feel-no-pain',
              name: 'Feel No Pain',
              type: 'rule',
              modifiers: [{ type: 'append', field: 'name', value: '5+' }],
            },
            {
              id: 'deadly-demise-link',
              targetId: 'deadly-demise',
              name: 'Deadly Demise',
              type: 'rule',
              modifiers: [{ type: 'append', field: 'name', value: 'D6' }],
            },
          ],
        },
      ],
    })

    expect(datasheetIn(book, 'cat', 'ctan')?.abilities.map((rule) => rule.name)).toEqual(['Feel No Pain 5+', 'Deadly Demise D6'])
  })

  it('keeps an upgrade name when its embedded ability has a different title', () => {
    const book = bookOf({
      selectionEntries: [
        {
          id: 'deceiver',
          name: "C'tan Shard of the Deceiver",
          type: 'model',
          selectionEntries: [
            {
              id: 'matrix',
              name: 'Singularity Matrix',
              type: 'upgrade',
              profiles: [ability('deceit', 'Lord of Deceit (Aura)')],
            },
          ],
        },
      ],
    })

    expect(datasheetIn(book, 'cat', 'deceiver')?.abilities[0]).toMatchObject({
      name: 'Lord of Deceit (Aura)',
      source: 'Singularity Matrix',
    })
  })

  it('keeps definitions for linked weapon keywords', () => {
    const book = bookOf({
      sharedRules: [{ id: 'devastating', name: 'Devastating Wounds', description: 'Critical wounds inflict mortal wounds.' }],
      sharedSelectionEntries: [
        {
          id: 'blade',
          name: 'Blade',
          type: 'upgrade',
          infoLinks: [{ id: 'devastating-link', targetId: 'devastating', name: 'Devastating Wounds', type: 'rule' }],
          profiles: [
            {
              id: 'blade-profile',
              name: 'Blade',
              typeName: 'Melee Weapons',
              characteristics: [{ name: 'Keywords', $text: 'Devastating Wounds' }],
            },
          ],
        },
      ],
      selectionEntries: [
        {
          id: 'lord',
          name: 'Lord',
          type: 'model',
          entryLinks: [{ id: 'blade-link', targetId: 'blade', name: 'Blade', type: 'selectionEntry' }],
        },
      ],
    })

    expect(datasheetIn(book, 'cat', 'lord')?.keywordRules).toEqual([
      { name: 'Devastating Wounds', description: 'Critical wounds inflict mortal wounds.' },
    ])
  })

  it('finds rule definitions referenced by catalogue formatting', () => {
    const book = bookOf({
      sharedRules: [
        { id: 'feel-no-pain', name: 'Feel No Pain', description: 'Ignore lost wounds.' },
        { id: 'lethal-hits', name: 'Lethal Hits', description: 'Critical hits wound automatically.' },
      ],
    })
    expect(rulesReferencedIn(book, ['This model has **Feel No Pain 4+**, [LETHAL HITS] and ^^**VEHICLE^^**.'])).toEqual([
      { name: 'Feel No Pain', description: 'Ignore lost wounds.' },
      { name: 'Lethal Hits', description: 'Critical hits wound automatically.' },
    ])
  })

  it('describes a spaced Twin Linked weapon keyword with the hyphenated rule', () => {
    const book = bookOf({
      sharedRules: [{ id: 'twin-linked', name: 'Twin-linked', description: 'You can re-roll the wound roll.' }],
      selectionEntries: [
        {
          id: 'venom',
          name: 'Venom',
          type: 'unit',
          profiles: [
            {
              id: 'rifle',
              name: 'Twin splinter rifle',
              typeName: 'Ranged Weapons',
              characteristics: [{ name: 'Keywords', typeId: 'keywords', $text: 'Twin Linked' }],
            },
          ],
        },
      ],
    })

    expect(describeDatasheetAbilities(book, 'cat', datasheetIn(book, 'cat', 'venom'), null)?.keywordRules).toEqual([
      { name: 'Twin-linked', description: 'You can re-roll the wound roll.' },
    ])
  })

  it('names the rules a wordless ability’s VS Data record references', () => {
    const book = bookOf({
      sharedRules: [{ id: 'lethal', name: 'Lethal Hits', description: 'Critical hits wound automatically.' }],
      selectionEntries: [{ id: 'unit', name: 'Unit', type: 'unit' }],
    })
    const sheet = {
      ...datasheetIn(book, 'cat', 'unit')!,
      abilities: [{ id: 'hunters', name: 'Hunters', description: null, kind: 'datasheet' as const, vsDataId: 'host.hunters' }],
    }
    const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
    const vsRoster = {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: { faction: { host: record('Host', {}) } },
        },
        { books: { cat: 'host' }, detachments: {}, units: {}, enhancements: {} },
        null,
        () => undefined,
      ),
      facts: { 'ability:host.hunters': { references: ['Lethal Hits'] } },
    }
    expect(describeDatasheetAbilities({ ...book, vsRoster }, 'cat', sheet, null)?.keywordRules).toEqual([
      { name: 'Lethal Hits', description: 'Critical hits wound automatically.' },
    ])
  })

  // A text many sheets share joins no one record, so its words alone would name none of the rules each sheet's record does.
  // A row states only the rule its name leads with, whole or before a colon or a qualifier: Blastmaster references Blast.
  it('names the rules a worded ability’s own VS Data record references, but not the one its name states', () => {
    const book = bookOf({
      sharedRules: [
        { id: 'pistol', name: 'Pistol', description: 'Shoot while in Engagement Range.' },
        { id: 'damaged', name: 'Damaged', description: 'Worse while wounded.' },
        { id: 'stealth', name: 'Stealth', description: 'Harder to hit.' },
        { id: 'demise', name: 'Deadly Demise', description: 'Explodes when destroyed.' },
        { id: 'blast', name: 'Blast', description: 'More attacks against big units.' },
      ],
      selectionEntries: [{ id: 'unit', name: 'Unit', type: 'unit' }],
    })
    const sheet = {
      ...datasheetIn(book, 'cat', 'unit')!,
      abilities: [
        { id: 'fort', name: 'Fortification', description: 'Its own words.', kind: 'datasheet' as const, vsDataId: 'host.fort' },
        { id: 'hurt', name: 'Damaged: 1-5 wounds remaining', description: 'Its words.', kind: 'datasheet' as const, vsDataId: 'host.hurt' },
        { id: 'hide', name: 'Stealth', description: 'Its words.', kind: 'datasheet' as const, vsDataId: 'host.hide' },
        { id: 'boom', name: 'Deadly Demise D3', description: 'Its words.', kind: 'datasheet' as const, vsDataId: 'host.boom' },
        { id: 'gun', name: 'Blastmaster', description: 'Its words.', kind: 'datasheet' as const, vsDataId: 'host.gun' },
      ],
    }
    const vsRoster = {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: { faction: { host: { name: 'Host', data: { formatVersion: 2 } } } },
        },
        { books: { cat: 'host' }, detachments: {}, units: {}, enhancements: {} },
        null,
        () => undefined,
      ),
      facts: {
        'ability:host.fort': { references: ['Pistol'] },
        'ability:host.hurt': { references: ['Damaged'] },
        'ability:host.hide': { references: ['Stealth'] },
        'ability:host.boom': { references: ['Deadly Demise'] },
        'ability:host.gun': { references: ['Blast'] },
      },
    }
    expect(describeDatasheetAbilities({ ...book, vsRoster }, 'cat', sheet, null)?.keywordRules).toEqual([
      { name: 'Pistol', description: 'Shoot while in Engagement Range.' },
      { name: 'Blast', description: 'More attacks against big units.' },
    ])
  })

  it('describes a granted core ability from its parameterized rule definition', () => {
    const book = bookOf({
      sharedRules: [{ id: 'fnp', name: 'Feel No Pain', description: 'Ignore lost wounds.' }],
      selectionEntries: [{ id: 'unit', name: 'Unit', type: 'unit' }],
    })
    const sheet = {
      ...datasheetIn(book, 'cat', 'unit')!,
      abilities: [{ id: 'granted:fnp', name: 'Feel No Pain 6+', source: 'Counteragents', description: null, kind: 'core' as const }],
    }
    expect(describeDatasheetAbilities(book, 'cat', sheet, null)?.abilities[0]?.description).toBe('Ignore lost wounds.')
  })

  // The simulator applies a Feel No Pain chip only by its bare name, so one an unchosen option gives must not carry it.
  it('shows a Feel No Pain its own rule gives its unit always under its bare name, and one only an option gives as chosen', () => {
    const ward = 'This model’s unit has the Feel No Pain 4+ ability.'
    const icons = 'Pick an icon: while Rally Icon is chosen, units nearby have the Feel No Pain 6+ ability.'
    const book = bookWithFacts(
      {
        selectionEntries: [
          {
            id: 'saint',
            name: 'Saint',
            type: 'model',
            profiles: [
              { id: 'ward', name: 'Ward', typeName: 'Abilities', characteristics: [{ name: 'Description', $text: ward }] },
              { id: 'icons', name: 'Icons', typeName: 'Abilities', characteristics: [{ name: 'Description', $text: icons }] },
            ],
          },
        ],
      },
      {
        [ward]: { grants: { abilities: [{ ability: 'Feel No Pain 4+', to: 'unit', named: true }] } },
        [icons]: {
          grants: { abilities: [{ ability: 'Feel No Pain 6+', to: 'unit', named: true, option: 'Rally Icon', conditional: true }] },
        },
      },
    )
    const granted = datasheetIn(book, 'cat', 'saint', { selections: [{ id: 'saint' }], unitSelectionIndex: 0 })?.abilities.filter((shown) =>
      shown.id.startsWith('granted:'),
    )
    expect(granted).toEqual([
      { id: 'granted:ward', name: 'Feel No Pain 4+', source: 'Ward', description: null, kind: 'core' },
      {
        id: 'granted:icons',
        name: 'Feel No Pain 6+*',
        source: 'Icons',
        description: null,
        kind: 'core',
        condition: 'while Rally Icon is chosen',
      },
    ])
    // Parity with the catalogue leaves the chosen-only chip off the default datasheet, never the standing one.
    expect(granted?.filter(heldOnlyWhileChosen).map((shown) => shown.name)).toEqual(['Feel No Pain 6+*'])
  })

  // Two datasheets can print one text for different records, as a Bannernob's Waaagh! Banner prints the words of the
  // World Eaters' Blessings of Khorne: each profile reads its own record, by its id, never the one its words join.
  it("reads a profile's facts by its id, not by the words another datasheet's record prints alike", () => {
    const words = 'This model’s unit has the Feel No Pain 5+ ability.'
    const unit = (id: string, profile: string) => ({
      id,
      name: id,
      type: 'model' as const,
      profiles: [{ id: profile, name: 'Banner', typeName: 'Abilities', characteristics: [{ name: 'Description', $text: words }] }],
    })
    const book = bookWithFacts(
      { selectionEntries: [unit('berzerker', 'blessings'), unit('bannernob', 'banner')] },
      { [words]: { grants: { abilities: [{ ability: 'Feel No Pain 5+', to: 'unit', named: true }] } } },
      { banner: {} },
    )
    const granted = (entry: string) =>
      datasheetIn(book, 'cat', entry, { selections: [{ id: entry }], unitSelectionIndex: 0 })
        ?.abilities.filter((shown) => shown.id.startsWith('granted:'))
        .map((shown) => shown.name)

    expect(granted('berzerker')).toEqual(['Feel No Pain 5+'])
    expect(granted('bannernob')).toEqual([])
  })

  // Deadly Demise holds model by model, so the models bearing what gives it have it though the rest do not, while Stealth
  // holds for a unit only where every model has it (#3246).
  it('shows a per-model ability only some models bear as theirs alone, and a unit-wide one only once every model bears it', () => {
    const mantle = 'The bearer has the Stealth and Deadly Demise D3 abilities.'
    const book = bookWithFacts(
      {
        selectionEntries: [
          {
            id: 'pack',
            name: 'Pack',
            type: 'unit',
            selectionEntries: [
              {
                id: 'hound',
                name: 'Hound',
                type: 'model',
                selectionEntries: [
                  {
                    id: 'mantle',
                    name: 'Mantle',
                    type: 'upgrade',
                    profiles: [
                      {
                        id: 'mantle-rule',
                        name: 'Mantle',
                        typeName: 'Abilities',
                        characteristics: [{ name: 'Description', $text: mantle }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        [mantle]: {
          grants: {
            abilities: [
              { ability: 'Stealth', to: 'bearer', named: true },
              { ability: 'Deadly Demise D3', to: 'bearer', named: true },
            ],
          },
        },
      },
    )
    const granted = (hounds: { id: string; count?: number; selections?: { id: string; count?: number }[] }[]) =>
      datasheetIn(book, 'cat', 'pack', { selections: [{ id: 'pack', selections: hounds }], unitSelectionIndex: 0 })?.abilities.flatMap(
        (shown) => (shown.id.startsWith('granted:') ? [{ name: shown.name, condition: shown.condition }] : []),
      )

    expect(
      granted([
        { id: 'hound', count: 2 },
        { id: 'hound', selections: [{ id: 'mantle' }] },
      ]),
    ).toEqual([{ name: 'Deadly Demise D3', condition: 'on 1 of 3 models' }])
    expect(granted([{ id: 'hound', count: 3, selections: [{ id: 'mantle', count: 3 }] }])).toEqual([
      { name: 'Stealth', condition: undefined },
      { name: 'Deadly Demise D3', condition: undefined },
    ])
  })

  // A Marker Drone gives its unit the MARKERLIGHT keyword, which has no ability text of its own to show.
  it('shows a keyword wargear grants among the keywords, not as an ability', () => {
    const drone = "The bearer's unit has the MARKERLIGHT keyword."
    const book = bookWithFacts(
      {
        selectionEntries: [
          {
            id: 'suits',
            name: 'Suits',
            type: 'unit',
            selectionEntries: [
              {
                id: 'drone',
                name: 'Drone',
                type: 'upgrade',
                profiles: [
                  { id: 'drone-rule', name: 'Drone', typeName: 'Abilities', characteristics: [{ name: 'Description', $text: drone }] },
                ],
              },
            ],
          },
        ],
      },
      { [drone]: { grants: { keywords: [{ keyword: 'MARKERLIGHT', to: 'unit' }] } } },
    )
    const sheet = datasheetIn(book, 'cat', 'suits', { selections: [{ id: 'suits', selections: [{ id: 'drone' }] }], unitSelectionIndex: 0 })

    expect(sheet?.abilities.filter((shown) => shown.id.startsWith('granted:'))).toEqual([])
    expect(sheet?.keywords).toContain('Markerlight')
    expect(sheet?.grantedKeywords).toEqual([{ keyword: 'Markerlight', sources: ['Drone'] }])
  })

  /**
   * A keyword a detachment upgrade appends to a weapon arrives as a bare word: the
   * entry that printed the profile links the rules it was printed with, and nothing
   * links the one that was added. Without looking it up by name, [ASSAULT] on a
   * modified profile is the only keyword on screen a player cannot read.
   */
  it('describes a weapon keyword an upgrade added rather than the datasheet printed', () => {
    const book = bookOf({
      sharedRules: [
        { id: 'assault', name: 'Assault', description: 'Can be shot with after Advancing.' },
        { id: 'lethal', name: 'Lethal Hits', description: 'Critical hits wound automatically.' },
      ],
      selectionEntries: [
        {
          id: 'destroyers',
          name: 'Destroyers',
          type: 'unit',
          profiles: [
            {
              id: 'cannon',
              name: 'Gauss cannon',
              typeName: 'Ranged Weapons',
              characteristics: [{ name: 'Keywords', typeId: 'keywords', $text: 'Lethal Hits' }],
            },
          ],
          selectionEntryGroups: [
            {
              id: 'upgrades',
              name: 'Enhancements',
              selectionEntries: [
                {
                  id: 'madness',
                  name: 'Deepening Madness',
                  type: 'upgrade',
                  modifiers: [
                    {
                      type: 'append' as const,
                      value: 'Assault',
                      field: 'keywords',
                      join: ', ',
                      scope: 'parent',
                      affects: 'self.entries.group.recursive.profiles.Ranged Weapons',
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })
    const selections = [{ id: 'destroyers', selections: [{ id: 'upgrades', selections: [{ id: 'madness' }] }] }]
    const sheet = datasheetIn(book, 'cat', 'destroyers', { selections, unitSelectionIndex: 0 })

    expect(sheet?.profiles[0]?.values).toEqual([
      { name: 'Keywords', value: 'Lethal Hits, Assault', baseValue: 'Lethal Hits', modifiers: ['Deepening Madness'] },
    ])
    // The datasheet itself links neither rule, so both are found by name.
    expect(sheet?.keywordRules).toEqual([])
    expect(describeDatasheetAbilities(book, 'cat', sheet, null)?.keywordRules).toEqual([
      { name: 'Assault', description: 'Can be shot with after Advancing.' },
      { name: 'Lethal Hits', description: 'Critical hits wound automatically.' },
    ])
  })
})

describe('the abilities a rules version’s VS Data release replaces or adds', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const successor = 'host.lord.tactical-leader'
  const commander = 'shared.strategic-commander'
  const own = 'host.overlord.tactical-leader'
  const kept = 'host.overlord.my-will-be-done'
  const pact = 'host.pact-of-blood'
  const oath = 'host.blood-oath'
  // An army rule that holds only in another faction's army, and one whose alert a rule the Lord prints already gives.
  const foreign = 'other.blessings'
  const cry = 'host.war-cry'
  const command = { moment: 'phase-start' as const, phase: 'command' as const, turn: 'either' as const }
  const book = {
    ...bookOf({
      rules: [{ id: 'oath-rule', name: 'Blood Oath', description: 'Printed by BSData.' }],
      selectionEntries: [
        { id: 'lord', name: 'Lord', type: 'unit', profiles: [ability('grand', 'Grand Strategist')] },
        {
          id: 'overlord',
          name: 'Overlord',
          type: 'unit',
          profiles: [ability('will', 'My Will Be Done')],
          infoLinks: [{ id: 'oath-link', name: 'Blood Oath', type: 'rule', targetId: 'oath-rule' }],
        },
      ],
    }),
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            // A Detachment of its own lets VS Data place the book, so it knows the Army Factions its lists can take.
            detachment: { 'host.warband': record('Warband', { faction: 'host' }) },
            unit: {
              // VS Data gives the Lord an army rule BSData doesn't print, and the Overlord one BSData prints.
              'host.lord': record('Lord', {
                faction: 'host',
                factionKeywords: ['HOST'],
                keywords: ['CHARACTER'],
                sizes: [1],
                armyRules: [pact, commander, foreign, cry],
              }),
              'host.overlord': record('Overlord', {
                faction: 'host',
                keywords: ['CHARACTER'],
                sizes: [1],
                abilities: [own],
                armyRules: [oath],
              }),
            },
          },
        },
        { books: { cat: 'host' }, detachments: {}, units: { lord: 'host.lord', overlord: 'host.overlord' }, enhancements: {} },
        null,
        () => 'Lord',
      ),
      // BSData's Grand Strategist is aliased on the record the release retires into Tactical Leader. The Overlord's own
      // Tactical Leader stands beside My Will Be Done, which the release keeps for an upgrade.
      abilities: {
        records: { byId: { grand: `ability:${successor}`, will: `ability:${kept}` }, bySheet: {} },
        names: {
          [successor]: 'Tactical Leader',
          [commander]: 'Strategic Commander',
          [own]: 'Tactical Leader',
          [kept]: 'My Will Be Done',
          [pact]: 'Pact of Blood',
          [oath]: 'Blood Oath',
          [foreign]: 'Blessings',
          [cry]: 'War Cry',
        },
        successors: [successor],
        unitRules: { 'host.lord': [commander] },
      },
      facts: {
        [`ability:${successor}`]: { reminder: { timings: [command] } },
        [`ability:${foreign}`]: { armyFaction: 'OTHER' },
        [`ability:${cry}`]: { reminder: { timings: [command] }, references: ['Tactical Leader'] },
      },
    },
  }

  const rows = (entryId = 'lord') =>
    datasheetIn(book, 'cat', entryId)?.abilities.map(({ id, name, kind, vsDataId }) => ({ id, name, kind, vsDataId }))

  it('shows a replaced ability under its successor’s name, read by its record', () =>
    expect(rows()).toContainEqual({ id: 'grand', name: 'Tactical Leader', kind: 'datasheet', vsDataId: successor }))

  it('adds a shared rule the release gives the unit as a faction ability', () =>
    expect(rows()).toContainEqual({ id: `vs:${commander}`, name: 'Strategic Commander', kind: 'faction', vsDataId: commander }))

  // Not Blessings, which holds only in another army, nor War Cry, whose alert Tactical Leader already gives.
  it('adds an army rule the unit carries that the datasheet doesn’t print as a faction ability, once', () =>
    expect(rows()?.filter(({ kind }) => kind === 'faction')).toEqual([
      { id: `vs:${commander}`, name: 'Strategic Commander', kind: 'faction', vsDataId: commander },
      { id: `vs:${pact}`, name: 'Pact of Blood', kind: 'faction', vsDataId: pact },
    ]))

  it('adds the unit’s own record of a successor rule beside the ability the release keeps', () =>
    expect(rows('overlord')?.filter(({ kind }) => kind === 'datasheet')).toEqual([
      { id: 'will', name: 'My Will Be Done', kind: 'datasheet', vsDataId: undefined },
      { id: `vs:${own}`, name: 'Tactical Leader', kind: 'datasheet', vsDataId: own },
    ]))

  it('adds no copy of an army rule the datasheet prints', () =>
    expect(rows('overlord')?.filter(({ kind }) => kind === 'faction')).toEqual([
      { id: 'oath-link', name: 'Blood Oath', kind: 'faction', vsDataId: undefined },
    ]))
})

describe('the characteristics a VS pick’s wargear changes', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const shield = 'host.captain.relic-shield'
  const bookWith = (entry: Record<string, unknown> = {}, line = 'Captain') => ({
    ...bookOf({
      selectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'unit',
          ...entry,
          profiles: [
            { id: 'captain-line', name: line, typeName: 'Unit', characteristics: [{ name: 'W', typeId: 'w', $text: '5' }] },
            { ...ability('shield', 'Relic Shield (Captain)'), modifiers: [{ type: 'set' as const, field: 'hidden', value: true }] },
          ],
        },
      ],
    }),
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            unit: { 'host.captain': record('Captain', { faction: 'host', keywords: ['CHARACTER'], sizes: [1] }) },
            model: { 'host.captain.captain': record('Captain', { unit: 'host.captain', min: 1, max: 1, wargear: { [shield]: 1 } }) },
            wargear: {
              [shield]: record('Relic Shield', { rules: [shield] }),
              'host.captain.storm-shield': record('Storm Shield', {}),
              'host.captain.thunder-hammer': record('Thunder Hammer', {}),
              'host.captain.relic-shield-and-thunder-hammer': record('Relic Shield and Thunder Hammer', {
                includes: { [shield]: 1, 'host.captain.thunder-hammer': 1 },
              }),
            },
            'roster-option': {
              'host.captain.shield-swap': record('Shield swap', {
                unit: 'host.captain',
                carrier: 'host.captain.captain',
                choices: ['host.captain.storm-shield'],
                choose: { min: 0, max: 1 },
                per: 'carrier',
                replaces: { [shield]: 1 },
              }),
              // A bundle still holding the shield, so it takes nothing of the shield's from its bearer.
              'host.captain.hammer-swap': record('Hammer swap', {
                unit: 'host.captain',
                carrier: 'host.captain.captain',
                choices: ['host.captain.relic-shield-and-thunder-hammer'],
                choose: { min: 0, max: 1 },
                per: 'carrier',
                replaces: { [shield]: 1 },
              }),
              'host.captain.spare-shield': record('Spare shield', {
                unit: 'host.captain',
                carrier: 'host.captain.captain',
                choices: [shield],
                choose: { min: 0, max: 1 },
                per: 'carrier',
              }),
            },
          },
        },
        { books: { cat: 'host' }, detachments: {}, units: { captain: 'host.captain' }, enhancements: {} },
        null,
        () => 'Captain',
      ),
      facts: { [`ability:${shield}`]: { characteristics: [{ kind: 'wounds' as const, add: 1, bearerOnly: true as const }] } },
      abilities: { records: { byId: { shield: `ability:${shield}` }, bySheet: {} }, names: { [shield]: 'Relic Shield' } },
    },
  })
  const book = bookWith()
  const captainLine = (
    shelf: ReturnType<typeof bookWith>,
    selections: unknown[] = [{ id: 'captain' }],
    options: Record<string, Record<string, number>> = {},
  ) =>
    datasheetIn(shelf, 'cat', 'captain', {
      selections: selections as never,
      unitSelectionIndex: 0,
      vsAtSelection: { 0: { unit: 'host.captain', models: {}, options } },
    })?.profiles.find((profile) => profile.type === 'Unit')?.values

  it('credits a change a hidden profile stands for under the name the sheet adds the ability by', () =>
    expect(captainLine(book)).toEqual([{ name: 'W', value: '6', baseValue: '5', modifiers: ['Relic Shield'] }]))

  it('adds a bearer’s change once for each copy it carries, as a second Relic Shield gives a second wound', () =>
    expect(captainLine(book, undefined, { 'host.captain.spare-shield': { [shield]: 1 } })).toEqual([
      { name: 'W', value: '7', baseValue: '5', modifiers: ['Relic Shield'] },
    ]))

  const annotatedFor = (piece: string) =>
    captainLine(
      bookWith({
        selectionEntries: [
          {
            id: 'piece-entry',
            name: piece,
            type: 'upgrade',
            modifiers: [{ type: 'set' as const, value: piece, field: 'annotation', scope: 'parent', affects: 'self.profiles.Unit' }],
          },
        ],
      }),
      [{ id: 'captain', selections: [{ id: 'piece-entry' }] }],
    )

  it('keeps a bearer’s change off a line annotated for a piece taken in place of its own', () =>
    expect(annotatedFor('Storm shield')).toEqual([{ name: 'W', value: '5' }]))

  it('keeps a bearer’s change on a line annotated for a piece beside its own', () =>
    expect(annotatedFor('Burrowing claws')).toEqual([{ name: 'W', value: '6', baseValue: '5', modifiers: ['Relic Shield'] }]))

  it('keeps a bearer’s change on a line annotated for a bundle holding its own piece', () =>
    expect(annotatedFor('Relic Shield and Thunder Hammer')).toEqual([
      { name: 'W', value: '6', baseValue: '5', modifiers: ['Relic Shield'] },
    ]))

  it('changes a line the catalogue renames for the bearer, by the name it prints', () =>
    expect(
      captainLine(
        bookWith(
          {
            selectionEntries: [
              {
                id: 'rank-entry',
                name: 'Rank',
                type: 'upgrade',
                modifiers: [{ type: 'set' as const, value: 'Captain', field: 'name', scope: 'parent', affects: 'self.profiles.Unit' }],
              },
            ],
          },
          'Veteran',
        ),
        [{ id: 'captain', selections: [{ id: 'rank-entry' }] }],
      ),
    ).toEqual([{ name: 'W', value: '6', baseValue: '5', modifiers: ['Relic Shield'] }]))

  const catalogueShield = bookWith({
    selectionEntries: [
      {
        id: 'shield-entry',
        name: 'Relic shield',
        type: 'upgrade',
        modifiers: [{ type: 'increment' as const, value: 1, field: 'w', scope: 'parent', affects: 'self.profiles.Unit' }],
      },
    ],
  })

  it('changes a VS pick’s characteristic as VS Data states, never by the catalogue’s modifier for the piece', () =>
    expect(captainLine(catalogueShield, [{ id: 'captain', selections: [{ id: 'shield-entry' }] }])).toEqual([
      { name: 'W', value: '6', baseValue: '5', modifiers: ['Relic Shield'] },
    ]))

  it('changes a catalogue pick’s characteristic by the catalogue’s modifier', () =>
    expect(
      datasheetIn(catalogueShield, 'cat', 'captain', {
        selections: [{ id: 'captain', selections: [{ id: 'shield-entry' }] }] as never,
        unitSelectionIndex: 0,
      })?.profiles.find((profile) => profile.type === 'Unit')?.values,
    ).toEqual([{ name: 'W', value: '6', baseValue: '5', modifiers: ['Relic shield'] }]))

  // An Impulsor's loadout printed its Orbital Comms Array twice: the catalogue's tagged profile and VS Data's plain rule.
  it('offers no VS Data copy of a wargear rule the catalogue prints under a tag for the same record', () => {
    const tagged = bookWith({
      selectionEntries: [{ id: 'aura-entry', name: 'Relic Shield', type: 'upgrade', profiles: [ability('aura', 'Relic Shield [Aura]')] }],
    })
    const { records } = tagged.vsRoster.abilities
    records.byId = { ...records.byId, aura: `ability:${shield}` } as typeof records.byId
    expect(
      datasheetIn(tagged, 'cat', 'captain', {
        selections: [{ id: 'captain' }] as never,
        unitSelectionIndex: 0,
        vsAtSelection: { 0: { unit: 'host.captain', models: {}, options: {} } },
        everyWargearAbility: true,
      })
        ?.abilities.filter((shown) => shown.kind === 'wargear')
        .map(({ name }) => name),
    ).toEqual(['Relic Shield [Aura]'])
  })
})

describe('the weapon and characteristic changes VS Data shows for a VS pick', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const icon = 'host.squad.icon'
  const allegiance = 'host.prince.allegiance'
  const craft = 'host.cadre.craft'
  const synapse = 'host.synapse'
  // An army rule of another Army Faction, which this list never holds.
  const rival = 'host.rival'
  // As VS Data's effect block states the army rule: +1 Strength in melee always for a SYNAPSE unit, which is in its own
  // Synapse Range, and only within range for any other.
  const synapseBlocks = {
    combat: {
      readings: [
        {
          choices: [{ conditions: [], effects: [{ role: 'attacker', attacks: ['melee'], characteristic: { name: 'strength', add: 1 } }] }],
          default: 1,
        },
        {
          choices: [
            {
              conditions: [{ kind: 'stated', label: 'Within Synapse Range' }],
              effects: [{ role: 'attacker', attacks: ['melee'], characteristic: { name: 'strength', add: 1 } }],
            },
          ],
          default: 0,
        },
      ],
      trees: [[{ ask: { unitHas: 'SYNAPSE' }, yes: 1, no: 2 }, { reading: 0 }, { reading: 1 }]],
      contexts: { 'own.many.known': 0, 'army.many.known': 0 },
    },
  }
  const mistshield = 'host.band.mistshield'
  const rage = 'host.spawn.rage'
  const field = 'host.jet.field'
  const vanes = 'host.blade.vanes'
  const bladeVanes = 'host.tombs.vanes'
  const ankh = 'host.lord.ankh'
  const helm = 'host.chief.helm'
  const precision = 'host.chief.precision'
  const blessed = 'host.herald.blessed'
  const wrath = 'host.chief.wrath'
  const oath = 'host.chief.oath'
  const focus = 'host.captain.focus'
  const swift = 'host.captain.swift'
  const banner = 'host.riders.banner'
  const weaponOf = (id: string, name: string, typeName: string, keywords: string, attacks = '3') => ({
    id,
    name,
    type: 'upgrade' as const,
    profiles: [
      {
        id: `${id}-profile`,
        name,
        typeName,
        characteristics: [
          { name: 'Range', typeId: 'range', $text: typeName === 'Melee Weapons' ? 'Melee' : '18"' },
          { name: 'A', typeId: 'a', $text: attacks },
          { name: 'S', typeId: 's', $text: '4' },
          { name: 'Keywords', typeId: 'keywords', $text: keywords },
        ],
      },
    ],
  })
  /** A weapon every model of its kind carries, which a built pick selects. */
  const held = (weapon: ReturnType<typeof weaponOf>) => ({
    ...weapon,
    constraints: [{ id: `${weapon.id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }],
  })
  const modelOf = (id: string, name: string, weapons: ReturnType<typeof weaponOf>[], keywords: string[] = []) => ({
    id,
    name,
    type: 'model' as const,
    constraints: [{ id: `${id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }],
    categoryLinks: keywords.map((keyword) => ({ id: `${id}-${keyword}`, targetId: `keyword-${keyword}`, name: keyword })),
    profiles: [{ id: `${id}-line`, name, typeName: 'Unit', characteristics: [{ name: 'T', typeId: 't', $text: '5' }] }],
    selectionEntries: weapons,
  })
  const book = bookOf({
    categoryEntries: ['character', 'battlesuit'].map((keyword) => ({ id: `keyword-${keyword}`, name: keyword })),
    sharedSelectionEntries: [
      {
        id: 'detachment',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'cadre', name: 'Prototype Cadre', type: 'upgrade' }] },
        ],
      },
    ],
    selectionEntries: [
      {
        id: 'squad',
        name: 'Squad',
        type: 'unit',
        selectionEntries: [
          modelOf('marine', 'Marine', [weaponOf('boltgun', 'Boltgun', 'Ranged Weapons', 'Rapid Fire 1')]),
          modelOf('sorcerer', 'Sorcerer', [weaponOf('pistol', 'Pistol', 'Ranged Weapons', 'Pistol')], ['character']),
        ],
      },
      {
        id: 'prince',
        name: 'Prince',
        type: 'unit',
        selectionEntries: [
          modelOf('prince-model', 'Prince', [
            weaponOf('blades', '➤ Hellforged blades - strike', 'Melee Weapons', ''),
            weaponOf('cannon', 'Cannon', 'Ranged Weapons', ''),
          ]),
        ],
      },
      {
        id: 'suit',
        name: 'Suit',
        type: 'unit',
        categoryLinks: [{ id: 'suit-battlesuit', targetId: 'keyword-battlesuit', name: 'battlesuit' }],
        selectionEntries: [modelOf('suit-model', 'Suit', [weaponOf('burst', 'Burst cannon', 'Ranged Weapons', '')])],
      },
      {
        id: 'tyrant',
        name: 'Tyrant',
        type: 'unit',
        categoryLinks: [{ id: 'tyrant-synapse', targetId: 'keyword-synapse', name: 'synapse' }],
        selectionEntries: [modelOf('tyrant-model', 'Tyrant', [weaponOf('talons', 'Talons', 'Melee Weapons', '')])],
      },
      {
        id: 'stranger',
        name: 'Stranger',
        type: 'unit',
        categoryLinks: [{ id: 'stranger-synapse', targetId: 'keyword-synapse', name: 'synapse' }],
        selectionEntries: [modelOf('stranger-model', 'Stranger', [weaponOf('stranger-talons', 'Talons', 'Melee Weapons', '')])],
      },
      {
        id: 'hive',
        name: 'Hive',
        type: 'unit',
        categoryLinks: [{ id: 'hive-synapse', targetId: 'keyword-synapse', name: 'synapse' }],
        selectionEntries: [modelOf('hive-model', 'Hive', [weaponOf('hive-talons', 'Talons', 'Melee Weapons', '')])],
      },
      {
        id: 'guard',
        name: 'Guard',
        type: 'unit',
        selectionEntries: [
          modelOf('guard-model', 'Guard', [held(weaponOf('guard-rifle', 'Guard rifle', 'Ranged Weapons', 'Sustained Hits 2'))]),
        ],
      },
      {
        // A leader the catalogue builds, as a saved list still fields some, whose save reaches the unit it is attached to.
        id: 'warden',
        name: 'Warden',
        type: 'unit',
        modifiers: [{ type: 'set' as const, field: 'insv', value: '4+', affects: 'self.entries.group.recursive.profiles.Unit' }],
        selectionEntries: [modelOf('warden-model', 'Warden', [])],
      },
      {
        id: 'riders',
        name: 'Riders',
        type: 'unit',
        profiles: [{ id: 'riders-line', name: 'Riders', typeName: 'Unit', characteristics: [{ name: 'OC', typeId: 'oc', $text: '2' }] }],
      },
      {
        id: 'mob',
        name: 'Mob',
        type: 'unit',
        profiles: [{ id: 'mob-line', name: 'Mob', typeName: 'Unit', characteristics: [{ name: 'InSv', typeId: 'insv', $text: '5+' }] }],
      },
      {
        id: 'herald',
        name: 'Herald',
        type: 'unit',
        profiles: [
          { id: 'herald-line', name: 'Herald', typeName: 'Unit', characteristics: [{ name: 'InSv', typeId: 'insv', $text: '5+' }] },
        ],
      },
      {
        id: 'chief',
        name: 'Chief',
        type: 'unit',
        selectionEntries: [modelOf('chief-model', 'Chief', [held(weaponOf('chief-sword', 'Chief sword', 'Melee Weapons', ''))])],
      },
      {
        id: 'captain',
        name: 'Captain',
        type: 'unit',
        // The catalogue prints the rule, as a Deathwing Strikemaster's Tactical Precision, which VS Data's record reads.
        profiles: [ability('captain-focus', 'Battle Focus'), ability('captain-swift', 'Swift Assault')],
        selectionEntries: [modelOf('captain-model', 'Captain', [held(weaponOf('captain-sword', 'Captain sword', 'Melee Weapons', ''))])],
      },
      {
        id: 'tombs',
        name: 'Tombs',
        type: 'unit',
        profiles: [
          {
            id: 'tombs-line',
            name: 'Tomb Blade',
            typeName: 'Unit',
            characteristics: [
              { name: 'M', typeId: 'm', $text: '12"' },
              { name: 'Sv', typeId: 'sv', $text: '4+' },
            ],
          },
        ],
      },
      {
        id: 'lord',
        name: 'Lord',
        type: 'unit',
        selectionEntries: [
          modelOf('lord-model', 'Lord', [
            weaponOf('lord-blade', 'Lord blade', 'Melee Weapons', '', '4'),
            // A weapon the lord could take in place of its blade, which the pick does not hold.
            weaponOf('lord-scythe', 'Scythe', 'Melee Weapons', '', '3'),
          ]),
        ],
      },
      {
        id: 'blade',
        name: 'Blade',
        type: 'unit',
        profiles: [{ id: 'blade-line', name: 'Blade', typeName: 'Unit', characteristics: [{ name: 'Sv', typeId: 'sv', $text: '4+' }] }],
      },
      {
        id: 'jet',
        name: 'Jet',
        type: 'unit',
        profiles: [
          {
            id: 'jet-line',
            name: 'Jet',
            typeName: 'Unit',
            characteristics: [
              { name: 'T', typeId: 't', $text: '9' },
              { name: 'InSv', typeId: 'insv', $text: '6+' },
            ],
          },
        ],
      },
      {
        id: 'spawn',
        name: 'Spawn',
        type: 'unit',
        selectionEntries: [
          modelOf('spawn-model', 'Spawn', [
            weaponOf('mutations', 'Hideous mutations', 'Melee Weapons', '', 'D6+4'),
            weaponOf('maws', 'Gaping maws', 'Melee Weapons', '', '2D6'),
            weaponOf('barbs', 'Barbs', 'Melee Weapons', 'Sustained Hits 1', '2'),
          ]),
        ],
      },
      {
        id: 'band',
        name: 'Band',
        type: 'unit',
        // One line the catalogue prints for every model, as the Corsair Voidreavers'.
        profiles: [{ id: 'band-line', name: 'Band', typeName: 'Unit', characteristics: [{ name: 'T', typeId: 't', $text: '3' }] }],
        selectionEntries: [
          { id: 'reaver', name: 'Reaver', type: 'model' as const },
          { id: 'felarch', name: 'Felarch', type: 'model' as const },
        ],
      },
    ],
  })
  const loaded = {
    ...book,
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', { armyRules: [synapse, rival] }), stranger: record('Stranger', {}) },
            detachment: { 'host.cadre': record('Prototype Cadre', { faction: 'host', rules: [craft] }) },
            allegiance: { 'host.khorne': record('Khorne', {}), 'host.nurgle': record('Nurgle', {}) },
            unit: {
              'host.squad': record('Squad', { faction: 'host', keywords: [], sizes: [5] }),
              'host.prince': record('Prince', { faction: 'host', keywords: [], sizes: [1], abilities: [allegiance] }),
              'host.suit': record('Suit', { faction: 'host', keywords: ['BATTLESUIT'], sizes: [1] }),
              // A SYNAPSE unit prints Synapse as its army's rule, which VS Data files apart from its own abilities.
              'host.tyrant': record('Tyrant', { faction: 'host', keywords: ['SYNAPSE'], sizes: [1], armyRules: [synapse] }),
              // A SYNAPSE ally, filed under a faction the book does not own, and one holding Synapse as its own ability.
              'host.stranger': record('Stranger', { faction: 'stranger', keywords: ['SYNAPSE'], sizes: [1] }),
              'host.hive': record('Hive', { faction: 'host', keywords: ['SYNAPSE'], sizes: [1], abilities: [synapse] }),
              'host.band': record('Band', { faction: 'host', keywords: [], sizes: [5] }),
              // A Guard sworn to Khorne is a CHARACTER, as an allegiance makes a unit one.
              'host.guard': record('Guard', {
                faction: 'host',
                keywords: [],
                sizes: [5],
                conditionalKeywords: [{ keywords: ['CHARACTER'], when: { allegiance: 'host.khorne' } }],
                allegiances: [{ choices: ['host.khorne'] }],
              }),
              'host.mob': record('Mob', { faction: 'host', keywords: [], sizes: [5] }),
              'host.riders': record('Riders', { faction: 'host', keywords: [], sizes: [3], abilities: [banner] }),
              'host.herald': record('Herald', { faction: 'host', keywords: ['CHARACTER'], sizes: [1], abilities: [blessed] }),
              'host.chief': record('Chief', { faction: 'host', keywords: ['CHARACTER'], sizes: [1], abilities: [helm, precision, oath] }),
              'host.captain': record('Captain', { faction: 'host', keywords: ['CHARACTER'], sizes: [1], abilities: [focus, swift] }),
              'host.tombs': record('Blades', { faction: 'host', keywords: [], sizes: [3] }),
              'host.lord': record('Lord', { faction: 'host', keywords: [], sizes: [1] }),
              'host.blade': record('Blade', { faction: 'host', keywords: [], sizes: [1] }),
              'host.jet': record('Jet', { faction: 'host', keywords: [], sizes: [1] }),
              'host.spawn': record('Spawn', { faction: 'host', keywords: [], sizes: [1], abilities: [rage] }),
            },
            model: {
              'host.squad.marine': record('Marine', { unit: 'host.squad', min: 4, max: 4, wargear: { 'host.squad.boltgun': 1 } }),
              'host.squad.sorcerer': record('Sorcerer', { unit: 'host.squad', min: 1, max: 1, wargear: { 'host.squad.pistol': 1 } }),
              'host.prince.prince': record('Prince', { unit: 'host.prince', min: 1, max: 1, wargear: {} }),
              'host.suit.suit': record('Suit', { unit: 'host.suit', min: 1, max: 1, wargear: {} }),
              'host.tyrant.tyrant': record('Tyrant', { unit: 'host.tyrant', min: 1, max: 1, wargear: {} }),
              'host.stranger.stranger': record('Stranger', { unit: 'host.stranger', min: 1, max: 1, wargear: {} }),
              'host.hive.hive': record('Hive', { unit: 'host.hive', min: 1, max: 1, wargear: {} }),
              'host.guard.guard': record('Guard', { unit: 'host.guard', min: 5, max: 5, wargear: { 'host.guard.rifle': 1 } }),
              'host.mob.mob': record('Mob', { unit: 'host.mob', min: 5, max: 5, wargear: {} }),
              'host.riders.rider': record('Rider', { unit: 'host.riders', min: 2, max: 2, wargear: {} }),
              'host.riders.ancient': record('Ancient', { unit: 'host.riders', min: 1, max: 1, wargear: {}, keywords: ['ANCIENT'] }),
              'host.herald.herald': record('Herald', { unit: 'host.herald', min: 1, max: 1, wargear: {}, keywords: ['DEMAGOGUE'] }),
              'host.captain.captain': record('Captain', { unit: 'host.captain', min: 1, max: 1, wargear: { 'host.captain.sword': 1 } }),
              'host.chief.chief': record('Chief', {
                unit: 'host.chief',
                min: 1,
                max: 1,
                wargear: { 'host.chief.sword': 1, 'host.chief.banner': 1 },
              }),
              'host.tombs.blade': record('Tomb Blade', { unit: 'host.tombs', min: 3, max: 3, wargear: {} }),
              'host.lord.lord': record('Lord', { unit: 'host.lord', min: 1, max: 1, wargear: {} }),
              'host.blade.blade': record('Blade', { unit: 'host.blade', min: 1, max: 1, wargear: { [vanes]: 1 } }),
              'host.jet.jet': record('Jet', { unit: 'host.jet', min: 1, max: 1, wargear: { [field]: 1 } }),
              'host.spawn.spawn': record('Spawn', { unit: 'host.spawn', min: 1, max: 1, wargear: {} }),
              'host.band.reaver': record('Reaver', { unit: 'host.band', min: 4, max: 4, wargear: {} }),
              'host.band.felarch': record('Felarch', { unit: 'host.band', min: 1, max: 1, wargear: { [mistshield]: 1 } }),
            },
            wargear: {
              'host.squad.boltgun': record('Boltgun', {}),
              'host.squad.pistol': record('Pistol', {}),
              [icon]: record('Icon', { rules: [icon] }),
              [mistshield]: record('Mistshield', { rules: [mistshield] }),
              [field]: record('Force Field', { rules: [field] }),
              'host.guard.rifle': record('Guard rifle', {}),
              'host.chief.sword': record('Chief sword', {}),
              'host.captain.sword': record('Captain sword', {}),
              // A banner whose rule the catalogue prints no profile for, which the sheet adds as the chief's.
              'host.chief.banner': record('Banner', { rules: [wrath] }),
              [vanes]: record('Shieldvanes', { rules: [vanes] }),
              [bladeVanes]: record('Shieldvanes', { rules: [bladeVanes] }),
            },
            'roster-option': {
              'host.tombs.vanes-option': record('Shieldvanes', {
                unit: 'host.tombs',
                carrier: 'host.tombs.blade',
                choices: [bladeVanes],
                choose: { min: 0, max: 3 },
                per: 'unit',
              }),
              'host.squad.icon-option': record('Icon', {
                unit: 'host.squad',
                carrier: 'host.squad.marine',
                choices: [icon],
                choose: { min: 0, max: 1 },
                per: 'unit',
              }),
            },
          },
        },
        {
          books: { cat: 'host' },
          detachments: { cadre: 'host.cadre' },
          units: {
            squad: 'host.squad',
            prince: 'host.prince',
            suit: 'host.suit',
            tyrant: 'host.tyrant',
            stranger: 'host.stranger',
            hive: 'host.hive',
            band: 'host.band',
            spawn: 'host.spawn',
            jet: 'host.jet',
            blade: 'host.blade',
            tombs: 'host.tombs',
            guard: 'host.guard',
            chief: 'host.chief',
            captain: 'host.captain',
            mob: 'host.mob',
            herald: 'host.herald',
            lord: 'host.lord',
            riders: 'host.riders',
          },
          enhancements: {},
        },
        null,
        // Every datasheet is VS Data's, so a pick of one builds as VS Data fields it.
        () => 'Unit',
      ),
      facts: {
        // A save VS Data's combat reading gives the shield's bearer alone.
        [`ability:${mistshield}`]: {
          invulnerableSave: '4+',
          combat: {
            judging: { target: null },
            readings: {},
            leaves: [
              {
                compiled: {
                  choices: [
                    { label: 'Active', effects: [{ role: 'defender', phases: ['ranged', 'melee'], invulnerable: 4, bearerOnly: true }] },
                  ],
                  defaultChoice: 1,
                },
                legacy: [],
                legacyDefault: 0,
                roles: ['defender'],
              },
            ],
          },
        },
        [`ability:${field}`]: { invulnerableSave: '5+' },
        // As VS Data's effect blocks state them: a leader's save reaching the unit it leads, and a weapon ability it gives it.
        [`ability:${helm}`]: textFactsOfVsData({
          invulnerableSave: { roll: 4 },
          combat: {
            applies: { reachesAttached: true },
            readings: [
              {
                choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4 }] }],
                default: 1,
                roles: ['defender'],
              },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.many.known': 0, 'leading.many.known': 0 },
          },
        }),
        // As VS Data states a Deathwing Strikemaster's Tactical Precision: a weapon ability its unit gains while it leads.
        [`ability:${focus}`]: textFactsOfVsData({
          weaponAbilities: [{ ability: 'LETHAL HITS', attacks: ['ranged', 'melee'], to: 'led-unit' }],
          combat: {
            applies: { leading: true, reachesAttached: true },
            readings: [
              {
                choices: [
                  {
                    conditions: [{ kind: 'leading' }],
                    effects: [{ role: 'attacker', attacks: ['ranged', 'melee'], weaponAbility: 'LETHAL HITS' }],
                  },
                ],
                default: 0,
                roles: ['attacker'],
              },
              {
                choices: [{ conditions: [], effects: [{ role: 'attacker', attacks: ['ranged', 'melee'], weaponAbility: 'LETHAL HITS' }] }],
                default: 1,
                roles: ['attacker'],
              },
            ],
            trees: [[{ reading: 0 }], [{ reading: 1 }]],
            contexts: { 'own.one.known': 0, 'own.many.known': 0, 'leading.one.known': 1, 'leading.many.known': 1 },
          },
        }),
        // As VS Data states a Chaos Lord on Bike's Swift Assault: Assault changes no roll, so only the reading a datasheet
        // shows carries it, and the readings combat applies give nothing.
        [`ability:${swift}`]: textFactsOfVsData({
          weaponAbilities: [{ ability: 'ASSAULT', attacks: ['ranged'], to: 'led-unit' }],
          combat: {
            applies: { leading: true, reachesAttached: true },
            readings: [
              {
                choices: [],
                default: 0,
                roles: ['attacker'],
                shown: {
                  choices: [
                    {
                      conditions: [{ kind: 'leading' }],
                      effects: [{ role: 'attacker', attacks: ['ranged'], weaponAbility: 'ASSAULT' }],
                    },
                  ],
                  default: 0,
                },
              },
              {
                choices: [],
                default: 0,
                roles: ['attacker'],
                shown: {
                  choices: [{ conditions: [], effects: [{ role: 'attacker', attacks: ['ranged'], weaponAbility: 'ASSAULT' }] }],
                  default: 1,
                },
              },
            ],
            trees: [[{ reading: 0 }], [{ reading: 1 }]],
            contexts: { 'own.one.known': 0, 'own.many.known': 0, 'leading.one.known': 1, 'leading.many.known': 1 },
          },
        }),
        // A rule that asks whether every model of the unit is a CHARACTER, as a leader's own may.
        [`ability:${oath}`]: textFactsOfVsData({
          combat: {
            applies: { reachesAttached: true },
            readings: [
              {
                choices: [{ conditions: [], effects: [{ role: 'attacker', attacks: ['ranged', 'melee'], weaponAbility: 'PRECISION' }] }],
                default: 1,
              },
              { choices: [], default: 0 },
            ],
            trees: [[{ ask: { everyModelHas: 'CHARACTER' }, yes: 1, no: 2 }, { reading: 0 }, { reading: 1 }]],
            contexts: { 'own.one.known': 0, 'own.many.known': 0, 'leading.one.known': 0, 'leading.many.known': 0 },
          },
        }),
        // A unit's own banner, which raises its Objective Control outright and another unit's only where it holds an ANCIENT.
        [`ability:${banner}`]: textFactsOfVsData({
          combat: {
            applies: { reachesAttached: true },
            readings: [
              {
                choices: [],
                default: 0,
                roles: ['defender'],
                shown: {
                  choices: [
                    {
                      conditions: [],
                      effects: [{ role: 'defender', attacks: ['ranged', 'melee'], unitStat: { kind: 'objective-control', add: 1 } }],
                    },
                  ],
                  default: 1,
                },
              },
              { choices: [], default: 0 },
            ],
            trees: [[{ reading: 0 }], [{ ask: { unitHas: 'ANCIENT' }, yes: 1, no: 2 }, { reading: 0 }, { reading: 1 }]],
            contexts: { 'own.many.known': 0, 'leading.many.known': 1, 'army.many.known': 1 },
          },
        }),
        [`ability:${wrath}`]: textFactsOfVsData({
          combat: {
            applies: { reachesAttached: true },
            readings: [
              {
                choices: [
                  {
                    conditions: [],
                    effects: [{ role: 'attacker', attacks: ['ranged', 'melee'], characteristic: { name: 'attacks', add: 1 } }],
                  },
                ],
                default: 1,
                roles: ['attacker'],
              },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.one.known': 0, 'own.many.known': 0, 'leading.one.known': 0, 'leading.many.known': 0 },
          },
        }),
        // As VS Data states a save a leader and the unit it leads hold only while it leads, which no save block types.
        [`ability:${blessed}`]: textFactsOfVsData({
          invulnerableSave: { roll: 4, conditional: true },
          combat: {
            applies: { leading: true, reachesAttached: true },
            readings: [
              {
                choices: [
                  { conditions: [{ kind: 'leading' }], effects: [{ role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4 }] },
                ],
                default: 0,
                roles: ['defender'],
              },
              {
                choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4 }] }],
                default: 1,
                roles: ['defender'],
              },
              { choices: [], default: 0 },
            ],
            // Asked of the unit, which a model of the herald's answers, as a Dark Commune's Cult Demagogue does.
            trees: [
              [{ ask: { unitHas: 'DEMAGOGUE' }, yes: 1, no: 2 }, { reading: 0 }, { reading: 2 }],
              [{ ask: { unitHas: 'DEMAGOGUE' }, yes: 1, no: 2 }, { reading: 1 }, { reading: 2 }],
            ],
            contexts: { 'own.many.known': 0, 'leading.many.known': 1 },
          },
        }),
        [`ability:${precision}`]: textFactsOfVsData({
          combat: {
            applies: { reachesAttached: true },
            readings: [
              {
                choices: [
                  {
                    conditions: [],
                    effects: [
                      {
                        role: 'attacker',
                        attacks: ['ranged', 'melee'],
                        weaponAbility: 'LETHAL HITS',
                        excludedTargetKeywords: ['MONSTER', 'VEHICLE'],
                      },
                      { role: 'attacker', attacks: ['ranged', 'melee'], weaponAbility: 'SUSTAINED HITS 1' },
                    ],
                  },
                ],
                default: 1,
                roles: ['attacker'],
              },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.one.known': 0, 'own.many.known': 0, 'leading.one.known': 0, 'leading.many.known': 0 },
          },
        }),
        // As VS Data's effect blocks state them: what only the bearer of each gains.
        [`ability:${bladeVanes}`]: textFactsOfVsData({
          combat: {
            readings: [
              {
                choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged', 'melee'], bearerOnly: true, save: 3 }] }],
                default: 1,
                shown: {
                  choices: [
                    {
                      conditions: [],
                      effects: [
                        { role: 'defender', attacks: ['ranged', 'melee'], bearerOnly: true, save: 3 },
                        { role: 'defender', attacks: ['ranged', 'melee'], bearerOnly: true, unitStat: { kind: 'movement', set: 8 } },
                      ],
                    },
                  ],
                  default: 1,
                },
              },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.many.known': 0 },
          },
        }),
        [`ability:${ankh}`]: textFactsOfVsData({
          combat: {
            readings: [
              {
                choices: [
                  {
                    conditions: [],
                    effects: [{ role: 'attacker', attacks: ['melee'], bearerOnly: true, characteristic: { name: 'attacks', add: 2 } }],
                  },
                ],
                default: 1,
              },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.many.known': 0 },
          },
        }),
        // As VS Data's effect blocks state it: a Save the rule always sets on its own unit.
        [`ability:${vanes}`]: textFactsOfVsData({
          combat: {
            readings: [
              { choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged', 'melee'], save: 3 }] }], default: 1 },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.many.known': 0 },
          },
        }),
        [`ability:${rage}`]: {
          weaponChanges: [
            { scope: 'own', profileTypes: ['Melee Weapons'], characteristic: { kind: 'attacks', add: 1 } },
            // A weaker then a stronger Sustained Hits, which leaves the stronger alone whatever the weapon prints.
            { scope: 'own', profileTypes: ['Melee Weapons'], keyword: 'Sustained Hits 1', weapon: 'barbs' },
            { scope: 'own', profileTypes: ['Melee Weapons'], keyword: 'Sustained Hits 2', weapon: 'barbs' },
          ],
        },
        [`ability:${icon}`]: {
          weaponChanges: [
            { scope: 'own', excludedModelKeywords: ['CHARACTER'], profileTypes: ['Ranged Weapons'], keyword: 'Ignores Cover' },
          ],
        },
        [`ability:${allegiance}`]: {
          weaponChanges: [
            {
              scope: 'own',
              option: 'KHORNE',
              bearerOnly: true,
              profileTypes: ['Melee Weapons'],
              characteristic: { kind: 'strength', add: 2 },
              weapon: 'hellforged blades',
            },
          ],
          statChanges: [{ scope: 'own', option: 'NURGLE', bearerOnly: true, kind: 'toughness', add: 1, inCombat: true }],
        },
        [`ability:${synapse}`]: textFactsOfVsData(synapseBlocks),
        [`ability:${rival}`]: textFactsOfVsData({ ...synapseBlocks, armyFaction: 'STRANGERS' }),
        [`ability:${craft}`]: {
          weaponChanges: [
            {
              scope: 'army',
              profileTypes: ['Ranged Weapons'],
              characteristic: { kind: 'range', add: 6 },
              units: [{ has: ['BATTLESUIT'], lacks: [] }],
            },
          ],
        },
      },
      abilities: {
        records: { byId: { 'captain-focus': `ability:${focus}`, 'captain-swift': `ability:${swift}` }, bySheet: {} },
        names: {
          [icon]: 'Icon of Flame',
          [allegiance]: 'Daemonic Allegiance',
          [craft]: 'Superior Craftsmanship',
          [synapse]: 'Synapse',
          [rival]: 'Rival Swarm',
          [mistshield]: 'Mistshield',
          [rage]: 'Relentless Rage',
          [field]: 'Force Field',
          [vanes]: 'Shieldvanes',
          [bladeVanes]: 'Shieldvanes',
          [ankh]: 'Destroyer Ankh',
          [helm]: 'Lion Helm',
          [precision]: 'Tactical Precision',
          [focus]: 'Battle Focus',
          [swift]: 'Swift Assault',
          [blessed]: 'Blessed by the Plague God',
          [wrath]: 'Crusade of Wrath',
          [oath]: 'Oath',
          [banner]: 'Rally Banner',
        },
      },
    },
    // VS Data's one line for every model of the band, which prints no save.
    vsProfiles: {
      units: { band: 'host.band', jet: 'host.jet', mob: 'host.mob', herald: 'host.herald' },
      lines: {
        'host.band': { models: [], unit: [{ id: 'host.band.line', name: 'Band', values: { toughness: '3' }, saves: [] }], weapons: [] },
        'host.jet': {
          models: [],
          unit: [{ id: 'host.jet.line', name: 'Jet', values: { toughness: '9' }, saves: [{ roll: 6 }] }],
          weapons: [],
        },
        'host.mob': { models: [], unit: [{ id: 'host.mob.line', name: 'Mob', values: {}, saves: [{ roll: 5 }] }], weapons: [] },
        'host.herald': { models: [], unit: [{ id: 'host.herald.line', name: 'Herald', values: {}, saves: [{ roll: 5 }] }], weapons: [] },
      },
    },
  } as typeof book
  const profilesOf = (
    entryId: string,
    picked: Record<string, unknown>,
    selections: unknown[] = [{ id: entryId }],
    extra: Record<string, unknown> = {},
  ) =>
    datasheetIn(loaded, 'cat', entryId, {
      selections: selections as never,
      unitSelectionIndex: selections.length - 1,
      vsAtSelection: { [selections.length - 1]: { unit: `host.${entryId}`, models: {}, options: {}, ...picked } },
      ...extra,
    })?.profiles.map(
      ({ name, values }) => [name, values.map(({ name: characteristic, value }) => `${characteristic} ${value}`).join(', ')] as const,
    )
  const squad = [
    {
      id: 'squad',
      selections: [
        { id: 'marine', selections: [{ id: 'boltgun' }] },
        { id: 'sorcerer', selections: [{ id: 'pistol' }] },
      ],
    },
  ]
  const withIcon = {
    models: { 'host.squad.marine': 4, 'host.squad.sorcerer': 1 },
    options: { 'host.squad.icon-option': { [icon]: 1 } },
  }

  it('gives the weapons of the models its carried wargear reaches the weapon ability it shows, not those of a model it leaves out', () =>
    expect(profilesOf('squad', withIcon, squad)?.filter(([, values]) => values.startsWith('Range'))).toEqual([
      ['Boltgun', 'Range 18", A 3, S 4, Keywords Rapid Fire 1, Ignores Cover'],
      ['Pistol', 'Range 18", A 3, S 4, Keywords Pistol'],
    ]))

  const prince = [{ id: 'prince', selections: [{ id: 'prince-model', selections: [{ id: 'blades' }, { id: 'cannon' }] }] }]

  it('changes the weapon a rule names only under the option the pick’s allegiance takes', () =>
    expect(profilesOf('prince', { models: { 'host.prince.prince': 1 }, allegiance: 'host.khorne' }, prince)).toEqual([
      ['Prince', 'T 5'],
      ['➤ Hellforged blades - strike', 'Range Melee, A 3, S 6'],
      ['Cannon', 'Range 18", A 3, S 4'],
    ]))

  it('changes the characteristic a rule shows under the option the pick’s allegiance takes', () =>
    expect(profilesOf('prince', { models: { 'host.prince.prince': 1 }, allegiance: 'host.nurgle' }, prince)?.[0]).toEqual([
      'Prince',
      'T 6',
    ]))

  it('leaves the weapon changes the simulator makes from a rule’s combat reading off the sheet it fields', () =>
    expect(profilesOf('squad', withIcon, squad, { forCombat: true })?.find(([name]) => name === 'Boltgun')).toEqual([
      'Boltgun',
      'Range 18", A 3, S 4, Keywords Rapid Fire 1',
    ]))

  it('keeps a change under the option the pick’s allegiance takes on the sheet the simulator fields', () =>
    expect(
      profilesOf('prince', { models: { 'host.prince.prince': 1 }, allegiance: 'host.nurgle' }, prince, { forCombat: true })?.[0],
    ).toEqual(['Prince', 'T 6']))

  it('prints the changes a piece only one of a line’s models carries makes on a line of its own', () =>
    expect(
      profilesOf('tombs', { models: { 'host.tombs.blade': 3 }, options: { 'host.tombs.vanes-option': { [bladeVanes]: 1 } } }, [
        { id: 'tombs' },
      ]),
    ).toEqual([
      ['Tomb Blade', 'M 12", Sv 4+'],
      ['Tomb Blade (Shieldvanes)', 'M 8", Sv 3+'],
    ]))

  it('changes a weapon the bearer of an Enhancement could take as well as the one it holds', () =>
    expect(
      profilesOf(
        'lord',
        { models: { 'host.lord.lord': 1 }, enhancement: ankh },
        [{ id: 'lord', selections: [{ id: 'lord-model', selections: [{ id: 'lord-blade' }] }] }],
        { everyWeapon: true },
      )?.slice(1),
    ).toEqual([
      ['Lord blade', 'Range Melee, A 6, S 4'],
      ['Scythe', 'Range Melee, A 5, S 4'],
    ]))

  type List = { catalogueId: string; detachmentIds: string[]; picks: RosterPick[] }
  const led: List = {
    catalogueId: 'cat',
    detachmentIds: [],
    picks: [
      { entryId: 'guard', vs: { models: { 'host.guard.guard': 5 }, options: {} } },
      { entryId: 'chief', vs: { models: { 'host.chief.chief': 1 }, options: {} }, attachedTo: 0 },
    ],
  }

  // A Lieutenant's Lethal Hits holds against all but MONSTER and VEHICLE units, and a weaker Sustained Hits adds nothing.
  it('gives a unit the save and weapon abilities the leader leading it brings', () => {
    const sheet = datasheetIn(loaded, 'cat', 'guard', rosterDatasheetContext(loaded, { ...led, pickIndex: 0 }))
    expect(sheet?.profiles.map(({ name, values }) => [name, values.map((value) => `${value.name} ${value.value}`).join(', ')])).toEqual([
      ['Guard', 'T 5, InSv 4+'],
      ['Guard rifle', 'Range 18", A 4, S 4, Keywords Sustained Hits 2, Lethal Hits: Non-Monster/Vehicle'],
    ])
  })

  it('gives a leader and the unit it leads the save its rule gives them only while it leads', () => {
    const plagued: List = {
      catalogueId: 'cat',
      detachmentIds: [],
      picks: [
        { entryId: 'mob', vs: { models: { 'host.mob.mob': 5 }, options: {} } },
        { entryId: 'herald', vs: { models: { 'host.herald.herald': 1 }, options: {} }, attachedTo: 0 },
      ],
    }
    const insv = (entryId: string, pickIndex: number) =>
      datasheetIn(loaded, 'cat', entryId, rosterDatasheetContext(loaded, { ...plagued, pickIndex }))?.profiles[0]?.values.find(
        (value) => value.name === 'InSv',
      )?.value
    expect([insv('mob', 0), insv('herald', 1)]).toEqual(['4+', '4+'])
  })

  it('keeps a leader standing alone on its own save, not the one its rule gives only while it leads', () => {
    const alone: List = {
      catalogueId: 'cat',
      detachmentIds: [],
      picks: [{ entryId: 'herald', vs: { models: { 'host.herald.herald': 1 }, options: {} } }],
    }
    const sheet = datasheetIn(loaded, 'cat', 'herald', rosterDatasheetContext(loaded, { ...alone, pickIndex: 0 }))
    expect(sheet?.profiles[0]?.values.find((value) => value.name === 'InSv')?.value).toBe('5+')
  })

  // The simulator applies the Lion Helm's save from the rule's combat reading, so the sheet it fields carries none.
  it('leaves the save a leader brings the unit it leads off the sheet the simulator fields', () => {
    const context = { ...rosterDatasheetContext(loaded, { ...led, pickIndex: 0 })!, forCombat: true as const }
    expect(datasheetIn(loaded, 'cat', 'guard', context)?.profiles[0]?.values.map((value) => value.name)).toEqual(['T'])
  })

  // #3516: the simulator gives a leader and the unit it leads the weapon ability its rule brings from the rule's combat
  // reading, so switching the rule off takes it from both, where the sheet it fields once printed it whatever the toggle.
  it('takes the weapon ability a leader brings the unit it leads from them when its rule is switched off', () => {
    const commanded: List = {
      catalogueId: 'cat',
      detachmentIds: [],
      picks: [led.picks[0]!, { entryId: 'captain', vs: { models: { 'host.captain.captain': 1 }, options: {} }, attachedTo: 0 }],
    }
    const projection = rosterCombatant(loaded, null, { ...commanded, pickIndex: 0 })!
    const rules = [...projection.rules, ...projection.companions.flatMap((member) => member.rules)]
    const off = Object.fromEntries(rules.filter((rule) => rule.name === 'Battle Focus').map((rule) => [rule.id, 0]))
    // Whether each member's weapons hit with Lethal Hits as the simulator fields them under these choices.
    const lethal = (choices: Record<string, number>) => {
      const snapshot = combatantSnapshot(projection, combatRuleSelections(rules, choices))
      return [snapshot, ...(snapshot.companions ?? [])].map((member) =>
        combatRuleProfiles(member.sheet, member.rules ?? [], 'attacker').profiles.some((profile) =>
          profile.values.some((value) => value.name === 'Keywords' && /\blethal hits\b/i.test(value.value)),
        ),
      )
    }
    expect({ switched: Object.keys(off).length > 0, on: lethal({}), off: lethal(off) }).toEqual({
      switched: true,
      on: [true, true],
      off: [false, false],
    })
  })

  // A weapon ability that changes no roll, as Swift Assault's Assault, rides only in the reading a datasheet shows, which
  // combat leaves out, so the sheet the simulator fields keeps it while the rule is on.
  it('keeps a weapon ability that changes no roll on the unit a leader leads', () => {
    const commanded: List = {
      catalogueId: 'cat',
      detachmentIds: [],
      picks: [led.picks[0]!, { entryId: 'captain', vs: { models: { 'host.captain.captain': 1 }, options: {} }, attachedTo: 0 }],
    }
    const projection = rosterCombatant(loaded, null, { ...commanded, pickIndex: 0 })!
    const rules = [...projection.rules, ...projection.companions.flatMap((member) => member.rules)]
    const snapshot = combatantSnapshot(projection, combatRuleSelections(rules, {}))
    // The guard rifle is the unit's one weapon.
    const assault = combatRuleProfiles(snapshot.sheet, snapshot.rules ?? [], 'attacker').profiles.some((profile) =>
      profile.values.some((value) => value.name === 'Keywords' && /\bassault\b/i.test(value.value)),
    )
    expect(assault).toBe(true)
  })

  it('answers whether every model holds a keyword by every model the characters standing together field', () => {
    const alone: List = { catalogueId: 'cat', detachmentIds: [], picks: [led.picks[1]!] }
    const keywordsOf = (list: List, pickIndex: number, entryId: string, weapon: string) =>
      datasheetIn(loaded, 'cat', entryId, rosterDatasheetContext(loaded, { ...list, pickIndex }))
        ?.profiles.find((profile) => profile.name === weapon)
        ?.values.find((value) => value.name === 'Keywords')?.value
    expect([
      keywordsOf({ ...alone, picks: [{ ...alone.picks[0]!, attachedTo: undefined }] }, 0, 'chief', 'Chief sword')?.includes('Precision'),
      keywordsOf(led, 0, 'guard', 'Guard rifle')?.includes('Precision'),
      keywordsOf(led, 1, 'chief', 'Chief sword')?.includes('Precision') ?? false,
    ]).toEqual([true, false, false])
  })

  it('answers whether every model holds a keyword by the keywords an allegiance gives a unit', () => {
    const sworn: List = { ...led, picks: [{ ...led.picks[0]!, vs: { ...led.picks[0]!.vs!, allegiance: 'host.khorne' } }, led.picks[1]!] }
    expect(
      datasheetIn(loaded, 'cat', 'guard', rosterDatasheetContext(loaded, { ...sworn, pickIndex: 0 }))
        ?.profiles.find((profile) => profile.name === 'Guard rifle')
        ?.values.find((value) => value.name === 'Keywords')
        ?.value?.includes('Precision'),
    ).toBe(true)
  })

  it('gives a unit the save a leader the catalogue builds brings it', () => {
    const mixed: List = {
      catalogueId: 'cat',
      detachmentIds: [],
      picks: [
        { entryId: 'guard', vs: { models: { 'host.guard.guard': 5 }, options: {} } },
        { entryId: 'warden', attachedTo: 0 },
      ],
    }
    expect(
      datasheetIn(loaded, 'cat', 'guard', rosterDatasheetContext(loaded, { ...mixed, pickIndex: 0 }))?.profiles[0]?.values.find(
        (value) => value.name === 'InSv',
      ),
    ).toEqual({ name: 'InSv', value: '4+', baseValue: '', modifiers: ['Warden'] })
  })

  it('sets the Save its carried wargear shows', () =>
    expect(profilesOf('blade', { models: { 'host.blade.blade': 1 } }, [{ id: 'blade' }])).toEqual([['Blade', 'Sv 3+']]))

  it('gives a line the better save its wargear grants over the one it prints', () =>
    expect(profilesOf('jet', { models: { 'host.jet.jet': 1 } }, [{ id: 'jet' }])).toEqual([['Jet', 'T 9, InSv 5+']]))

  it('adds to the bonus of an Attacks roll, as the simulator does', () =>
    expect(
      profilesOf('spawn', { models: { 'host.spawn.spawn': 1 } }, [
        { id: 'spawn', selections: [{ id: 'spawn-model', selections: [{ id: 'mutations' }, { id: 'maws' }, { id: 'barbs' }] }] },
      ])?.slice(1),
    ).toEqual([
      ['Hideous mutations', 'Range Melee, A D6+5, S 4'],
      ['Gaping maws', 'Range Melee, A 2D6+1, S 4'],
      // The strongest Sustained Hits alone, whichever came first.
      ['Barbs', 'Range Melee, A 3, S 4, Keywords Sustained Hits 2'],
    ]))

  it('raises every model’s characteristic by the unit’s own rule its reading changes outright', () =>
    expect(
      datasheetIn(loaded, 'cat', 'riders', {
        selections: [{ id: 'riders' }] as never,
        unitSelectionIndex: 0,
        vsAtSelection: { 0: { unit: 'host.riders', models: { 'host.riders.rider': 2, 'host.riders.ancient': 1 }, options: {} } },
      })?.profiles.find((profile) => profile.name === 'Riders')?.values,
    ).toEqual([{ name: 'OC', value: '3', baseValue: '2', modifiers: ['Rally Banner'] }]))

  it('shows a lone bearer’s save once, for its model, where its line is every model’s', () => {
    const sheet = datasheetIn(loaded, 'cat', 'band', {
      selections: [{ id: 'band', selections: [{ id: 'reaver', count: 4 }, { id: 'felarch' }] }] as never,
      unitSelectionIndex: 0,
      vsAtSelection: { 0: { unit: 'host.band', models: { 'host.band.reaver': 4, 'host.band.felarch': 1 }, options: {} } },
    })
    expect({ line: sheet?.profiles.find((profile) => profile.name === 'Band')?.values, bearerSaves: sheet?.bearerSaves }).toEqual({
      line: [{ name: 'T', value: '3' }],
      bearerSaves: [{ model: 'Felarch', bearers: 1, value: '4+', source: 'Mistshield' }],
    })
  })

  it('changes the weapons of a unit a Detachment rule reaches by its keywords', () =>
    expect(
      profilesOf('suit', {}, [{ id: 'cadre' }, { id: 'suit', selections: [{ id: 'suit-model', selections: [{ id: 'burst' }] }] }])?.[1],
    ).toEqual(['Burst cannon', 'Range 24", A 3, S 4']))

  // A unit its army's rule reaches shows the change once: on the roster's sheet, never on an ally, never from a rule
  // another Army Faction holds, never twice for a unit holding it itself, and not on the simulator's sheet, which counts it.
  it.each([
    ['a unit of the army, by its own Army Faction’s rule alone', 'tyrant', 'talons', {}, 'S 5'],
    ['a unit of the army on the simulator’s sheet, which counts the rule itself', 'tyrant', 'talons', { forCombat: true }, 'S 4'],
    ['an ally', 'stranger', 'stranger-talons', {}, 'S 4'],
    ['a unit holding the rule as its own', 'hive', 'hive-talons', {}, 'S 5'],
  ])('shows an army rule’s change to the weapons of %s once', (_, unit, weapon, extra, strength) =>
    expect(
      profilesOf(
        unit,
        { models: { [`host.${unit}.${unit}`]: 1 } },
        [{ id: unit, selections: [{ id: `${unit}-model`, selections: [{ id: weapon }] }] }],
        extra,
      )?.[1],
    ).toEqual(['Talons', `Range Melee, A 3, ${strength}`]),
  )
})

it('offers a wargear rule the sheet prints once, whichever apostrophe VS Data spells its name with', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const pechra = 'host.stalkers.pechra'
  const book = {
    ...bookOf({
      selectionEntries: [{ id: 'stalkers', name: 'Stalkers', type: 'unit', profiles: [ability('pechra', "Pech'ra")] }],
    }),
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            unit: { 'host.stalkers': record('Stalkers', { faction: 'host', keywords: [], sizes: [1] }) },
            model: { 'host.stalkers.stalker': record('Stalker', { unit: 'host.stalkers', min: 1, max: 1, wargear: { [pechra]: 1 } }) },
            wargear: { [pechra]: record('Pech’ra', { rules: [pechra] }) },
          },
        },
        { books: { cat: 'host' }, detachments: {}, units: { stalkers: 'host.stalkers' }, enhancements: {} },
        null,
        () => 'Stalkers',
      ),
      abilities: { records: { byId: {}, bySheet: {} }, names: { [pechra]: 'Pech’ra' } },
    },
  }
  const offered = datasheetIn(book, 'cat', 'stalkers', {
    selections: [{ id: 'stalkers' }] as never,
    unitSelectionIndex: 0,
    vsAtSelection: { 0: { unit: 'host.stalkers', models: {}, options: {} } },
    everyWargearAbility: true,
  })?.abilities
  expect(offered?.filter((offer) => /^pech/i.test(offer.name))).toHaveLength(1)
})

describe('the stat lines a VS pick’s carried wargear changes for some of a line’s models', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const drone = 'host.team.shield-drone'
  const halo = 'host.team.iron-halo'
  const shelfWith = (line: string, rename?: string, facts: Record<string, unknown> = {}, printed = false) => ({
    ...bookOf({
      selectionEntries: [
        {
          id: 'team',
          name: 'Team',
          type: 'unit',
          selectionEntries: [
            ...(rename
              ? [
                  {
                    id: 'rank-entry',
                    name: 'Rank',
                    type: 'upgrade' as const,
                    modifiers: [{ type: 'set' as const, value: rename, field: 'name', scope: 'parent', affects: 'self.profiles.Unit' }],
                  },
                ]
              : []),
            ...(printed
              ? [
                  {
                    id: 'drone-entry',
                    name: 'Shield Drone bearer',
                    type: 'model' as const,
                    profiles: [
                      {
                        id: 'drone-line',
                        name: 'Shield Drone bearer',
                        typeName: 'Unit',
                        characteristics: [{ name: 'W', typeId: 'w', $text: '5' }],
                      },
                    ],
                  },
                ]
              : []),
          ],
          profiles: [{ id: 'team-line', name: line, typeName: 'Unit', characteristics: [{ name: 'W', typeId: 'w', $text: '4' }] }],
        },
      ],
    }),
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            unit: { 'host.team': record('Team', { faction: 'host', keywords: ['INFANTRY'], sizes: [2] }) },
            model: { 'host.team.shasui': record('Shas’ui', { unit: 'host.team', min: 2, max: 2, wargear: { [halo]: 1 } }) },
            wargear: { [drone]: record('Shield Drone', { rules: [drone] }), [halo]: record('Iron Halo', { rules: [halo] }) },
            'roster-option': {
              'host.team.drones': record('Drones', {
                unit: 'host.team',
                carrier: 'host.team.shasui',
                choices: [drone],
                choose: { min: 0, max: 1 },
                per: 'unit',
              }),
            },
          },
        },
        { books: { cat: 'host' }, detachments: {}, units: { team: 'host.team' }, enhancements: {} },
        null,
        () => 'Team',
      ),
      facts: {
        [`ability:${drone}`]: { characteristics: [{ kind: 'wounds' as const, add: 1, bearerOnly: true as const }] },
        ...facts,
      },
      abilities: { records: { byId: {}, bySheet: {} }, names: { [drone]: 'Shield Drone', [halo]: 'Iron Halo' } },
      shell: { team: { 'host.team.drones': { [drone]: [['team/drones', 'drone-entry'] as [string, string]] } } },
    },
  })
  const unitLines = (shelf: ReturnType<typeof shelfWith>, drones: number, rename = false, printed = false) =>
    datasheetIn(shelf, 'cat', 'team', {
      selections: [
        {
          id: 'team',
          selections: [...(rename ? [{ id: 'rank-entry' }] : []), ...(printed ? [{ id: 'drone-entry' }] : [])],
        },
      ],
      unitSelectionIndex: 0,
      vsAtSelection: { 0: { unit: 'host.team', models: {}, options: drones ? { 'host.team.drones': { [drone]: drones } } : {} } },
    })
      ?.profiles.filter((profile) => profile.type === 'Unit')
      .map(({ name, values }) => ({ name, values }))

  it('prints the bearer of a piece only some of a line’s models carry as a line of its own', () =>
    expect(unitLines(shelfWith('Shas’ui'), 1)).toEqual([
      { name: 'Shas’ui', values: [{ name: 'W', value: '4' }] },
      { name: 'Shas’ui (Shield Drone)', values: [{ name: 'W', value: '5', baseValue: '4', modifiers: ['Shield Drone'] }] },
    ]))

  it('leaves the bearers to the line the catalogue prints under the option the map files the piece under', () =>
    expect(unitLines(shelfWith('Shas’ui', undefined, {}, true), 1, false, true)).toEqual([
      { name: 'Shas’ui', values: [{ name: 'W', value: '4' }] },
      { name: 'Shield Drone bearer', values: [{ name: 'W', value: '5' }] },
    ]))

  it('gives a granted save to a line the catalogue renames for the model it names', () =>
    expect(unitLines(shelfWith('Veteran', 'Shas’ui', { [`ability:${halo}`]: { invulnerableSave: '4+' } }), 0, true)).toEqual([
      {
        name: 'Shas’ui',
        values: [
          { name: 'W', value: '4' },
          { name: 'InSv', value: '4+', baseValue: '', modifiers: ['Iron Halo'] },
        ],
      },
    ]))

  /** A save VS Data's combat reading gives the models bearing what brings it alone. */
  const bearerSave = (roll: number) => ({
    invulnerableSave: `${roll}+`,
    combat: {
      judging: { target: null },
      readings: {},
      leaves: [
        {
          compiled: {
            choices: [
              { label: 'Active', effects: [{ role: 'defender', phases: ['ranged', 'melee'], invulnerable: roll, bearerOnly: true }] },
            ],
            defaultChoice: 1,
          },
          legacy: [],
          legacyDefault: 0,
          roles: ['defender'],
        },
      ],
    },
  })

  it('puts a save only some of a model’s bearers hold on the line the catalogue prints for them', () =>
    expect(unitLines(shelfWith('Shas’ui', undefined, { [`ability:${drone}`]: bearerSave(4) }, true), 1, false, true)).toEqual([
      { name: 'Shas’ui', values: [{ name: 'W', value: '4' }] },
      {
        name: 'Shield Drone bearer',
        values: [
          { name: 'W', value: '5' },
          { name: 'InSv', value: '4+', baseValue: '', modifiers: ['Shield Drone'] },
        ],
      },
    ]))

  it('gives a bearer’s save to the line standing for its VS Data model, whatever the line is named', () =>
    expect(
      unitLines(
        {
          ...shelfWith('Team', undefined, { [`ability:${halo}`]: bearerSave(4) }),
          vsProfiles: {
            units: { team: 'host.team' },
            lines: {
              'host.team': {
                models: [],
                unit: [{ id: 'host.team.shasui', name: 'Shas’ui', values: { wounds: '4' }, saves: [] }],
                weapons: [],
              },
            },
          },
        },
        0,
      ),
    ).toEqual([
      {
        name: 'Team',
        values: [
          { name: 'W', value: '4' },
          { name: 'InSv', value: '4+', baseValue: '', modifiers: ['Iron Halo'] },
        ],
      },
    ]))

  describe('a drone bearer defending on VS Data’s lines', () => {
    const withVsLines = (shelf: ReturnType<typeof shelfWith>) => ({
      ...shelf,
      vsProfiles: {
        units: { team: 'host.team' },
        lines: {
          'host.team': {
            models: [],
            unit: [{ id: 'host.team.shasui', name: 'Shas’ui', values: { toughness: '5', save: '3+', wounds: '4' }, saves: [] }],
            weapons: [],
          },
        },
      },
    })
    const fielded = () =>
      rosterCombatant(withVsLines(shelfWith('Shas’ui')), null, {
        catalogueId: 'cat',
        detachmentIds: [],
        picks: [{ entryId: 'team', vs: { models: {}, options: { 'host.team.drones': { [drone]: 1 } } } }],
        pickIndex: 0,
      })!

    it('counts the wounds its sheet prints, as roster comparisons read them', () =>
      expect(unitTotal(defaultSnapshot(fielded()), 'wounds')).toBe(9))

    it('defends its bearer on a line of its own', () =>
      expect(
        combatUnitTarget(defaultSnapshot(fielded()), 'ranged').target?.groups.map(({ models, wounds }) => ({ models, wounds })),
      ).toEqual([
        { models: 1, wounds: 4 },
        { models: 1, wounds: 5 },
      ]))
  })
})

describe('the invulnerable saves a VS pick’s list gives it on its builder sheet', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const synaptoprescience = 'host.swarm.synaptoprescience'
  const shield = 'host.pack.scattershield'
  const [leader, rider, hound] = ['host.pack.leader', 'host.pack.rider', 'host.pack.hound']
  const book = bookOf({
    selectionEntries: [
      { id: 'prime', name: 'Prime', type: 'unit' },
      { id: 'pack', name: 'Pack', type: 'unit' },
    ],
  })
  const held = {
    ...book,
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            detachment: { 'host.swarm': record('Swarm', { faction: 'host' }) },
            unit: {
              'host.prime': record('Prime', { faction: 'host', keywords: ['MONSTER'], sizes: [1] }),
              'host.pack': record('Pack', { faction: 'host', keywords: ['MOUNTED'], sizes: [4] }),
            },
            model: {
              'host.prime.prime': record('Prime', { unit: 'host.prime', min: 1, max: 1, wargear: {} }),
              // The Riders and the Hound carry the shield; their Pack Leader doesn't.
              [leader]: record('Pack Leader', { unit: 'host.pack', min: 1, max: 1, wargear: {} }),
              [rider]: record('Rider', { unit: 'host.pack', min: 2, max: 2, wargear: { [shield]: 1 } }),
              [hound]: record('Hound', { unit: 'host.pack', min: 1, max: 1, wargear: { [shield]: 1 } }),
            },
            wargear: { [shield]: record('Scattershield', { rules: [shield] }) },
            enhancement: {
              [synaptoprescience]: record('Synaptoprescience', {
                detachment: 'host.swarm',
                type: 'model',
                eligibility: { anyOf: [{ keywords: ['MONSTER'] }] },
              }),
            },
          },
        },
        {
          books: { cat: 'host' },
          detachments: { swarm: 'host.swarm' },
          units: { prime: 'host.prime', pack: 'host.pack' },
          enhancements: {},
        },
        null,
        (entryId) => (entryId === 'prime' ? 'Prime' : entryId === 'pack' ? 'Pack' : undefined),
      ),
      facts: {
        // As VS Data's effect blocks state it: a 4+ invulnerable save its bearer's unit always has.
        [`ability:${synaptoprescience}`]: textFactsOfVsData({
          invulnerableSave: { roll: 4 },
          combat: {
            readings: [
              {
                choices: [{ conditions: [], effects: [{ role: 'defender', attacks: ['ranged', 'melee'], invulnerable: 4 }] }],
                default: 1,
                roles: ['defender'],
              },
            ],
            trees: [[{ reading: 0 }]],
            contexts: { 'own.one.known': 0, 'own.many.known': 0 },
          },
        }),
        // A save VS Data's combat reading gives the models bearing the shield alone.
        [`ability:${shield}`]: {
          invulnerableSave: '4+',
          combat: {
            judging: { target: null },
            readings: {},
            leaves: [
              {
                compiled: {
                  choices: [
                    { label: 'Active', effects: [{ role: 'defender', phases: ['ranged', 'melee'], invulnerable: 4, bearerOnly: true }] },
                  ],
                  defaultChoice: 1,
                },
                legacy: [],
                legacyDefault: 0,
                roles: ['defender'],
              },
            ],
          },
        },
      },
      abilities: {
        records: { byId: {}, bySheet: {} },
        names: { [synaptoprescience]: 'Synaptoprescience', [shield]: 'Scattershield' },
      },
    },
    // VS Data's stat lines, which print no save: the Prime's one line, and the Pack's line its Pack Leader shares with the
    // Riders, named for them, beside the Hound's own.
    vsProfiles: {
      units: { prime: 'host.prime', pack: 'host.pack' },
      lines: {
        'host.prime': { models: [], unit: [{ id: 'host.prime.line', name: 'Prime', values: { toughness: '10' }, saves: [] }], weapons: [] },
        'host.pack': {
          models: [],
          unit: [
            {
              id: 'host.pack.rider-line',
              name: 'Rider',
              models: ['Pack Leader', 'Rider'],
              modelIds: [leader, rider],
              values: { toughness: '5' },
              saves: [],
            },
            { id: 'host.pack.hound-line', name: 'Hound', models: ['Hound'], modelIds: [hound], values: { toughness: '4' }, saves: [] },
          ],
          weapons: [],
        },
      },
    },
  } as typeof book
  // The Prime's list buys Swarm, so it may take Swarm's Enhancement.
  const loaded = { ...held, vs: vsCurrentOf(held.vsRoster!, 'test') }
  /** The InSv each Unit line of the pick's sheet prints as the builder reads it in its list (`rosterDatasheet`). */
  const savesOf = (pick: RosterPick) => {
    const data = { catalogueId: 'cat', entryId: pick.entryId, detachmentIds: ['swarm'], picks: [pick], pickIndex: 0 }
    return rosterDatasheet(loaded, data, () => rosterDatasheetContext(loaded, data), false, null)
      ?.profiles.filter((profile) => profile.type === 'Unit')
      .map((profile) => [profile.name, profile.values.find((value) => value.name === 'InSv') ?? null])
  }

  it('shows the invulnerable save its Enhancement gives it, credited to the Enhancement', () => {
    const prime = (enhancement?: string): RosterPick => ({
      entryId: 'prime',
      vs: { models: { 'host.prime.prime': 1 }, options: {}, ...(enhancement ? { enhancement } : {}) },
    })
    expect([savesOf(prime(synaptoprescience)), savesOf(prime())]).toEqual([
      [['Prime', { name: 'InSv', value: '4+', baseValue: '', modifiers: ['Synaptoprescience'] }]],
      [['Prime', null]],
    ])
  })

  it('puts a save only some models bear on the line whose every model bears it, not on one they share with a model that doesn’t', () =>
    expect(savesOf({ entryId: 'pack', vs: { models: { [leader]: 1, [rider]: 2, [hound]: 1 }, options: {} } })).toEqual([
      ['Rider', null],
      ['Hound', { name: 'InSv', value: '4+', baseValue: '', modifiers: ['Scattershield'] }],
    ]))
})

// A Broadside's Shas'ui and Shas'vre stand on VS Data's one line, and each may take up to two Shield Drones (#3700).
describe('the stat line a VS pick’s bearers of different counts of a piece share', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const drone = 'host.suits.shield-drone'
  const [ui, vre] = ['host.suits.shasui', 'host.suits.shasvre']
  const drones = (carrier: string) =>
    record('Drones', { unit: 'host.suits', carrier, choices: [drone], choose: { min: 0, max: 2 }, per: 'carrier' })
  const book = bookOf({ selectionEntries: [{ id: 'suits', name: 'Broadside Battlesuits', type: 'unit' }] })
  const held = {
    ...book,
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            unit: { 'host.suits': record('Broadside Battlesuits', { faction: 'host', keywords: ['VEHICLE'], sizes: [2] }) },
            model: {
              [ui]: record('Broadside Shas’ui', { unit: 'host.suits', min: 1, max: 1, wargear: {} }),
              [vre]: record('Broadside Shas’vre', { unit: 'host.suits', min: 1, max: 1, wargear: {} }),
            },
            wargear: { [drone]: record('Shield Drone', { rules: [drone] }) },
            'roster-option': { 'host.suits.shasui-drones': drones(ui), 'host.suits.shasvre-drones': drones(vre) },
          },
        },
        { books: { cat: 'host' }, detachments: {}, units: { suits: 'host.suits' }, enhancements: {} },
        null,
        () => 'Broadside Battlesuits',
      ),
      facts: { [`ability:${drone}`]: { characteristics: [{ kind: 'wounds' as const, add: 1, bearerOnly: true as const }] } },
      abilities: { records: { byId: {}, bySheet: {} }, names: { [drone]: 'Shield Drone' } },
    },
    vsProfiles: {
      units: { suits: 'host.suits' },
      lines: {
        'host.suits': {
          models: [],
          unit: [{ id: 'host.suits', name: 'Broadside Battlesuits', values: { toughness: '6', wounds: '8' }, saves: [] }],
          weapons: [],
        },
      },
    },
  } as typeof book
  const loaded = { ...held, vs: vsCurrentOf(held.vsRoster!, 'test') }
  const pick = (onShasui: number, onShasvre: number): RosterPick => ({
    entryId: 'suits',
    vs: {
      models: { [ui]: 1, [vre]: 1 },
      options: { 'host.suits.shasui-drones': { [drone]: onShasui }, 'host.suits.shasvre-drones': { [drone]: onShasvre } },
    },
  })
  /** The Wounds each Unit line of the pick's sheet prints as the builder reads it in its list (`rosterDatasheet`). */
  const woundsOf = (onShasui: number, onShasvre: number) => {
    const data = { catalogueId: 'cat', entryId: 'suits', detachmentIds: [], picks: [pick(onShasui, onShasvre)], pickIndex: 0 }
    return rosterDatasheet(loaded, data, () => rosterDatasheetContext(loaded, data), false, null)
      ?.profiles.filter((profile) => profile.type === 'Unit')
      .map((profile) => [profile.name, profile.values.find((value) => value.name === 'W')?.value])
  }

  it('prints a line for each count of the piece, and the line they share only where a model carries none', () =>
    expect([woundsOf(1, 2), woundsOf(0, 2)]).toEqual([
      [
        ['Broadside Battlesuits (Shield Drone)', '9'],
        ['Broadside Battlesuits (2× Shield Drone)', '10'],
      ],
      [
        ['Broadside Battlesuits', '8'],
        ['Broadside Battlesuits (2× Shield Drone)', '10'],
      ],
    ]))

  it('counts the wounds each model’s line prints, as roster comparisons read them', () =>
    expect(
      unitTotal(
        defaultSnapshot(rosterCombatant(loaded, null, { catalogueId: 'cat', detachmentIds: [], picks: [pick(1, 2)], pickIndex: 0 })!),
        'wounds',
      ),
    ).toBe(19))

  it('stands each model of the builder’s loadout on the line its count prints, the line they share printed for none', () => {
    const data = { catalogueId: 'cat', entryId: 'suits', detachmentIds: [], picks: [pick(1, 2)], pickIndex: 0 }
    const views = rosterLoadoutDatasheets(loaded, data, null)
    const named = new Map(views.selected?.profiles.map((profile) => [profile.id, profile.name]))
    expect(views.carriers.map((carrier) => [carrier.name, carrier.modelProfileIds?.map((id) => named.get(id))])).toEqual([
      ['Broadside Shas’ui', ['Broadside Battlesuits (Shield Drone)']],
      ['Broadside Shas’vre', ['Broadside Battlesuits (2× Shield Drone)']],
    ])
  })
})

describe('a catalogue pick’s shield bearer on the line the catalogue prints for it', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const shield = 'host.squad.storm-shield'
  const shieldWound: CombatRuleEffect = { role: 'defender', phases: ['ranged', 'melee'], wounds: 1, bearerOnly: true }
  const one = (id: string) => [{ id: `${id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }]
  // A line printing `wounds`, or where `gains`, one more when the bearer takes its shield.
  const line = (id: string, wounds: string, gains = false, named = 'Trooper') => ({
    id,
    name: named,
    typeName: 'Unit',
    characteristics: Object.entries({ T: '4', SV: '3+', W: wounds }).map(([name, $text]) => ({ name, typeId: name, $text })),
    ...(gains
      ? {
          modifierGroups: [
            {
              conditions: [{ type: 'atLeast' as const, value: 1, field: 'selections', scope: 'bearer', childId: 'shield-entry' }],
              modifiers: [{ type: 'increment' as const, field: 'W', value: 1 }],
            },
          ],
        }
      : {}),
  })
  // A squad of a trooper and a shield bearer whose line, named `bearerLine`, prints the shield's Wound, or where `gains`,
  // gains it while the shield is taken. VS Data's alias ties the sheet's Storm Shield to its piece, and the options map
  // files the piece under `filedUnder`.
  type Shelf = { gains?: boolean; bearerLine?: string; piece?: string }
  const shelf = (filedUnder: string, { gains = false, bearerLine, piece = 'Thunder hammer and storm shield' }: Shelf = {}) => ({
    ...bookOf({
      selectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntries: [
            { id: 'trooper', name: 'Trooper', type: 'model', constraints: one('trooper'), profiles: [line('trooper-line', '3')] },
            {
              id: 'bearer',
              name: 'Trooper',
              type: 'model',
              constraints: one('bearer'),
              profiles: [line('bearer-line', gains ? '3' : '4', gains, bearerLine)],
              selectionEntries: [
                {
                  id: 'shield-entry',
                  // A bundle unless named `piece`, as the catalogue credits a change it makes to the bearer's line by the piece's name.
                  name: piece,
                  type: 'upgrade',
                  constraints: one('shield-entry'),
                  profiles: [ability('shield-ability', 'Storm Shield')],
                },
              ],
            },
          ],
        },
      ],
    }),
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: {
            faction: { host: record('Host', {}) },
            unit: { 'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [2] }) },
            model: { 'host.squad.trooper': record('Trooper', { unit: 'host.squad', min: 2, max: 2, wargear: {} }) },
            wargear: { [shield]: record('Storm shield', { rules: [shield] }) },
            'roster-option': {
              'host.squad.shields': record('Shields', {
                unit: 'host.squad',
                carrier: 'host.squad.trooper',
                choices: [shield],
                choose: { min: 0, max: 1 },
                per: 'unit',
              }),
            },
          },
        },
        { books: { cat: 'host' }, detachments: {}, units: { squad: 'host.squad' }, enhancements: {} },
        null,
        () => 'Squad',
      ),
      facts: {
        [`ability:${shield}`]: {
          combat: {
            judging: { target: null },
            // The unit's own copy, whether or not it is attached, reads the first leaf.
            readings: { 'unit:0:0': [0], 'unit:0:1': [0], 'unit:1:0': [0], 'unit:1:1': [0] },
            leaves: [
              {
                compiled: {
                  choices: [
                    {
                      label: 'Active',
                      effects: [shieldWound],
                    },
                  ],
                  defaultChoice: 1,
                },
                legacy: [],
                legacyDefault: 0,
                roles: ['defender' as const],
              },
            ],
          },
        },
      },
      abilities: { records: { byId: { 'shield-ability': `ability:${shield}` }, bySheet: {} }, names: { [shield]: 'Storm Shield' } },
      shell: { squad: { 'host.squad.shields': { [shield]: [['squad', filedUnder] as [string, string]] } } },
    },
  })
  const groupsOf = (combatant: CombatProjection) =>
    combatUnitTarget(defaultSnapshot(combatant), 'ranged').target?.groups.map(({ models, wounds }) => ({ models, wounds }))
  const fielded = (filedUnder: string, { vs, ...options }: Shelf & { vs?: VsPick } = {}) =>
    groupsOf(
      rosterCombatant(shelf(filedUnder, options), null, {
        catalogueId: 'cat',
        detachmentIds: [],
        picks: [{ entryId: 'squad', ...(vs ? { vs } : {}) }],
        pickIndex: 0,
      })!,
    )
  const fielding = { catalogueId: 'cat', detachmentIds: [], picks: [{ entryId: 'squad' }] }
  // A battle frozen before bearers read their own line's Wounds credits held no `woundsCredits`, and one frozen before
  // sheets held their bearers' lines held no `bearerLines` either.
  const era = { before: ['bearerLines', 'woundsCredits'], base: ['woundsCredits'] }
  const frozenUnit = (filedUnder: string, options: Shelf & { frozen?: keyof typeof era } = {}) => {
    const frozen = frozenCombatIn(shelf(filedUnder, options), null, fielding)
    const absent = options.frozen ? era[options.frozen] : []
    const older = (json: string) => JSON.stringify(JSON.parse(json, (key, value: unknown) => (absent.includes(key) ? undefined : value)))
    const stored = {
      table: frozen.table.map(older),
      units: Object.fromEntries(Object.entries(frozen.units).map(([key, unit]) => [key, older(unit)])),
    }
    return frozenCombatants(stored, fielding.picks, [0], [])![0]!
  }
  const frozenRead = (filedUnder: string, options: Shelf & { frozen?: keyof typeof era } = {}) => groupsOf(frozenUnit(filedUnder, options))

  it('reads the shield’s Wound from the line printed under the model the map files the shield under, not twice', () =>
    expect(fielded('bearer')).toEqual([
      { models: 1, wounds: 3 },
      { models: 1, wounds: 4 },
    ]))

  it('adds it to the bearer where the map files the shield under no line', () =>
    expect(fielded('shield-entry')).toEqual([
      { models: 1, wounds: 3 },
      { models: 1, wounds: 5 },
    ]))

  it('reads the shield’s Wound from the line the catalogue gives it while the option the map files the shield under is taken', () =>
    expect(fielded('shield-entry', { gains: true })).toEqual([
      { models: 1, wounds: 3 },
      { models: 1, wounds: 4 },
    ]))

  it('reads it once for a pick whose saved VS Data choices this release no longer holds, which the catalogue builds', () =>
    expect(fielded('bearer', { vs: { models: { 'host.squad.retired': 2 }, options: {} } })).toEqual([
      { models: 1, wounds: 3 },
      { models: 1, wounds: 4 },
    ]))

  it('reads it once in a battle frozen before sheets held their bearers’ lines, as that battle read it off the line named for it', () =>
    expect(frozenRead('bearer', { frozen: 'before', bearerLine: 'Trooper w/ Storm Shield' })).toEqual([
      { models: 1, wounds: 3 },
      { models: 1, wounds: 4 },
    ]))

  it('reads a battle frozen since by the lines it recorded, not a line’s name', () =>
    expect(frozenRead('shield-entry', { bearerLine: 'Trooper w/ Storm Shield' })).toEqual([
      { models: 1, wounds: 3 },
      { models: 1, wounds: 5 },
    ]))

  // Both models hold the shield: the bearer on its line, which credits the shield's Wound by the rule's name, and the
  // trooper on the squad's plain line, as a Deathwatch Terminator Squad's Sergeant and a Terminator. The piece is named
  // as the rule: a bundle's credit names the bundle, which no freeze ever read for every bearer.
  it.each([
    { frozen: undefined, read: 'by each bearer’s own line', wounds: [4, 4] },
    { frozen: 'base' as const, read: 'for every bearer, as one frozen since sheets held their bearers’ lines read it', wounds: [3, 4] },
    { frozen: 'before' as const, read: 'for every bearer, as one frozen before, whose lines name no rule, read it', wounds: [3, 4] },
  ])('reads a line’s Wounds credit $read', ({ frozen, wounds }) => {
    const unit = frozenUnit('shield-entry', { gains: true, piece: 'Storm shield', frozen })
    const held = unit.carriers.find((carrier) => carrier.abilities)?.abilities
    const read = groupsOf({ ...unit, carriers: unit.carriers.map((carrier) => ({ ...carrier, abilities: held })) })
    expect(read?.flatMap((group) => Array.from({ length: group.models }, () => group.wounds)).toSorted((a, b) => a - b)).toEqual(wounds)
  })
})

describe('the invulnerable save a Detachment VS Data defines gives', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const unitOf = (id: string, name: string, keyword: number) => ({
    id,
    name,
    type: 'unit' as const,
    categoryLinks: [{ id: `${id}-keyword`, targetId: `keyword-${keyword}`, name: keyword ? 'Infantry' : 'Vehicle' }],
    profiles: [{ id: `${id}-profile`, name, typeName: 'Unit', characteristics: [{ name: 'T', $text: '9' }] }],
  })
  const modelOf = (id: string, name: string, keyword: number) => ({
    id,
    name,
    type: 'model' as const,
    constraints: [{ id: `${id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }],
    categoryLinks: [{ id: `${id}-keyword`, targetId: `keyword-${keyword}`, name: keyword ? 'Infantry' : 'Vehicle' }],
    profiles: [{ id: `${id}-profile`, name, typeName: 'Unit', characteristics: [{ name: 'T', $text: '9' }] }],
  })
  const book = {
    ...bookOf({
      categoryEntries: [
        { id: 'keyword-0', name: 'Vehicle' },
        { id: 'keyword-1', name: 'Infantry' },
      ],
      sharedSelectionEntries: [
        {
          id: 'detachment',
          name: 'Detachment',
          type: 'upgrade',
          selectionEntryGroups: [
            { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'shield', name: 'Shield Host', type: 'upgrade' }] },
          ],
        },
      ],
      selectionEntries: [
        unitOf('walker', 'Walker', 0),
        unitOf('trooper', 'Trooper', 1),
        {
          id: 'convoy',
          name: 'Convoy',
          type: 'unit',
          selectionEntries: [modelOf('tank', 'Tank', 0), modelOf('crew', 'Crew', 1)],
        },
      ],
    }),
  }
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        detachment: { 'host.shield': record('Shield Host', { faction: 'host', rules: ['host.shield.ward'] }) },
      },
    },
    { books: { cat: 'host' }, detachments: { shield: 'host.shield' }, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  const loaded = {
    ...book,
    vsRoster: {
      ...vsRoster,
      facts: { 'ability:host.shield.ward': { invulnerableSaveFor: { value: '5+', keywords: ['VEHICLE'] } } },
      abilities: { records: { byId: {}, bySheet: {} }, names: { 'host.shield.ward': 'Ward' } },
    },
  } as typeof book
  const saveOf = (entryId: string) =>
    datasheetIn(loaded, 'cat', entryId, {
      selections: [{ id: 'shield' }, { id: entryId }],
      unitSelectionIndex: 1,
    })?.profiles[0]?.values.find((value) => value.name === 'InSv')

  it('gives a unit holding its keywords the save', () =>
    expect(saveOf('walker')).toEqual({ name: 'InSv', value: '5+', baseValue: '', modifiers: ['Ward'] }))

  it('gives no save to a unit without its keywords', () => expect(saveOf('trooper')).toBeUndefined())

  // A book whose own datasheets print HOST, so a rule VS Data holds under the HOST Army Faction holds in its lists alone.
  const hostSaveOf = (armyFaction: string) => {
    const hosted = vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { host: record('Host', {}) },
          unit: { 'host.sentinel': record('Sentinel', { faction: 'host', factionKeywords: ['HOST'], keywords: [], sizes: [1] }) },
          detachment: { 'host.shield': record('Shield Host', { faction: 'host', rules: ['host.shield.ward'] }) },
        },
      },
      { books: { cat: 'host' }, detachments: { shield: 'host.shield' }, units: {}, enhancements: {} },
      null,
      () => undefined,
    )
    const withFaction = {
      ...book,
      vsRoster: {
        ...hosted,
        facts: { 'ability:host.shield.ward': { invulnerableSaveFor: { value: '5+', keywords: ['VEHICLE'] }, armyFaction } },
        abilities: { records: { byId: {}, bySheet: {} }, names: { 'host.shield.ward': 'Ward' } },
      },
    } as typeof book
    return datasheetIn(withFaction, 'cat', 'walker', {
      selections: [{ id: 'shield' }, { id: 'walker' }],
      unitSelectionIndex: 1,
    })?.profiles[0]?.values.find((value) => value.name === 'InSv')?.value
  }

  it('gives the save of a rule held under the army’s own Army Faction', () => expect(hostSaveOf('Host')).toBe('5+'))

  it('gives no save from a rule held under another Army Faction', () => expect(hostSaveOf('Other Host')).toBeUndefined())

  // An allied pick's sheet is read with its own book (Book 0) beside the list's (Book 1), whose Detachment it fights in
  // and whose Army Faction, HOST, the rule holds under, though the ally's own book prints none.
  const alliedShelf = (armyFaction: string) => {
    const shelf = shelfOf(
      { categoryEntries: [{ id: 'keyword-0', name: 'Vehicle' }], selectionEntries: [unitOf('walker', 'Walker', 0)] },
      {
        sharedSelectionEntries: [
          {
            id: 'detachment',
            name: 'Detachment',
            type: 'upgrade',
            selectionEntryGroups: [
              { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'shield', name: 'Shield Host', type: 'upgrade' }] },
            ],
          },
        ],
      },
    )
    const allied = vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { host: record('Host', {}), ally: record('Ally', {}) },
          unit: {
            'host.sentinel': record('Sentinel', { faction: 'host', factionKeywords: ['HOST'], keywords: [], sizes: [1] }),
            // A keyword its unit holds only in a HOST list, as an ally fielded in one.
            'ally.scout': record('Scout', {
              faction: 'ally',
              factionKeywords: ['ALLY'],
              keywords: [],
              conditionalKeywords: [{ keywords: ['HOSTBOUND'], when: { faction: 'host' } }],
              sizes: [1],
            }),
          },
          detachment: { 'host.shield': record('Shield Host', { faction: 'host', rules: ['host.shield.ward'] }) },
        },
      },
      { books: { cat: 'ally', 'cat-1': 'host' }, detachments: { shield: 'host.shield' }, units: {}, enhancements: {} },
      null,
      () => undefined,
    )
    return {
      ...shelf,
      vsRoster: {
        ...allied,
        facts: { 'ability:host.shield.ward': { invulnerableSaveFor: { value: '5+', keywords: ['VEHICLE'] }, armyFaction } },
        abilities: { records: { byId: {}, bySheet: {} }, names: { 'host.shield.ward': 'Ward' } },
      },
    } as typeof shelf
  }
  const alliedList = {
    catalogueId: 'cat',
    listCatalogueId: 'cat-1',
    entryId: 'walker',
    detachmentIds: ['shield'],
    picks: [{ entryId: 'walker', catalogueId: 'cat' }],
    pickIndex: 0,
  }
  const alliedSaveOf = (armyFaction: string) =>
    rosterLoadoutDatasheets(alliedShelf(armyFaction), alliedList, null).selected?.profiles[0]?.values.find((value) => value.name === 'InSv')
      ?.value

  it("gives an allied pick the save of its list's Detachment rule held under the list's Army Faction", () =>
    expect([alliedSaveOf('Host'), alliedSaveOf('Ally')]).toEqual(['5+', undefined]))

  it("reads an allied VS Data unit's keywords by its list's faction, which a Detachment rule's changes ask of it", () => {
    const shelf = alliedShelf('Host')
    const context = rosterDatasheetContext(shelf, alliedList)
    expect(context && vsKeywordsOf(vsDefinitionsOf(shelf)!, context.vsRoster, { unit: 'ally.scout', models: {}, options: {} })).toContain(
      'HOSTBOUND',
    )
  })

  const convoySaves = () =>
    datasheetIn(loaded, 'cat', 'convoy', {
      selections: [{ id: 'shield' }, { id: 'convoy', selections: [{ id: 'tank' }, { id: 'crew' }] }],
      unitSelectionIndex: 1,
    })?.profiles.map((profile) => [profile.name, profile.values.find((value) => value.name === 'InSv')?.value ?? null])

  it('gives the save only to the models holding its keywords', () =>
    expect(convoySaves()).toEqual([
      ['Tank', '5+'],
      ['Crew', null],
    ]))
})

describe('the abilities a Detachment VS Data defines grants', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const keywords = ['Character', 'Skitarii', 'Infantry', 'Tech-Priest', 'Vehicle']
  const unitOf = (id: string, name: string, held: string[], profiles: ReturnType<typeof ability>[] = []) => ({
    id,
    name,
    type: 'unit' as const,
    categoryLinks: held.map((keyword) => ({ id: `${id}-${keyword}`, targetId: `keyword-${keyword}`, name: keyword })),
    profiles,
  })
  const book = bookOf({
    categoryEntries: keywords.map((keyword) => ({ id: `keyword-${keyword}`, name: keyword })),
    sharedSelectionEntries: [
      {
        id: 'detachment',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          { id: 'detachments', name: 'Detachment', selectionEntries: [{ id: 'cohort', name: 'Hunter Cohort', type: 'upgrade' }] },
        ],
      },
    ],
    selectionEntries: [
      unitOf('rangers', 'Rangers', ['Skitarii', 'Infantry']),
      // A unit whose datasheet prints the ability the Detachment grants it.
      unitOf('hunters', 'Hunters', ['Skitarii', 'Infantry'], [ability('hunters-stealth', 'Stealth')]),
      unitOf('adherents', 'Adherents', ['Skitarii', 'Infantry'], [ability('adherents-protocol', 'Protocol (Alpha)')]),
      unitOf('tank', 'Tank', ['Vehicle']),
      unitOf('priest', 'Priest', ['Character', 'Tech-Priest']),
      // A datasheet whose VS Data unit's one model is a TECH-PRIEST, which the catalogue doesn't print.
      unitOf('squad', 'Squad', ['Skitarii']),
      // A unit named for a keyword it doesn't hold.
      unitOf('cogitator', 'Tech-Priest', ['Skitarii']),
      // A unit only one of whose models is a TECH-PRIEST.
      {
        ...unitOf('patrol', 'Patrol', ['Skitarii', 'Infantry']),
        selectionEntries: (
          [
            ['alpha', 'Alpha', ['Tech-Priest'], 1],
            ['trooper', 'Trooper', [], 4],
          ] as const
        ).map(([id, name, held, count]) => ({
          ...unitOf(`patrol-${id}`, name, [...held]),
          type: 'model' as const,
          constraints: (['min', 'max'] as const).map((type) => ({
            id: `patrol-${id}-${type}`,
            type,
            value: count,
            field: 'selections',
            scope: 'parent',
          })),
        })),
      },
    ],
  })
  // As VS Data's effect blocks state them: a grant to the units a rule names, to some models, to a CHARACTER leading a
  // unit it names, one under the rule's condition, and one to units the player picks as the battle begins.
  const rules: Record<string, [string, Record<string, unknown>[]]> = {
    'host.cohort.optimisation': ['Stealth Optimisation', [{ ability: 'Stealth', recipientKeywords: ['SKITARII INFANTRY'], to: 'unit' }]],
    'host.cohort.screed': ['Data Screed', [{ ability: 'Baffling Data Screed', models: 'TECH-PRIEST', to: 'models' }]],
    'host.cohort.retinue': [
      'Retinue',
      [{ ability: 'Feel No Pain 4+', recipientKeywords: ['SKITARII'], to: 'leader', whileAttached: true }],
    ],
    'host.cohort.transference': ['Transference', [{ ability: 'Feel No Pain 5+', conditional: true, to: 'unit' }]],
    'host.cohort.ambush': ['Ambush', [{ ability: 'Fights First', picked: {}, recipientKeywords: ['VEHICLE'], to: 'unit' }]],
  }
  type Rules = typeof rules
  const shelfWith = (armyFaction?: string, more: Rules = {}) => {
    const all = { ...rules, ...more }
    return {
      ...book,
      vsRoster: {
        ...vsRosterData(
          {
            release: 'test',
            rulesVersion: { edition: '11th', update: 'test' },
            unavailable: [],
            points: [],
            definitions: {
              faction: { host: record('Host', {}) },
              unit: {
                'host.rangers': record('Rangers', {
                  faction: 'host',
                  factionKeywords: ['HOST'],
                  keywords: ['SKITARII', 'INFANTRY'],
                  sizes: [5],
                }),
                // Units only VS Data defines: one of SKITARII INFANTRY, and one whose one model is a TECH-PRIEST.
                'host.stalkers': record('Stalkers', {
                  faction: 'host',
                  factionKeywords: ['HOST'],
                  keywords: ['SKITARII', 'INFANTRY'],
                  sizes: [5],
                }),
                'host.adepts': record('Adepts', { faction: 'host', factionKeywords: ['HOST'], keywords: ['SKITARII'], sizes: [1] }),
                // The Squad datasheet's unit, its own so the one above stays a unit only VS Data defines.
                'host.acolytes': record('Acolytes', { faction: 'host', factionKeywords: ['HOST'], keywords: ['SKITARII'], sizes: [1] }),
                // One whose Alpha alone is a TECH-PRIEST.
                'host.maniples': record('Maniples', {
                  faction: 'host',
                  factionKeywords: ['HOST'],
                  keywords: ['SKITARII', 'INFANTRY'],
                  sizes: [5],
                }),
              },
              model: {
                'host.rangers.ranger': record('Ranger', { unit: 'host.rangers', min: 5, max: 5, wargear: {} }),
                'host.stalkers.stalker': record('Stalker', { unit: 'host.stalkers', min: 5, max: 5, wargear: {} }),
                'host.adepts.adept': record('Adept', { unit: 'host.adepts', min: 1, max: 1, wargear: {}, keywords: ['TECH-PRIEST'] }),
                'host.acolytes.acolyte': record('Acolyte', {
                  unit: 'host.acolytes',
                  min: 1,
                  max: 1,
                  wargear: {},
                  keywords: ['TECH-PRIEST'],
                }),
                'host.maniples.alpha': record('Alpha', { unit: 'host.maniples', min: 1, max: 1, wargear: {}, keywords: ['TECH-PRIEST'] }),
                'host.maniples.trooper': record('Trooper', { unit: 'host.maniples', min: 4, max: 4, wargear: {} }),
              },
              detachment: { 'host.cohort': record('Hunter Cohort', { faction: 'host', rules: Object.keys(all) }) },
            },
          },
          {
            books: { cat: 'host' },
            detachments: { cohort: 'host.cohort' },
            units: { rangers: 'host.rangers', squad: 'host.acolytes' },
            enhancements: {},
          },
          null,
          () => 'Rangers',
        ),
        facts: Object.fromEntries(
          Object.entries(all).map(([id, [, granted]]) => [
            `ability:${id}`,
            textFactsOfVsData({
              // A keyword grant, as BATTLELINE, sits apart from the abilities a rule grants.
              grants: {
                abilities: granted.filter((grant) => !('keyword' in grant)).map((grant) => ({ ...grant, named: true })),
                ...(granted.some((grant) => 'keyword' in grant) ? { keywords: granted.filter((grant) => 'keyword' in grant) } : {}),
              },
              combat: null,
              ...(armyFaction ? { armyFaction } : {}),
            }),
          ]),
        ),
        abilities: {
          records: { byId: {}, bySheet: {} },
          names: Object.fromEntries(Object.entries(all).map(([id, [name]]) => [id, name])),
        },
      },
    } as typeof book
  }
  const loaded = shelfWith()
  const grantedTo = (entryId: string, shelf = loaded, vs = false) =>
    datasheetIn(shelf, 'cat', entryId, {
      selections: [{ id: 'cohort' }, { id: entryId }],
      unitSelectionIndex: 1,
      ...(vs ? { vsAtSelection: { 1: { unit: 'host.rangers', models: { 'host.rangers.ranger': 5 }, options: {} } } } : {}),
    })?.abilities.flatMap(({ name, kind, source, models, condition }) =>
      source ? [{ name, kind, source, ...(models ? { models } : {}), ...(condition ? { condition } : {}) }] : [],
    )
  const stealth = { name: 'Stealth', kind: 'core', source: 'Stealth Optimisation' }
  // Only some rules hold outright; the one under its rule's condition is starred, so neither a sheet nor the simulator,
  // which reads a Feel No Pain by its name, takes it as held.
  const transference = { name: 'Feel No Pain 5+*', kind: 'core', source: 'Transference', condition: 'while Transference applies' }

  it('gives the units holding the keywords a rule names its ability, and a unit it names none of only what reaches every unit', () =>
    expect([grantedTo('rangers'), grantedTo('tank')]).toEqual([[stealth, transference], [transference]]))

  it('gives a VS pick a rule’s ability its catalogue datasheet does not print', () =>
    expect(grantedTo('rangers', loaded, true)).toEqual([stealth, transference]))

  it('reads a VS pick’s grants by the models VS Data fields it with', () =>
    expect(
      datasheetIn(loaded, 'cat', 'squad', {
        selections: [{ id: 'cohort' }, { id: 'squad' }],
        unitSelectionIndex: 1,
        vsAtSelection: { 1: { unit: 'host.acolytes', models: { 'host.acolytes.acolyte': 1 }, options: {} } },
      })?.abilities.some((granted) => granted.source === 'Data Screed'),
    ).toBe(true))

  it('reads a VS bodyguard unit by VS Data’s keywords alone, not those its catalogue tree holds', () =>
    expect(
      datasheetIn(loaded, 'cat', 'priest', {
        selections: [{ id: 'cohort' }, { id: 'rangers' }, { id: 'priest' }],
        unitSelectionIndex: 2,
        companions: [1],
        host: 1,
        leads: () => true,
        // VS Data fields these Rangers as SKITARII without INFANTRY, which their catalogue tree prints.
        vsAtSelection: { 1: { unit: 'host.adepts', models: { 'host.adepts.adept': 1 }, options: {} } },
      })
        ?.abilities.flatMap(({ source }) => (source ? [source] : []))
        .toSorted(),
    ).toEqual(['Data Screed', 'Retinue', 'Transference']))

  it('gives some models’ grant that holds while attached only while their unit is attached', () => {
    const shelf = shelfWith(undefined, {
      'host.cohort.shroud': ['Shroud', [{ ability: 'Shroud', models: 'TECH-PRIEST', to: 'models', whileAttached: true }]],
    })
    const attached = datasheetIn(shelf, 'cat', 'priest', {
      selections: [{ id: 'cohort' }, { id: 'rangers' }, { id: 'priest' }],
      unitSelectionIndex: 2,
      companions: [1],
      host: 1,
    })
    expect([
      attached?.abilities.some((granted) => granted.source === 'Shroud'),
      grantedTo('priest', shelf)?.some((granted) => granted.source === 'Shroud'),
    ]).toEqual([true, false])
  })

  it('meets a grant’s counterpart only by the unit it stands with, never by the recipient’s own keywords', () => {
    const shelf = shelfWith(undefined, {
      'host.cohort.veil': [
        'Veil',
        [
          { ability: 'Veil', counterpart: ['TECH-PRIEST'], to: 'unit' },
          { ability: 'Shroud', models: 'TECH-PRIEST', counterpart: ['TECH-PRIEST'], to: 'models' },
        ],
      ],
    })
    const patrol = {
      id: 'patrol',
      selections: [
        { id: 'patrol-alpha', count: 1 },
        { id: 'patrol-trooper', count: 4 },
      ],
    }
    const beside = datasheetIn(shelf, 'cat', 'priest', {
      selections: [{ id: 'cohort' }, patrol, { id: 'priest' }],
      unitSelectionIndex: 2,
      companions: [1],
      host: 1,
    })
    const veiled = (abilities: { name: string; source?: string }[] | undefined) =>
      abilities?.flatMap(({ name, source }) => (source === 'Veil' ? [name] : [])).toSorted()
    expect([veiled(grantedTo('priest', shelf)), veiled(beside?.abilities)]).toEqual([[], ['Shroud', 'Veil']])
  })

  it('meets a grant’s counterpart by its companion’s keywords, never by its datasheet’s name', () =>
    expect(
      datasheetIn(
        shelfWith(undefined, { 'host.cohort.veil': ['Veil', [{ ability: 'Veil', counterpart: ['TECH-PRIEST'], to: 'unit' }]] }),
        'cat',
        'priest',
        { selections: [{ id: 'cohort' }, { id: 'cogitator' }, { id: 'priest' }], unitSelectionIndex: 2, companions: [1], host: 1 },
      )?.abilities.some((granted) => granted.source === 'Veil'),
    ).toBe(false))

  it('splits some models’ grant of deployment abilities into the core abilities', () =>
    expect(
      grantedTo(
        'priest',
        shelfWith(undefined, {
          'host.cohort.vanguard': ['Vanguard', [{ ability: 'deep strike and scouts 6"', models: 'TECH-PRIEST', to: 'models' }]],
        }),
      )
        ?.flatMap(({ name, source }) => (source === 'Vanguard' ? [name] : []))
        .toSorted(),
    ).toEqual(['Deep Strike', 'Scouts 6"']))

  it('gives no ability for a keyword a rule grants', () =>
    expect(
      grantedTo(
        'rangers',
        shelfWith(undefined, { 'host.cohort.line': ['Line', [{ keyword: 'BATTLELINE', recipientKeywords: ['SKITARII'], to: 'unit' }]] }),
      ),
    ).toEqual([stealth, transference]))

  it('gives an ability whose name differs only in a parenthetical from one the datasheet prints', () =>
    expect(
      grantedTo(
        'adherents',
        shelfWith(undefined, {
          'host.cohort.variants': ['Variants', [{ ability: 'Protocol (Beta)', recipientKeywords: ['SKITARII INFANTRY'], to: 'unit' }]],
        }),
      )?.flatMap(({ name, source }) => (source === 'Variants' ? [name] : [])),
    ).toEqual(['Protocol (Beta)']))

  it('gives a models’ grant to the models holding its keyword', () =>
    expect(grantedTo('priest')).toEqual([
      { name: 'Baffling Data Screed', kind: 'core', source: 'Data Screed', models: 'TECH-PRIEST' },
      transference,
    ]))

  it('gives a leader’s grant to a CHARACTER only while it leads a unit the rule names', () => {
    const led = datasheetIn(loaded, 'cat', 'priest', {
      selections: [{ id: 'cohort' }, { id: 'rangers' }, { id: 'priest' }],
      unitSelectionIndex: 2,
      companions: [1],
      host: 1,
      leads: () => true,
    })?.abilities.find((granted) => granted.source === 'Retinue')
    expect([led?.name, grantedTo('priest')?.some((granted) => granted.source === 'Retinue')]).toEqual(['Feel No Pain 4+', false])
  })

  it('gives no leader’s grant to a CHARACTER attached in a role other than Leader in this army', () =>
    expect(
      datasheetIn(loaded, 'cat', 'priest', {
        selections: [{ id: 'cohort' }, { id: 'rangers' }, { id: 'priest' }],
        unitSelectionIndex: 2,
        companions: [1],
        host: 1,
      })?.abilities.some((granted) => granted.source === 'Retinue'),
    ).toBe(false))

  it('reads a bodyguard unit only VS Data defines by its VS Data keywords', () =>
    expect(
      datasheetIn(loaded, 'cat', 'priest', {
        selections: [{ id: 'cohort' }, { id: 'vs:host.stalkers' }, { id: 'priest' }],
        unitSelectionIndex: 2,
        companions: [1],
        host: 1,
        leads: () => true,
        vsAtSelection: { 1: { unit: 'host.stalkers', models: { 'host.stalkers.stalker': 5 }, options: {} } },
      })
        ?.abilities.flatMap(({ source }) => (source ? [source] : []))
        .toSorted(),
    ).toEqual(['Data Screed', 'Retinue', 'Stealth Optimisation', 'Transference']))

  it('gives each of one rule’s same-named grants its own chip', () => {
    const cloak = shelfWith(undefined, {
      'host.cohort.cloak': [
        'Cloak',
        [
          { ability: 'Deep Strike', recipientKeywords: ['TECH-PRIEST'], to: 'unit' },
          { ability: 'Deep Strike', models: 'TECH-PRIEST', to: 'models' },
        ],
      ],
    })
    const ids = datasheetIn(cloak, 'cat', 'priest', {
      selections: [{ id: 'cohort' }, { id: 'priest' }],
      unitSelectionIndex: 1,
    })?.abilities.flatMap(({ id, source }) => (source === 'Cloak' ? [id] : []))
    expect([ids?.length, new Set(ids).size]).toEqual([2, 2])
  })

  it('keeps apart abilities whose names differ only in a parenthetical, each with its own chip', () => {
    const ids = datasheetIn(
      shelfWith(undefined, {
        'host.cohort.variants': [
          'Variants',
          [
            { ability: 'Protocol (Alpha)', recipientKeywords: ['TECH-PRIEST'], to: 'unit' },
            { ability: 'Protocol (Beta)', recipientKeywords: ['TECH-PRIEST'], to: 'unit' },
          ],
        ],
      }),
      'cat',
      'priest',
      { selections: [{ id: 'cohort' }, { id: 'priest' }], unitSelectionIndex: 1 },
    )?.abilities.flatMap(({ id, source }) => (source === 'Variants' ? [id] : []))
    expect([ids?.length, new Set(ids).size]).toEqual([2, 2])
  })

  it('gives no leader’s grant to a CHARACTER that is the bodyguard unit others join', () =>
    expect(
      datasheetIn(loaded, 'cat', 'priest', {
        selections: [{ id: 'cohort' }, { id: 'priest' }, { id: 'rangers' }],
        unitSelectionIndex: 1,
        companions: [2],
        host: 1,
      })?.abilities.some((granted) => granted.source === 'Retinue'),
    ).toBe(false))

  it('gives a Leader the grant to the units a rule names while it leads one', () =>
    expect(
      datasheetIn(loaded, 'cat', 'priest', {
        selections: [{ id: 'cohort' }, { id: 'rangers' }, { id: 'priest' }],
        unitSelectionIndex: 2,
        companions: [1],
        host: 1,
      })?.abilities.find((granted) => granted.source === 'Stealth Optimisation')?.name,
    ).toBe('Stealth'))

  it('keeps whole an ability whose name only contains a deployment ability', () =>
    expect(
      grantedTo(
        'hunters',
        shelfWith(undefined, {
          'host.cohort.projectors': [
            'Projectors',
            [{ ability: 'Localised Stealth Projectors', recipientKeywords: ['SKITARII INFANTRY'], to: 'unit' }],
          ],
        }),
      ),
    ).toContainEqual({ name: 'Localised Stealth Projectors', kind: 'core', source: 'Projectors' }))

  it('keeps a grant to some models apart from the same ability the whole unit is given', () =>
    expect(
      grantedTo(
        'priest',
        shelfWith(undefined, {
          'host.cohort.veil': ['Veil', [{ ability: 'Deep Strike', recipientKeywords: ['TECH-PRIEST'], to: 'unit' }]],
          'host.cohort.shadow': ['Shadow', [{ ability: 'Deep Strike', models: 'TECH-PRIEST', to: 'models' }]],
        }),
      )
        ?.filter((granted) => granted.name === 'Deep Strike')
        .map(({ source, models }) => [source, models ?? null])
        .toSorted(),
    ).toEqual([
      ['Shadow', 'TECH-PRIEST'],
      ['Veil', null],
    ]))

  it('counts only a grant a unit holds outright among the abilities deployment reads', () => {
    const names = contextualAbilityNamesIn(loaded, 'cat', 'tank', { selections: [{ id: 'cohort' }, { id: 'tank' }], unitSelectionIndex: 1 })
    expect(names.filter((name) => /stealth|feel no pain|fights first/i.test(name))).toEqual([])
    expect(
      contextualAbilityNamesIn(loaded, 'cat', 'rangers', { selections: [{ id: 'cohort' }, { id: 'rangers' }], unitSelectionIndex: 1 }),
    ).toEqual(['Stealth'])
  })

  // As a list prices its units, which says what deployment each may use.
  const deploymentOf = (shelf: typeof loaded, units: RosterPick[]) =>
    calculateRosterPrice(
      { catalogueId: 'cat', detachmentIds: ['cohort'], disposition: null, waivedRules: ['warlord'], limit: 2000, units },
      shelf,
      null,
    )?.units.map((unit) => unit.formationOptions)

  it('counts a models’ grant for deployment where the list gives the whole unit its keyword', () =>
    expect(
      contextualAbilityNamesIn(
        shelfWith(undefined, { 'host.cohort.acolytes': ['Acolytes', [{ ability: 'Deep Strike', models: 'ACOLYTE', to: 'models' }]] }),
        'cat',
        'patrol',
        {
          selections: [
            { id: 'cohort' },
            {
              id: 'patrol',
              selections: [
                { id: 'patrol-alpha', count: 1 },
                { id: 'patrol-trooper', count: 4 },
              ],
            },
          ],
          unitSelectionIndex: 1,
          // As pricing fields it, with ACOLYTE a Detachment gives the unit, which its catalogue tree doesn't hold.
          unitKeywords: ['Skitarii', 'Infantry', 'Tech-Priest', 'Acolyte'],
        },
      ).includes('Deep Strike'),
    ).toBe(true))

  it('counts a models’ grant for deployment only where every model of the unit holds its keyword', () => {
    const shadow = shelfWith(undefined, {
      'host.cohort.shadow': ['Shadow', [{ ability: 'Deep Strike', models: 'TECH-PRIEST', to: 'models' }]],
    })
    const patrol = {
      id: 'patrol',
      selections: [
        { id: 'patrol-alpha', count: 1 },
        { id: 'patrol-trooper', count: 4 },
      ],
    }
    // The grant reaches the patrol's TECH-PRIEST, so its sheet shows it.
    expect(
      datasheetIn(shadow, 'cat', 'patrol', { selections: [{ id: 'cohort' }, patrol], unitSelectionIndex: 1 })?.abilities.find(
        (granted) => granted.source === 'Shadow',
      )?.models,
    ).toBe('TECH-PRIEST')
    expect(deploymentOf(shadow, [{ entryId: 'patrol' }, { entryId: 'priest' }])).toEqual([[], ['deep-strike']])
  })

  it('counts a models’ grant for deployment by the models a VS pick fields', () =>
    expect(
      deploymentOf(
        shelfWith(undefined, {
          'host.cohort.shadow': ['Shadow', [{ ability: 'Deep Strike', models: 'TECH-PRIEST', to: 'models' }]],
        }),
        [
          { entryId: 'vs:host.maniples', vs: { models: { 'host.maniples.alpha': 1, 'host.maniples.trooper': 4 }, options: {} } },
          // A model the pick leaves out stands at its minimum.
          { entryId: 'vs:host.maniples', vs: { models: { 'host.maniples.alpha': 1 }, options: {} } },
          { entryId: 'vs:host.adepts', vs: { models: { 'host.adepts.adept': 1 }, options: {} } },
          // A VS pick of a datasheet the catalogue prints without the keyword its VS Data models hold.
          { entryId: 'squad', vs: { models: { 'host.acolytes.acolyte': 1 }, options: {} } },
        ],
      ),
    ).toEqual([[], [], ['deep-strike'], ['deep-strike']]))

  it('counts for deployment only a grant of a deployment ability by its whole name', () =>
    expect(
      deploymentOf(
        shelfWith(undefined, {
          'host.cohort.protocols': [
            'Protocols',
            ['Deep Strike Protocols', 'Infiltrator Protocols', 'Scouts of the Chapter'].map((written) => ({
              ability: written,
              recipientKeywords: ['SKITARII INFANTRY'],
              to: 'unit',
            })),
          ],
        }),
        [{ entryId: 'rangers' }],
      ),
    ).toEqual([[]]))

  it('counts for deployment the grant a unit only VS Data defines holds by its keywords', () =>
    expect(
      deploymentOf(
        shelfWith(undefined, {
          'host.cohort.drop': ['Drop', [{ ability: 'Deep Strike', recipientKeywords: ['SKITARII INFANTRY'], to: 'unit' }]],
        }),
        [{ entryId: 'vs:host.stalkers', vs: { models: { 'host.stalkers.stalker': 5 }, options: {} } }],
      ),
    ).toEqual([['deep-strike']]))

  it('gives nothing from a rule held under another Army Faction', () =>
    expect([grantedTo('rangers', shelfWith('Host')), grantedTo('rangers', shelfWith('Other Host'))]).toEqual([[stealth, transference], []]))

  it('shows an ability the datasheet prints once, as its own copy', () =>
    expect(
      datasheetIn(loaded, 'cat', 'hunters', { selections: [{ id: 'cohort' }, { id: 'hunters' }], unitSelectionIndex: 1 })
        ?.abilities.filter((held) => held.name === 'Stealth')
        .map(({ kind, source }) => [kind, source ?? null]),
    ).toEqual([['datasheet', null]]))
})

describe('the abilities a datasheet lists once for the VS Data ability they stand for', () => {
  const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
  const roster = (units: Record<string, string> = {}) =>
    vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { host: record('Host'), chaos: record('Chaos') },
          unit: { 'chaos.titan': record('Titan', { faction: 'chaos', keywords: [], sizes: [1] }) },
        },
      },
      { books: { cat: 'host' }, detachments: {}, units, enhancements: {} },
      null,
      () => 'Sheet',
    )
  const worded = (profile: ReturnType<typeof ability>, text: string) => ({
    ...profile,
    characteristics: [{ name: 'Description', $text: text }],
  })
  const sheetBook = (
    unit: Partial<SelectionEntry>,
    records: Record<string, string>,
    { units, names = {} }: { units?: Record<string, string>; names?: Record<string, string> } = {},
  ) => ({
    ...bookOf({ selectionEntries: [{ id: 'sheet', name: 'Sheet', type: 'unit', ...unit }] }),
    vsRoster: { ...roster(units), facts: {}, abilities: { records: { byId: records, bySheet: {} }, names } },
  })
  const listed = (
    unit: Partial<SelectionEntry>,
    records: Record<string, string>,
    kind: 'wargear' | 'datasheet',
    {
      context,
      ...links
    }: { units?: Record<string, string>; names?: Record<string, string>; context?: Parameters<typeof datasheetIn>[3] } = {},
  ) => datasheetIn(sheetBook(unit, records, links), 'cat', 'sheet', context)?.abilities.filter((shown) => shown.kind === kind)
  const named = (shown: ReturnType<typeof listed>) => shown?.map(({ name }) => name)

  const shieldOptions: Partial<SelectionEntry> = {
    selectionEntries: (
      [
        ['one', 'The bearer has +1 Wounds.'],
        ['other', 'Add 1 to the bearer’s Wounds characteristic.'],
      ] as const
    ).map(([id, text]) => ({
      id,
      name: 'Relic Shield',
      type: 'upgrade' as const,
      profiles: [worded(ability(`${id}-ability`, 'Relic Shield'), text)],
    })),
  }
  const shieldRecords = (one: string, other: string) => ({ 'one-ability': `ability:${one}`, 'other-ability': `ability:${other}` })
  const shields = (one: string, other: string, context?: Parameters<typeof datasheetIn>[3]) =>
    named(listed(shieldOptions, shieldRecords(one, other), 'wargear', { context }))

  it('lists once the wargear abilities that stand for one VS Data ability, however the catalogue words them', () =>
    expect(shields('host.sheet.relic-shield', 'host.sheet.relic-shield')).toEqual(['Relic Shield']))

  it('keeps apart wargear abilities of one name that stand for different VS Data abilities', () =>
    expect(shields('host.sheet.relic-shield', 'host.sheet.storm-shield')).toEqual(['Relic Shield', 'Relic Shield']))

  // The reference page lists every option's abilities as a default unit holding none.
  it('lists once on the reference page the wargear abilities that stand for one VS Data ability', () =>
    expect(
      named(
        referenceAbilitiesIn(
          sheetBook(shieldOptions, shieldRecords('host.sheet.relic-shield', 'host.sheet.relic-shield')),
          'cat',
          'sheet',
        ).filter((shown) => shown.kind === 'wargear'),
      ),
    ).toEqual(['Relic Shield']))

  // Combat finds each piece's bearers by the profile they hold, so a pick's sheet keeps every piece its models hold.
  it('keeps apart the wargear a roster pick’s models hold, though they stand for one VS Data ability', () =>
    expect(
      shields('host.sheet.relic-shield', 'host.sheet.relic-shield', {
        selections: [{ id: 'sheet', selections: [{ id: 'one' }, { id: 'other' }] }],
        unitSelectionIndex: 0,
      }),
    ).toEqual(['Relic Shield', 'Relic Shield']))

  // A Legends Court of the Archon prints two rules, one tagged, that VS Data links to one record.
  it('keeps apart datasheet abilities a tag names apart, though VS Data links them to one record', () =>
    expect(
      named(
        listed(
          { profiles: [ability('plain', 'Court of the Archon'), ability('legends', 'Court of the Archon [Legends]')] },
          { plain: 'ability:host.sheet.court-of-the-archon', legends: 'ability:host.sheet.court-of-the-archon' },
          'datasheet',
        ),
      ),
    ).toEqual(['Court of the Archon', 'Court of the Archon [Legends]']))

  it('keeps apart differently named datasheet abilities that VS Data links to one record', () =>
    expect(
      named(
        listed(
          { profiles: [ability('leader', 'Leader'), ability('support', 'Support')] },
          { leader: 'ability:host.sheet.support', support: 'ability:host.sheet.support' },
          'datasheet',
        ),
      ),
    ).toEqual(['Leader', 'Support']))

  // Combat judges the kept copy's Army Faction by its own record, so a chaos book keeps its Chaos Titan's copy.
  it('lists once, as the book’s own unit’s copy, the abilities whose records the book reads as that unit’s one record', () =>
    expect(
      listed(
        {
          profiles: [
            worded(ability('imperial', 'Titanic Fire Support'), 'The Imperial Titan’s words.'),
            worded(ability('chaos', 'Titanic Fire Support'), 'The Chaos Titan’s words.'),
          ],
        },
        { imperial: 'ability:imperial.titan.titanic-fire-support', chaos: 'ability:chaos.titan.titanic-fire-support' },
        'datasheet',
        {
          units: { 'cat/sheet': 'chaos.titan' },
          names: {
            'imperial.titan.titanic-fire-support': 'Titanic Fire Support',
            'chaos.titan.titanic-fire-support': 'Titanic Fire Support',
          },
        },
      )?.map(({ id }) => id),
    ).toEqual(['chaos']))

  // A card shows its summary only beside the profile's text, so a copy with text outranks the book's own title alone.
  it('lists once, as the copy with text, abilities of one record where the book’s own copy prints only a title', () =>
    expect(
      listed(
        {
          profiles: [
            worded(ability('imperial', 'Titanic Fire Support'), 'The Imperial Titan’s words.'),
            { ...ability('chaos', 'Titanic Fire Support'), characteristics: [] },
          ],
        },
        { imperial: 'ability:imperial.titan.titanic-fire-support', chaos: 'ability:chaos.titan.titanic-fire-support' },
        'datasheet',
        {
          units: { 'cat/sheet': 'chaos.titan' },
          names: {
            'imperial.titan.titanic-fire-support': 'Titanic Fire Support',
            'chaos.titan.titanic-fire-support': 'Titanic Fire Support',
          },
        },
      )?.map(({ id }) => id),
    ).toEqual(['imperial']))
})

describe('the alert a datasheet ability suggests', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const timings = [{ moment: 'phase-start' as const, phase: 'shooting' as const, turn: 'your-turn' as const }]
  const book = bookOf({ selectionEntries: [{ id: 'trooper', name: 'Trooper', type: 'unit' }] })
  const loaded = {
    ...book,
    vsRoster: {
      ...vsRosterData(
        {
          release: 'test',
          rulesVersion: { edition: '11th', update: 'test' },
          unavailable: [],
          points: [],
          definitions: { faction: { host: record('Host', {}) } },
        },
        { books: { cat: 'host' }, detachments: {}, units: {}, enhancements: {} },
        null,
        () => undefined,
      ),
      facts: {
        'ability:host.volley': { reminder: { timings } },
        'ability:host.vigil': { reminder: { timings: [] } },
        'core-ability:deadly-demise': { reminder: { timings: [], whileDestroyed: true as const } },
        'ability:host.ward': { reminder: { timings } },
        'ability:host.oath': {
          reminder: { timings: [] },
          abilityGrants: { matched: true, grants: [{ written: 'Ward', recipient: 'unit' as const }] },
        },
      },
      abilities: { records: { byId: { vigil: 'ability:host.vigil' }, bySheet: {} }, names: {} },
    },
  }

  // VS Data reading a rule as acting at no moment holds over words that name one; the editor no longer reads words.
  it('suggests what VS Data records, an empty list included, and reads only the app’s own words without a record', () => {
    const words = 'At the start of your Command phase, keep watch.'
    const abilities = [
      { id: 'vs-volley', name: 'Volley', description: null, kind: 'wargear' as const, vsDataId: 'host.volley' },
      { id: 'vigil', name: 'Vigil', description: words, kind: 'datasheet' as const },
      { id: 'watch', name: 'Watch', description: words, kind: 'datasheet' as const },
    ]
    const sheet = { ...datasheetIn(book, 'cat', 'trooper')!, abilities }

    expect(describeDatasheetAbilities(loaded, 'cat', sheet, null)?.abilities.map(({ name, reminder }) => [name, reminder])).toEqual([
      ['Volley', { timings }],
      ['Vigil', { timings: [] }],
      ['Watch', { timings: [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }] }],
    ])
  })

  // A row with no words reads its core ability's record, and a granted chip the record of its own ability, never the
  // timing of the rule granting it, as VS Data's are the only facts such rows have.
  it('suggests a wordless core row’s or granted chip’s timing from its own record, never the granting rule’s', () => {
    const granted = { description: null, kind: 'core' as const, source: 'Oath' }
    const abilities = [
      { id: 'demise', name: 'Deadly Demise D6', description: null, kind: 'core' as const },
      { ...granted, id: 'granted:ward', name: 'Ward', grantStatedIn: 'host.ward' },
      { ...granted, id: 'granted:shield', name: 'Shield', grantRecord: 'host.ward', grantStatedIn: 'host.oath' },
      { ...granted, id: 'granted:aegis', name: 'Aegis', grantStatedIn: 'host.oath' },
    ]
    const sheet = { ...datasheetIn(book, 'cat', 'trooper')!, abilities }

    expect(describeDatasheetAbilities(loaded, 'cat', sheet, null)?.abilities.map(({ name, reminder }) => [name, reminder])).toEqual([
      ['Deadly Demise D6', { timings: [], whileDestroyed: true }],
      ['Ward', { timings }],
      ['Shield', { timings }],
      ['Aegis', undefined],
    ])
  })
})
