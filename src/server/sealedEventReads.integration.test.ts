import { expect, it } from 'vitest'
import { z } from 'zod'
import { ALICE, BOB, CAROL, builtRoster } from '../core/battle.fixtures'
import { freshDatabase } from '../db/testDatabase'
import {
  battles,
  battleSummaries,
  eventBattles,
  friendships,
  groupMembers,
  groups,
  hiddenListGames,
  sealedEventEntries,
  sealedEvents,
} from '../db/schema'
import { BATTLE_DIGEST_VERSION } from '../core/battleDigest'
import { ProductOperator } from './productOperator'

const NOW = Date.UTC(2026, 9, 1)

it.skipIf(!process.env.DATABASE_URL)(
  'names a friend’s sealed list only once it is revealed, and only in an event the reader may find',
  async () => {
    const local = await freshDatabase()
    const { database } = local
    try {
      const at = BigInt(NOW)
      const terms = { description: '', admission: 'automatic', createdAt: at }
      const command = builtRoster('Bob’s list', ['Unit'])
      const rosterSnapshot = JSON.stringify(command.kind === 'attach-roster' && command.roster)
      // Bob sealed the same list everywhere; Alice is his friend, in the crew’s group and waiting to join the other, and Carol is a stranger to all three groups.
      await database
        .insert(friendships)
        .values({ key: JSON.stringify([ALICE, BOB]), requesterId: ALICE, addresseeId: BOB, requestedAt: at, acceptedAt: at })
      for (const [id, visibility] of [
        ['crew', 'private'],
        ['other', 'private'],
        ['open', 'public'],
      ] as const)
        await database.insert(groups).values({ ...terms, id, token: id, name: id, visibility, ownerId: BOB })
      for (const [groupId, userId, status] of [
        ['crew', BOB, 'accepted'],
        ['other', BOB, 'accepted'],
        ['open', BOB, 'accepted'],
        ['crew', ALICE, 'accepted'],
        ['other', ALICE, 'pending'],
      ] as const)
        await database
          .insert(groupMembers)
          .values({ key: JSON.stringify([groupId, userId]), groupId, userId, status, role: 'member', joinedAt: at })
      // The last event outlived whatever hosted it.
      for (const [id, groupId, revealed] of [
        ['open-game', 'open', true],
        ['open-sealed', 'open', false],
        ['crew-game', 'crew', true],
        ['other-game', 'other', true],
        ['unhosted', null, true],
      ] as const) {
        await database.insert(sealedEvents).values({ id, token: `${id}-event`, createdAt: at, revealedAt: revealed ? at : undefined })
        if (groupId) await database.insert(hiddenListGames).values({ eventId: id, groupId, creatorId: BOB, createdAt: at })
        await database.insert(sealedEventEntries).values({
          key: JSON.stringify([id, BOB]),
          eventId: id,
          userId: BOB,
          status: 'accepted',
          joinedAt: at,
          rosterName: 'Bob’s list',
          rosterSnapshot,
          submittedAt: at,
        })
      }
      const operator = new ProductOperator(database)
      const lists = async (viewerId: string) => (await operator.friendSealedEventRosters(viewerId)).map((row) => row.eventToken).toSorted()
      expect(await lists(ALICE)).toEqual(['crew-game-event', 'open-game-event'])
      expect(await lists(CAROL)).toEqual([])

      const listed = async (userId: string | null) =>
        (await operator.sealedEventsVisibleTo(userId, 100)).map((row) => row.event.token).toSorted()
      expect([await listed(ALICE), await listed(CAROL), await listed(null)]).toEqual([['crew-game-event'], [], []])
      expect(await listed(BOB)).toEqual(['crew-game-event', 'open-game-event', 'open-sealed-event', 'other-game-event'])
      // A list of events carries no entrant's sealed list but the reader's own.
      expect(JSON.stringify(await operator.sealedEventsVisibleTo(ALICE, 100))).not.toContain('Bob’s list')

      expect(await operator.sealedEventByToken('unhosted-event')).toBeNull()
      expect(await operator.sealedEventAddress('unhosted-event')).toBeNull()
    } finally {
      await local.close()
    }
  },
)

