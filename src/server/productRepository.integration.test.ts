import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { concededBattle, CREATOR, IMPORTED_ARMIES, OPPONENT } from '../core/battlebaseBattle.fixtures'
import { BCP_40K, bcpTable } from '../core/bcpBattle'
import { guestSeatId } from '../core/newBattle'
import { user } from '../db/authSchema'
import { freshDatabase } from '../db/testDatabase'
import { buildSealedEventBattle } from '../shared/sealedEventBattle'
import { AccountRepository } from './accountRepository'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { PraetoriumService } from './service'
import { foldHistory } from './services/battleHistory'

it.skipIf(!process.env.DATABASE_URL)('joins account profiles with battles, relationships and sealed events', async () => {
  const local = await freshDatabase()
  const operator = new ProductOperator(local.database)
  const repository = new ProductRepository(new AccountRepository(local.database), operator)
  const creatorId = randomUUID()
  const opponentId = randomUUID()
  const battleId = randomUUID()
  const battleToken = randomUUID()
  const sealedEventId = randomUUID()
  const sealedEventToken = randomUUID()
  const fullSealedEventToken = randomUUID()
  const sealedEventBattleId = randomUUID()
  try {
    const now = new Date()
    await local.database.insert(user).values([
      { id: creatorId, name: 'Creator', email: `${creatorId}@example.com`, emailVerified: true, createdAt: now, updatedAt: now },
      { id: opponentId, name: 'Opponent', email: `${opponentId}@example.com`, emailVerified: true, createdAt: now, updatedAt: now },
    ])
    await repository.createBattle({ id: battleId, token: battleToken, userId: creatorId, opponentIds: [opponentId], now: now.getTime() })
    expect((await repository.battleHistoryByToken(battleToken))?.players.map((player) => player.name)).toEqual(['Creator', 'Opponent'])
    expect((await repository.adminUsers({})).users.find((entry) => entry.id === creatorId)?.battleCount).toBe(1)
    expect((await repository.searchPlayers(creatorId, 'Opponent')).map((entry) => entry.id)).toEqual([opponentId])
    await repository.requestFriend(creatorId, opponentId, now.getTime())
    expect((await repository.searchPlayers(creatorId, 'Opponent')).map((entry) => entry.id)).toEqual([])
    expect((await repository.relationships(creatorId)).map((entry) => entry.otherName)).toEqual(['Opponent'])

    await repository.createTournament({
      id: sealedEventId,
      token: sealedEventToken,
      eventId: randomUUID(),
      eventToken: randomUUID(),
      ownerId: creatorId,
      name: 'Test sealed event',
      description: '',
      visibility: 'private',
      admission: 'automatic',
      playerLimit: 2,
      format: '1v1',
      rosterLimit: 2_000,
      now: now.getTime(),
    })
    expect(await repository.joinSealedEvent(sealedEventToken, creatorId, now.getTime(), 128)).toBe('accepted')
    expect(await repository.joinSealedEvent(sealedEventToken, opponentId, now.getTime() + 1, 128)).toBe('accepted')
    expect(await repository.joinSealedEvent(sealedEventToken, randomUUID(), now.getTime(), 128)).toBe('full')
    expect((await repository.sealedEventByToken(sealedEventToken, creatorId))?.entries.map((entry) => entry.name)).toEqual([
      'Creator',
      'Opponent',
    ])
    expect((await repository.sealedEventsVisibleTo(creatorId)).find((entry) => entry.token === sealedEventToken)?.entrantCount).toBe(2)
    // Without a limit the organizer reveals; the self-revealing sealed event below fills its places.
    const details = {
      name: 'Test sealed event',
      description: '',
      visibility: 'private',
      admission: 'automatic',
      playerLimit: null,
    } as const
    expect(await repository.updateSealedEvent(sealedEventToken, creatorId, { details })).toEqual({ admitted: [], ruleChanged: false })
    const seals: { userId: string; rosterId: string; snapshot: string }[] = []
    for (const [userId, name] of [
      [creatorId, 'Creator'],
      [opponentId, 'Opponent'],
    ] as const) {
      const rosterId = randomUUID()
      const savedInput = {
        id: rosterId,
        userId,
        name,
        catalogueId: 'test',
        detachmentId: null,
        disposition: null,
        limit: 2_000,
        picks: '[]',
        prep: null,
        tags: '[]',
        waivedRules: '[]',
        optionalRules: '[]',
        borrowedDetachmentId: null,
        visibility: 'private',
        source: 'editable',
        now: now.getTime(),
      } as const
      await operator.saveRoster(savedInput)
      const snapshot = JSON.stringify({
        name,
        text: name,
        built: {
          catalogueId: 'test',
          revision: 'test',
          limit: 2_000,
          detachment: null,
          disposition: null,
          detachmentIds: [],
          waivedRules: [],
          picks: [],
          units: [{ key: `${userId}-unit`, name: 'Test unit', points: 80, models: 5, group: 'character', warlord: true }],
        },
      })
      expect(
        await repository.submitSealedEventRoster({
          token: sealedEventToken,
          userId,
          rosterId,
          rosterName: name,
          rosterLimit: 2_000,
          rosterUpdatedAt: now.getTime(),
          snapshot,
          now: now.getTime(),
        }),
      ).toEqual({ outcome: 'sealed', format: '1v1', requiredLimit: 2_000 })
      expect(await repository.outdatedSealedEventEntriesForRoster(userId, rosterId)).toEqual([])
      await operator.saveRoster({ ...savedInput, name: `${name} changed in the same millisecond` })
      expect(await repository.outdatedSealedEventEntriesForRoster(userId, rosterId)).toHaveLength(1)
      await operator.saveRoster({ ...savedInput, name: `${name} revised`, now: now.getTime() + 1 })
      expect(await repository.outdatedSealedEventEntriesForRoster(userId, rosterId)).toEqual([
        { token: sealedEventToken, name: 'Test sealed event', group: null },
      ])
      await operator.saveRoster({ ...savedInput, now: now.getTime() + 2 })
      expect(await repository.outdatedSealedEventEntriesForRoster(userId, rosterId)).toEqual([])
      await operator.saveRoster({ ...savedInput, picks: '[{"entryId":"another-unit"}]', now: now.getTime() + 3 })
      expect(await repository.outdatedSealedEventEntriesForRoster(userId, rosterId)).toHaveLength(1)
      await operator.saveRoster({ ...savedInput, now: now.getTime() + 4 })
      expect(await repository.outdatedSealedEventEntriesForRoster(userId, rosterId)).toEqual([])
      seals.push({ userId, rosterId, snapshot })
      expect(await repository.outdatedSealedEventEntriesForRoster(userId === creatorId ? opponentId : creatorId, rosterId)).toEqual([])
    }
    // Only a tournament's organizers open it, so an entrant sealing early never closes entry.
    expect(await repository.revealSealedEvent(sealedEventToken, randomUUID(), now.getTime())).toEqual({ outcome: 'forbidden' })
    expect(await repository.revealSealedEvent(sealedEventToken, opponentId, now.getTime())).toEqual({ outcome: 'forbidden' })
    expect(await repository.revealSealedEvent(sealedEventToken, creatorId, now.getTime())).toEqual({
      outcome: 'revealed',
      entrantIds: [creatorId, opponentId],
    })
    // Admins come from the owner's friends, run the sealed event beside them, and cannot remove it or choose other admins.
    expect(await repository.setSealedEventAdmins(sealedEventToken, creatorId, [opponentId], now.getTime())).toBe('not-friends')
    expect(await repository.friendSealedEventRosters(creatorId)).toEqual([])
    await repository.acceptFriend(creatorId, opponentId, now.getTime())
    // A friend's revealed list is offered to the simulator; a stranger sees none.
    expect((await repository.friendSealedEventRosters(creatorId)).map((row) => [row.userId, row.ownerName, row.catalogueId])).toEqual([
      [opponentId, 'Opponent', 'test'],
    ])
    expect(await repository.friendSealedEventRosters(randomUUID())).toEqual([])
    expect(await repository.setSealedEventAdmins(sealedEventToken, creatorId, [opponentId], now.getTime())).toEqual({ added: [opponentId] })
    expect(await repository.setSealedEventAdmins(sealedEventToken, opponentId, [], now.getTime())).toBe('forbidden')
    expect(await repository.deleteSealedEvent(sealedEventToken, opponentId)).toBe('forbidden')
    expect(
      await repository.updateSealedEvent(sealedEventToken, opponentId, { details: { ...details, name: 'Renamed by an admin' } }),
    ).toEqual({
      admitted: [],
      ruleChanged: false,
    })
    expect(
      (await repository.sealedEventsVisibleTo(opponentId)).find((entry) => entry.token === sealedEventToken)?.tournament?.adminIds,
    ).toEqual([opponentId])
    const revealed = await repository.sealedEventByToken(sealedEventToken, null)
    expect([revealed?.tournament?.name, revealed?.tournament?.admins.map((admin) => admin.name), revealed?.revealedByName]).toEqual([
      'Renamed by an admin',
      ['Opponent'],
      'Creator',
    ])
    expect(revealed?.entries.map((entry) => [entry.army?.name, entry.army?.points])).toEqual([
      ['Creator', 80],
      ['Opponent', 80],
    ])
    const creatorRosterId = (await operator.sealedEventByToken(sealedEventToken))!.entries.find(
      (entry) => entry.userId === creatorId,
    )!.rosterId!
    expect(await repository.outdatedSealedEventEntriesForRoster(creatorId, creatorRosterId)).toEqual([])
    expect((await repository.sealedEventBattleCandidates(creatorId, [creatorId, opponentId])).map((row) => row.token)).toEqual([
      sealedEventToken,
    ])
    expect(
      (await operator.sealedEventByToken(sealedEventToken))?.entries.map((entry) => [entry.status, entry.rosterSnapshot !== null]),
    ).toEqual([
      ['accepted', true],
      ['accepted', true],
    ])
    expect(
      await repository.createSealedEventBattle(
        {
          id: sealedEventBattleId,
          token: randomUUID(),
          sealedEventToken,
          userId: creatorId,
          userIds: [creatorId, opponentId],
          now: now.getTime(),
        },
        () => ({ allyIds: [], opponentIds: [opponentId], initialCommands: [], result: 'created' }),
      ),
    ).toBe('created')
    expect(await repository.unsealSealedEventRoster(sealedEventToken, creatorId, opponentId)).toBe('unsealed')
    expect(
      await repository.createSealedEventBattle(
        {
          id: randomUUID(),
          token: randomUUID(),
          sealedEventToken,
          userId: creatorId,
          userIds: [creatorId, opponentId],
          now: now.getTime(),
        },
        () => ({ allyIds: [], opponentIds: [opponentId], initialCommands: [], result: 'created' }),
      ),
    ).toBeUndefined()

    await repository.createTournament({
      id: randomUUID(),
      token: fullSealedEventToken,
      eventId: randomUUID(),
      eventToken: randomUUID(),
      ownerId: creatorId,
      ...details,
      playerLimit: 2,
      format: '1v1',
      rosterLimit: 2_000,
      now: now.getTime(),
    })
    for (const seal of seals) await repository.joinSealedEvent(fullSealedEventToken, seal.userId, now.getTime(), 128)
    for (const seal of seals) {
      const result = await repository.submitSealedEventRoster({
        token: fullSealedEventToken,
        userId: seal.userId,
        rosterId: seal.rosterId,
        rosterName: 'Sealed',
        rosterLimit: 2_000,
        rosterUpdatedAt: (await repository.roster(seal.rosterId))!.updatedAt,
        snapshot: seal.snapshot,
        now: now.getTime(),
      })
      expect(result.outcome).toBe('sealed')
    }
    // Filling the last place leaves the lists sealed until someone reveals them.
    expect((await repository.sealedEventByToken(fullSealedEventToken, null))?.revealedAt).toBeNull()
  } finally {
    await local.close()
  }
})

