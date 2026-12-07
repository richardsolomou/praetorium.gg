import { expect, it, vi } from 'vitest'
import { sealedEventRosterFixture } from './sealedEventRoster.fixtures'
import { app } from './app'
import { submittedBattleCommand } from './battleSubmission'
import { ANNA, BEN, REFEREE, refereed } from './referee.fixtures'
import { ALICE, BOB, log } from '../core/battle.fixtures'
import { bookOf } from './catalogue.fixtures'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'

vi.mock('./app', () => ({ app: vi.fn() }))

type Visibility = 'public' | 'unlisted' | 'private'

/**
 * A battle the referee set up between Anna and Ben, where `owner` saved the list with `visibility` and a note on its
 * unit. The battle and its seats are the service's own; only the saved list and the catalogue are stand-ins.
 */
async function withList(owner: string, visibility: Visibility) {
  const { service, token } = await refereed()
  const { saved, catalogue, rules } = sealedEventRosterFixture('released')
  const list = { ...saved, visibility, picks: saved.picks.map((pick) => ({ ...pick, note: 'Owner note' })) }
  service.rosterService.usableRoster = (async (userId: string) => (userId === owner ? { roster: list, lentBy: null } : null)) as never
  vi.mocked(app).mockReturnValue({
    service,
    repository: {
      roster: async () => ({ id: list.id, userId: owner, visibility }),
      abilityRemindersByUser: async () => [],
    },
    catalogueFor: async () => catalogue,
    rulesFor: async () => rules,
  } as never)
  return (sender: string, playerId?: string) =>
    submittedBattleCommand(sender, token, { kind: 'attach-saved-roster', rosterId: list.id, ...(playerId ? { playerId } : {}) })
}

it('lets the referee field a seated player’s public list for them', async () => {
  const field = await withList(ANNA, 'public')
  expect(await field(REFEREE, ANNA)).toMatchObject({ kind: 'attach-roster', playerId: ANNA, roster: { name: 'Army' } })
})

it.each(['unlisted', 'private'] as const)('keeps a player’s %s list closed to the referee', async (visibility) => {
  const field = await withList(ANNA, visibility)
  await expect(field(REFEREE, ANNA)).rejects.toMatchObject({ status: 403 })
})

it('keeps a player’s public list closed to the other player, who does not referee', async () => {
  const field = await withList(ANNA, 'public')
  await expect(field(BEN, ANNA)).rejects.toMatchObject({ status: 403 })
})

it('fields a list the referee sends without naming a player for the seat they act from, without their notes', async () => {
  const fielded = await (await withList(REFEREE, 'private'))(REFEREE)
  expect([JSON.stringify(fielded).includes('Owner note'), fielded.kind === 'attach-roster' && fielded.roster.name]).toEqual([false, 'Army'])
})

it('leaves the referee’s notes off a list they field for a player, as a player’s own list keeps theirs', async () => {
  // Each set-up stands in for the app, so each list is fielded before the next is set up.
  const forPlayer = await (await withList(REFEREE, 'private'))(REFEREE, BEN)
  const own = await (await withList(BEN, 'private'))(BEN, BEN)
  expect([JSON.stringify(forPlayer).includes('Owner note'), JSON.stringify(own).includes('Owner note')]).toEqual([false, true])
})

const PRACTICE = 'practice'

/**
 * A duel at `limit` points whose first seat started it, with a book of one unit and two Detachments VS Data prices at 1
 * and 3 DP. The service reads its seats and log; only the catalogue and the rules are stand-ins.
 */
function duel(seats: { id: string; automated?: boolean }[], limit: number) {
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players: seats.map((seat, side) => ({
      id: seat.id,
      name: seat.id,
      image: null,
      colour: null,
      side,
      automated: seat.automated ?? false,
    })),
    log: log([
      seats[0]!.id,
      {
        kind: 'configure-battle',
        limit,
        missionPackId: null,
        terrainLayoutId: null,
        twistId: null,
        clockLimitMinutes: null,
        teamBattle: false,
        playerCount: 2,
      },
    ]),
  }
  const catalogue = bookOf({
    name: 'Adeptus Mechanicus',
    selectionEntries: [{ id: 'skitarii', name: 'Skitarii', type: 'unit' }],
    sharedSelectionEntries: [
      {
        id: 'wrapper',
        name: 'Detachment',
        type: 'upgrade',
        selectionEntryGroups: [
          {
            id: 'choices',
            name: 'Detachment',
            selectionEntries: [
              { id: 'one', name: 'First', type: 'upgrade' },
              { id: 'three', name: 'Second', type: 'upgrade' },
            ],
          },
        ],
      },
    ],
  })
  catalogue.vsPoints = {
    books: {},
    factions: {},
    units: {},
    detachments: {
      one: { faction: 'host', name: 'First', dp: 1, enhancements: [] },
      three: { faction: 'host', name: 'Second', dp: 3, enhancements: [] },
    },
  }
  const repository = { battleHistoryByToken: async () => structuredClone(history) } as unknown as RepositoryPort
  vi.mocked(app).mockReturnValue({
    service: new PraetoriumService(
      repository,
      () => 0,
      () => 0,
    ),
    catalogueFor: async () => catalogue,
    rulesFor: async () => ({
      factionKeys: new Map(),
      factionNames: new Map(),
      detachmentReferences: new Map(),
      detachmentDetails: new Map(),
    }),
  } as never)
  return (sender: string, playerId: string, detachmentIds = ['one']) =>
    submittedBattleCommand(sender, 'token', { kind: 'attach-army-only', playerId, catalogueId: 'cat', detachmentIds })
}

it('fields a place its creator plays from a faction and Detachment alone, though its rules ask for units it has none of', async () => {
  // King of the Colosseum asks every list for two Infantry units and a Warlord, which a table that recorded none can't give.
  const field = duel([{ id: ALICE }, { id: PRACTICE, automated: true }], 600)
  expect(await field(ALICE, PRACTICE)).toMatchObject({
    kind: 'attach-roster',
    playerId: PRACTICE,
    roster: { name: 'Adeptus Mechanicus', built: { limit: 600, detachmentIds: ['one'], picks: [], units: [] } },
  })
})

it('keeps a faction-only army to the places the battle’s creator plays', async () => {
  const practice = duel([{ id: ALICE }, { id: PRACTICE, automated: true }], 2000)
  const refusals = [await practice(BOB, PRACTICE).catch((error: Response) => error.status)]
  refusals.push(await practice(ALICE, ALICE).catch((error: Response) => error.status))
  const people = duel([{ id: ALICE }, { id: BOB }], 2000)
  refusals.push(await people(ALICE, BOB).catch((error: Response) => error.status))
  expect(refusals).toEqual([403, 403, 403])
})

it('refuses a faction-only army whose Detachments cost more than the battle size allows', async () => {
  const field = duel([{ id: ALICE }, { id: PRACTICE, automated: true }], 2000)
  await expect(field(ALICE, PRACTICE, ['one', 'three'])).rejects.toMatchObject({ status: 409 })
})
