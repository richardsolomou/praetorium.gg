import { describe, expect, it, vi } from 'vitest'
import { sealedEventRosterFixture } from './sealedEventRoster.fixtures'
import { app } from './app'
import { ability, bookOf } from './catalogue.fixtures'
import { rosterUseError, rosterUseProblem } from '../core/rosterLegality'
import type { FrozenCombat } from '../core/commands'
import type { AbilityReminder } from '../core/reminders'
import { fieldedSealedList, freezeFieldedLater, rosterForUse } from './rosterUsage'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import {
  gladiusTaskForce,
  intercessorSquad,
  ledSquadReleases,
  spaceMarines,
  squadCommandAlert,
  squadCommandRecords,
  squadPricedAt,
  vsOnlyLoaded,
  vsOnlyProfiled,
} from './vsOnly.fixtures'
import { vsRosterData } from '../shared/vsDataLegality'

vi.mock('./app', () => ({ app: vi.fn() }))

it.each(['preview', 'released', 'retired'] as const)('snapshots a %s sealed event roster with its rules identity', async (status) => {
  const { saved, catalogue, rules, edition } = sealedEventRosterFixture(status)
  vi.mocked(app).mockReturnValue({
    repository: { abilityRemindersByUser: async () => [] },
    service: { rosterService: { usableRoster: async () => ({ roster: saved, lentBy: null }) } },
    catalogueFor: async () => catalogue,
    rulesFor: async () => rules,
  } as never)
  const { snapshot } = await rosterForUse('player', 'roster')
  expect(snapshot.built?.edition).toEqual(edition)
})

const priced = {
  points: 2_000,
  detachmentError: null,
  errors: [],
  unhandled: ['catalogue rule could not be validated'],
}

it('allows roster validation warnings', () => {
  expect(rosterUseError(priced, { limit: 2_000 })).toBeNull()
})

it('rejects catalogue legality errors', () => {
  expect(rosterUseError({ ...priced, errors: [{ entryName: 'Captain', message: 'allows at most 1, has 2' }] }, { limit: 2_000 })).toBe(
    'Captain: allows at most 1, has 2',
  )
})

it('rejects rosters over their points limit', () => {
  expect(rosterUseError({ ...priced, points: 2_005 }, { limit: 2_000 })).toBe('roster has 2005 points, over its 2000-point limit')
})

it('allows an over-points roster that waived the points limit', () => {
  expect(rosterUseError({ ...priced, points: 2_005 }, { limit: 2_000, waivedRules: ['points-limit'] })).toBeNull()
})

it('still rejects other legality errors when the points limit is waived', () => {
  expect(
    rosterUseError(
      { ...priced, points: 2_005, detachmentError: 'Too many detachment points.' },
      { limit: 2_000, waivedRules: ['points-limit'] },
    ),
  ).toBe('Too many detachment points.')
})

it('names a list over its points limit as over the limit, before any other problem', () => {
  expect(rosterUseProblem({ ...priced, points: 2_005, detachmentError: 'Too many detachment points.' }, { limit: 2_000 })?.kind).toBe(
    'over-limit',
  )
})

it('rejects a saved roster with an obsolete detachment when it is used', async () => {
  vi.mocked(app).mockReturnValue({
    repository: { abilityRemindersByUser: async () => [] },
    service: {
      rosterService: {
        usableRoster: vi.fn().mockResolvedValue({
          roster: {
            id: 'roster',
            name: 'Old list',
            catalogueId: 'cat',
            detachmentIds: ['old-detachment'],
            disposition: null,
            limit: 2_000,
            picks: [],
            waivedRules: ['warlord'],
          },
          lentBy: null,
        }),
      },
    },
    catalogueFor: async () => bookOf({ selectionEntries: [{ id: 'unit', name: 'Unit', type: 'unit' }] }),
    rulesFor: async () => ({
      factionKeys: new Map(),
      detachmentReferences: new Map(),
      detachmentDetails: new Map(),
    }),
  } as never)

  const message = await rosterForUse('player', 'roster').then(
    () => '',
    (response: Response) => response.text(),
  )
  expect(message).toBe(
    'fix roster errors before using it: This roster has a detachment that is no longer available. Choose a current detachment.',
  )
})

it('does not snapshot a roster when the rules source is unavailable', async () => {
  vi.mocked(app).mockReturnValue({
    repository: { abilityRemindersByUser: async () => [] },
    service: {
      rosterService: { usableRoster: vi.fn().mockResolvedValue({ roster: { id: 'roster' }, lentBy: null }) },
    },
    catalogueFor: async () => ({}),
    rulesFor: async () => null,
  } as never)

  await expect(rosterForUse('player', 'roster')).rejects.toMatchObject({ status: 409 })
})

