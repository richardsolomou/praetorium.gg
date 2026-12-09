import { describe, expect, it, vi } from 'vitest'
import { sealedEventRosterFixture } from './sealedEventRoster.fixtures'
import { app } from './app'
import { ability, bookOf, points, shelfOf } from './catalogue.fixtures'
import { rosterUseError, rosterUseProblem } from '../core/rosterLegality'
import { rosterForUse, fieldedSealedList, freezeFieldedLater, withCurrentAlliedBooks } from './rosterUsage'
import { builtRoster } from '../core/battle.fixtures'
import type { Command, Roster } from '../core/battle'
import { parseRosterSnapshot } from '../core/commands'
import { sealedRosterText } from '../core/sealedEventRosterBundle'
import { importRosterFile } from '../shared/rosterFiles'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'
import { preferenceBook } from './combatPreferences.fixtures'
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

it('snapshots an over-points saved roster when its points limit is waived', async () => {
  const saved = {
    id: 'roster',
    name: 'Test roster',
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 1_000,
    picks: [{ entryId: 'squad' }],
    waivedRules: ['warlord', 'points-limit'],
  }
  vi.mocked(app).mockReturnValue({
    repository: { abilityRemindersByUser: async () => [] },
    service: {
      rosterService: { usableRoster: vi.fn().mockResolvedValue({ roster: saved, lentBy: null }) },
    },
    catalogueFor: async () => bookOf({ selectionEntries: [{ id: 'squad', name: 'Squad', type: 'model', costs: points(1_080) }] }),
    rulesFor: async () => ({
      factionKeys: new Map(),
      detachmentReferences: new Map(),
      detachmentDetails: new Map(),
    }),
  } as never)

  const { snapshot } = await rosterForUse('player', 'roster')
  expect({ points: snapshot.text.split('\n')[0], waivedRules: snapshot.built?.waivedRules }).toEqual({
    points: '1080 / 1000 pts',
    waivedRules: ['warlord', 'points-limit'],
  })
})

it('seals a roster over its own points limit, which its event checks instead', async () => {
  vi.mocked(app).mockReturnValue({
    repository: { abilityRemindersByUser: async () => [] },
    service: {
      rosterService: {
        usableRoster: vi.fn().mockResolvedValue({
          roster: {
            id: 'roster',
            name: 'Test roster',
            catalogueId: 'cat',
            detachmentIds: [],
            disposition: null,
            limit: 1_000,
            picks: [{ entryId: 'squad' }],
            waivedRules: ['warlord'],
          },
          lentBy: null,
        }),
      },
    },
    catalogueFor: async () => bookOf({ selectionEntries: [{ id: 'squad', name: 'Squad', type: 'model', costs: points(1_010) }] }),
    rulesFor: async () => ({
      factionKeys: new Map(),
      detachmentReferences: new Map(),
      detachmentDetails: new Map(),
    }),
  } as never)

  const { snapshot } = await rosterForUse('player', 'roster', { sealing: true })
  expect(snapshot.text.split('\n')[0]).toBe('1010 / 1000 pts')
})

it('rejects a roster over its custom points budget though within its battle size', () => {
  expect(rosterUseError({ ...priced, points: 1_505 }, { limit: 2_000, pointsBudget: 1_500 })).toBe(
    'roster has 1505 points, over its 1500-point limit',
  )
})

it('allows a roster over its battle size within a larger custom budget', () => {
  expect(rosterUseError({ ...priced, points: 2_400 }, { limit: 2_000, pointsBudget: 2_500 })).toBeNull()
})

const lentRoster = {
  id: 'roster',
  name: 'Lent list',
  catalogueId: 'cat',
  detachmentIds: [],
  disposition: null,
  limit: 1_000,
  picks: [{ entryId: 'squad' }],
  waivedRules: ['warlord'],
}

