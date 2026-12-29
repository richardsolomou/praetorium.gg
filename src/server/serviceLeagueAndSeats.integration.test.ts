import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { Command } from '../core/battle'
import { builtRoster, configureBattle } from '../core/battle.fixtures'
import { LEAGUE_SETTLES_MS } from '../core/groupLeague'
import { groups as groupRows } from '../db/schema'
import { freshDatabase } from '../db/testDatabase'
import { configure, refusal, seedAccounts, serviceOn } from './service.fixtures'

describe.skipIf(!process.env.DATABASE_URL)('league scores, accounts and practice seats through the service', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  /** Olivia, Alice, Bob, Carol, Mallory and Practice hold accounts. */
  async function accounts() {
    const { operator, service, notices } = serviceOn(fresh.database)
    const names = ['Olivia', 'Alice', 'Bob', 'Carol', 'Mallory', 'Practice'] as const
    const ids = Object.fromEntries(names.map((name) => [name, randomUUID()])) as Record<(typeof names)[number], string>
    await seedAccounts(fresh.database, ids)
    return { service, operator, notices, ids }
  }

  /**
   * Olivia organizes a group whose league seats Alice, Bob and Carol, so each round has one fixture and one bye. Mallory
   * is in no group.
   */
  async function league() {
    const { service, operator, ids } = await accounts()
    const groups = service.groupService
    const { token } = await groups.createGroup(ids.Olivia, {
      name: 'Tuesday games',
      description: '',
      visibility: 'private',
      admission: 'automatic',
    })
    await groups.drawLeague(token, ids.Olivia)
    for (const id of [ids.Alice, ids.Bob, ids.Carol]) {
      await groups.joinGroup(token, id)
      await groups.joinLeague(token, id)
    }
    const read = async () => (await service.groupResultsService.groupLeague(token, ids.Olivia))!
    const draft = await read()
    await groups.publishLeague(token, ids.Olivia, { seed: draft.seed!, playerIds: draft.players.map(({ userId }) => userId) })
    const { fixtures } = await read()
    const played = fixtures.find((fixture) => fixture.round === 1 && fixture.bId !== null)!
    const bye = fixtures.find((fixture) => fixture.round === 1 && fixture.bId === null)!
    const fixtureFor = async (key: string) => (await read()).fixtures.find((fixture) => fixture.key === key)!
    return { service, operator, ids, token, played, bye, fixtureFor, read }
  }

  it('finishes an unstarted fixture with the organizer’s score, in the order the fixture seats its players', async () => {
    const { service, ids, token, played, fixtureFor, read } = await league()
    expect(played).toMatchObject({ status: 'open', battleToken: null, battle: null })
    await service.reportFixtureResult(token, played.key!, [72, 45], null, ids.Olivia)
    const reported = await fixtureFor(played.key!)
    expect(reported).toMatchObject({ status: 'finished', battle: { status: 'finished', scores: [72, 45] } })
    // The battle seats the fixture's two players, not the organizer, and its result reaches the league's table.
    const { screen } = await service.seatedBattle(reported.battleToken!, played.bId!)
    expect(new Set(screen.view.players.map((player) => player.id))).toEqual(new Set([played.aId, played.bId]))
    expect((await read()).table.find((row) => row.userId === played.aId)).toMatchObject({ played: 1, won: 1, vp: 72 })
    expect(await refusal(service.seatedBattle(reported.battleToken!, ids.Olivia))).toEqual({
      status: 403,
      text: 'you are not in this battle',
    })
  })

  async function finishedLeague() {
    const setup = await league()
    const { service, ids, token, read } = setup
    for (const fixture of (await read()).fixtures)
      if (fixture.bId !== null) await service.reportFixtureResult(token, fixture.key!, [60, 40], null, ids.Olivia)
    const past = async () => (await service.groupResultsService.groupPastLeagues(token, ids.Olivia))!.length
    return { ...setup, past }
  }

  it('starts another round robin over a finished one, which goes to the history, but never over one still playing', async () => {
    const running = await league()
    expect(await refusal(running.service.groupService.drawLeague(running.token, running.ids.Olivia))).toMatchObject({ status: 409 })
    const { service, ids, token, read, past } = await finishedLeague()
    await service.groupService.drawLeague(token, ids.Olivia)
    expect(await read()).toMatchObject({ published: false, players: [] })
    expect(await past()).toBe(1)
  })

  it('moves a finished round robin to the history by itself, a day after its last result', async () => {
    const { service, read, past } = await finishedLeague()
    await service.groupService.announceCompleteLeagues()
    await service.groupService.endSettledLeagues()
    expect((await read()).complete).toBe(true)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + LEAGUE_SETTLES_MS })
    try {
      await service.groupService.endSettledLeagues()
    } finally {
      vi.useRealTimers()
    }
    expect(await read()).toBeNull()
    expect(await past()).toBe(1)
  })

  it('reports the score of a fixture its players started, on the battle they started', async () => {
    const { service, ids, token, played, fixtureFor } = await league()
    const { token: battleToken } = await service.createBattle(played.aId, {
      opponentIds: [played.bId!],
      missionPackId: null,
      groupToken: token,
      fixture: played.key!,
    })
    expect(await fixtureFor(played.key!)).toMatchObject({ battleToken, battle: { status: 'setup' } })
    await service.reportFixtureResult(token, played.key!, [30, 30], null, ids.Olivia)
    expect(await fixtureFor(played.key!)).toMatchObject({ battleToken, battle: { status: 'finished', scores: [30, 30] } })
  })

  it('keeps a started fixture in its league’s group, whichever way a player tries to move it out', async () => {
    const { service, ids, token, played, read } = await league()
    // The three also share a second group, so membership alone would let the battle move.
    const other = await service.groupService.createGroup(ids.Olivia, {
      name: 'Other games',
      description: '',
      visibility: 'private',
      admission: 'automatic',
    })
    for (const id of [played.aId, played.bId!]) await service.groupService.joinGroup(other.token, id)
    const { token: battleToken } = await service.createBattle(played.aId, {
      opponentIds: [played.bId!],
      missionPackId: null,
      groupToken: token,
      fixture: played.key!,
    })
    // A battle of theirs outside the league may still choose either group.
    const { token: elsewhere } = await service.createBattle(played.aId, {
      opponentIds: [played.bId!],
      missionPackId: null,
      groupToken: other.token,
    })
    const view = async () => (await service.seatedBattle(battleToken, played.aId)).screen.view
    const { seq, groupId, undoable } = await view()
    const otherId = (await service.groupResultsService.battleGroups(elsewhere, played.aId)).options.find(
      (group) => group.token === other.token,
    )!.id
    // Creating the battle put it in the group, so undoing that is a way out too.
    const moves: Command[] = [
      { kind: 'set-battle-group', groupId: null },
      { kind: 'set-battle-group', groupId: otherId },
      { kind: 'undo', target: undoable! },
    ]
    for (const command of moves) {
      // Sent live, as the page and an assistant do, and from a device's offline queue.
      const queued = { operationId: randomUUID(), fingerprint: 'f'.repeat(64), recordedAt: Date.now() }
      for (const sync of [undefined, queued])
        expect((await service.submit(battleToken, played.aId, seq, command, null, sync)).result).toMatchObject({
          outcome: 'refused',
          code: 'league-group-locked',
        })
    }
    expect(await service.groupResultsService.battleGroups(battleToken, played.aId)).toMatchObject({
      locked: true,
      options: [{ id: groupId }],
    })
    expect(await refusal(service.seatGroup(battleToken, played.aId, other.token, []))).toMatchObject({ status: 409 })
    // Nothing was written, and the battle plays on.
    expect(await view()).toMatchObject({ seq, groupId })
    expect((await read()).fixtures.find((fixture) => fixture.key === played.key)).toMatchObject({ battleToken })
  })

  it('keeps a fixture in its league’s group when somebody outside it takes a seat added later', async () => {
    const { service, operator, ids, token, played } = await league()
    const players = { opponentIds: [played.bId!], missionPackId: 'pack', groupToken: token, fixture: played.key! }
    const { token: battleToken, battleId } = await service.createBattle(played.aId, players)
    const { log } = await operator.battleForOperator(battleId)
    const command = configure({ missionPackId: 'pack', teamBattle: true, playerCount: 3, places: [2, 1] })
    await operator.submit({ battleId, userId: played.aId, expectedSeq: log.length, command, now: Date.now() })
    await service.joinBattle((await service.shareBattle(battleToken, played.aId)).invite, ids.Mallory, 0)
    expect((await service.groupResultsService.battleGroups(battleToken, played.aId)).current?.token).toBe(token)
  })

  it('takes a fixture’s score once, and refuses a second report', async () => {
    const { service, ids, token, played, fixtureFor } = await league()
    await service.reportFixtureResult(token, played.key!, [60, 20], null, ids.Olivia)
    expect(await refusal(service.reportFixtureResult(token, played.key!, [20, 60], null, ids.Olivia))).toEqual({
      status: 409,
      text: 'the battle is over',
    })
    expect(await fixtureFor(played.key!)).toMatchObject({ battle: { scores: [60, 20] } })
  })

  it('refuses anyone outside the group, and a fixture the league does not play', async () => {
    const { service, ids, token, played, bye, fixtureFor } = await league()
    const outsider = { status: 403, text: 'only people in the group can enter a fixture’s score' }
    expect(await refusal(service.reportFixtureResult(token, played.key!, [50, 40], null, ids.Mallory))).toEqual(outsider)
    expect(await refusal(service.reportFixtureResult(randomUUID(), played.key!, [50, 40], null, ids.Olivia))).toEqual(outsider)
    const noFixture = { status: 404, text: 'no such fixture in this group' }
    for (const key of [bye.key!, 'no-such-fixture'])
      expect(await refusal(service.reportFixtureResult(token, key, [50, 40], null, ids.Olivia))).toEqual(noFixture)
    // Nothing above started a battle for the fixture.
    expect(await fixtureFor(played.key!)).toMatchObject({ status: 'open', battleToken: null })
  })

  it('moves unstarted rounds with their fixtures’ keys, and refuses a stale page, a started round and anyone outside the group', async () => {
    const { service, ids, token, fixtureFor, read } = await league()
    const groups = service.groupService
    const before = (await read()).fixtures
    const game = (round: number) => before.find((fixture) => fixture.round === round && fixture.bId !== null)!
    const seen = [1, 2, 3].map((round) => before.find((fixture) => fixture.round === round)!.key!)
    await groups.reorderLeagueRounds(token, ids.Olivia, [1, 3, 2], seen)
    expect(await fixtureFor(game(3).key!)).toMatchObject({ round: 2, aId: game(3).aId, bId: game(3).bId })
    expect(await fixtureFor(game(2).key!)).toMatchObject({ round: 3, aId: game(2).aId, bId: game(2).bId })
    // The same save from the page read before the move would swap the rounds back, so it is refused.
    expect(await refusal(groups.reorderLeagueRounds(token, ids.Olivia, [1, 3, 2], seen))).toEqual({
      status: 409,
      text: 'the rounds changed while you were reordering them; check them again',
    })
    // A score entered from that page still reaches the pair it showed, now playing in round 2, which then can't move.
    await service.reportFixtureResult(token, game(3).key!, [40, 20], null, ids.Olivia)
    expect(await fixtureFor(game(3).key!)).toMatchObject({ round: 2, status: 'finished', aId: game(3).aId })
    const current = (await read()).fixtures
    const latest = [1, 2, 3].map((round) => current.find((fixture) => fixture.round === round)!.key!)
    expect(await refusal(groups.reorderLeagueRounds(token, ids.Olivia, [1, 3, 2], latest))).toEqual({
      status: 409,
      text: 'a round with a game started or scored can’t move, and no round can move past it',
    })
    expect(await refusal(groups.reorderLeagueRounds(token, ids.Mallory, [2, 1, 3], latest))).toEqual({
      status: 403,
      text: 'only people in the group can reorder rounds',
    })
  })

  it('seats a group’s members in a draft and counts it for the group, or changes nothing', async () => {
    const { service, notices, ids } = await accounts()
    const group = async (name: string, memberIds: string[]) => {
      const { token } = await service.groupService.createGroup(ids.Olivia, {
        name,
        description: '',
        visibility: 'private',
        admission: 'automatic',
      })
      for (const id of memberIds) await service.groupService.joinGroup(token, id)
      return token
    }
    const [regulars, others] = [await group('Regulars', [ids.Alice, ids.Bob]), await group('Others', [ids.Bob, ids.Carol])]
    const { token } = await service.startDraft(ids.Olivia, null)
    const doubles = configureBattle({ limit: null, teamBattle: true, playerCount: 4, places: [2, 2] })
    expect((await service.submit(token, ids.Olivia, 1, doubles)).result.outcome).toBe('appended')
    notices.length = 0
    const seat = (by: string, side: 0 | 1, userIds: string[], groupToken = regulars) =>
      service.seatGroup(
        token,
        by,
        groupToken,
        userIds.map((userId) => ({ userId, side })),
      )
    const read = async (viewerId = ids.Olivia) => {
      const { screen } = await service.seatedBattle(token, ids.Olivia)
      const { current } = await service.groupResultsService.battleGroups(token, viewerId)
      return { players: screen.view.players.map((player) => player.id), current: current?.name }
    }
    const before = { players: [ids.Olivia], current: undefined }
    const outside = { status: 403, text: 'a group game is played between its members' }
    expect(await refusal(seat(ids.Olivia, 1, [ids.Alice, ids.Mallory]))).toEqual(outside)
    expect(await refusal(seat(ids.Olivia, 0, [ids.Alice, ids.Bob]))).toMatchObject({ status: 409 })
    expect([await read(), notices]).toEqual([before, []])

    await seat(ids.Olivia, 1, [ids.Alice])
    const seated = { players: [ids.Olivia, ids.Alice], current: 'Regulars' }
    expect(await read()).toEqual(seated)
    // Somebody already seated is a member, but only whoever opened the battle seats others.
    expect(await refusal(seat(ids.Alice, 1, [ids.Bob]))).toMatchObject({ status: 409 })
    // Carol shares only the other group, which Alice is not in, so neither may see the other’s link through this battle.
    expect(await refusal(seat(ids.Olivia, 1, [ids.Carol], others))).toEqual(outside)
    await seat(ids.Olivia, 1, [ids.Alice])
    expect([await read(), notices.map((notice) => (notice as { recipientIds: string[] }).recipientIds)]).toEqual([seated, [[ids.Alice]]])
    expect((await read(ids.Carol)).current).toBeUndefined()
  })

  it('lets only its maker remove somebody or delete a group, and only its members add to it', async () => {
    const { service, operator, ids } = await accounts()
    const { groupService } = service
    const door = { description: '', visibility: 'private', admission: 'automatic' } as const
    const { token } = await groupService.createGroup(ids.Olivia, { name: 'Regulars', ...door })
    for (const id of [ids.Alice, ids.Bob]) await groupService.joinGroup(token, id)
    await operator.requestFriend(ids.Mallory, ids.Carol, Date.now())
    await operator.acceptFriend(ids.Mallory, ids.Carol, Date.now())
    for (const refused of [
      () => groupService.removeGroupMember(token, ids.Alice, ids.Bob),
      () => groupService.deleteGroup(token, ids.Alice),
      () => groupService.addGroupMembers(token, ids.Mallory, [ids.Carol]),
    ])
      expect(await refusal(refused())).toMatchObject({ status: 403 })
    const members = (await groupService.group(token, ids.Olivia))!.members.map((member) => member.userId)
    expect(members.toSorted()).toEqual([ids.Olivia, ids.Alice, ids.Bob].toSorted())
  })

  it('refuses everything a group’s members do from anyone outside it', async () => {
    const { service, ids, token, read } = await league()
    const { groupService: groups, sealedEventService: games } = service
    const [by, round] = [ids.Mallory, (await read()).fixtures.find((fixture) => fixture.round === 1)!]
    const sealed = { groupToken: token, rosterLimit: 2000 as const }
    const attempts: [text: string, attempt: () => Promise<unknown>][] = [
      ['only the person who made the group can delete it', () => groups.deleteGroup(token, by)],
      ['only the person who made the group can remove someone from it', () => groups.removeGroupMember(token, by, ids.Alice)],
      ['only people in the group can answer requests', () => groups.moderateGroupMember(token, by, ids.Alice, true)],
      ['only people in the group can run its games', () => groups.drawLeague(token, by)],
      ['only people in the group can publish fixtures', () => groups.publishLeague(token, by, { seed: 1, playerIds: [] })],
      ['only people in the group can set deadlines', () => groups.setLeagueDeadline(token, by, round.round, null)],
      ['only people in the group can set the chess clock', () => groups.setLeagueClock(token, by, 180)],
      ['only people in the group can run its games', () => groups.nextLeague(token, by)],
      ['only people in the group can end this game', () => groups.deleteLeague(token, by)],
      ['only people in the group can start its hidden-list games', () => games.createHiddenListGame(by, { ...sealed, format: '1v1' })],
      ['only people in the group can start a round robin, and only one at a time', () => games.startSealedLeague(by, sealed)],
    ]
    for (const [text, attempt] of attempts) expect(await refusal(attempt())).toEqual({ status: 403, text })
    expect(await refusal(groups.nextLeague(token, ids.Alice))).toEqual({ status: 409, text: 'some games are still to finish' })
    expect(await refusal(groups.removeGroupMember(token, ids.Olivia, ids.Olivia))).toMatchObject({ status: 403 })
  })

  it('lets nobody in a group choose for another player in its hidden-list game', async () => {
    const { service, operator, ids, token } = await league()
    const { sealedEventService: games } = service
    const game = await games.createHiddenListGame(ids.Olivia, { groupToken: token, rosterLimit: 2000, format: '1v1' })
    const former = randomUUID()
    await fresh.database.update(groupRows).set({ formerToken: former }).where(eq(groupRows.token, token))
    // An offline device may still name the group by the token it had.
    for (const named of [token, former])
      for (const by of [ids.Olivia, ids.Alice])
        for (const op of ['moderate', 'add', 'admit', 'assign-team', 'assign-limit', 'drop']) {
          const command = { op, token: named, eventToken: game.token, ownerId: by, userId: ids.Bob, userIds: [ids.Bob], status: 'accepted' }
          expect(await operator.sealedEventCommand({ ...command, now: Date.now() }, z.unknown())).toBe('forbidden')
        }
    expect((await games.sealedEvent(game.token, ids.Bob))!.entries).toEqual([])
  })

  it('puts only the adder’s own friends in a group, and tells them', async () => {
    const { service, operator, notices, ids } = await accounts()
    await operator.requestFriend(ids.Olivia, ids.Alice, Date.now())
    await operator.acceptFriend(ids.Olivia, ids.Alice, Date.now())
    await operator.requestFriend(ids.Olivia, ids.Bob, Date.now())
    const named = [ids.Alice, ids.Bob, ids.Mallory]
    const door = { description: '', visibility: 'private', admission: 'automatic' } as const
    const inGroup = async (token: string) =>
      (await service.groupService.groupWithLeague(token, ids.Olivia))!.group.members.map((member) => member.userId).toSorted()
    const { token } = await service.groupService.createGroup(ids.Olivia, { name: 'Made with them', ...door, memberIds: named })
    expect(await inGroup(token)).toEqual([ids.Olivia, ids.Alice].toSorted())
    expect(notices).toEqual([{ kind: 'group-member-accepted', actorId: ids.Olivia, recipientIds: [ids.Alice], groupToken: token }])
    const { token: later } = await service.groupService.createGroup(ids.Olivia, { name: 'Added after', ...door })
    await service.groupService.addGroupMembers(later, ids.Olivia, named)
    expect(await inGroup(later)).toEqual([ids.Olivia, ids.Alice].toSorted())
  })

  it('reads an account by its id, and nothing for an id with no account', async () => {
    const { service, ids } = await accounts()
    expect(await service.userById(ids.Alice)).toMatchObject({ id: ids.Alice, name: 'Alice', email: `${ids.Alice}@example.com` })
    expect(await service.userById(randomUUID())).toBeUndefined()
  })

  it('names a seat its creator plays by the army it brings, never by the practice account behind it', async () => {
    const { service, operator, ids } = await accounts()
    // A practice opponent nobody signs in to. Its random ID sorts before the `practice-opponent-` accounts the migrations
    // register, so it is the one that takes the place.
    await operator.registerPracticeOpponent(ids.Practice)
    const { battleId, token } = await service.startDraft(ids.Alice, null)
    const { invite } = await service.shareBattle(token, ids.Alice)
    await service.playBothSides(token, ids.Alice)
    const names = async () => (await service.battleInvitation(invite, ids.Alice))!.sides.map((side) => side.map(({ name }) => name))
    expect(await names()).toEqual([['Alice'], ['Opponent']])
    const army: Command = { ...builtRoster('Orks', ['Boyz']), playerId: ids.Practice }
    const { log } = await operator.battleForOperator(battleId)
    const { result } = await operator.submit({ battleId, userId: ids.Alice, expectedSeq: log.length, command: army, now: Date.now() })
    expect(result.outcome).toBe('appended')
    expect(await names()).toEqual([['Alice'], ['Orks']])
  })
})