it.skipIf(!process.env.DATABASE_URL)('reads back external accounts from more than one source for a player', async () => {
  const local = await freshDatabase()
  const repository = new ProductRepository(new AccountRepository(local.database), new ProductOperator(local.database))
  const userId = randomUUID()
  try {
    const now = new Date()
    await local.database
      .insert(user)
      .values({ id: userId, name: 'Player', email: `${userId}@example.com`, emailVerified: true, createdAt: now, updatedAt: now })
    await repository.linkExternalAccount({ source: 'battlebase', playerId: 'bb-player', userId, name: 'Player' })
    await repository.linkExternalAccount({ source: 'bcp', playerId: 'bcp-player', userId, name: 'Player' })
    expect((await repository.externalAccountsByUser(userId)).map((account) => account.source).sort()).toEqual(['battlebase', 'bcp'])
  } finally {
    await local.close()
  }
})

it.skipIf(!process.env.DATABASE_URL)('keeps both reported scores when a BCP opponent claims their seat', async () => {
  const local = await freshDatabase()
  const repository = new ProductRepository(new AccountRepository(local.database), new ProductOperator(local.database))
  const creatorId = randomUUID()
  const opponentId = randomUUID()
  const battleId = randomUUID()
  const battleToken = randomUUID()
  try {
    const now = new Date()
    await local.database.insert(user).values([
      { id: creatorId, name: 'Creator', email: `${creatorId}@example.com`, emailVerified: true, createdAt: now, updatedAt: now },
      { id: opponentId, name: 'Opponent', email: `${opponentId}@example.com`, emailVerified: true, createdAt: now, updatedAt: now },
    ])
    await repository.linkExternalAccount({ source: 'bcp', playerId: 'bcp-creator', userId: creatorId, name: 'Creator' })

    await repository.createBattle({
      id: battleId,
      token: battleToken,
      userId: creatorId,
      guestNames: ['BCP opponent'],
      initialCommands: [{ kind: 'report-result', vp: { [creatorId]: 72, [guestSeatId(battleId, 0)]: 60 } }],
      now: now.getTime(),
      imported: { source: 'bcp', sourceId: 'pairing-1', times: [now.getTime()], players: ['bcp-creator', 'bcp-opponent'] },
    })
    expect(await repository.linkExternalAccount({ source: 'bcp', playerId: 'bcp-opponent', userId: opponentId, name: 'Opponent' })).toEqual(
      ['pairing-1'],
    )

    const state = foldHistory((await repository.battleHistoryByToken(battleToken))!)
    expect(state.players.map((player) => [player.id, player.primary])).toEqual([
      [creatorId, 72],
      [opponentId, 60],
    ])
  } finally {
    await local.close()
  }
})