const alert = {
  key: 'datasheet:charge',
  ability: 'Charge',
  description: '',
  timings: [{ moment: 'turn-start', phase: null, turn: 'your-turn' }],
}

function lentFrom(lentBy: { id: string; name: string } | null, settings: Record<string, (typeof alert)[]> = {}) {
  vi.mocked(app).mockReturnValue({
    repository: { abilityRemindersByUser: async (userId: string) => settings[userId] ?? [] },
    service: {
      rosterService: { usableRoster: vi.fn().mockResolvedValue({ roster: lentRoster, lentBy }) },
    },
    catalogueFor: async () =>
      bookOf({
        selectionEntries: [{ id: 'squad', name: 'Squad', type: 'model', costs: points(100), profiles: [ability('charge', 'Charge')] }],
      }),
    rulesFor: async () => ({
      factionKeys: new Map(),
      detachmentReferences: new Map(),
      detachmentDetails: new Map(),
    }),
  } as never)
}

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
  expect(snapshot.reminders?.map((reminder) => reminder.unit)).toEqual([{ index: 0, name: 'Squad' }])
})

it('fields a borrower’s own alerts rather than the lender’s', async () => {
  const timed = (turn: string) => ({ ...alert, timings: [{ ...alert.timings[0]!, turn }] })
  lentFrom({ id: 'owner', name: 'Owner' }, { owner: [timed('opponent-turn')], borrower: [timed('your-turn')] })
  const { snapshot } = await rosterForUse('borrower', 'roster', { lent: true })
  expect(snapshot.reminders?.map((reminder) => reminder.timings[0]?.turn)).toEqual(['your-turn'])
})

it('seals a list without its player’s alerts', async () => {
  lentFrom(null, { owner: [alert] })
  const { snapshot } = await rosterForUse('owner', 'roster', { sealing: true })
  expect(snapshot.reminders).toEqual([])
})

it('fields alerts set after a list was sealed', async () => {
  lentFrom(null)
  const { snapshot: sealed } = await rosterForUse('owner', 'roster', { sealing: true })
  lentFrom(null, { owner: [alert] })
  const fielded = await fieldedSealedList(sealed, 'owner')
  expect(fielded.reminders?.map((reminder) => reminder.unit)).toEqual([{ index: 0, name: 'Squad' }])
})

/** A model carrying one gun, as a squad's sergeant or troopers do. */
const gun = (id: string, name: string) => ({
  id,
  name,
  type: 'upgrade' as const,
  profiles: [{ id: `${id}-profile`, name, typeName: 'Ranged Weapons', characteristics: [{ name: 'A', $text: '1' }] }],
  constraints: [{ id: `${id}-min`, type: 'min' as const, value: 1, field: 'selections', scope: 'parent' }],
})
const model = (id: string, name: string, count: number, weapon: ReturnType<typeof gun>) => ({
  id,
  name,
  type: 'model' as const,
  constraints: [{ id: `${id}-min`, type: 'min' as const, value: count, field: 'selections', scope: 'parent' }],
  selectionEntries: [weapon],
})

it('fields model lines onto a list sealed without them', async () => {
  vi.mocked(app).mockReturnValue({
    repository: { abilityRemindersByUser: async () => [] },
    service: { rosterService: { usableRoster: async () => ({ roster: lentRoster, lentBy: null }) } },
    catalogueFor: async () =>
      bookOf({
        selectionEntries: [
          {
            id: 'squad',
            name: 'Squad',
            type: 'unit',
            costs: points(100),
            selectionEntries: [
              model('sergeant', 'Sergeant', 1, gun('pistol', 'Pistol')),
              model('trooper', 'Trooper', 4, gun('rifle', 'Rifle')),
            ],
          },
        ],
      }),
    rulesFor: async () => ({
      factionKeys: new Map(),
      detachmentReferences: new Map(),
      detachmentDetails: new Map(),
    }),
  } as never)
  const { snapshot } = await rosterForUse('owner', 'roster', { sealing: true })
  const sealed = { ...snapshot, built: { ...snapshot.built!, units: snapshot.built!.units.map(({ modelLines: _lines, ...unit }) => unit) } }
  const fielded = await fieldedSealedList(sealed, 'owner')
  expect(fielded.built?.units[0]?.modelLines?.map((line) => line.name)).toEqual(['Sergeant', 'Trooper'])
})

