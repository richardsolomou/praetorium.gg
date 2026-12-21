import { describe, expect, it } from 'vitest'
import { buildIndex } from './catalogue'
import { carriedWargear, carrierModelProfiles, combatCarriers } from './combatLoadout'
import { combatPlan } from './combatProfiles'
import { loadoutSheet, optimizeLoadout, type LoadoutScoring } from './combatLoadouts'
import { DEFAULT_COMBAT_OPTIONS } from './combat'
import type { Selection } from './evaluate'
import { datasheetFixture } from './datasheet.fixtures'

const index = buildIndex(
  [
    {
      catalogue: {
        id: 'catalogue',
        name: 'Catalogue',
        costTypes: [{ id: 'pts', name: 'pts' }],
        selectionEntries: [
          {
            id: 'unit',
            name: 'Squad',
            type: 'unit',
            selectionEntries: [
              { id: 'leader', name: 'Leader', type: 'model', selectionEntries: [{ id: 'fist', name: 'Fist', type: 'upgrade' }] },
              {
                id: 'trooper',
                name: 'Trooper',
                type: 'model',
                selectionEntries: [
                  { id: 'rifle', name: 'Rifle', type: 'upgrade', collective: true },
                  { id: 'blade', name: 'Blade', type: 'upgrade' },
                ],
              },
            ],
          },
          { id: 'tank', name: 'Tank', type: 'unit', selectionEntries: [{ id: 'cannon', name: 'Cannon', type: 'upgrade' }] },
        ],
      },
    },
  ],
  'test',
)