const BCP_EVENT = { id: 'event1', eventDate: '2026-04-11T09:00:00.000Z', pointsValue: 2000, numberOfRounds: 5, gameSystemId: BCP_40K }

/** One finished BCP table as BCP answers it: the opponent's Space Marines on 60 against the creator's Necrons on 72. */
const bcpPairing = (id: string) => ({
  id,
  isDone: true,
  created_at: '2026-04-11T13:00:00.000Z',
  updated_at: '2026-04-11T15:30:00.000Z',
  player1: { faction: 'Space Marines', user: { id: 'bcp-opponent' } },
  player2: { faction: 'Necrons', user: { id: 'bcp-creator' } },
  player1Game: { points: 60 },
  player2Game: { points: 72 },
})

/** One player's import of a BCP table through the service, as a BCP import brings each table in. */
function importBcp(repository: ProductRepository, userId: string, bcpUserId: string, sourceId: string) {
  const table = bcpTable(BCP_EVENT, bcpPairing(sourceId), bcpUserId)
  if (typeof table === 'string') throw new Error(table)
  const army = (name: string | null) => ({ name: name ?? 'Unknown army', text: name ?? 'Unknown army' })
  return new PraetoriumService(repository, Date.now, () => 0).importBcpBattle(userId, bcpUserId, table, {
    own: army(table.ownFaction),
    opponent: army(table.opponentFaction),
  })
}