it('rejects a roster over its custom points budget though within its battle size', () => {
  expect(rosterUseError({ ...priced, points: 1_505 }, { limit: 2_000, pointsBudget: 1_500 })).toBe(
    'roster has 1505 points, over its 1500-point limit',
  )
})

it('allows a roster over its battle size within a larger custom budget', () => {
  expect(rosterUseError({ ...priced, points: 2_400 }, { limit: 2_000, pointsBudget: 2_500 })).toBeNull()
})

const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [gladiusTaskForce.detachmentId] }
/** A saved list of a squad of five Intercessors, whose own rule a player can set an alert on. */
const lentRoster = {
  id: 'roster',
  name: 'Lent list',
  ...list,
  disposition: null,
  limit: 1_000,
  picks: [{ entryId: intercessorSquad.entryId, vs: vsFirstPickOf(vsOnlyLoaded(), list, intercessorSquad.entryId)! }],
  waivedRules: ['warlord'],
}

const alert = squadCommandAlert
type Alerts = Record<string, AbilityReminder[]>

/** The app fielding `roster` as `lentBy` lent it, on rules that price its squad at `cost`, each player's alerts in `settings`. */
function fieldingList(
  roster: typeof lentRoster,
  { lentBy = null, settings = {}, cost = 85 }: { lentBy?: { id: string; name: string } | null; settings?: Alerts; cost?: number } = {},
) {
  const catalogue = vsOnlyProfiled(vsOnlyLoaded({ ...squadCommandRecords, ...squadPricedAt(cost) }))
  vi.mocked(app).mockReturnValue({
    repository: { abilityRemindersByUser: async (userId: string) => settings[userId] ?? [] },
    service: {
      rosterService: { usableRoster: vi.fn().mockResolvedValue({ roster, lentBy }) },
    },
    catalogueFor: async () => catalogue,
    rulesFor: async () => ({
      factionKeys: new Map(),
      detachmentReferences: new Map(),
      detachmentDetails: new Map(),
    }),
  } as never)
}
const lentFrom = (lentBy: { id: string; name: string } | null, settings: Alerts = {}) => fieldingList(lentRoster, { lentBy, settings })

it('snapshots an over-points saved roster when its points limit is waived', async () => {
  fieldingList({ ...lentRoster, waivedRules: ['warlord', 'points-limit'] }, { cost: 1_080 })
  const { snapshot } = await rosterForUse('player', 'roster')
  expect({ points: snapshot.text.split('\n')[0], waivedRules: snapshot.built?.waivedRules }).toEqual({
    points: '1080 / 1000 pts',
    waivedRules: ['warlord', 'points-limit'],
  })
})

it('seals a roster over its own points limit, which its event checks instead', async () => {
  fieldingList(lentRoster, { cost: 1_010 })
  const { snapshot } = await rosterForUse('player', 'roster', { sealing: true })
  expect(snapshot.text.split('\n')[0]).toBe('1010 / 1000 pts')
})

it('names the friend who lent a roster in the battle snapshot', async () => {
  lentFrom({ id: 'owner', name: 'Owner' })
  const { snapshot } = await rosterForUse('borrower', 'roster', { lent: true })
  expect(snapshot.lentBy).toEqual({ id: 'owner', name: 'Owner' })
})

it('leaves the lender off a snapshot of an owned roster', async () => {
  lentFrom(null)
  const { snapshot } = await rosterForUse('owner', 'roster', { lent: true })
  expect(snapshot).not.toHaveProperty('lentBy')
})

it('refuses a lent roster where only owned rosters may be used', async () => {
  lentFrom({ id: 'owner', name: 'Owner' })
  const message = await rosterForUse('borrower', 'roster').catch((response: Response) => response.text())
  expect(message).toBe('you do not own this roster')
})

it('refuses a roster that is neither owned nor lent', async () => {
  vi.mocked(app).mockReturnValue({
    repository: { abilityRemindersByUser: async () => [] },
    service: { rosterService: { usableRoster: vi.fn().mockResolvedValue(null) } },
  } as never)
  await expect(rosterForUse('stranger', 'roster', { lent: true })).rejects.toMatchObject({ status: 403 })
})