describe('combat weapon ownership', () => {
  it('retains linked model profile identities separately from equipment-bearing selection names', () => {
    const data = buildIndex(
      [
        {
          catalogue: {
            id: 'profiles',
            name: 'Profiles',
            costTypes: [{ id: 'pts', name: 'pts' }],
            sharedProfiles: [{ id: 'shield', name: 'Trooper with shield', typeName: 'Unit' }],
            selectionEntries: [
              {
                id: 'trooper',
                name: 'Trooper with hammer and shield',
                type: 'model',
                infoLinks: [{ id: 'stats', targetId: 'shield', type: 'profile' }],
              },
            ],
          },
        },
      ],
      'test',
    )
    expect(combatCarriers({ id: 'trooper' }, data)[0]?.modelProfileIds).toEqual(['shield'])
  })
  const stats = (name: string, wounds: string) => ({
    id: `${name}-${wounds}`,
    name,
    typeName: 'Unit',
    characteristics: [
      { name: 'T', $text: '4' },
      { name: 'W', $text: wounds },
    ],
  })
  const sheetProfile = (id: string, name: string, wounds: string) => ({
    id,
    name,
    values: [
      { name: 'T', value: '4' },
      { name: 'W', value: wounds },
    ],
  })
  it('gives a model without a profile of its own the one profile on its unit', () => {
    const data = buildIndex(
      [
        {
          catalogue: {
            id: 'profiles',
            name: 'Profiles',
            costTypes: [{ id: 'pts', name: 'pts' }],
            selectionEntries: [
              {
                id: 'squad',
                name: 'Squad',
                type: 'unit',
                profiles: [stats('Trooper', '2')],
                selectionEntries: [{ id: 'gunner', name: 'Trooper w/ gun', type: 'model' }],
              },
            ],
          },
        },
      ],
      'test',
    )
    expect(combatCarriers({ id: 'squad', selections: [{ id: 'gunner' }] }, data)[0]?.modelProfileIds).toEqual(['Trooper-2'])
  })
  it('finds the datasheet profile a model’s equal profile was merged into, not one that only shares its name', () => {
    const data = buildIndex(
      [
        {
          catalogue: {
            id: 'profiles',
            name: 'Profiles',
            costTypes: [{ id: 'pts', name: 'pts' }],
            selectionEntries: [{ id: 'gunner', name: 'Trooper w/ gun', type: 'model', profiles: [stats('Trooper', '2')] }],
          },
        },
      ],
      'test',
    )
    const [carrier] = combatCarriers({ id: 'gunner' }, data)
    const kept = sheetProfile('kept', 'Trooper', '2')
    const granted = { ...kept, values: [...kept.values, { name: 'InSv', value: '4+', baseValue: '' }] }
    expect(carrierModelProfiles(carrier!, [sheetProfile('shielded', 'Trooper', '3'), granted])).toEqual([1])
  })
  it('finds the one datasheet profile of a merged model’s name where the datasheet prints other values than its own', () => {
    const data = buildIndex(
      [
        {
          catalogue: {
            id: 'profiles',
            name: 'Profiles',
            costTypes: [{ id: 'pts', name: 'pts' }],
            selectionEntries: [{ id: 'gunner', name: 'Trooper w/ gun', type: 'model', profiles: [stats('Trooper', '2')] }],
          },
        },
      ],
      'test',
    )
    const [carrier] = combatCarriers({ id: 'gunner' }, data)
    expect(carrierModelProfiles(carrier!, [sheetProfile('kept', 'Trooper', '3')])).toEqual([0])
  })
  it('finds a VS Data model on the one profile a datasheet prints for every model, though it is named otherwise', () => {
    const felarch = { name: 'Voidreaver Felarch', models: 1, weapons: [] }
    expect(carrierModelProfiles(felarch, [sheetProfile('voidreaver', 'Corsair Voidreaver', '1')])).toEqual([0])
  })
  it('finds no profile for a VS Data model named for none of several', () => {
    const felarch = { name: 'Voidreaver Felarch', models: 1, weapons: [] }
    expect(
      carrierModelProfiles(felarch, [sheetProfile('voidreaver', 'Corsair Voidreaver', '1'), sheetProfile('other', 'Other', '2')]),
    ).toEqual([])
  })
  it('keeps specialists separate and respects pooled and per-model counts', () => {
    expect(
      combatCarriers(
        {
          id: 'unit',
          selections: [
            { id: 'leader', count: 1, selections: [{ id: 'fist' }] },
            { id: 'trooper', count: 4, selections: [{ id: 'rifle', count: 4 }, { id: 'blade' }] },
          ],
        },
        index,
      ),
    ).toEqual([
      { name: 'Leader', models: 1, weapons: [{ name: 'Fist', count: 1 }] },
      {
        name: 'Trooper',
        models: 4,
        weapons: [
          { name: 'Rifle', count: 4 },
          { name: 'Blade', count: 4 },
        ],
      },
    ])
  })
  it('counts every model holding a wargear ability stored once per model as its bearer', () => {
    const data = buildIndex(
      [
        {
          catalogue: {
            id: 'shields',
            name: 'Shields',
            costTypes: [{ id: 'pts', name: 'pts' }],
            selectionEntries: [
              {
                id: 'terminator',
                name: 'Terminator',
                type: 'model',
                selectionEntries: [
                  {
                    id: 'hammer-and-shield',
                    name: 'Hammer & Shield',
                    type: 'upgrade',
                    selectionEntries: [
                      {
                        id: 'shield',
                        name: 'Shield',
                        type: 'upgrade',
                        profiles: [{ id: 'shield-rule', name: 'Shield', typeName: 'Abilities' }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
      ],
      'test',
    )
    const [carrier] = combatCarriers(
      { id: 'terminator', count: 4, selections: [{ id: 'hammer-and-shield', selections: [{ id: 'shield' }] }] },
      data,
    )
    expect(carrier?.abilities).toEqual({ 'shield-rule': 4 })
  })
  it('treats a unit without model children as one model', () => {
    expect(combatCarriers({ id: 'tank', selections: [{ id: 'cannon', count: 2 }] }, index)).toEqual([
      { name: 'Tank', models: 1, weapons: [{ name: 'Cannon', count: 2 }] },
    ])
  })
  it('does not count removed models', () => {
    expect(
      combatCarriers(
        {
          id: 'unit',
          selections: [
            { id: 'leader', count: 0, selections: [{ id: 'fist' }] },
            { id: 'trooper', selections: [{ id: 'blade' }] },
          ],
        },
        index,
      ).map((carrier) => carrier.name),
    ).toEqual(['Trooper'])
  })
})

describe('exclusive squad weapon choices', () => {
  const profile = (name: string) => ({
    id: name,
    name,
    typeName: 'Melee Weapons',
    characteristics: Object.entries({ A: '1', WS: '2+', S: '6', AP: '-2', D: '2', Keywords: '-' }).map(([characteristic, $text]) => ({
      name: characteristic,
      typeId: characteristic,
      $text,
    })),
  })
  const book = (maximum = 1) =>
    buildIndex(
      [
        {
          catalogue: {
            id: 'catalogue',
            name: 'Catalogue',
            costTypes: [{ id: 'pts', name: 'pts' }],
            selectionEntries: [
              {
                id: 'unit',
                name: 'Squad',
                type: 'unit',
                selectionEntries: [
                  {
                    id: 'model',
                    name: 'Trooper',
                    type: 'model',
                    selectionEntries: [
                      { id: 'Pistol', name: 'Pistol', type: 'upgrade', collective: true, profiles: [profile('Pistol')] },
                      {
                        id: 'Shield',
                        name: 'Shield',
                        type: 'upgrade',
                        collective: true,
                        profiles: [{ id: 'shield-rule', name: 'Shield', typeName: 'Abilities' }],
                      },
                    ],
                    selectionEntryGroups: [
                      {
                        id: 'weapons',
                        name: 'Weapons',
                        constraints: [{ id: 'maximum', type: 'max', field: 'selections', scope: 'parent', value: 1 }],
                        ...(maximum !== 1 ? { modifiers: [{ type: 'set', field: 'maximum', value: maximum }] } : {}),
                        selectionEntries: ['Mace', 'Sword'].map((name) => ({
                          id: name,
                          name,
                          type: 'upgrade',
                          collective: true,
                          profiles: [profile(name)],
                        })),
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
      ],
      'test',
    )
  const selection = (maces: number, swords: number): Selection => ({
    id: 'unit',
    selections: [
      {
        id: 'model',
        count: 4,
        selections: [
          {
            id: 'weapons',
            selections: [
              { id: 'Mace', count: maces },
              { id: 'Sword', count: swords },
            ],
          },
        ],
      },
    ],
  })
  const weapons = ['Mace', 'Sword'].map((name) => ({
    id: name,
    name,
    type: 'Melee Weapons',
    values: profile(name).characteristics.map(({ name: characteristic, $text }) => ({ name: characteristic, value: $text })),
  }))
  const sheet = datasheetFixture()
  const attack = (maces: number, swords: number, maximum = 1) => {
    const carriers = combatCarriers(selection(maces, swords), book(maximum))
    return combatPlan(loadoutSheet(sheet, weapons, carriers), carriers, [], 'melee')
  }
  it('attacks with both weapons when each model chooses exactly one', () => {
    expect(attack(3, 1).active.map(({ profile: weapon, count }) => [weapon.name, count])).toEqual([
      ['Mace', 3],
      ['Sword', 1],
    ])
  })
  it('accepts every complete allocation of the exclusive choice', () => {
    expect([0, 1, 2, 3, 4].map((maces) => attack(maces, 4 - maces).errors)).toEqual([[], [], [], [], []])
  })
  it('refuses overlapping ownership when a modifier permits two weapons per model', () => {
    expect(attack(2, 2, 2).errors).toEqual(['Trooper: melee allocation needs individual model ownership.'])
  })
  it('refuses an incomplete allocation', () => {
    expect(attack(1, 1).errors).toEqual(['Trooper: melee allocation needs individual model ownership.'])
  })
  it('distributes shared collective equipment without duplicating it', () => {
    const selected = selection(3, 1)
    selected.selections = selected.selections!.map((model) => ({
      ...model,
      selections: [...model.selections!, { id: 'Pistol', count: 4 }],
    }))
    expect(
      combatCarriers(selected, book()).map(({ models, weapons: carried }) => ({
        models,
        pistol: carried.find((weapon) => weapon.name === 'Pistol')?.count,
      })),
    ).toEqual([
      { models: 3, pistol: 3 },
      { models: 1, pistol: 1 },
    ])
  })
  it('keeps independent partial equipment ambiguous', () => {
    const selected = selection(3, 1)
    selected.selections = selected.selections!.map((model) => ({
      ...model,
      selections: [...model.selections!, { id: 'Pistol', count: 1 }],
    }))
    expect(combatCarriers(selected, book()).map(({ models }) => models)).toEqual([4])
  })
  // Split two and two by their weapons and pistols, each choice's models would hold half a shield, which no model can.
  it('keeps a squad whole where one shield is shared across an exclusive choice', () => {
    const selected = selection(2, 2)
    selected.selections = selected.selections!.map((model) => ({
      ...model,
      selections: [...model.selections!, { id: 'Pistol', count: 4 }, { id: 'Shield', count: 1 }],
    }))
    expect(combatCarriers(selected, book()).map(({ models, abilities }) => ({ models, abilities }))).toEqual([
      { models: 4, abilities: { 'shield-rule': 1 } },
    ])
  })
  it('optimizes all mixed allocations without dropping either weapon', () => {
    const target = { groups: [{ models: 1, toughness: 4, save: 3, wounds: 10, invulnerable: null }], feelNoPain: null }
    const scoring: LoadoutScoring = {
      sheet,
      models: 4,
      rules: [],
      opponent: { keywords: [], rules: [] },
      preferences: {},
      excluded: { ranged: [], melee: [] },
      phases: {
        ranged: { target, options: DEFAULT_COMBAT_OPTIONS, adjustment: {} },
        melee: { target, options: { ...DEFAULT_COMBAT_OPTIONS, phase: 'melee' }, adjustment: {} },
      },
    }
    expect(
      optimizeLoadout(
        {
          candidates: [0, 1, 2, 3, 4].map((maces) => ({
            members: [
              {
                pickIndex: 0,
                pick: { entryId: 'unit' },
                sheet: loadoutSheet(sheet, weapons, combatCarriers(selection(maces, 4 - maces), book())),
                models: 4,
                rules: [],
                carriers: combatCarriers(selection(maces, 4 - maces), book()),
              },
            ],
          })),
        },
        scoring,
      ).best!.result.meanDamage,
    ).toBeCloseTo(4 * (5 / 6) * (4 / 6) * (4 / 6) * 2)
  })
})

// A VS pick's weapon counts its line's copies, which a rule needing two of a piece on one model reads per model.
it('lists the VS Data wargear one model of each line holds, an ID for each copy', () => {
  const scalpel = 'drukhari.talos.macro-scalpel'
  const talos = (models: number, scalpels: number) => ({
    name: 'Talos',
    models,
    weapons: [{ name: 'Macro-scalpel', count: scalpels, wargear: [scalpel] }],
  })
  const unitWide = {
    name: 'Talos',
    models: 0,
    unitWide: true,
    weapons: [{ name: 'Chain-flails', count: 1, wargear: ['drukhari.talos.chain-flails'] }],
  }
  expect(carriedWargear([talos(2, 2), talos(2, 4), talos(1, 2), unitWide])).toEqual([
    [scalpel],
    [scalpel, scalpel],
    [scalpel, scalpel],
    ['drukhari.talos.chain-flails'],
  ])
})