describe('a sealed list copied as readable text', () => {
  // The army's own book links two others, and the second lends an Agent named as one of the army's own.
  const shelf = shelfOf(
    {
      selectionEntries: [
        {
          id: 'captain',
          name: 'Captain',
          type: 'unit',
          costs: points(50),
          profiles: [
            {
              id: 'captain-leader',
              name: 'Leader',
              typeName: 'Abilities',
              characteristics: [{ name: 'Description', $text: 'This model can be attached to the following units:\n■ Squad' }],
            },
          ],
        },
        {
          id: 'squad',
          name: 'Squad',
          type: 'unit',
          costs: points(100),
          selectionEntries: [
            model('sergeant', 'Sergeant', 1, gun('pistol', 'Pistol')),
            model('trooper', 'Trooper', 4, gun('rifle', 'Rifle')),
          ],
        },
      ],
      catalogueLinks: [
        { targetId: 'cat-1', importRootEntries: true },
        { targetId: 'cat-2', importRootEntries: true },
      ],
    },
    { selectionEntries: [{ id: 'own-agent', name: 'Agent', type: 'unit', costs: points(20) }] },
    { selectionEntries: [{ id: 'allied-agent', name: 'Agent', type: 'unit', costs: points(30) }] },
  )
  const saved = {
    id: 'roster',
    name: 'Sealed',
    catalogueId: 'cat',
    detachmentIds: [],
    disposition: null,
    limit: 1_000,
    picks: [{ entryId: 'captain', attachedTo: 1 }, { entryId: 'squad' }, { entryId: 'allied-agent' }],
    waivedRules: ['warlord'],
  }
  const sealing = () => {
    vi.mocked(app).mockReturnValue({
      repository: { abilityRemindersByUser: async () => [] },
      service: { rosterService: { usableRoster: async () => ({ roster: saved, lentBy: null }) } },
      catalogueFor: async () => shelf,
      rulesFor: async () => ({ factionKeys: new Map(), detachmentReferences: new Map(), detachmentDetails: new Map() }),
    } as never)
  }
  /** A list as an event stores it: frozen for sealing and read back through the stored command's schema. */
  const sealedList = async () => {
    sealing()
    const { snapshot } = await rosterForUse('owner', 'roster', { sealing: true })
    return parseRosterSnapshot(JSON.stringify(snapshot))
  }
  const copied = (roster: Roster) =>
    importRosterFile({ file: sealedRosterText(roster, 'Test catalogue', () => undefined, 'test') }, shelf).units

  it('freezes what its copy writes, which reads back into the list it was sealed from', async () => {
    const sealed = await sealedList()
    expect(sealed.built?.units).toEqual([
      expect.objectContaining({ name: 'Captain', attachedTo: '1-squad', joinRole: 'leader', alliedFaction: null }),
      expect.objectContaining({
        name: 'Squad',
        alliedFaction: null,
        kindLines: [expect.objectContaining({ name: 'Sergeant', models: 1 }), expect.objectContaining({ name: 'Trooper', models: 4 })],
      }),
      expect.objectContaining({ name: 'Agent', alliedFaction: 'Book 2' }),
    ])
    const units = copied(sealed)
    const squad = units.findIndex((unit) => unit.entryId === 'squad')
    expect(units).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ entryId: 'captain', attachedTo: squad }),
        expect.objectContaining({ entryId: 'allied-agent' }),
      ]),
    )
  })

  it('freezes none of it into a list a battle fields', async () => {
    sealing()
    const { snapshot } = await rosterForUse('owner', 'roster')
    for (const unit of snapshot.built!.units) {
      expect(unit).not.toHaveProperty('joinRole')
      expect(unit).not.toHaveProperty('alliedFaction')
      expect(unit).not.toHaveProperty('kindLines')
    }
  })

  it('reveals a list sealed before books were frozen with the book the current rules give each unit', async () => {
    const sealed = await sealedList()
    const legacy: Roster = {
      ...sealed,
      built: { ...sealed.built!, units: sealed.built!.units.map(({ alliedFaction: _book, ...unit }) => unit) },
    }
    // Read as written, the allied Agent would come back as the army's own.
    expect(copied(legacy).map((unit) => unit.entryId)).not.toContain('allied-agent')
    const sealedRosters = vi
      .fn()
      .mockResolvedValue({ revealedAt: 1, rosters: [{ userId: 'ada', snapshot: JSON.stringify(legacy), submittedAt: null }] })
    // Through the app's service, handed the lookup as the app hands it.
    const repository = { sealedRosters } as Partial<RepositoryPort> as RepositoryPort
    const none = undefined
    const service = new PraetoriumService(
      repository,
      () => 1,
      () => 0,
      none,
      none,
      none,
      none,
      none,
      none,
      withCurrentAlliedBooks,
    )
    const [revealed] = await service.sealedEventService.revealedSealedEventRosters('tournament')
    expect(copied(revealed!.roster!).map((unit) => unit.entryId)).toContain('allied-agent')
  })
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
      rulesFor: async () => ({ factionKeys: new Map(), detachmentReferences: new Map(), detachmentDetails: new Map() }),
    } as never)
    return (await rosterForUse('owner', 'roster')).snapshot.built!.units
  }

  it('freezes each Captain at the wounds its own shield gives', async () => {
    const units = await fielding([
      { entryId: 'captain', vs: { models: { 'host.captain.captain': 1 }, options: {} } },
      {
        entryId: 'captain',
        vs: { models: { 'host.captain.captain': 1 }, options: { 'host.captain.shield-swap': { 'host.captain.storm-shield': 1 } } },
      },
    ])
    expect(units.map((unit) => unit.wounds)).toEqual([6, 5])
  })

  it('keeps a squad at its printed wounds where its lines cannot each name theirs', async () => {
    const units = await fielding([
      {
        entryId: 'terminators',
        vs: {
          models: { 'host.terminators.sergeant': 1, 'host.terminators.terminator': 4 },
          options: { 'host.terminators.shield-swap': { [storm]: 4 } },
        },
      },
    ])
    expect(units[0]?.wounds).toBe(3)
  })

  it('freezes the wounds of the models a pick fields, whatever else its sheet prints', async () => {
    const units = await fielding([{ entryId: 'broadsides', vs: { models: { 'host.broadsides.broadside': 1 }, options: {} } }])
    expect(units[0]?.wounds).toBe(9)
  })

  it('adds no model lines to a list sealed at other wounds than its sheet now gives', async () => {
    await fielding([{ entryId: 'guards', vs: { models: { 'host.guards.sergeant': 1, 'host.guards.guard': 2 }, options: {} } }])
    const { snapshot } = await rosterForUse('owner', 'roster', { sealing: true })
    // As a list sealed before its wargear's wounds were frozen, and before model lines, kept it.
    const sealed = {
      ...snapshot,
      built: { ...snapshot.built!, units: snapshot.built!.units.map(({ modelLines: _lines, ...unit }) => ({ ...unit, wounds: 2 })) },
    }
    const fielded = await fieldedSealedList(sealed, 'owner')
    expect(fielded.built?.units[0]?.modelLines).toBeUndefined()
  })

  it('freezes a storm shield’s bearer at the wounds its own line shows', async () => {
    const units = await fielding([
      {
        entryId: 'wardens',
        vs: {
          models: { 'host.wardens.sergeant': 1, 'host.wardens.terminator': 4 },
          options: { 'host.wardens.shield-swap': { [ward]: 1 } },
        },
      },
    ])
    expect(units[0]?.modelLines?.find((line) => line.wargear.some((piece) => piece.name === 'Storm Shield'))?.wounds).toBe(4)
  })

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

  it('keeps naming each line’s wounds where the catalogue’s lines name them, though VS Data prints one', async () => {
    const units = await fielding([
      { entryId: 'packs', vs: { models: { 'host.packs.leader': 1, 'host.packs.terminator': 4 }, options: {} } },
    ])
    expect(units[0]?.modelLines?.map((line) => line.wounds)).toEqual([3, 3])
  })

  it('freezes a unit holding wargear of its own at the wounds every model shares', async () => {
    const units = await fielding([{ entryId: 'teams', vs: { models: { 'host.teams.sergeant': 1, 'host.teams.trooper': 2 }, options: {} } }])
    expect(units[0]?.wounds).toBe(2)
  })
})