/** Each of a player's battles: its date, and each seated player's army and reported score, by account. */
async function bcpBattlesOf(repository: ProductRepository, userId: string) {
  const { battles } = await repository.battlesByUser(userId)
  return Promise.all(
    battles.map(async (card) => {
      const history = (await repository.battleHistoryByToken(card.battle.token))!
      return {
        createdAt: history.battle.createdAt,
        seats: Object.fromEntries(foldHistory(history).players.map((player) => [player.id, [player.roster?.name, player.primary]])),
      }
    }),
  )
}

async function bcpPlayers() {
  const local = await freshDatabase()
  const repository = new ProductRepository(new AccountRepository(local.database), new ProductOperator(local.database))
  const [creatorId, opponentId] = [randomUUID(), randomUUID()]
  const now = new Date()
  await local.database.insert(user).values([
    { id: creatorId, name: 'Creator', email: `${creatorId}@example.com`, emailVerified: true, createdAt: now, updatedAt: now },
    { id: opponentId, name: 'Opponent', email: `${opponentId}@example.com`, emailVerified: true, createdAt: now, updatedAt: now },
  ])
  await repository.linkExternalAccount({ source: 'bcp', playerId: 'bcp-creator', userId: creatorId, name: 'Creator' })
  const linkOpponent = () =>
    repository.linkExternalAccount({ source: 'bcp', playerId: 'bcp-opponent', userId: opponentId, name: 'Opponent' })
  return { local, repository, creatorId, opponentId, linkOpponent }
}