it('freezes the fielding player’s alert on each unit holding its ability', async () => {
  lentFrom(null, { owner: [alert] })
  const { snapshot } = await rosterForUse('owner', 'roster', { lent: true })
  expect(snapshot.reminders?.map((reminder) => reminder.unit)).toEqual([{ index: 0, name: 'Intercessor Squad' }])
})

it('fields a borrower’s own alerts rather than the lender’s', async () => {
  const timed = (turn: 'your-turn' | 'opponent-turn'): AbilityReminder => ({
    ...alert,
    timings: [{ moment: 'turn-start', phase: null, turn }],
  })
  lentFrom({ id: 'owner', name: 'Owner' }, { owner: [timed('opponent-turn')], borrower: [timed('your-turn')] })
  const { snapshot } = await rosterForUse('borrower', 'roster', { lent: true })
  expect(snapshot.reminders?.map((reminder) => reminder.timings[0]?.turn)).toEqual(['your-turn'])
})

it('seals a list without its player’s alerts', async () => {
  lentFrom(null, { owner: [alert] })
  const { snapshot } = await rosterForUse('owner', 'roster', { sealing: true })
  expect(snapshot.reminders).toEqual([])
})

describe('the freeze that follows a fielded list’s answer', () => {
  const { fielded, later } = ledSquadReleases()
  const picks = [{ entryId: intercessorSquad.entryId, vs: vsFirstPickOf(fielded, list, intercessorSquad.entryId)! }]
  const rules = { core: [], factionKeys: new Map(), detachmentReferences: new Map(), detachmentDetails: new Map() }

  /**
   * A server on `fielded` as `revision`, its own so no test holds another's, which `swap` moves to `later`, all its
   * catalogue's reads at once, as a refresh does. `whileRulesLoad` runs as a list's rules load.
   */
  function server(revision: string, whileRulesLoad: (swap: () => void) => void = () => {}) {
    const storeCombatFreeze = vi.fn<(battleId: string, seq: number, frozen: FrozenCombat) => Promise<string>>(async () => 'stored')
    const deferCombatFreeze = vi.fn(async () => 'deferred')
    const log: { seq: number; command: unknown }[] = []
    const reads = (catalogue: typeof fielded) => ({
      catalogueGeneration: {},
      catalogueFor: async () => catalogue,
      rulesFor: async (catalogueId: string) => {
        whileRulesLoad(swap)
        return catalogueId === list.catalogueId ? rules : null
      },
      vsDataSummaries: async () => null,
    })
    const instance = {
      ...reads({ ...fielded, revision }),
      repository: {
        abilityRemindersByUser: async () => [],
        pendingCombatFreezes: async () => [{ key: 'key', battleId: 'battle', rosterSeq: 1 }],
        battlesByIds: async () => [{ log }],
        storeCombatFreeze,
        deferCombatFreeze,
      },
      service: { rosterService: { usableRoster: async () => ({ roster: { ...lentRoster, picks }, lentBy: null }) } },
    }
    const swap = () => void Object.assign(instance, reads(later))
    vi.mocked(app).mockReturnValue(instance as never)
    return {
      storeCombatFreeze,
      deferCombatFreeze,
      swap,
      field: async () => {
        const { snapshot } = await rosterForUse('player', 'roster')
        log.push({ seq: 1, command: { kind: 'attach-roster', roster: snapshot } })
        return snapshot
      },
    }
  }

  it('reads the catalogue the list was fielded on, though another has replaced it since', async () => {
    const { storeCombatFreeze, deferCombatFreeze, swap, field } = server('held')
    expect(await field()).not.toHaveProperty('frozenCombat')
    swap()
    await freezeFieldedLater('battle', 1)
    expect(deferCombatFreeze).not.toHaveBeenCalled()
    const frozen = JSON.stringify(storeCombatFreeze.mock.calls[0]?.[2])
    expect(frozen).toContain('Bolt Rifle')
    expect(frozen).not.toContain('Bolt Rifle Mk II')
  })

  it('keeps nothing of a catalogue replaced while the list’s rules loaded, so no freeze mixes the two', async () => {
    const { storeCombatFreeze, deferCombatFreeze, field } = server('replaced', (swap) => swap())
    await field()
    await freezeFieldedLater('battle', 1)
    expect(storeCombatFreeze).not.toHaveBeenCalled()
    expect(deferCombatFreeze).toHaveBeenCalledOnce()
  })

  it('rests between its steps for other requests, and not on a server told to stop', async () => {
    const { storeCombatFreeze, field } = server('rests')
    await field()
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const rests = async (stopping?: AbortSignal) => {
      timers.mockClear()
      await freezeFieldedLater('battle', 1, stopping)
      return new Set(timers.mock.calls.map(([, ms]) => (ms ?? 0) > 0))
    }
    expect([await rests(), await rests(AbortSignal.abort())]).toEqual([new Set([true]), new Set([false])])
    expect(storeCombatFreeze).toHaveBeenCalledTimes(2)
  })
})

