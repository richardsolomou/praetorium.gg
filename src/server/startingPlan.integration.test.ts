import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Command, Roster } from '../core/battle'
import { builtRoster } from '../core/battle.fixtures'
import type { EntryPlan } from '../core/startingPlan'
import { commands, roundPairings, sealedEventEntries, sealedEvents } from '../db/schema'
import { freshDatabase } from '../db/testDatabase'
import { buildSealedEventBattle } from '../shared/sealedEventBattle'
import { AccountRepository } from './accountRepository'
import { inTransaction, type Signals } from './product/runtime'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { rosterSave } from './rosterSave.fixtures'
import { refusal, seedAccounts } from './service.fixtures'
import { reportScore } from './services/battleHistory'

const RESERVES: EntryPlan = { squad: { formation: 'strategic-reserves' } }
const EMBARKED: EntryPlan = { squad: { formation: 'embarked', transportKey: 'ride' } }

/** Sealed by a release whose lists embarked their units by themselves. */
const sealed: Roster = {
  name: 'Army',
  text: 'Army',
  built: {
    catalogueId: 'test',
    revision: 'test',
    limit: 2_000,
    detachment: null,
    disposition: null,
    detachmentIds: [],
    waivedRules: [],
    picks: [],
    units: [
      { key: 'squad', name: 'Squad', points: 80, models: 5, group: 'character', warlord: true, startsEmbarkedIn: 'ride' },
      { key: 'ride', name: 'Ride', points: 80, models: 1, group: 'transport' },
    ],
  },
}

