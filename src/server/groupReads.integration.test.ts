import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { user } from '../db/authSchema'
import {
  eventBattles,
  groupLeaguePlayers,
  groupLeagues,
  hiddenListGames,
  pastGroupLeagues,
  roundPairings,
  sealedEventEntries,
  sealedEvents,
} from '../db/schema'
import { freshDatabase } from '../db/testDatabase'
import { AccountRepository } from './accountRepository'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { PraetoriumService } from './service'

const NAMES = ['Owner', 'Admin', 'Member', 'Rival', 'Pending', 'Left', 'Removed', 'Stranger'] as const
type Name = (typeof NAMES)[number]

describe.skipIf(!process.env.DATABASE_URL)('reading a group', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  /**
   * A group with a revealed game, a league and an ended league, each with a battle Member played against Rival. Left and
   * Removed entered the game before they went, and Pending still waits to be let in.
   */
  async function group(visibility: 'private' | 'public') {
    const { database } = fresh
    const operator = new ProductOperator(database)
    const service = new PraetoriumService(
      new ProductRepository(new AccountRepository(database), operator),
      () => Date.now(),
      () => 0,
      { notify: () => {} },
    )
    const ids = Object.fromEntries(NAMES.map((name) => [name, randomUUID()])) as Record<Name, string>
    const now = new Date()
    const at = BigInt(now.getTime())
    await database.insert(user).values(
      NAMES.map((name) => ({
        id: ids[name],
        name,
        email: `${ids[name]}@example.com`,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      })),
    )
    const { groupService } = service
    const { token } = await groupService.createGroup(ids.Owner, {
      name: 'Tuesday games',
      description: 'Every Tuesday',
      visibility,
      admission: 'approval',
    })
    const inGroup = ['Admin', 'Member', 'Rival', 'Left', 'Removed'] as const
    for (const name of [...inGroup, 'Pending'] as const) await groupService.joinGroup(token, ids[name])
    for (const name of inGroup) await groupService.moderateGroupMember(token, ids.Owner, ids[name], true)
    await groupService.setGroupAdmins(token, ids.Owner, [ids.Admin])
    const { id: groupId } = (await operator.groupByToken(token))!.group

    const [game, league, pastLeague] = [randomUUID(), randomUUID(), randomUUID()]
    await database.insert(sealedEvents).values({ id: game, token: game, createdAt: at, revealedAt: at })
    await database.insert(hiddenListGames).values({ eventId: game, groupId, creatorId: ids.Owner, createdAt: at })
    await database.insert(sealedEventEntries).values(
      (['Member', 'Rival', 'Left', 'Removed'] as const).map((name) => ({
        key: JSON.stringify([game, ids[name]]),
        eventId: game,
        userId: ids[name],
        status: 'accepted',
        joinedAt: at,
      })),
    )
    await database.insert(groupLeagues).values({ id: league, groupId, seed: 1, createdAt: at, publishedAt: at })
    await database.insert(pastGroupLeagues).values({
      id: pastLeague,
      groupId,
      publishedAt: at,
      endedAt: at,
      players: JSON.stringify([ids.Member, ids.Rival].map((userId) => ({ userId, withdrawn: false }))),
    })
    await database.insert(groupLeaguePlayers).values(
      [ids.Member, ids.Rival].map((userId) => ({
        key: JSON.stringify([league, userId]),
        leagueId: league,
        userId,
        joinedAt: at,
        withdrawn: false,
      })),
    )
    const battles: string[] = []
    for (const eventId of [game, league, pastLeague]) {
      const battle = await service.createBattle(ids.Member, { opponentIds: [ids.Rival], missionPackId: null, groupToken: token })
      battles.push(battle.token)
      await database.insert(eventBattles).values({ battleId: battle.battleId, eventId })
      if (eventId !== game)
        await database
          .insert(roundPairings)
          .values({ key: randomUUID(), eventId, round: 1, table: 1, aId: ids.Member, bId: ids.Rival, battleId: battle.battleId })
    }
    await groupService.leaveGroup(token, ids.Left)
    await groupService.removeGroupMember(token, ids.Owner, ids.Removed)

    /** Every answer the server gives this reader about the group, by what it is called. */
    const answers = async (viewerId: string | null) => ({
      group: await groupService.group(token, viewerId),
      listed: (await groupService.groups(viewerId)).find((row) => row.token === token) ?? null,
      standings: await service.groupResultsService.groupStandings(token, viewerId),
      armies: await service.groupResultsService.groupArmies([token], viewerId),
      battles: await service.groupResultsService.groupBattles(token, viewerId, {}),
      counts: await service.groupResultsService.groupBattleCounts(token, viewerId, {}),
      league: await service.groupResultsService.groupLeague(token, viewerId),
      pastLeagues: await service.groupResultsService.groupPastLeagues(token, viewerId),
      pastLeague: await service.groupResultsService.groupPastLeague(token, pastLeague, viewerId),
      game: await service.sealedEventService.sealedEvent(game, viewerId, game),
      gameBattles: await service.sealedEventResultsService.sealedEventBattles(game, game, { limit: 25 }, undefined, undefined, viewerId),
      gameCounts: await service.sealedEventResultsService.sealedEventBattleCounts(game, game, {}, undefined, undefined, viewerId),
      results: await service.sealedEventResultsService.sealedEventResults(game, game, undefined, undefined, viewerId),
    })
    /** The counts of an event nobody played a battle in. */
    const countsOfNothing = (viewerId: string | null) =>
      service.sealedEventResultsService.sealedEventBattleCounts(randomUUID(), randomUUID(), {}, undefined, undefined, viewerId)
    return { countsOfNothing, service, ids, token, groupId, game, leagues: [league, pastLeague], battles, answers }
  }
  type Setup = Awaited<ReturnType<typeof group>>

  const invitation = ({ ids, token }: Setup, visibility: string, reader?: Name) => {
    const member = (name: Name, role: string, status = 'accepted') => ({
      userId: ids[name],
      name,
      image: null,
      colour: null,
      role,
      status,
      joinedAt: expect.any(Number),
    })
    return {
      token,
      name: 'Tuesday games',
      description: 'Every Tuesday',
      visibility,
      admission: 'approval',
      createdAt: expect.any(Number),
      ownerId: ids.Owner,
      ownerName: 'Owner',
      ownerImage: null,
      ownerColour: null,
      organizer: false,
      members: [
        member('Admin', 'admin'),
        member('Member', 'member'),
        member('Owner', 'member'),
        ...(reader === 'Pending' ? [member('Pending', 'member', 'pending')] : []),
        member('Rival', 'member'),
      ],
      games: [],
      pastLeagues: [],
    }
  }

  it.each(['guest', 'Stranger', 'Left', 'Removed', 'Pending'] as const)(
    'answers a private group to %s with how to join it',
    async (reader) => {
      const setup = await group('private')
      const viewerId = reader === 'guest' ? null : setup.ids[reader]
      const answers = await setup.answers(viewerId)
      answers.group!.members.sort((one, other) => one.name.localeCompare(other.name))
      expect(answers).toEqual({
        group: invitation(setup, 'private', reader === 'guest' ? undefined : reader),
        listed: reader === 'Pending' ? expect.objectContaining({ memberCount: 4, battleCount: null, lastBattleAt: null }) : null,
        standings: null,
        armies: [],
        battles: { battles: [], nextCursor: null, games: {} },
        counts: null,
        league: null,
        pastLeagues: null,
        pastLeague: null,
        game: null,
        gameBattles: { battles: [], nextCursor: null },
        gameCounts: await setup.countsOfNothing(viewerId),
        results: null,
      })
      const text = JSON.stringify(answers)
      expect([setup.groupId, setup.game, ...setup.leagues, ...setup.battles].filter((name) => text.includes(name))).toEqual([])
    },
  )

  it.each([
    ['private', 'Member'],
    ['private', 'Admin'],
    ['private', 'Owner'],
    ['public', 'guest'],
    ['public', 'Stranger'],
    ['public', 'Left'],
    ['public', 'Removed'],
    ['public', 'Pending'],
    ['public', 'Member'],
    ['public', 'Owner'],
  ] as const)('answers a %s group to %s with its games and leagues', async (visibility, reader) => {
    const setup = await group(visibility)
    const { ids, game, leagues, battles } = setup
    const answers = await setup.answers(reader === 'guest' ? null : ids[reader])
    expect(answers).toMatchObject({
      group: {
        organizer: reader === 'Owner' || reader === 'Admin',
        games: [{ token: game, players: expect.arrayContaining([expect.objectContaining({ userId: ids.Left })]), battles: 1 }],
        pastLeagues: [{ id: leagues[1] }],
      },
      listed: { battleCount: 3, lastBattleAt: expect.any(Number) },
      league: { published: true, players: [{ withdrawn: false }, { withdrawn: false }] },
      pastLeagues: [{ id: leagues[1], players: 2 }],
      game: { token: game },
      gameBattles: { battles: [{ token: battles[0] }] },
    })
    expect(answers.gameCounts).not.toEqual(await setup.countsOfNothing(null))
    expect(answers.battles.battles.map((battle) => battle.token).toSorted()).toEqual(battles.toSorted())
    expect(answers.standings).not.toBeNull()
  })

  it('answers a player with the games once they are let in', async () => {
    const setup = await group('private')
    const { service, ids, token, game } = setup
    await service.groupService.joinGroup(token, ids.Stranger)
    const games = async () => (await service.groupService.group(token, ids.Stranger))!.games.map((one) => one.token)
    expect(await games()).toEqual([])
    await service.groupService.moderateGroupMember(token, ids.Owner, ids.Stranger, true)
    expect(await games()).toEqual([game])
  })
})