describe('the background freeze of a list fielded without one', () => {
  it('puts off a list its catalogue can’t freeze now, refuses one it never can, and goes on past a failing one', async () => {
    const book = preferenceBook(true)
    const fielded = (seq: number, revision: string, picks: { entryId: string }[]) => {
      const command = builtRoster(`Army ${seq}`, ['Squad']) as Extract<Command, { kind: 'attach-roster' }>
      const built = { ...command.roster.built!, revision, detachmentIds: [], picks, printedDefaults: true }
      return { seq, by: 'player', at: 0, command: { ...command, roster: { ...command.roster, built } } }
    }
    const log = [
      // Frozen while a catalogue refresh lands.
      fielded(1, book.index.revision, [{ entryId: 'squad' }]),
      // Fielded on another revision than this worker serves, as another replica can mid-deploy.
      fielded(2, 'older', [{ entryId: 'squad' }]),
      // A list the catalogue can't project whole.
      fielded(3, book.index.revision, [{ entryId: 'missing' }]),
      // One whose store fails.
      fielded(4, book.index.revision, [{ entryId: 'squad' }]),
    ]
    const repository = {
      pendingCombatFreezes: vi.fn(async () =>
        [2, 3, 4, 1].map((seq) => ({ key: JSON.stringify(['battle', seq]), battleId: 'battle', rosterSeq: seq })),
      ),
      battlesByIds: async () => [{ log }],
      storeCombatFreeze: vi.fn(async (_battleId: string, seq: number) => {
        if (seq === 4) throw new Error('the database went away')
        return 'stored'
      }),
      refuseCombatFreeze: vi.fn(async () => {}),
      deferCombatFreeze: vi.fn(async (_battleId: string, _seq: number, _now: number) => 'deferred'),
    }
    let rulesReads = 0
    const current = {
      catalogueGeneration: {},
      catalogueFor: async () => book,
      // A catalogue refresh replaces the instance's reads while the last list's rules load.
      rulesFor: async () => {
        if (++rulesReads === 3) vi.mocked(app).mockReturnValue({ ...current, catalogueGeneration: {} } as never)
        return null
      },
      vsDataSummaries: async () => null,
      repository,
    }
    vi.mocked(app).mockReturnValue(current as never)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await freezeFieldedLater('battle')
    expect({
      putOff: repository.deferCombatFreeze.mock.calls.map(([battleId, seq]) => [battleId, seq]),
      refused: repository.refuseCombatFreeze.mock.calls,
      stored: repository.storeCombatFreeze.mock.calls.map(([battleId, seq]) => [battleId, seq]),
    }).toEqual({
      putOff: [
        ['battle', 2],
        ['battle', 1],
      ],
      refused: [['battle', 3]],
      stored: [['battle', 4]],
    })
  })
})