describe.skipIf(!process.env.DATABASE_URL)('where a list starts its units', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  let operator: ProductOperator
  let repository: ProductRepository
  const published: Signals[] = []
  beforeAll(async () => {
    fresh = await freshDatabase()
    operator = new ProductOperator(fresh.database, (signals) => published.push(signals))
    repository = new ProductRepository(new AccountRepository(fresh.database), operator)
  })
  afterAll(() => fresh?.close())

  type Kind = 'game' | 'league' | { rounds: number | null }

  /** An event the first player runs, whose players each sealed the older list; a tournament without rounds is played in any order. */
  async function sealedEvent(kind: Kind, players = 2) {
    const ids = Array.from({ length: players }, () => randomUUID())
    const [owner, rival] = ids as [string, string]
    const eventToken = randomUUID()
    const [hostToken, leagueId] = [randomUUID(), randomUUID()]
    const now = Date.now()
    await seedAccounts(fresh.database, Object.fromEntries(ids.map((id) => [id, id])))
    const shared = { eventId: randomUUID(), eventToken, ownerId: owner, format: '1v1', rosterLimit: 2_000, now } as const
    const open = { id: randomUUID(), name: 'Tuesdays', description: '', visibility: 'public', admission: 'automatic' } as const
    const grouped = kind === 'game' || kind === 'league'
    // A hidden-list game's token is its event's.
    const token = grouped ? eventToken : hostToken
    if (grouped) {
      await repository.createGroup({ ...open, token: hostToken, ownerId: owner, now })
      for (const id of ids.slice(1)) await repository.joinGroup(hostToken, id, now)
      const league = kind === 'league' ? { league: { id: leagueId, seed: 1 } } : {}
      expect(await repository.createHiddenListGame({ ...shared, groupToken: hostToken, ...league })).toBeNull()
    } else await repository.createTournament({ ...open, ...shared, token, playerLimit: players, rounds: kind.rounds })

    const seal = async (userId: string) => {
      const rosterId = randomUUID()
      await operator.saveRoster(rosterSave({ id: rosterId, userId, limit: 2_000, now }))
      const list = { rosterId, rosterName: 'Army', rosterLimit: 2_000, rosterUpdatedAt: now, snapshot: JSON.stringify(sealed) }
      return repository.submitSealedEventRoster({ token, userId, ...list, now })
    }
    for (const userId of ids) {
      if (!grouped) await repository.joinSealedEvent(token, userId, now, 128)
      expect((await seal(userId)).outcome).toBe('sealed')
    }
    const plan = (starts: EntryPlan, userId = owner) => repository.setSealedStartingPlan(token, eventToken, userId, starts)
    const read = async (userId = owner, readerId = userId) => {
      const row = (await repository.sealedEventRoster(token, userId, eventToken, readerId))!
      return { plan: row.startingPlan && (JSON.parse(row.startingPlan) as EntryPlan), planning: row.planning, snapshot: row.snapshot }
    }
    const entryOf = (userId: string) => and(eq(sealedEventEntries.eventId, shared.eventId), eq(sealedEventEntries.userId, userId))
    /** The plan in the entry's own row, whoever could still read it. */
    const kept = async (userId: string) =>
      (await fresh.database.select({ plan: sealedEventEntries.startingPlan }).from(sealedEventEntries).where(entryOf(userId))).map(
        (row) => row.plan,
      )
    const tokens = new Map<string, string>()
    const start = async (starter = rival, opponent = owner, whileStarting?: () => Promise<unknown>) => {
      const battle = { id: randomUUID(), token: randomUUID() }
      const fixtures = await fresh.database.select().from(roundPairings).where(eq(roundPairings.eventId, leagueId))
      const fixture = fixtures.find(({ aId, bId }) => [aId, bId].includes(starter) && [aId, bId].includes(opponent))
      const created = await repository.createSealedEventBattle(
        {
          ...battle,
          sealedEventToken: token,
          eventToken,
          userId: starter,
          userIds: [starter, opponent],
          now,
          ...(fixture ? { fixtureKey: fixture.key } : {}),
        },
        async (event) => {
          const prepared = buildSealedEventBattle(event, starter, opponent, null, battle.token)
          await whileStarting?.()
          return prepared
        },
      )
      expect(created).toBeDefined()
      tokens.set(battle.id, battle.token)
      return battle.id
    }
    const finish = async (battleId: string, a = rival, b = owner) =>
      reportScore(repository, {
        token: tokens.get(battleId)!,
        players: [a, b],
        vp: [50, 40],
        userId: owner,
        organizer: true,
        now,
      })
    const pair = (round: number) => repository.pairSealedEventRound({ token, eventToken, ownerId: owner, round, pairs: [[rival, owner]] })
    const reveal = async () => {
      if (kind === 'league')
        expect(await repository.publishGroupLeague(hostToken, owner, { seed: 1, playerIds: ids, now })).toBe('published')
      else expect((await repository.revealSealedEvent(token, owner, now)).outcome).toBe('revealed')
    }
    const entrant = { token, eventToken, ownerId: owner, userId: rival, now }
    return {
      ids,
      owner,
      rival,
      now,
      eventId: shared.eventId,
      token,
      hostToken,
      entrant,
      entryOf,
      seal,
      plan,
      read,
      kept,
      start,
      finish,
      pair,
      reveal,
    }
  }

  async function revealedEvent(kind: Kind, players?: number) {
    const event = await sealedEvent(kind, players)
    await event.reveal()
    return event
  }

  const plannedIn = async (battleId: string, playerId: string) =>
    (await operator.battleForOperator(battleId)).log.flatMap(({ command }) =>
      command.kind === 'attach-roster' && command.playerId === playerId
        ? command.roster.built!.units.map((unit) => [unit.key, unit.plannedStart ?? null, unit.startsEmbarkedIn ?? null])
        : [],
    )

  it('keeps the plan open between rounds, each battle holding the one it started with', async () => {
    const { owner, rival, plan, read, start, finish, pair, reveal } = await sealedEvent({ rounds: 2 })
    expect(await plan(RESERVES)).toBe('closed')
    await reveal()
    expect(await read()).toMatchObject({ plan: null, planning: 'open' })
    expect(await plan({ gone: { formation: 'deep-strike' } })).toBe('unknown-unit')
    expect(await plan({ squad: { formation: 'embarked', transportKey: 'gone' } })).toBe('unknown-unit')
    expect(await plan(RESERVES)).toBe('saved')
    expect(await read()).toEqual({ plan: RESERVES, planning: 'open', snapshot: JSON.stringify(sealed) })
    expect((await read(owner, rival)).planning).toBeNull()

    expect(await pair(1)).toBe('paired')
    const first = await start()
    expect((await read()).planning).toBe('in-battle')
    expect(await plan({})).toBe('saved')
    const firstPlan = [
      ['squad', RESERVES['squad'], null],
      ['ride', null, null],
    ]
    expect(await plannedIn(first, owner)).toEqual(firstPlan)
    // The rival never changed theirs, so what the older list did by itself is theirs to use.
    expect((await plannedIn(first, rival))[0]).toEqual(['squad', EMBARKED['squad'], null])

    await finish(first)
    expect((await read()).planning).toBe('open')
    expect(await pair(2)).toBe('paired')
    const second = await start()
    expect((await plannedIn(second, owner))[0]).toEqual(['squad', null, null])
    expect(await plannedIn(first, owner)).toEqual(firstPlan)

    await finish(second)
    expect((await read()).planning).toBeNull()
    expect(await plan(RESERVES)).toBe('closed')
  })

  it('leaves a league player’s plan open with two fixtures going at once, until they withdraw', async () => {
    const { ids, owner, hostToken, plan, read, kept, start } = await revealedEvent('league', 3)
    const [, second, third] = ids as [string, string, string]
    await plan(RESERVES)
    const one = await start(owner, second)
    expect(await plan({})).toBe('saved')
    const other = await start(owner, third)
    expect((await read()).planning).toBe('in-battle')
    expect(await plan(EMBARKED)).toBe('saved')
    expect([await plannedIn(one, owner), await plannedIn(other, owner)].map(([squad]) => squad)).toEqual([
      ['squad', RESERVES['squad'], null],
      ['squad', null, null],
    ])
    expect(await repository.leaveGroupLeague(hostToken, owner)).toBe('left')
    expect([await kept(owner), (await read()).planning, await plan({})]).toEqual([[null], null, 'closed'])
  })

  it('starts the next league only once every fixture between players still in it is finished', async () => {
    const { ids, owner, hostToken, now, start, finish } = await revealedEvent('league', 4)
    const [, second, third, fourth] = ids as [string, string, string, string]
    const next = () =>
      repository.nextGroupLeague(hostToken, owner, { id: randomUUID(), seed: 2, eventId: randomUUID(), eventToken: randomUUID(), now })
    expect(await next()).toBe('unfinished')
    // The fourth player's fixtures are void, whether or not one was started.
    await start(owner, fourth)
    expect(await repository.leaveGroupLeague(hostToken, fourth)).toBe('left')
    for (const [starter, opponent] of [
      [owner, second],
      [owner, third],
      [second, third],
    ] as const) {
      const battle = await start(starter, opponent)
      expect(await next()).toBe('unfinished')
      await finish(battle, starter, opponent)
    }
    expect(await next()).toBe('drawn')
  })

  it.each([
    ['a hidden-list game between two players', 'game', null],
    ['a tournament of one round', { rounds: 1 }, null],
    ['a tournament that goes on to rematches', { rounds: null }, 'in-battle'],
  ] as const)('answers for the plan of %s once its battle has started', async (_event, kind, planning) => {
    const { plan, read, start, pair } = await revealedEvent(kind)
    if (typeof kind === 'object' && kind.rounds) expect(await pair(1)).toBe('paired')
    expect((await read()).planning).toBe('open')
    await start()
    expect([(await read()).planning, await plan({})]).toEqual([planning, planning ? 'saved' : 'closed'])
  })

  it('closes the plan of a hidden-list game once a newer one makes it past', async () => {
    const { owner, hostToken, now, plan, read, kept } = await revealedEvent('game', 3)
    expect(await plan(RESERVES)).toBe('saved')
    expect((await read()).planning).toBe('open')
    const newer = { eventId: randomUUID(), eventToken: randomUUID(), groupToken: hostToken, ownerId: owner, now }
    expect(await repository.createHiddenListGame({ ...newer, format: '1v1', rosterLimit: 2_000 })).toBeNull()
    // The list itself stays open to read, with the plan it held.
    expect(await read()).toMatchObject({ plan: RESERVES, planning: null })
    expect(await refusal(plan({}))).toMatchObject({ status: 409 })
    expect(await kept(owner)).toEqual([JSON.stringify(RESERVES)])
  })

  it('starts the battle with a plan changed while it was being created', async () => {
    const { owner, rival, plan, start } = await revealedEvent({ rounds: null })
    const battleId = await start(rival, owner, () => plan(RESERVES))
    expect((await plannedIn(battleId, owner))[0]).toEqual(['squad', RESERVES['squad'], null])
  })

  it('starts the battle with the sealed plan where the player’s own was cleared while it was being created', async () => {
    const resealed = await revealedEvent({ rounds: null })
    const { owner, token, seal } = resealed
    await resealed.plan(RESERVES)
    const again = await resealed.start(resealed.rival, owner, async () => {
      await repository.unsealSealedEventRoster(token, owner, owner)
      expect((await seal(owner)).outcome).toBe('sealed')
    })
    expect((await plannedIn(again, owner))[0]).toEqual(['squad', EMBARKED['squad'], null])

    const game = await revealedEvent('game', 3)
    await game.plan({}, game.rival)
    const left = await game.start(game.owner, game.rival, () => repository.leaveGroup(game.hostToken, game.rival))
    expect((await plannedIn(left, game.rival))[0]).toEqual(['squad', EMBARKED['squad'], null])
  })

  it('tells a changed plan to its player and the ally who may read it, and to nobody else', async () => {
    const { ids, owner, rival, eventId, entryOf, plan } = await revealedEvent({ rounds: null }, 4)
    const told = async () => {
      published.length = 0
      expect(await plan(RESERVES)).toBe('saved')
      expect(published.some((signals) => signals.public.size)).toBe(false)
      return ids.filter((id) => published.some((signals) => signals.users.get(id)?.has('sealed-events')))
    }
    expect(await told()).toEqual([owner])
    // A doubles event of two pairs, which seals no differently after its reveal.
    await fresh.database.update(sealedEvents).set({ format: '2v2' }).where(eq(sealedEvents.id, eventId))
    for (const [at, id] of ids.entries())
      await fresh.database
        .update(sealedEventEntries)
        .set({ teamId: at < 2 ? 'first' : 'second' })
        .where(entryOf(id))
    expect(await told()).toEqual([owner, rival])
  })

  it('closes the plan of the last player left in a league, though nobody finished a fixture', async () => {
    const { ids, owner, hostToken, plan, read } = await revealedEvent('league', 3)
    expect((await read()).planning).toBe('open')
    await repository.leaveGroupLeague(hostToken, ids[1]!)
    expect((await read()).planning).toBe('open')
    await repository.leaveGroupLeague(hostToken, ids[2]!)
    expect([(await read(owner)).planning, await plan(RESERVES)]).toEqual([null, 'closed'])
  })

  it('leaves the plan and the sealed list out of the entries a scan of many events reads', async () => {
    const { ids, owner, token, eventId, plan, kept } = await revealedEvent({ rounds: null })
    expect(await plan(RESERVES)).toBe('saved')
    expect(await kept(owner)).toEqual([JSON.stringify(RESERVES)])
    const { value: headers } = await inTransaction(fresh.database, (tx) => tx.db.sealedEntryHeaders.eventId.filter(eventId))
    expect(headers.map(({ userId }) => userId).toSorted()).toEqual(ids.toSorted())
    for (const header of headers) {
      expect(header).not.toHaveProperty('startingPlan')
      expect(header).not.toHaveProperty('rosterSnapshot')
    }
    // Nor does the event itself hold them where it is read without its lists.
    const held = async (lists: boolean) => {
      const { entries } = (await operator.sealedEventByToken(token, undefined, lists))!
      return entries.map((entry) => ({ own: entry.userId === owner, plan: entry.startingPlan, sealed: entry.rosterSnapshot !== null }))
    }
    expect(await held(true)).toEqual(
      expect.arrayContaining([
        { own: true, plan: JSON.stringify(RESERVES), sealed: true },
        { own: false, plan: null, sealed: true },
      ]),
    )
    expect(await held(false)).toEqual(
      expect.arrayContaining([
        { own: true, plan: null, sealed: false },
        { own: false, plan: null, sealed: false },
      ]),
    )
  })

  it('forgets the plan with the list it was made for', async () => {
    const { owner, token, seal, plan, read } = await revealedEvent({ rounds: null })
    await plan({})
    expect((await read()).plan).toEqual({})
    expect(await repository.unsealSealedEventRoster(token, owner, owner)).toBe('unsealed')
    // Without a list there is nothing to plan.
    expect(await plan({})).toBe('closed')
    expect((await seal(owner)).outcome).toBe('sealed')
    expect(await read()).toMatchObject({ plan: null, planning: 'open' })
  })

  it('forgets the plan of a player who drops out, is dropped as absent, or leaves or is removed from the group', async () => {
    const swiss = await revealedEvent({ rounds: 2 })
    await swiss.plan(RESERVES, swiss.rival)
    expect(await repository.dropSealedEventEntrant({ ...swiss.entrant, ownerId: swiss.rival })).toBe('dropped')
    const absent = await revealedEvent({ rounds: 2 })
    await absent.plan(RESERVES, absent.rival)
    expect(await repository.dropSealedEventNoShows(absent.entrant)).toBe('ok')
    const left = await revealedEvent('game', 3)
    await left.plan(RESERVES, left.rival)
    expect(await repository.leaveGroup(left.hostToken, left.rival)).toBe('left')
    const removed = await revealedEvent('league', 3)
    await removed.plan(RESERVES, removed.rival)
    expect(await removed.kept(removed.rival)).toEqual([JSON.stringify(RESERVES)])
    expect(await repository.removeGroupMember(removed.hostToken, removed.owner, removed.rival)).toBe('removed')
    for (const { rival, kept, plan } of [swiss, absent, left, removed])
      expect([await kept(rival), await plan({}, rival)]).toEqual([[null], 'closed'])
  })

  it('forgets the plan of an entrant the organizer rejects', async () => {
    const { owner, rival, token, entryOf, kept } = await sealedEvent({ rounds: null })
    // Rejecting ends with the reveal and planning starts there, so only the row itself can hold both.
    await fresh.database
      .update(sealedEventEntries)
      .set({ startingPlan: JSON.stringify(RESERVES) })
      .where(entryOf(rival))
    expect(await repository.moderateSealedEventEntry(token, owner, rival, 'rejected', 128)).toMatchObject({ rejected: true })
    expect(await kept(rival)).toEqual([null])
  })

  it('stores a list an older app fields as one that starts nobody by itself', async () => {
    const [battleId, userId] = [randomUUID(), randomUUID()]
    await operator.createBattle({ id: battleId, token: randomUUID(), userId, opponentIds: [randomUUID()], now: Date.now() })
    const command = builtRoster('Army', ['Squad', 'Ride']) as Extract<Command, { kind: 'attach-roster' }>
    command.roster.built!.units[0]!.startsEmbarkedIn = 'u1'
    expect((await operator.submit({ battleId, userId, expectedSeq: 0, command, now: Date.now() })).result.outcome).toBe('appended')
    const [stored] = (await operator.battleForOperator(battleId)).log
    const unit = stored!.command.kind === 'attach-roster' ? stored!.command.roster.built!.units[0] : undefined
    expect([unit?.startsEmbarkedIn, unit?.plannedStart]).toEqual([undefined, { formation: 'embarked', transportKey: 'u1' }])
  })

  it('acknowledges an older app’s list resent after its answer was lost, whether this release or that one stored it', async () => {
    const [battleId, userId, operationId] = [randomUUID(), randomUUID(), randomUUID()]
    await operator.createBattle({ id: battleId, token: randomUUID(), userId, opponentIds: [randomUUID()], now: Date.now() })
    const command = builtRoster('Army', ['Squad', 'Ride']) as Extract<Command, { kind: 'attach-roster' }>
    command.roster.built!.units[0]!.startsEmbarkedIn = 'u1'
    const send = async (print: string) => {
      const sync = { operationId, fingerprint: print.repeat(64), recordedAt: Date.now() }
      const { result, log } = await operator.submit({ battleId, userId, expectedSeq: 0, command, now: Date.now(), ...sync })
      return [result, log.length]
    }
    const appended = [{ outcome: 'appended', seq: 1 }, 1]
    expect(await send('a')).toEqual(appended)
    // Each time from another copy of the queue, whose fingerprint the stored one never matches.
    expect(await send('b')).toEqual(appended)

    // As the release before this one stored it: embarked by itself, with no plan.
    const row = eq(commands.battleId, battleId)
    const [stored] = await fresh.database.select().from(commands).where(row)
    const body = JSON.parse(stored!.body) as typeof command
    const [squad, ride] = body.roster.built!.units
    const { plannedStart, ...older } = squad!
    expect(plannedStart).toEqual({ formation: 'embarked', transportKey: 'u1' })
    body.roster.built!.units = [{ ...older, startsEmbarkedIn: 'u1' }, ride!]
    await fresh.database
      .update(commands)
      .set({ body: JSON.stringify(body) })
      .where(row)
    expect(await send('c')).toEqual(appended)
    expect((await fresh.database.select().from(commands).where(row)).map((each) => each.body)).toEqual([JSON.stringify(body)])
  })
})
