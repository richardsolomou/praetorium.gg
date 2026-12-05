import { describe, expect, it } from 'vitest'
import rawUnits from '../../catalogue/legacy-ids/units.json' with { type: 'json' }
import { legacyIdsSchema } from '../core/legacyIds'
import { shelfOf } from '../server/catalogue.fixtures'
import type { LoadedCatalogue } from './catalogueIndex'
import type { Selection } from '../core/evaluate'
import { completeSteps } from './steps'
import { buildPick } from './vsDataBuild'
import { vsRosterData } from './vsDataLegality'
import { type VsRosterWithShell, vsShellDecisions, vsShellIn, vsShellOf, vsShellSpreads, vsSwornDatasheets } from './vsDataShell'

const gains = { options: { 'host.squad.weapon': { 'host.chainfist': 1 } } }
const { shell } = vsShellOf({
  squad: { unit: 'host.squad', unmatched: [], choices: { 'unit/heavy/fist|chainfist': gains, 'unit|fist-model': gains } },
})

describe('vsShellOf', () => {
  it('arms a choice on the model’s group before a weapon nested deeper', () => {
    expect(shell.squad?.['host.squad.weapon']?.['host.chainfist']?.[0]).toEqual(['unit', 'fist-model'])
  })

  it('files a catalogue option under every VS Data option that takes its choice', () => {
    const takers = { 'host.chainfist': ['host.squad.weapon', 'host.squad.sergeant-weapon'] }
    const { shell: shared } = vsShellOf({ squad: { unit: 'host.squad', unmatched: [], choices: { 'unit|fist-model': gains } } }, takers)
    expect(shared.squad?.['host.squad.sergeant-weapon']?.['host.chainfist']?.[0]).toEqual(['unit', 'fist-model'])
  })

  it('leaves a taker unfiled where the entry leaves its own option of that name unmatched', () => {
    const takers = { 'host.chainfist': ['host.squad.weapon', 'host.squad.sergeant-weapon'] }
    const units = { squad: { unit: 'host.squad', unmatched: ['sergeant|own-fist'], choices: { 'unit|fist-model': gains } } }
    const { shell: shared } = vsShellOf(units, takers, () => 'Chainfist')
    expect(shared.squad?.['host.squad.sergeant-weapon']).toBeUndefined()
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
  // A Dreadnought whose Magna-grapple, when `hides`, a modifier hides once its Smoke launchers are taken.
  const dreadnought = (hides: boolean) => ({
    id: 'dread',
    name: 'Dreadnought',
    type: 'unit',
    selectionEntries: [
      {
        ...model('dread-model', 1, 1, [
          weapons('dread-weapons', ['fist', 'claw']),
          {
            id: 'dread-wargear',
            name: 'Wargear',
            constraints: between('dread-wargear', 0, 1),
            selectionEntries: [{ id: 'smoke', name: 'Smoke launchers', type: 'upgrade' }],
          },
        ]),
        profiles: [
          {
            ...ability('grapple', 'Magna-grapple'),
            ...(hides
              ? {
                  modifiers: [
                    {
                      type: 'set',
                      field: 'hidden',
                      value: true,
                      conditions: [
                        { type: 'atLeast', value: 1, field: 'selections', scope: 'parent', childId: 'smoke', includeChildSelections: true },
                      ],
                    },
                  ],
                }
              : {}),
          },
        ],
      },
    ],
  })
  const shelf = (hides: boolean) =>
    shelfOf({
      selectionEntries: [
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
                  { id: 'united', name: 'United in Destruction', type: 'upgrade', profiles: [ability('united', 'United in Destruction')] },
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
        dreadnought(hides),
      ] as Parameters<typeof shelfOf>[0]['selectionEntries'],
    })
  const loaded = shelf(true)
  const partly = (entryId: string, key: string) =>
    vsShellOf({ [entryId]: { unit: 'host.unit', unmatched: ['elsewhere|other'], choices: { [key]: gains } } }) as VsRosterWithShell
  const decided = (on: LoadedCatalogue, vsRoster: VsRosterWithShell, entryId: string) => {
    const at = { ...on, vsRoster }
    completeSteps(vsShellDecisions(at))
    return vsShellIn(at, entryId)
  }
  const shellOf = (entryId: string, key: string) => decided(loaded, partly(entryId, key), entryId)
  const smoke = 'dread-model/dread-wargear|smoke'

  it('keeps one whose matched choice arms a model the unit fields', () =>
    expect(shellOf('wardens', 'warden/warden-weapons|warden-axe')).toBeDefined())

  it('gives none where a matched choice would field a model the unit has none of', () =>
    expect(shellOf('reavers', 'blaster/blaster-wargear|grav-talon')).toBeUndefined())

  it('gives none where a matched choice picks a model', () => expect(shellOf('breachers', 'armsmen|armsman-power')).toBeUndefined())

  it("gives none where a matched choice's wargear brings an ability the tree's own selection lacks", () =>
    expect(shellOf('jetbike-riders', 'rider/rider-wargear|grav-talon')).toBeUndefined())

  it("gives none where a matched upgrade brings an ability the tree's own selection lacks", () =>
    expect(shellOf('overseer', 'overseer/overseer-upgrades|united')).toBeUndefined())

  it("arms a VS pick's matched weapon where another matched choice of the entry brings an ability", () => {
    const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
    const option = (choices: string[], replaces = {}) =>
      record('Option', { unit: 'host.unit', carrier: 'host.unit.overseer', choose: { min: 0, max: 1 }, per: 'carrier', choices, replaces })
    const release = vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [],
        definitions: {
          faction: { host: record('Host', {}) },
          unit: { 'host.unit': record('Overseer', { faction: 'host', keywords: [], sizes: [1] }) },
          model: { 'host.unit.overseer': record('Overseer', { unit: 'host.unit', min: 1, max: 1, wargear: { 'host.claws': 1 } }) },
          wargear: { 'host.claws': record('Claws', {}), 'host.staff': record('Staff', {}), 'host.united': record('United', {}) },
          'roster-option': {
            'host.unit.weapons': option(['host.staff'], { 'host.claws': 1 }),
            'host.unit.upgrades': option(['host.united']),
          },
        },
      },
      { books: { cat: 'host' }, detachments: {}, units: { overseer: 'host.unit' }, enhancements: {} },
      null,
      () => 'Overseer',
    )
    const mapped = vsShellOf({
      overseer: {
        unit: 'host.unit',
        unmatched: ['elsewhere|other'],
        choices: {
          'overseer/overseer-weapons|staff': { options: { 'host.unit.weapons': { 'host.staff': 1 } } },
          'overseer/overseer-upgrades|united': { options: { 'host.unit.upgrades': { 'host.united': 1 } } },
        },
      },
    })
    const vs = { models: { 'host.unit.overseer': 1 }, options: { 'host.unit.weapons': { 'host.staff': 1 } } }
    const built = buildPick(
      { ...loaded, vsRoster: { ...release, ...mapped } },
      { entryId: 'overseer', vs },
      { catalogueId: 'cat', detachmentIds: [] },
      {},
      'priced',
    )
    const taken = (selection?: Selection): string[] =>
      selection && (selection.count ?? 1) > 0 ? [selection.id, ...(selection.selections ?? []).flatMap(taken)] : []
    expect(taken(built?.selection)).toContain('staff')
  })

  it('gives none where a matched choice hides an ability by a modifier', () => expect(shellOf('dread', smoke)).toBeUndefined())

  it('decides each loaded catalogue on its own', () => {
    const raw = partly('dread', smoke)
    expect([decided(shelf(true), { ...raw }, 'dread'), decided(shelf(false), { ...raw }, 'dread')].map(Boolean)).toEqual([false, true])
  })

  it('gives a read before the warm-up the decision the warm-up reaches', () => {
    const cases: [string, string][] = [
      ['wardens', 'warden/warden-weapons|warden-axe'],
      ['jetbike-riders', 'rider/rider-wargear|grav-talon'],
    ]
    const firstRead = ([entryId, key]: [string, string]) => Boolean(vsShellIn({ ...loaded, vsRoster: partly(entryId, key) }, entryId))
    const warmedUp = ([entryId, key]: [string, string]) => Boolean(decided(loaded, partly(entryId, key), entryId))
    expect(cases.map(firstRead)).toEqual(cases.map(warmedUp))
  })
})
