import { describe, expect, it } from 'vitest'
import { buildIndex, type Catalogue, type CatalogueFile } from './catalogue'
import { wargearOf } from './wargear'
import { sameWargear, wargearKey } from './wargearNames'

const PTS = 'cost-pts'
const system: CatalogueFile = { gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: PTS, name: 'pts' }] } }

const indexOf = (catalogue: Partial<Catalogue>) =>
  buildIndex([system, { catalogue: { id: 'cat', name: 'Test catalogue', ...catalogue } }], 'test-revision')

describe('the wargear a unit is carrying', () => {
  it('keeps separately selected unmarked weapon variants distinct', () => {
    expect(sameWargear('Rifle – focused', 'Rifle – saturation')).toBe(false)
  })
  it.each([
    ['Claws - strike', 'Blade - strike'],
    ['Claws – sweep', 'Blade – sweep'],
    ['Twin-linked rifle', 'Rifle'],
  ])('does not match distinct weapons %s and %s', (one, other) => {
    expect(wargearKey(one, true)).not.toBe(wargearKey(other, true))
  })
  it('names each leaf upgrade with how many of it there are', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntries: [
            { id: 'rifle', name: 'Gauss blaster', type: 'upgrade' },
            { id: 'fist', name: 'Close combat weapon', type: 'upgrade' },
          ],
        },
      ],
    })
    const selection = {
      id: 'squad',
      selections: [
        { id: 'rifle', count: 5 },
        { id: 'fist', count: 5 },
      ],
    }
    expect(wargearOf(selection, index)).toEqual([
      { name: 'Gauss blaster', count: 5 },
      { name: 'Close combat weapon', count: 5 },
    ])
  })

  it.each([true, false])('leaves out a container with its weapon selected=%s', (selected) => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'model',
          selectionEntries: [
            {
              id: 'ranged',
              name: 'Ranged weapons',
              type: 'upgrade',
              selectionEntries: [{ id: 'bolt', name: 'Bolt rifle', type: 'upgrade' }],
            },
          ],
        },
      ],
    })
    const selection = { id: 'captain', selections: [{ id: 'ranged', selections: selected ? [{ id: 'bolt', count: 1 }] : [] }] }
    expect(wargearOf(selection, index)).toEqual(selected ? [{ name: 'Bolt rifle', count: 1 }] : [])
  })

  it('keeps a described weapon when it holds a selected upgrade', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'overlord',
          name: 'Overlord',
          type: 'model',
          selectionEntries: [
            {
              id: 'blade',
              name: "Overlord's blade",
              type: 'upgrade',
              profiles: [{ id: 'blade-profile', name: "Overlord's blade", typeName: 'Melee Weapons' }],
              selectionEntries: [{ id: 'orb', name: 'Resurrection orb', type: 'upgrade' }],
            },
          ],
        },
      ],
    })
    const selection = {
      id: 'overlord',
      selections: [{ id: 'blade', selections: [{ id: 'orb', count: 1 }] }],
    }
    expect(wargearOf(selection, index)).toEqual([
      { name: "Overlord's blade", count: 1 },
      { name: 'Resurrection orb', count: 1 },
    ])
  })

  it('counts an enhancement weapon once without treating its ability as wargear', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'model',
          selectionEntryGroups: [
            {
              id: 'enhancements',
              name: 'Assault Brethren Enhancements',
              selectionEntries: [
                {
                  id: 'sword-enhancement',
                  name: "Imperium's Sword",
                  type: 'upgrade',
                  profiles: [{ id: 'sword-ability', name: "Imperium's Sword", typeName: 'Abilities' }],
                  selectionEntries: [
                    {
                      id: 'sword-weapon',
                      name: "Imperium's Sword",
                      type: 'upgrade',
                      profiles: [{ id: 'sword-profile', typeName: 'Melee Weapons' }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })
    const selection = {
      id: 'captain',
      selections: [{ id: 'enhancements', selections: [{ id: 'sword-enhancement', selections: [{ id: 'sword-weapon' }] }] }],
    }
    expect(wargearOf(selection, index)).toEqual([{ name: "Imperium's Sword", count: 1 }])
  })

  it('multiplies a weapon by the models carrying it', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntries: [
            { id: 'body', name: 'Immortal', type: 'model', selectionEntries: [{ id: 'gun', name: 'Gauss blaster', type: 'upgrade' }] },
          ],
        },
      ],
    })
    // What buildUnit produces: the count is on the model, and one gun per model.
    const selection = { id: 'squad', selections: [{ id: 'body', count: 5, selections: [{ id: 'gun', count: 1 }] }] }
    expect(wargearOf(selection, index)).toEqual([{ name: 'Gauss blaster', count: 5 }])
  })

  it('does not multiply a squad-wide option lacking the collective marker its sibling has', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntries: [
            {
              id: 'body',
              name: 'Veteran',
              type: 'model',
              selectionEntryGroups: [
                {
                  id: 'pistols',
                  name: 'Pistol option',
                  selectionEntries: [
                    { id: 'shield', name: 'Storm shield', type: 'upgrade' },
                    { id: 'pistol', name: 'Bolt pistol', type: 'upgrade', collective: true },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })
    const selection = {
      id: 'squad',
      selections: [
        {
          id: 'body',
          count: 4,
          selections: [{ id: 'pistols', selections: [{ id: 'shield', count: 4 }] }],
        },
      ],
    }

    expect(wargearOf(selection, index)).toEqual([{ name: 'Storm shield', count: 4 }])
  })

  it('adds up the same weapon reached by more than one route', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntries: [
            { id: 'sarge', name: 'Sergeant', type: 'model', selectionEntries: [{ id: 'pistol', name: 'Bolt pistol', type: 'upgrade' }] },
            { id: 'trooper', name: 'Trooper', type: 'model', selectionEntries: [{ id: 'pistol2', name: 'Bolt pistol', type: 'upgrade' }] },
          ],
        },
      ],
    })
    const selection = {
      id: 'squad',
      selections: [
        { id: 'sarge', count: 1, selections: [{ id: 'pistol', count: 1 }] },
        { id: 'trooper', count: 4, selections: [{ id: 'pistol2', count: 1 }] },
      ],
    }
    expect(wargearOf(selection, index)).toEqual([{ name: 'Bolt pistol', count: 5 }])
  })

  it('says nothing for a unit carrying nothing', () => {
    const index = indexOf({ sharedSelectionEntries: [{ id: 'blob', name: 'Blob', type: 'unit' }] })
    expect(wargearOf({ id: 'blob' }, index)).toEqual([])
  })

  it('finds wargear inside a deeply nested selected option', () => {
    const index = indexOf({ sharedSelectionEntries: [{ id: 'shield', name: 'Astartes shield', type: 'upgrade' }] })
    const selection = {
      id: 'squad',
      selections: [
        {
          id: 'composition',
          selections: [
            {
              id: 'models',
              selections: [
                { id: 'veteran', selections: [{ id: 'weapon', selections: [{ id: 'option', selections: [{ id: 'shield' }] }] }] },
              ],
            },
          ],
        },
      ],
    }

    expect(wargearOf(selection, index)).toEqual([{ name: 'Astartes shield', count: 1 }])
  })

  it('leaves roster toggles and zero-count upgrades out of wargear', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'unit',
          selectionEntries: [
            { id: 'warlord', name: 'Warlord', type: 'upgrade' },
            { id: 'rifle', name: 'Bolt rifle', type: 'upgrade' },
          ],
        },
      ],
    })
    const selection = {
      id: 'captain',
      selections: [
        { id: 'warlord', count: 1 },
        { id: 'rifle', count: 0 },
      ],
    }
    expect(wargearOf(selection, index)).toEqual([])
  })

  // BattleScribe stores a collective weapon as its immediate holder's number times its per-holder amount, so under a
  // kit each of several models takes, the one stored number is one model's share.
  it.each([
    ['a Cadian sergeant pair', 'Sergeant', 2, 'Laspistol and chainsword', 'Laspistol', 'Chainsword'],
    ['a Deathwatch Terminator squad', 'Deathwatch Terminator', 4, 'Storm Bolter & Power Weapon', 'Storm bolter', 'Power weapon'],
  ])('counts a collective weapon in a kit once for each model of %s', (_, model, models, kit, collective, other) => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntries: [
            {
              id: 'body',
              name: model,
              type: 'model',
              selectionEntryGroups: [
                {
                  id: 'options',
                  name: 'Wargear Options',
                  selectionEntries: [
                    {
                      id: 'kit',
                      name: kit,
                      type: 'upgrade',
                      selectionEntries: [
                        { id: 'collective', name: collective, type: 'upgrade', collective: true },
                        { id: 'other', name: other, type: 'upgrade' },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })
    const kitSelection = {
      id: 'kit',
      count: 1,
      selections: [
        { id: 'collective', count: 1 },
        { id: 'other', count: 1 },
      ],
    }
    const selection = {
      id: 'squad',
      selections: [{ id: 'body', count: models, selections: [{ id: 'options', selections: [kitSelection] }] }],
    }
    expect(wargearOf(selection, index)).toContainEqual({ name: collective, count: models })
  })

  // A refit can leave a model kind at 0×, as a squad of three no longer holding its plain model; what that kind stores,
  // collective weapons too, is no one's.
  it('counts no collective weapon a model kind left at none holds', () => {
    const index = indexOf({
      sharedSelectionEntries: [
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          selectionEntries: [
            {
              id: 'plain',
              name: 'Pioneer',
              type: 'model',
              selectionEntries: [{ id: 'beamer', name: 'Ion beamer', type: 'upgrade', collective: true }],
            },
          ],
        },
      ],
    })
    const selection = { id: 'squad', selections: [{ id: 'plain', count: 0, selections: [{ id: 'beamer', count: 3 }] }] }
    expect(wargearOf(selection, index)).toEqual([])
  })
})
