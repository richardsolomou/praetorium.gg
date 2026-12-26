import { expect, it, vi } from 'vitest'
import { sealedEventRosterFixture } from './sealedEventRoster.fixtures'
import { app } from './app'
import { submitBattleCommand, submittedBattleCommand } from './battleSubmission'
import { ANNA, BEN, REFEREE, begun, refereed } from './referee.fixtures'
import { ALICE, BOB, log } from '../core/battle.fixtures'
import type { Command, LoggedCommand } from '../core/battle'
import type { RosterPick } from '../core/roster'
import { type VsRosterData } from '../shared/vsDataLegality'
import { bookOf, detachmentWrapper, testVsRoster } from './catalogue.fixtures'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'
import { ROSTER_NOT_USABLE } from '../core/rosterUse'
import { submitSchema } from '../contracts/schemas'
import { record } from '../core/vsRecord.fixtures'

vi.mock('./app', () => ({ app: vi.fn() }))

type Visibility = 'public' | 'unlisted' | 'private'
type Table = Pick<Awaited<ReturnType<typeof refereed>>, 'service' | 'token'>

/**
 * A battle the referee set up between Anna and Ben, where `owner` saved the list with `visibility` and a note on its
 * unit. The battle and its seats are the service's own; only the saved list and the catalogue are stand-ins.
 */
async function withList(
  owner: string,
  visibility: Visibility,
  planned: Pick<RosterPick, 'startsIn'> = {},
  { table = refereed(), lender = null, shown }: { table?: Promise<Table>; lender?: string | null; shown?: boolean } = {},
) {
  const { service, token } = await table
  const { saved, catalogue, rules } = sealedEventRosterFixture('released')
  const list = {
    ...saved,
    visibility,
    startingPlanShown: shown,
    picks: saved.picks.map((pick) => ({ ...pick, ...planned, note: 'Owner note' })),
  }
  service.rosterService.usableRoster = (async (userId: string) => (userId === owner ? { roster: list, lentBy: lender } : null)) as never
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
    submittedBattleCommand(sender, token, { kind: 'attach-saved-roster', rosterId: list.id, ...(playerId ? { playerId } : {}) }, 0)
}

it('records an exempt command point gain a player submits and leaves the round’s +1 CP open', async () => {
  const { service, battles, token, status } = await begun()
  // No rules: the service skips mission and award reads, which a CP gain doesn't need.
  vi.mocked(app).mockReturnValue({ service, rulesFor: async () => null, telemetry: { posthog: { capture: vi.fn() } } } as never)
  const expectedSeq = battles.get(token)!.log.at(-1)!.seq
  const exempt = await submitBattleCommand(ANNA, { token, expectedSeq, command: { kind: 'adjust-cp', delta: 2, exempt: true } })
  const logged = battles.get(token)!.log.at(-1)!.command
  // The round's ordinary +1 CP is still open after the exempt gain, so it appends at the next sequence.
  const ordinary = await submitBattleCommand(ANNA, { token, expectedSeq: expectedSeq + 1, command: { kind: 'adjust-cp', delta: 1 } })
  expect({ status, exempt: exempt.result.outcome, logged, ordinary: ordinary.result.outcome }).toEqual({
    status: 'playing',
    exempt: 'appended',
    logged: { kind: 'adjust-cp', delta: 2, exempt: true },
    ordinary: 'appended',
  })
})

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

it('keeps where a player’s units start to the seat they field them for', async () => {
  const planned = async (sender: string, playerId: string, lender: string | null = null) => {
    // Shown to whoever opens the roster, which the player it is fielded for may not.
    const field = await withList(sender, 'private', { startsIn: 'strategic-reserves' }, { lender, shown: true })
    return JSON.stringify(await field(sender, playerId)).includes('"plannedStart"')
  }
  expect([await planned(BEN, BEN), await planned(REFEREE, BEN), await planned(REFEREE, BEN, ANNA)]).toEqual([true, false, false])
})

const PRACTICE = 'practice'

