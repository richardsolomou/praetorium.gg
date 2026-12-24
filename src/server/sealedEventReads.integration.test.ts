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
  roundPairings,
  sealedEventEntries,
  sealedEvents,
  tournaments,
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
      // Bob sealed the same list everywhere; Alice is his friend, in the crew’s group and waiting to join the other, and Carol is a stranger to both.
      await database
        .insert(friendships)
        .values({ key: JSON.stringify([ALICE, BOB]), requesterId: ALICE, addresseeId: BOB, requestedAt: at, acceptedAt: at })
      for (const id of ['crew', 'other'])
        await database.insert(groups).values({ ...terms, id, token: id, name: id, visibility: 'private', ownerId: BOB })
      for (const [groupId, userId, status] of [
        ['crew', BOB, 'accepted'],
        ['other', BOB, 'accepted'],
        ['crew', ALICE, 'accepted'],
        ['other', ALICE, 'pending'],
      ] as const)
        await database
          .insert(groupMembers)
          .values({ key: JSON.stringify([groupId, userId]), groupId, userId, status, role: 'member', joinedAt: at })
      for (const [id, visibility, revealed] of [
        ['open', 'public', true],
        ['sealed', 'public', false],
        ['private', 'private', true],
        ['crew-game', null, true],
        ['other-game', null, true],
      ] as const) {
        await database.insert(sealedEvents).values({ id, token: `${id}-event`, createdAt: at, revealedAt: revealed ? at : undefined })
        if (visibility)
          await database.insert(tournaments).values({ ...terms, id, token: id, eventId: id, name: id, visibility, ownerId: BOB })
        else await database.insert(hiddenListGames).values({ eventId: id, groupId: id.split('-')[0]!, creatorId: BOB, createdAt: at })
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
      expect(await lists(ALICE)).toEqual(['crew-game-event', 'open-event'])
      expect(await lists(CAROL)).toEqual([])

      const listed = async (userId: string | null) =>
        (await operator.sealedEventsVisibleTo(userId, 100)).map((row) => row.event.token).toSorted()
      expect(await listed(CAROL)).toEqual(['open-event', 'sealed-event'])
      expect(await listed(null)).toEqual(['open-event', 'sealed-event'])
      expect(await listed(BOB)).toHaveLength(5)
      // A list of events carries no entrant's sealed list but the reader's own.
      expect(JSON.stringify(await operator.sealedEventsVisibleTo(CAROL, 100))).not.toContain('Bob’s list')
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
      const event = (id: string, revealedAt: number, rounds?: number) =>
        database.insert(sealedEvents).values({ id, token: id, createdAt: at, revealedAt: BigInt(revealedAt), rounds })
      const tournament = (id: string) =>
        database.insert(tournaments).values({ ...terms, id, token: `${id}-cup`, eventId: id, name: id, ownerId: BOB })
      // Two games long past, one with a battle still being played, and two Swiss tournaments, one played out.
      for (const [index, id] of ['past', 'past-playing', 'swiss-over', 'swiss-on'].entries()) {
        const swiss = id.startsWith('swiss')
        await event(id, NOW + index, swiss ? 1 : undefined)
        if (swiss) {
          await tournament(id)
          await database
            .insert(roundPairings)
            .values({ key: id, eventId: id, round: 1, table: 1, aId: BOB, bId: id === 'swiss-on' ? CAROL : undefined })
        } else {
          await database.insert(hiddenListGames).values({ eventId: id, groupId: 'crew', creatorId: BOB, createdAt: at, supersededAt: 1n })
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
        await database.insert(sealedEventEntries).values(entry(id, BOB, 'accepted'))
      }
      const operator = new ProductOperator(database)
      const lists = async () => (await operator.friendSealedEventRosters(ALICE)).map((row) => row.eventToken)
      expect(await lists()).toEqual(['swiss-on', 'past-playing'])

      await database.insert(sealedEventEntries).values([entry('swiss-on', ALICE, 'pending'), entry('swiss-on', CAROL, 'rejected')])
      expect((await operator.sealedEventsVisibleTo(null, 100)).find((row) => row.event.token === 'swiss-on')).toMatchObject({
        joined: 3,
        accepted: 1,
        occupied: 2,
      })

      // The results table reads an event without its lists, and everything else about it the same.
      const full = await operator.sealedEventByToken('swiss-on-cup', 'swiss-on')
      expect(full?.entries.every((row) => row.rosterSnapshot !== null)).toBe(true)
      expect(await operator.sealedEventByToken('swiss-on-cup', 'swiss-on', false)).toEqual({
        ...full,
        entries: full?.entries.map((row) => ({ ...row, rosterSnapshot: null })),
      })

      // The three newest of 55 more hold lists nobody can read, so the 50 shown reach past the first 50 read.
      for (let index = 0; index < 55; index++) {
        await event(`more-${index}`, NOW + 100 + index)
        await tournament(`more-${index}`)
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
    // Carol runs a private and a public group; everyone in them is Bob’s friend, and all four entered both games and her private tournament.
    const players = [ALICE, BOB, CAROL, 'dave']
    const terms = { description: '', visibility: 'private', admission: 'automatic', ownerId: CAROL, createdAt: at }
    await database.insert(groups).values([
      { ...terms, id: 'crew', token: 'crew', name: 'crew' },
      { ...terms, id: 'public', token: 'public', name: 'public', visibility: 'public' },
    ])
    await database
      .insert(sealedEvents)
      .values(['game', 'public-game', 'cup'].map((id) => ({ id, token: id, createdAt: at, revealedAt: at })))
    await database.insert(tournaments).values({ ...terms, id: 'cup', token: 'cup', name: 'cup', eventId: 'cup' })
    await database.insert(hiddenListGames).values([
      { eventId: 'game', groupId: 'crew', creatorId: CAROL, createdAt: at },
      { eventId: 'public-game', groupId: 'public', creatorId: CAROL, createdAt: at },
    ])
    for (const userId of players) {
      if (userId !== BOB)
        await database
          .insert(friendships)
          .values({ key: JSON.stringify([userId, BOB]), requesterId: userId, addresseeId: BOB, requestedAt: at, acceptedAt: at })
      for (const groupId of ['crew', 'public'])
        await database
          .insert(groupMembers)
          .values({ key: JSON.stringify([groupId, userId]), groupId, userId, status: 'accepted', role: 'member', joinedAt: at })
      for (const eventId of ['game', 'public-game', 'cup'])
        await database.insert(sealedEventEntries).values({
          key: JSON.stringify([eventId, userId]),
          eventId,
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
    const all = ['cup', 'game', 'public-game']
    const member = { listed: all, list: true, game: true, events: all, offered: all }
    expect(await reads(ALICE)).toEqual(member)

    for (const token of ['crew', 'public'])
      expect(await operator.groupCommand({ op: 'leave', token, userId: ALICE }, z.string())).toBe('left')
    // Anyone may read a public group’s game, but only its members play its battles.
    const left = ['cup', 'public-game']
    expect(await reads(ALICE)).toEqual({ listed: left, list: false, game: false, events: left, offered: ['cup'] })
    for (const userId of [CAROL, 'dave']) expect(await reads(userId)).toEqual(member)
    // A player’s own list is never among their friends’, and stays theirs to open.
    expect(await reads(BOB)).toEqual({ ...member, listed: [] })
  } finally {
    await local.close()
  }
})