for (const linked of ['before', 'after'] as const)
  it.skipIf(!process.env.DATABASE_URL)(
    `shares one BCP battle with both armies, scores and its date when the opponent links ${linked} the import`,
    async () => {
      const { local, repository, creatorId, opponentId, linkOpponent } = await bcpPlayers()
      try {
        if (linked === 'before') await linkOpponent()
        expect(await importBcp(repository, creatorId, 'bcp-creator', 'pairing1')).toBe('imported')
        if (linked === 'after') expect(await linkOpponent()).toEqual(['pairing1'])

        // The opponent importing the same table finds themselves already in it rather than making another.
        expect(await importBcp(repository, opponentId, 'bcp-opponent', 'pairing1')).toBe('alreadyImported')
        const shared = [
          {
            createdAt: Date.parse('2026-04-11T13:00:00.000Z'),
            seats: { [creatorId]: ['Necrons', 72], [opponentId]: ['Space Marines', 60] },
          },
        ]
        expect(await bcpBattlesOf(repository, creatorId)).toEqual(shared)
        expect(await bcpBattlesOf(repository, opponentId)).toEqual(shared)
      } finally {
        await local.close()
      }
    },
  )

it.skipIf(!process.env.DATABASE_URL)('ends two imports of one BCP table racing each other with one battle', async () => {
  const { local, repository, creatorId, opponentId, linkOpponent } = await bcpPlayers()
  try {
    await linkOpponent()
    for (const [sourceId, racers] of [
      ['both-players', [creatorId, opponentId]],
      ['same-player', [creatorId, creatorId]],
    ] as const) {
      const outcomes = await Promise.all(
        racers.map((userId) => importBcp(repository, userId, userId === creatorId ? 'bcp-creator' : 'bcp-opponent', sourceId)),
      )
      expect(outcomes.toSorted()).toEqual(['alreadyImported', 'imported'])
    }
    // One battle for each table, with both players in their seats.
    expect(await bcpBattlesOf(repository, creatorId)).toEqual(
      Array.from({ length: 2 }, () => ({
        createdAt: Date.parse('2026-04-11T13:00:00.000Z'),
        seats: { [creatorId]: ['Necrons', 72], [opponentId]: ['Space Marines', 60] },
      })),
    )
  } finally {
    await local.close()
  }
})

it.skipIf(!process.env.DATABASE_URL)('refuses an import from a BCP account the player has not linked', async () => {
  const { local, repository, creatorId, opponentId } = await bcpPlayers()
  try {
    // Neither creating the battle nor taking a seat in the one already there.
    await expect(importBcp(repository, opponentId, 'bcp-opponent', 'pairing1')).rejects.toThrow('Invalid imported battle')
    expect(await importBcp(repository, creatorId, 'bcp-creator', 'pairing1')).toBe('imported')
    await expect(importBcp(repository, opponentId, 'bcp-opponent', 'pairing1')).rejects.toThrow('Invalid imported battle')
    expect((await bcpBattlesOf(repository, creatorId)).map((battle) => Object.keys(battle.seats).includes(opponentId))).toEqual([false])
  } finally {
    await local.close()
  }
})