it('fields alerts set after a list was sealed', async () => {
  lentFrom(null)
  const { snapshot: sealed } = await rosterForUse('owner', 'roster', { sealing: true })
  lentFrom(null, { owner: [alert] })
  const fielded = await fieldedSealedList(sealed, 'owner')
  expect(fielded.reminders?.map((reminder) => reminder.unit)).toEqual([{ index: 0, name: 'Intercessor Squad' }])
})

describe('the wounds a battle freezes for a VS pick', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const shield = 'host.captain.relic-shield'
  const storm = 'host.terminators.storm-shield'
  const plate = 'host.broadsides.plate'
  const ward = 'host.wardens.storm-shield'
  const unitLine = (id: string, name: string, wounds: string) => ({
    id,
    name,
    typeName: 'Unit',
    characteristics: [{ name: 'W', typeId: 'w', $text: wounds }],
  })
  const vsLine = (id: string, name: string, modelIds: string[]) => ({
    id,
    name,
    modelIds,
    values: { toughness: '5', save: '2+', wounds: '3' },
    saves: [],
  })
  const hidden = (id: string, name: string) => ({
    ...ability(id, name),
    modifiers: [{ type: 'set' as const, field: 'hidden', value: true }],
  })
  const cost = (unit: string, models: number) => ({
    id: unit,
    name: unit,
    tiers: [{ copies: { from: 1 }, costs: [{ models, points: 100 }] }],
  })
  const vsRoster = {
    ...vsRosterData(
      {
        release: 'test',
        rulesVersion: { edition: '11th', update: 'test' },
        unavailable: [],
        points: [
          {
            id: 'test',
            factions: [
              {
                id: 'host',
                detachments: [],
                units: [
                  cost('host.captain', 1),
                  cost('host.terminators', 5),
                  cost('host.broadsides', 1),
                  cost('host.guards', 3),
                  cost('host.wardens', 5),
                  cost('host.packs', 5),
                  cost('host.teams', 3),
                ],
              },
            ],
          },
        ],
        definitions: {
          faction: { host: record('Host', {}) },
          unit: {
            'host.captain': record('Captain', { faction: 'host', keywords: ['CHARACTER'], sizes: [1] }),
            'host.terminators': record('Terminators', { faction: 'host', keywords: ['INFANTRY'], sizes: [5] }),
            'host.broadsides': record('Broadsides', { faction: 'host', keywords: ['VEHICLE'], sizes: [1] }),
            'host.guards': record('Guards', { faction: 'host', keywords: ['INFANTRY'], sizes: [3] }),
            'host.wardens': record('Wardens', { faction: 'host', keywords: ['INFANTRY'], sizes: [5] }),
            'host.packs': record('Packs', { faction: 'host', keywords: ['INFANTRY'], sizes: [5] }),
            'host.teams': record('Teams', { faction: 'host', keywords: ['INFANTRY'], sizes: [3], wargear: { 'host.teams.banner': 1 } }),
          },
          model: {
            'host.captain.captain': record('Captain', { unit: 'host.captain', min: 1, max: 1, wargear: { [shield]: 1 } }),
            'host.terminators.sergeant': record('Terminator Sergeant', {
              unit: 'host.terminators',
              min: 1,
              max: 1,
              wargear: { 'host.terminators.claws': 1 },
            }),
            'host.terminators.terminator': record('Terminator', {
              unit: 'host.terminators',
              min: 4,
              max: 4,
              wargear: { 'host.terminators.claws': 1 },
            }),
            'host.broadsides.broadside': record('Broadside', { unit: 'host.broadsides', min: 1, max: 1, wargear: { [plate]: 1 } }),
            'host.guards.sergeant': record('Guard Sergeant', { unit: 'host.guards', min: 1, max: 1, wargear: { [plate]: 1 } }),
            'host.guards.guard': record('Guard', { unit: 'host.guards', min: 2, max: 2, wargear: { [plate]: 1 } }),
            'host.wardens.sergeant': record('Terminator Sergeant', {
              unit: 'host.wardens',
              min: 1,
              max: 1,
              wargear: { 'host.wardens.claws': 1 },
            }),
            'host.wardens.terminator': record('Terminator', { unit: 'host.wardens', min: 4, max: 4, wargear: { 'host.wardens.claws': 1 } }),
            'host.packs.leader': record('Pack Leader', { unit: 'host.packs', min: 1, max: 1, wargear: { 'host.packs.claws': 1 } }),
            'host.packs.terminator': record('Pack Terminator', { unit: 'host.packs', min: 4, max: 4, wargear: { 'host.packs.claws': 1 } }),
            'host.teams.sergeant': record('Team Sergeant', { unit: 'host.teams', min: 1, max: 1, wargear: {} }),
            'host.teams.trooper': record('Team Trooper', { unit: 'host.teams', min: 2, max: 2, wargear: {} }),
          },
          wargear: {
            [shield]: record('Relic Shield', { rules: [shield] }),
            'host.captain.storm-shield': record('Storm Shield', {}),
            'host.terminators.claws': record('Claws', {}),
            [storm]: record('Storm Shield', { rules: [storm] }),
            [plate]: record('Plate', { rules: [plate] }),
            'host.wardens.claws': record('Claws', {}),
            [ward]: record('Storm Shield', { rules: [ward] }),
            'host.packs.claws': record('Claws', {}),
            'host.teams.banner': record('Banner', {}),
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
            'host.wardens.shield-swap': record('Shield swap', {
              unit: 'host.wardens',
              carrier: 'host.wardens.terminator',
              choices: [ward],
              choose: { min: 0, max: 1 },
              per: 'carrier',
              replaces: { 'host.wardens.claws': 1 },
            }),
            'host.terminators.shield-swap': record('Shield swap', {
              unit: 'host.terminators',
              carrier: 'host.terminators.terminator',
              choices: [storm],
              choose: { min: 0, max: 1 },
              per: 'carrier',
              replaces: { 'host.terminators.claws': 1 },
            }),
          },
        },
      },
      {
        books: { cat: 'host' },
        detachments: {},
        units: {
          captain: 'host.captain',
          terminators: 'host.terminators',
          broadsides: 'host.broadsides',
          guards: 'host.guards',
          wardens: 'host.wardens',
          packs: 'host.packs',
          teams: 'host.teams',
        },
        enhancements: {},
      },
      null,
      (id) =>
        ({
          captain: 'Captain',
          terminators: 'Terminators',
          broadsides: 'Broadsides',
          guards: 'Guards',
          wardens: 'Wardens',
          packs: 'Packs',
          teams: 'Teams',
        })[id],
    ),
    facts: {
      [`ability:${shield}`]: { characteristics: [{ kind: 'wounds' as const, add: 1, bearerOnly: true as const }] },
      [`ability:${storm}`]: { characteristics: [{ kind: 'wounds' as const, add: 1, bearerOnly: true as const }] },
      [`ability:${plate}`]: { characteristics: [{ kind: 'wounds' as const, add: 1, bearerOnly: true as const }] },
      [`ability:${ward}`]: { characteristics: [{ kind: 'wounds' as const, add: 1, bearerOnly: true as const }] },
    },
    abilities: {
      records: {
        byId: {
          'shield-profile': `ability:${shield}`,
          'storm-profile': `ability:${storm}`,
          'plate-profile': `ability:${plate}`,
          'guard-plate-profile': `ability:${plate}`,
          'ward-profile': `ability:${ward}`,
        },
        bySheet: {},
      },
      names: { [shield]: 'Relic Shield', [storm]: 'Storm Shield', [plate]: 'Plate', [ward]: 'Storm Shield' },
    },
  }
  const catalogue = {
    ...bookOf({
      selectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'unit',
          profiles: [unitLine('captain-line', 'Captain', '5'), hidden('shield-profile', 'Relic Shield (Captain)')],
        },
        // The sergeant's profile is not named as VS Data names its model, so no line of it can be matched to it.
        {
          id: 'terminators',
          name: 'Terminators',
          type: 'unit',
          profiles: [
            unitLine('sergeant-line', 'Assault Terminator Sergeant', '3'),
            unitLine('terminator-line', 'Terminator', '3'),
            hidden('storm-profile', 'Storm Shield (Terminators)'),
          ],
        },
        // The sheet also prints a model the pick does not field.
        {
          id: 'broadsides',
          name: 'Broadsides',
          type: 'unit',
          profiles: [
            unitLine('shasui-line', "Broadside Shas'ui", '8'),
            unitLine('broadside-line', 'Broadside', '8'),
            hidden('plate-profile', 'Plate (Broadsides)'),
          ],
        },
        {
          id: 'guards',
          name: 'Guards',
          type: 'unit',
          profiles: [
            unitLine('guard-sergeant-line', 'Guard Sergeant', '2'),
            unitLine('guard-line', 'Guard', '2'),
            hidden('guard-plate-profile', 'Plate (Guards)'),
          ],
        },
        {
          id: 'wardens',
          name: 'Wardens',
          type: 'unit',
          profiles: [
            unitLine('warden-sergeant-line', 'Terminator Sergeant', '3'),
            unitLine('warden-line', 'Terminator', '3'),
            hidden('ward-profile', 'Storm Shield (Wardens)'),
          ],
        },
        // The catalogue prints a storm shield bearer's line apart, so its lines' wounds differ where VS Data prints one line.
        {
          id: 'packs',
          name: 'Packs',
          type: 'unit',
          profiles: [
            unitLine('pack-leader-line', 'Pack Leader', '3'),
            unitLine('pack-terminator-line', 'Pack Terminator', '3'),
            unitLine('pack-shield-line', 'Pack Terminator w/ storm shield', '4'),
          ],
        },
        // The unit holds a banner of its own, which no model carries.
        {
          id: 'teams',
          name: 'Teams',
          type: 'unit',
          profiles: [unitLine('team-sergeant-line', 'Team Sergeant', '2'), unitLine('team-trooper-line', 'Team Trooper', '2')],
        },
      ],
    }),
    vsRoster,
    vsProfiles: {
      units: { packs: 'host.packs', teams: 'host.teams' },
      lines: {
        'host.packs': { models: [], unit: [vsLine('host.packs', 'Packs', ['host.packs.leader', 'host.packs.terminator'])], weapons: [] },
        'host.teams': {
          models: [],
          unit: [
            {
              ...vsLine('host.teams.sergeant', 'Team Sergeant', ['host.teams.sergeant']),
              values: { toughness: '3', save: '5+', wounds: '2' },
            },
            {
              ...vsLine('host.teams.trooper', 'Team Trooper', ['host.teams.trooper']),
              values: { toughness: '3', save: '5+', wounds: '2' },
            },
          ],
          weapons: [],
        },
      },
    },
  }
  const fielding = async (picks: readonly Record<string, unknown>[], shelf: object = catalogue) => {
    vi.mocked(app).mockReturnValue({
      repository: { abilityRemindersByUser: async () => [] },
      service: {
        rosterService: {
          usableRoster: async () => ({
            roster: {
              id: 'roster',
              name: 'Army',
              catalogueId: 'cat',
              detachmentIds: [],
              disposition: null,
              limit: 2_000,
              picks,
              waivedRules: ['warlord'],
            },
            lentBy: null,
          }),
        },
      },
      catalogueFor: async () => shelf,
      rulesFor: async () => ({ core: [], factionKeys: new Map(), detachmentReferences: new Map(), detachmentDetails: new Map() }),
    } as never)
    return (await rosterForUse('owner', 'roster')).snapshot.built!.units
  }

  it('freezes each line of a squad VS Data names otherwise at the wounds VS Data’s lines give it', async () => {
    const shelf = {
      ...catalogue,
      vsProfiles: {
        units: { ...catalogue.vsProfiles.units, terminators: 'host.terminators' },
        lines: {
          ...catalogue.vsProfiles.lines,
          'host.terminators': {
            models: [],
            unit: [vsLine('host.terminators', 'Terminators', ['host.terminators.sergeant', 'host.terminators.terminator'])],
            weapons: [],
          },
        },
      },
    }
    const units = await fielding(
      [
        {
          entryId: 'terminators',
          vs: {
            models: { 'host.terminators.sergeant': 1, 'host.terminators.terminator': 4 },
            options: { 'host.terminators.shield-swap': { [storm]: 1 } },
          },
        },
      ],
      shelf,
    )
    expect(units[0]?.modelLines?.map((line) => [line.models, line.wounds]).toSorted()).toEqual([
      [1, 3],
      [1, 4],
      [3, 3],
    ])
  })

  it('freezes a unit holding wargear of its own at the wounds every model shares', async () => {
    const units = await fielding([{ entryId: 'teams', vs: { models: { 'host.teams.sergeant': 1, 'host.teams.trooper': 2 }, options: {} } }])
    expect(units[0]?.wounds).toBe(2)
  })
})