it('keeps where units start on a player’s own list for a place nobody plays, never on a borrowed one or for another player', async () => {
  const seats = [ALICE, BOB, PRACTICE].map((id, side) => ({ id, name: id, side, automated: id === PRACTICE }))
  let refereeing: LoggedCommand[] = []
  const history = () => ({ battle: { id: 'battle', token: 'token', createdAt: 0 }, players: seats, log: refereeing })
  const repository = { battleHistoryByToken: async () => history() } as unknown as RepositoryPort
  const service = new PraetoriumService(
    repository,
    () => 0,
    () => 0,
  )
  const planned = async (playerId: string, lender: string | null = null) => {
    const table = Promise.resolve({ service, token: 'token' })
    const field = await withList(ALICE, 'private', { startsIn: 'strategic-reserves' }, { table, lender, shown: true })
    return JSON.stringify(await field(ALICE, playerId)).includes('"plannedStart"')
  }
  expect([await planned(ALICE), await planned(PRACTICE), await planned(BOB)]).toEqual([true, true, false])
  expect([await planned(ALICE, BOB), await planned(PRACTICE, BOB)]).toEqual([false, false])
  // A referee's commands are logged as the opener's, so in their battle the log couldn't tell whose list it is.
  refereeing = log([ALICE, { kind: 'appoint-referee', refereeId: REFEREE }])
  expect([await planned(ALICE), await planned(PRACTICE)]).toEqual([true, false])
})

/**
 * A duel at `limit` points whose first seat started it, after `before`, with a book of one unit and three Detachments
 * `vsPoints` prices at 1, 2 and 3 DP, which `vsRoster` checks if given. The service reads its seats and log; only the catalogue
 * and the rules are stand-ins, and each answers only for its own battle and book.
 */
function duel(
  seats: { id: string; automated?: boolean }[],
  limit: number | null,
  { vsRoster, before = [] }: { vsRoster?: VsRosterData; before?: [string, Command][] } = {},
) {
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
    log: log(
      [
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
      ],
      ...before,
    ),
  }
  const catalogue = bookOf({
    name: 'Adeptus Mechanicus',
    selectionEntries: [{ id: 'skitarii', name: 'Skitarii', type: 'unit' }],
    sharedSelectionEntries: [
      detachmentWrapper([
        { id: 'one', name: 'One' },
        { id: 'two', name: 'Two' },
        { id: 'three', name: 'Three' },
      ]),
    ],
  })
  catalogue.vsPoints = {
    books: {},
    factions: {},
    units: {},
    detachments: {
      one: { faction: 'host', name: 'One', dp: 1, enhancements: [] },
      two: { faction: 'host', name: 'Two', dp: 2, enhancements: [] },
      three: { faction: 'host', name: 'Three', dp: 3, enhancements: [] },
    },
  }
  if (vsRoster) catalogue.vsRoster = vsRoster
  const repository = {
    battleHistoryByToken: async (token: string) => (token === 'token' ? structuredClone(history) : undefined),
  } as unknown as RepositoryPort
  vi.mocked(app).mockReturnValue({
    service: new PraetoriumService(
      repository,
      () => 0,
      () => 0,
    ),
    catalogueFor: async (catalogueId: string) => (catalogueId === 'cat' ? catalogue : undefined),
    rulesFor: async () => ({
      factionKeys: new Map(),
      factionNames: new Map(),
      detachmentReferences: new Map(),
      detachmentDetails: new Map(),
    }),
  } as never)
  const seen = history.log.at(-1)!.seq
  return (sender: string, playerId: string, detachmentIds = ['one'], expectedSeq = seen, size?: number) =>
    submittedBattleCommand(
      sender,
      'token',
      { kind: 'attach-army-only', playerId, catalogueId: 'cat', detachmentIds, ...(size === undefined ? {} : { limit: size }) },
      expectedSeq,
    )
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

it('keeps a faction-only army to a duel whose every other place its creator plays', async () => {
  const practice = duel([{ id: ALICE }, { id: PRACTICE, automated: true }], 2000)
  const refusals = [await practice(BOB, PRACTICE).catch((error: Response) => error.status)]
  // A creator still alone at the table has not chosen to play both sides yet.
  refusals.push(await duel([{ id: ALICE }], 2000)(ALICE, ALICE).catch((error: Response) => error.status))
  const people = duel([{ id: ALICE }, { id: BOB }], 2000)
  refusals.push(await people(ALICE, BOB).catch((error: Response) => error.status))
  expect(refusals).toEqual([403, 403, 403])
})

/**
 * A practice duel sized by its lists, whose practice place has fielded a `limit`-point faction-only army at sequence 2,
 * fielded as a battle fields one, so the log holds what a real append would.
 */
async function fieldedAt(limit: number) {
  const seats = [{ id: ALICE }, { id: PRACTICE, automated: true }]
  const fielded = await duel(seats, null)(ALICE, PRACTICE, ['one'], 1, limit)
  return duel(seats, null, { before: [[ALICE, fielded]] })
}

