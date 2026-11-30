import { describe, expect, it } from 'vitest'
import rawUnits from '../../catalogue/legacy-ids/units.json' with { type: 'json' }
import { legacyIdsSchema } from '../core/legacyIds'
import { buildIndex, type Catalogue, type CatalogueFile } from '../core/catalogue'
import { vsShellIn, vsShellOf, vsShellSpreads, vsSwornDatasheets } from './vsDataShell'

const gains = { options: { 'host.squad.weapon': { 'host.chainfist': 1 } } }
const { shell } = vsShellOf({
  squad: { unit: 'host.squad', unmatched: [], choices: { 'unit/heavy/fist|chainfist': gains, 'unit|fist-model': gains } },
})

describe('vsShellOf', () => {
  it('arms a choice on the model’s group before a weapon nested deeper', () => {
    expect(shell.squad?.['host.squad.weapon']?.['host.chainfist']?.[0]).toEqual(['unit', 'fist-model'])
  })
})

describe('vsShellSpreads', () => {
  it('leaves a pick that takes nothing to its own catalogue choices', () => {
    expect(vsShellSpreads(shell.squad, {})).toBeNull()
  })
})

describe('vsSwornDatasheets', () => {
  const units = { prince: 'host.prince', nurgle: 'host.grinder', khorne: 'host.grinder' }
  const allegiances = { prince: 'host.khorne', nurgle: 'host.nurgle', khorne: 'host.khorne' }

  it('keeps an entry alone from standing for the god a pick without one reads as', () => {
    expect(vsSwornDatasheets(units, allegiances)).not.toHaveProperty('prince')
  })

  it('starts neither Daemon Prince of Chaos sworn to the god its catalogue entry reads as', () => {
    const { ids, allegiances: frozen = {} } = legacyIdsSchema.parse(rawUnits)
    expect(Object.keys(vsSwornDatasheets(ids, frozen)).filter((entryId) => ids[entryId]?.includes('daemon-prince'))).toEqual([])
  })

  it('reads each of a unit’s datasheets split by god as standing for its own', () => {
    expect(vsSwornDatasheets(units, allegiances)).toEqual({ nurgle: 'host.nurgle', khorne: 'host.khorne' })
  })
})

describe('a shell for an entry the options map leaves partly unmatched', () => {
  const system: CatalogueFile = { gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: 'pts', name: 'pts' }] } }
  const between = (id: string, min: number, max: number) => [
    { id: `${id}-min`, type: 'min' as const, value: min, field: 'selections', scope: 'parent' },
    { id: `${id}-max`, type: 'max' as const, value: max, field: 'selections', scope: 'parent' },
  ]
  const weapons = (id: string, names: string[]) => ({
    id,
    name: 'Weapons',
    defaultSelectionEntryId: names[0],
    constraints: between(id, 1, 1),
    selectionEntries: names.map((name) => ({ id: name, name, type: 'upgrade' as const, collective: true })),
  })
  const ability = (id: string, name: string) => ({
    id: `${id}-ability`,
    name,
    typeName: 'Abilities',
    characteristics: [{ name: 'Description', $text: name }],
  })
  const model = (id: string, min: number, max: number, groups: object[] = [weapons(`${id}-weapons`, [`${id}-spear`, `${id}-axe`])]) => ({
    id,
    name: id,
    type: 'model' as const,
    constraints: between(id, min, max),
    selectionEntryGroups: groups,
  })
  const index = buildIndex(
    [
      system,
      {
        catalogue: {
          id: 'cat',
          name: 'Test catalogue',
          sharedSelectionEntries: [
            { id: 'wardens', name: 'Wardens', type: 'unit', selectionEntries: [model('warden', 3, 3)] },
            {
              id: 'reavers',
              name: 'Reavers',
              type: 'unit',
              selectionEntries: [model('reaver', 3, 3), model('blaster', 0, 1, [weapons('blaster-wargear', ['talon', 'grav-talon'])])],
            },
            {
              id: 'jetbike-riders',
              name: 'Jetbike riders',
              type: 'unit',
              selectionEntries: [
                model('rider', 3, 3, [
                  {
                    ...weapons('rider-wargear', ['heat-lance']),
                    selectionEntries: [
                      { id: 'heat-lance', name: 'Heat lance', type: 'upgrade', collective: true },
                      {
                        id: 'grav-talon',
                        name: 'Grav-talon',
                        type: 'upgrade',
                        collective: true,
                        profiles: [ability('grav-talon', 'Grav Talon')],
                      },
                    ],
                  },
                ]),
              ],
            },
            {
              id: 'overseer',
              name: 'Overseer',
              type: 'unit',
              selectionEntries: [
                model('overseer', 1, 1, [
                  weapons('overseer-weapons', ['claws', 'staff']),
                  {
                    id: 'overseer-upgrades',
                    name: 'Upgrades',
                    constraints: between('overseer-upgrades', 0, 1),
                    selectionEntries: [
                      {
                        id: 'united',
                        name: 'United in Destruction',
                        type: 'upgrade',
                        profiles: [ability('united', 'United in Destruction')],
                      },
                    ],
                  },
                ]),
              ],
            },
            {
              id: 'breachers',
              name: 'Breachers',
              type: 'unit',
              selectionEntryGroups: [
                {
                  id: 'armsmen',
                  name: 'Armsmen',
                  constraints: between('armsmen', 10, 10),
                  selectionEntries: [model('armsman', 9, 10, []), model('armsman-power', 0, 1, [])],
                },
              ],
            },
          ] as Partial<Catalogue>['sharedSelectionEntries'],
        },
      },
    ],
    'test-revision',
  )
  const partly = (key: string) => ({ unit: 'host.unit', unmatched: ['elsewhere|other'], choices: { [key]: gains } })
  const shellOf = (entryId: string, key: string) => {
    return vsShellIn(vsShellOf({ [entryId]: partly(key) }) as Parameters<typeof vsShellIn>[0], entryId, index)
  }

  it('keeps one whose matched choice arms a model the unit fields', () =>
    expect(shellOf('wardens', 'warden/warden-weapons|warden-axe')).toBeDefined())

  it('gives none where a matched choice would field a model the unit has none of', () =>
    expect(shellOf('reavers', 'blaster/blaster-wargear|grav-talon')).toBeUndefined())

  it('gives none where a matched choice picks a model', () => expect(shellOf('breachers', 'armsmen|armsman-power')).toBeUndefined())

  it("gives none where a matched choice's wargear brings an ability the tree's own selection lacks", () =>
    expect(shellOf('jetbike-riders', 'rider/rider-wargear|grav-talon')).toBeUndefined())

  it("gives none where a matched upgrade brings an ability the tree's own selection lacks", () =>
    expect(shellOf('overseer', 'overseer/overseer-upgrades|united')).toBeUndefined())
})