it.skipIf(!process.env.DATABASE_URL)(
  'lists friends’ lists from events still on, newest reveal first, and counts every entrant',
  async () => {
    const local = await freshDatabase()
    const { database } = local
    try {
      const at = BigInt(NOW)
      const terms = { description: '', visibility: 'public', admission: 'automatic', createdAt: at }
      await database
        .insert(groupMembers)
        .values({ key: JSON.stringify(['crew', ALICE]), groupId: 'crew', userId: ALICE, status: 'accepted', role: 'member', joinedAt: at })
      const command = builtRoster('Bob’s list', ['Unit'])
      const rosterSnapshot = JSON.stringify(command.kind === 'attach-roster' && command.roster)
      await database
        .insert(friendships)
        .values({ key: JSON.stringify([ALICE, BOB]), requesterId: ALICE, addresseeId: BOB, requestedAt: at, acceptedAt: at })
      await database.insert(groups).values({ ...terms, id: 'crew', token: 'crew', name: 'crew', ownerId: BOB })
      const entry = (eventId: string, userId: string, status: string, snapshot = rosterSnapshot) => ({
        key: JSON.stringify([eventId, userId]),
        eventId,
        userId,
        status,
        joinedAt: at,
        rosterSnapshot: snapshot,
        submittedAt: at,
      })
      const game = async (id: string, revealedAt: number, supersededAt?: bigint) => {
        await database.insert(sealedEvents).values({ id, token: id, createdAt: at, revealedAt: BigInt(revealedAt) })
        await database.insert(hiddenListGames).values({ eventId: id, groupId: 'crew', creatorId: BOB, createdAt: at, supersededAt })
      }
      // Two games long past, one with a battle still being played, and one still open.
      for (const [index, id] of ['past', 'past-playing'].entries()) {
        await game(id, NOW + index, 1n)
        await database.insert(battles).values({ id, token: id, createdAt: at })
        await database.insert(eventBattles).values({ battleId: id, eventId: id })
        await database.insert(battleSummaries).values({
          battleId: id,
          at,
          begun: true,
          finishedAt: id === 'past' ? at : null,
          version: BATTLE_DIGEST_VERSION,
          digest: '{}',
        })
      }
      await game('open', NOW + 2)
      for (const id of ['past', 'past-playing', 'open']) await database.insert(sealedEventEntries).values(entry(id, BOB, 'accepted'))
      const operator = new ProductOperator(database)
      const lists = async () => (await operator.friendSealedEventRosters(ALICE)).map((row) => row.eventToken)
      expect(await lists()).toEqual(['open', 'past-playing'])

      await database.insert(sealedEventEntries).values([entry('open', ALICE, 'pending'), entry('open', CAROL, 'rejected')])
      expect((await operator.sealedEventsVisibleTo(BOB, 100)).find((row) => row.event.token === 'open')?.accepted).toBe(1)

      // An event read without its lists is otherwise the same.
      const full = await operator.sealedEventByToken('open', 'open')
      expect(full?.entries.every((row) => row.rosterSnapshot !== null)).toBe(true)
      expect(await operator.sealedEventByToken('open', 'open', false)).toEqual({
        ...full,
        entries: full?.entries.map((row) => ({ ...row, rosterSnapshot: null })),
      })

      // The three newest of 55 more hold lists nobody can read, so the 50 shown reach past the first 50 read.
      for (let index = 0; index < 55; index++) {
        await game(`more-${index}`, NOW + 100 + index)
        await database.insert(sealedEventEntries).values(entry(`more-${index}`, BOB, 'accepted', index < 52 ? rosterSnapshot : '{"built":'))
      }
      expect(await lists()).toEqual(Array.from({ length: 50 }, (_, index) => `more-${51 - index}`))
    } finally {
      await local.close()
    }
  },
)

it.skipIf(!process.env.DATABASE_URL)('closes a group’s game to a player who entered it and then left the group', async () => {
  const local = await freshDatabase()
  const { database } = local
  try {
    const at = BigInt(NOW)
    const command = builtRoster('Bob’s list', ['Unit'])
    const rosterSnapshot = JSON.stringify(command.kind === 'attach-roster' && command.roster)
    // Everyone in Carol’s group is Bob’s friend, and all four entered its game.
    const players = [ALICE, BOB, CAROL, 'dave']
    const terms = { description: '', visibility: 'private', admission: 'automatic', ownerId: CAROL, createdAt: at }
    await database.insert(groups).values({ ...terms, id: 'crew', token: 'crew', name: 'crew' })
    await database.insert(sealedEvents).values({ id: 'game', token: 'game', createdAt: at, revealedAt: at })
    await database.insert(hiddenListGames).values({ eventId: 'game', groupId: 'crew', creatorId: CAROL, createdAt: at })
    for (const userId of players) {
      if (userId !== BOB)
        await database
          .insert(friendships)
          .values({ key: JSON.stringify([userId, BOB]), requesterId: userId, addresseeId: BOB, requestedAt: at, acceptedAt: at })
      await database
        .insert(groupMembers)
        .values({ key: JSON.stringify(['crew', userId]), groupId: 'crew', userId, status: 'accepted', role: 'member', joinedAt: at })
      await database.insert(sealedEventEntries).values({
        key: JSON.stringify(['game', userId]),
        eventId: 'game',
        userId,
        status: 'accepted',
        joinedAt: at,
        rosterName: userId === BOB ? 'Bob’s list' : 'Another list',
        rosterSnapshot,
        submittedAt: at,
      })
    }
    const operator = new ProductOperator(database)
    // The events a player finds Bob’s list from among their friends’ lists, whether they open the private group’s game and his list in
    // it, the events they find, and the ones they are offered for a battle against another member.
    const reads = async (userId: string) => ({
      listed: (await operator.friendSealedEventRosters(userId)).flatMap((row) => (row.userId === BOB ? [row.eventToken] : [])).toSorted(),
      list: (await operator.sealedEventRosters('crew', BOB, 'game', userId)) !== null,
      game: (await operator.sealedEventByToken('crew', 'game'))?.privateTo?.includes(userId),
      events: (await operator.sealedEventsVisibleTo(userId, 100)).map((row) => row.event.token).toSorted(),
      offered: (await operator.sealedEventBattleCandidates(userId, [userId, userId === CAROL ? 'dave' : CAROL]))
        .map((row) => row.event.token)
        .toSorted(),
    })
    const all = ['game']
    const member = { listed: all, list: true, game: true, events: all, offered: all }
    expect(await reads(ALICE)).toEqual(member)

    expect(await operator.groupCommand({ op: 'leave', token: 'crew', userId: ALICE }, z.string())).toBe('left')
    expect(await reads(ALICE)).toEqual({ listed: [], list: false, game: false, events: [], offered: [] })
    for (const userId of [CAROL, 'dave']) expect(await reads(userId)).toEqual(member)
    // A player’s own list is never among their friends’, and stays theirs to open.
    expect(await reads(BOB)).toEqual({ ...member, listed: [] })
  } finally {
    await local.close()
  }
})
