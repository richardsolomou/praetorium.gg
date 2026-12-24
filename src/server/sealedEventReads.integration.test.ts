import { expect, it } from 'vitest'
import { ALICE, BOB, CAROL, builtRoster } from '../core/battle.fixtures'
import { freshDatabase } from '../db/testDatabase'
import { friendships, groupMembers, groups, hiddenListGames, sealedEventEntries, sealedEvents, tournaments } from '../db/schema'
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
      // Bob sealed the same list everywhere; Alice is his friend and in the crew’s group, and Carol is a stranger to both.
      await database
        .insert(friendships)
        .values({ key: JSON.stringify([ALICE, BOB]), requesterId: ALICE, addresseeId: BOB, requestedAt: at, acceptedAt: at })
      for (const id of ['crew', 'other'])
        await database.insert(groups).values({ ...terms, id, token: id, name: id, visibility: 'private', ownerId: BOB })
      await database
        .insert(groupMembers)
        .values({ key: JSON.stringify(['crew', ALICE]), groupId: 'crew', userId: ALICE, status: 'accepted', role: 'member', joinedAt: at })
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