it('fields the creator’s own place from its faction at the size the other army set, and refuses another size', async () => {
  const field = await fieldedAt(1000)
  const mismatch = await field(ALICE, ALICE, ['one'], 2, 2000).catch((error: Response) => error.text())
  expect([await field(ALICE, ALICE), mismatch]).toMatchObject([
    { kind: 'attach-roster', playerId: ALICE, roster: { built: { limit: 1000 } } },
    'that battle size does not match the table',
  ])
})

it('takes the battle size a faction-only army asks for while nothing at the table sets one, only a game size', async () => {
  const field = duel([{ id: ALICE }, { id: PRACTICE, automated: true }], null)
  const missing = await field(ALICE, PRACTICE).catch((error: Response) => error.text())
  expect([await field(ALICE, PRACTICE, ['one'], 1, 600), missing]).toMatchObject([
    { kind: 'attach-roster', playerId: PRACTICE, roster: { built: { limit: 600 } } },
    'choose a battle size',
  ])
})

it('refuses a faction-only army request whose size is no game size before it reaches the service', () => {
  const sent = (limit: number) =>
    submitSchema.safeParse({
      token: 'token',
      expectedSeq: 1,
      command: { kind: 'attach-army-only', playerId: PRACTICE, catalogueId: 'cat', detachmentIds: ['one'], limit },
    }).success
  expect([sent(600), sent(1234)]).toEqual([true, false])
})

/** A practice duel whose creator has since fielded a list for the practice place, at sequence 2. */
const fieldedMeanwhile = () =>
  duel([{ id: ALICE }, { id: PRACTICE, automated: true }], 2000, {
    before: [[ALICE, { kind: 'attach-roster', roster: { name: 'Orks', text: '10 Boyz' }, playerId: PRACTICE }]],
  })

it('refuses a faction-only army for a place that has an army, as a roster the player can act on', async () => {
  const refusal = await fieldedMeanwhile()(ALICE, PRACTICE).catch((error: Response) => error.text())
  expect(refusal).toBe(`${ROSTER_NOT_USABLE}: that place already has an army; remove it first`)
})

it('checks a faction-only army against the history its sender saw, which the append then answers stale', async () => {
  // At sequence 1 the place had no army, so the army is built for it there; the write never rebases past sequence 2.
  expect(await fieldedMeanwhile()(ALICE, PRACTICE, ['one'], 1)).toMatchObject({ kind: 'attach-roster', playerId: PRACTICE })
  // A sequence the log has not reached was never checked, and the log could reach it before the append.
  const empty = duel([{ id: ALICE }, { id: PRACTICE, automated: true }], 2000)
  expect(await empty(ALICE, PRACTICE, ['one'], 2).catch((error: Response) => error.text())).toBe(
    'that battle sequence has not happened yet',
  )
})

it('refuses a faction-only army whose Detachments cost more than the battle size allows', async () => {
  const field = duel([{ id: ALICE }, { id: PRACTICE, automated: true }], 2000)
  await expect(field(ALICE, PRACTICE, ['one', 'three'])).rejects.toMatchObject({ status: 409 })
})

it('refuses a faction-only army two of whose Detachments VS Data keeps apart, or one taken twice, though their points fit', async () => {
  const vsRoster = testVsRoster(
    {
      definitions: {
        faction: { host: record('Host', {}) },
        detachment: {
          'host.one': record('One', { faction: 'host', group: 'SHIELD HOST' }),
          'host.two': record('Two', { faction: 'host', group: 'SHIELD HOST' }),
          'host.three': record('Three', { faction: 'host' }),
        },
        unit: { 'host.skitarii': record('Skitarii', { faction: 'host', keywords: ['INFANTRY'], sizes: [10] }) },
      },
    },
    {
      books: { cat: 'host' },
      detachments: { one: 'host.one', two: 'host.two', three: 'host.three' },
      units: { skitarii: 'host.skitarii' },
    },
    () => 'Skitarii',
  )
  const field = duel([{ id: ALICE }, { id: PRACTICE, automated: true }], 2000, { vsRoster })
  const refusal = await field(ALICE, PRACTICE, ['one', 'two']).catch((error: Response) => error.text())
  expect(refusal).toContain('Two cannot be taken with One, as both are SHIELD HOST')
  await expect(field(ALICE, PRACTICE, ['one', 'one'])).rejects.toMatchObject({ status: 409 })
})