/** Two players with no linked accounts, and a link of a BattleBase account to either. */
async function battlebasePlayers() {
  const local = await freshDatabase()
  const repository = new ProductRepository(new AccountRepository(local.database), new ProductOperator(local.database))
  const [creatorId, opponentId] = [randomUUID(), randomUUID()]
  const now = new Date()
  await local.database.insert(user).values([
    { id: creatorId, name: 'Creator', email: `${creatorId}@example.com`, emailVerified: true, createdAt: now, updatedAt: now },
    { id: opponentId, name: 'Opponent', email: `${opponentId}@example.com`, emailVerified: true, createdAt: now, updatedAt: now },
  ])
  const link = (userId: string, playerId: string) =>
    repository.linkExternalAccount({ source: 'battlebase', playerId, userId, name: playerId })
  return { local, repository, creatorId, opponentId, link }
}

/** One player's import of the fixture BattleBase battle through the service, as a BattleBase import brings each battle in. */
function importBattlebase(repository: ProductRepository, userId: string, battlebaseId: string) {
  return new PraetoriumService(repository, Date.now, () => 0).importBattlebaseBattle(userId, battlebaseId, concededBattle(), () => ({
    armies: IMPORTED_ARMIES,
    pack: null,
    stratagemNames: ['Command Re-roll', 'Methodical Murder'],
  }))
}

/** Who sits in each of a player's battles. */
async function seatsOf(repository: ProductRepository, userId: string) {
  const { battles } = await repository.battlesByUser(userId)
  return Promise.all(
    battles.map(async (card) =>
      foldHistory((await repository.battleHistoryByToken(card.battle.token))!)
        .players.map((player) => player.id)
        .toSorted(),
    ),
  )
}

for (const linked of ['before', 'after'] as const)
  it.skipIf(!process.env.DATABASE_URL)(
    `shares one BattleBase battle when the opponent links ${linked} the import, and brings nothing in twice`,
    async () => {
      const { local, repository, creatorId, opponentId, link } = await battlebasePlayers()
      try {
        await link(creatorId, CREATOR)
        if (linked === 'before') expect(await link(opponentId, OPPONENT)).toEqual([])
        expect(await importBattlebase(repository, creatorId, CREATOR)).toBe('imported')
        // Linking afterwards seats the opponent on the guest seat of the battle already brought in.
        if (linked === 'after') expect(await link(opponentId, OPPONENT)).toEqual([concededBattle().id])
        expect(await importBattlebase(repository, opponentId, OPPONENT)).toBe('alreadyImported')
        expect(await importBattlebase(repository, creatorId, CREATOR)).toBe('alreadyImported')
        const both = [[creatorId, opponentId].toSorted()]
        expect([await seatsOf(repository, creatorId), await seatsOf(repository, opponentId)]).toEqual([both, both])
      } finally {
        await local.close()
      }
    },
  )

it.skipIf(!process.env.DATABASE_URL)('refuses a BattleBase import from an account the player does not hold', async () => {
  const { local, repository, creatorId, opponentId, link } = await battlebasePlayers()
  try {
    // An account nobody linked brings nothing in.
    await expect(importBattlebase(repository, opponentId, OPPONENT)).rejects.toThrow('Invalid imported battle')
    await link(creatorId, CREATOR)
    expect(await importBattlebase(repository, creatorId, CREATOR)).toBe('imported')
    // Once another player proves the account, its earlier holder keeps the battle but imports nothing more under it.
    await link(opponentId, CREATOR)
    await expect(importBattlebase(repository, creatorId, CREATOR)).rejects.toThrow('Invalid imported battle')
    // The new holder finds the account's seat already taken.
    expect(await importBattlebase(repository, opponentId, CREATOR)).toBe('skipped')
    const creatorSeats = await seatsOf(repository, creatorId)
    expect([
      creatorSeats.map((seats) => seats.includes(creatorId) && !seats.includes(opponentId)),
      await seatsOf(repository, opponentId),
    ]).toEqual([[true], []])
  } finally {
    await local.close()
  }
})

it.skipIf(!process.env.DATABASE_URL)('keeps one linked account on each tracker for a player', async () => {
  const { local, repository, creatorId } = await bcpPlayers()
  try {
    await repository.linkExternalAccount({ source: 'battlebase', playerId: 'bb-creator', userId: creatorId, name: 'Creator' })
    await repository.linkExternalAccount({ source: 'bcp', playerId: 'bcp-second', userId: creatorId, name: 'Second' })
    expect((await repository.externalAccountsByUser(creatorId)).toSorted((left, right) => left.source.localeCompare(right.source))).toEqual(
      [
        { source: 'battlebase', playerId: 'bb-creator', name: 'Creator' },
        { source: 'bcp', playerId: 'bcp-second', name: 'Second' },
      ],
    )
  } finally {
    await local.close()
  }
})

// Sealing drops a list's saved ID, so a sealed list with no units looks like an army fielded from its faction alone.
it.skipIf(!process.env.DATABASE_URL)('starts a sealed event battle whose sealed lists have no units', async () => {
  const local = await freshDatabase()
  const operator = new ProductOperator(local.database)
  const repository = new ProductRepository(new AccountRepository(local.database), operator)
  const creatorId = randomUUID()
  const opponentId = randomUUID()
  const sealedEventToken = randomUUID()
  const battleId = randomUUID()
  const battleToken = randomUUID()
  try {
    const now = Date.now()
    await repository.createTournament({
      id: randomUUID(),
      token: sealedEventToken,
      eventId: randomUUID(),
      eventToken: randomUUID(),
      ownerId: creatorId,
      name: 'Sealed lists without units',
      description: '',
      visibility: 'private',
      admission: 'automatic',
      playerLimit: 2,
      format: '1v1',
      rosterLimit: 2_000,
      // A list with no units has no Warlord, so the event must let it go without one to seal.
      allowances: ['warlord'],
      now,
    })
    for (const userId of [creatorId, opponentId]) {
      expect(await repository.joinSealedEvent(sealedEventToken, userId, now, 128)).toBe('accepted')
      const rosterId = randomUUID()
      await operator.saveRoster({
        id: rosterId,
        userId,
        name: 'Empty',
        catalogueId: 'test',
        detachmentId: null,
        disposition: null,
        limit: 2_000,
        picks: '[]',
        prep: null,
        tags: '[]',
        waivedRules: '["warlord"]',
        optionalRules: '[]',
        borrowedDetachmentId: null,
        visibility: 'private',
        source: 'editable',
        now,
      })
      // As the service seals it: the saved ID stripped from the snapshot.
      const snapshot = JSON.stringify({
        name: 'Empty',
        text: 'Empty',
        built: {
          catalogueId: 'test',
          revision: 'test',
          limit: 2_000,
          detachment: null,
          disposition: null,
          detachmentIds: [],
          waivedRules: ['warlord'],
          picks: [],
          units: [],
        },
      })
      const sealed = await repository.submitSealedEventRoster({
        token: sealedEventToken,
        userId,
        rosterId,
        rosterName: 'Empty',
        rosterLimit: 2_000,
        rosterUpdatedAt: now,
        snapshot,
        now,
      })
      expect(sealed.outcome).toBe('sealed')
    }
    expect((await repository.revealSealedEvent(sealedEventToken, creatorId, now)).outcome).toBe('revealed')

    const created = await repository.createSealedEventBattle(
      { id: battleId, token: battleToken, sealedEventToken, userId: creatorId, userIds: [creatorId, opponentId], now },
      (sealedEvent) => buildSealedEventBattle(sealedEvent, creatorId, opponentId, null, battleToken),
    )
    const { log } = await operator.battleForOperator(battleId)
    const begun = await operator.submit({
      battleId,
      userId: creatorId,
      expectedSeq: log.length,
      command: { kind: 'begin-battle', firstPlayerId: creatorId },
      now,
    })
    expect({
      created: created?.token,
      armies: log.flatMap(({ command }) =>
        command.kind === 'attach-roster' ? [[command.playerId, command.roster.id, command.roster.built?.units.length]] : [],
      ),
      begun: begun.result.outcome,
    }).toEqual({
      created: battleToken,
      armies: [
        [creatorId, undefined, 0],
        [opponentId, undefined, 0],
      ],
      begun: 'appended',
    })
  } finally {
    await local.close()
  }
})
