import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { freshDatabase } from '../db/testDatabase'
import type { Signals } from './product/runtime'
import { ProductOperator } from './productOperator'

const rosterInput = (id: string, userId: string) => ({
  id,
  userId,
  name: 'Proof roster',
  catalogueId: 'catalogue-proof',
  detachmentId: null,
  disposition: null,
  limit: 1_000,
  picks: '[]',
  prep: null,
  tags: '[]',
  waivedRules: '[]',
  visibility: 'private' as const,
  source: 'editable' as const,
  now: Date.now(),
})

describe.skipIf(!process.env.DATABASE_URL)('product signals', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  let operator: ProductOperator
  const published: Signals[] = []
  beforeAll(async () => {
    fresh = await freshDatabase()
    operator = new ProductOperator(fresh.database, (signals) => published.push(signals))
  })
  afterAll(() => fresh?.close())

  /** What `change` signalled, once it committed. */
  async function signalled(change: () => Promise<unknown>) {
    await change()
    return published.splice(0)
  }
  const scopes = (signals: Signals[], userId: string) => [...new Set(signals.flatMap((one) => [...(one.users.get(userId) ?? [])]))].sort()

  it('signals each private change to its player and only a friend request to the other', async () => {
    const userId = randomUUID()
    const otherId = randomUUID()
    const rosterId = randomUUID()
    const input = rosterInput(rosterId, userId)
    const changes = [
      () => operator.saveRoster(input),
      () => operator.saveRoster({ ...input, name: 'Updated' }),
      () => operator.deleteRoster(rosterId, userId),
      () => operator.addToCollection({ userId, entryId: rosterId, now: Date.now() }),
      () => operator.addFavouriteFaction({ userId, catalogueId: 'catalogue-proof', now: Date.now() }),
      () => operator.replaceFriendInvite(userId, randomUUID(), Date.now()),
      () => operator.setPushEnabled(userId, false, Date.now()),
      () => operator.updateOnboardingProgress(userId, { operation: 'complete', task: 'reference' }),
    ]
    const own: string[][] = []
    const other: string[] = []
    for (const change of changes) {
      const signals = await signalled(change)
      own.push(scopes(signals, userId))
      other.push(...scopes(signals, otherId))
    }
    const request = await signalled(() => operator.requestFriend(userId, otherId, Date.now()))
    expect({ own, other, request: [scopes(request, userId), scopes(request, otherId)] }).toEqual({
      own: [
        expect.arrayContaining(['rosters']),
        expect.arrayContaining(['rosters']),
        expect.arrayContaining(['rosters']),
        expect.arrayContaining(['collection']),
        expect.arrayContaining(['favourites']),
        expect.arrayContaining(['invites']),
        expect.arrayContaining(['settings']),
        expect.arrayContaining(['onboarding']),
      ],
      other: [],
      request: [expect.arrayContaining(['friends']), ['friends', 'onboarding']],
    })
  })

  it('signals a player’s events as they come into a group or go out of it, and nobody else’s', async () => {
    const [ownerId, memberId, userId] = [randomUUID(), randomUUID(), randomUUID()]
    const token = randomUUID()
    const terms = { name: 'Crew', description: '', visibility: 'private' }
    const command = (input: Record<string, unknown>) =>
      operator.groupCommand({ token, actorId: ownerId, userId, now: Date.now(), ...input }, z.unknown())
    await command({ op: 'create', id: randomUUID(), ownerId, ...terms, admission: 'automatic' })
    await command({ op: 'join', userId: memberId })
    published.length = 0

    const signalledEvents: Record<string, boolean[]> = {}
    for (const [step, input] of Object.entries({
      joins: { op: 'join' },
      leaves: { op: 'leave' },
      rejoins: { op: 'join' },
      'is removed': { op: 'remove' },
      'closes the door': { op: 'update', ...terms, admission: 'approval' },
      asks: { op: 'join' },
      'is accepted': { op: 'moderate', accept: true },
      'leaves again': { op: 'leave' },
      'asks again': { op: 'join' },
      'opens the door': { op: 'update', ...terms, admission: 'automatic' },
    })) {
      const signals = await signalled(() => command(input))
      signalledEvents[step] = [userId, memberId, ownerId].map((id) => scopes(signals, id).includes('sealed-events'))
    }
    const own = [true, false, false]
    const none = [false, false, false]
    expect(signalledEvents).toEqual({
      joins: own,
      leaves: own,
      rejoins: own,
      'is removed': own,
      'closes the door': none,
      asks: none,
      'is accepted': own,
      'leaves again': own,
      'asks again': none,
      'opens the door': own,
    })
  })

  it('signals everybody’s events when a group changes who may find it, and only then', async () => {
    const [ownerId, token] = [randomUUID(), randomUUID()]
    const terms = { name: 'Crew', description: '', admission: 'automatic', token, now: Date.now() }
    const update = (input: Record<string, unknown>) =>
      signalled(() => operator.groupCommand({ op: 'update', actorId: ownerId, ...terms, ...input }, z.unknown()))
    await operator.groupCommand({ op: 'create', id: randomUUID(), ownerId, visibility: 'public', ...terms }, z.unknown())
    published.length = 0
    const events = (signals: Signals[]) => signals.some((one) => one.public.has('sealed-events'))
    expect([
      events(await update({ visibility: 'public', name: 'Renamed' })),
      events(await update({ visibility: 'private' })),
      events(await update({ visibility: 'public' })),
    ]).toEqual([false, true, true])
  })

  it('signals administrators when a player saves a private roster', async () => {
    const signals = await signalled(() => operator.saveRoster(rosterInput(randomUUID(), randomUUID())))
    expect(signals.some((one) => one.admin)).toBe(true)
  })

  it('signals a battle’s log on each command it accepts and its seated player when it is created', async () => {
    const battleId = randomUUID()
    const userId = randomUUID()
    const created = await signalled(() =>
      operator.createBattle({ id: battleId, token: randomUUID(), userId, opponentIds: [randomUUID()], now: Date.now() }),
    )
    const command = { kind: 'set-setup-step' as const, step: 1 }
    const refused = await signalled(() => operator.submit({ battleId, userId: randomUUID(), expectedSeq: 0, command, now: Date.now() }))
    const accepted = await signalled(() => operator.submit({ battleId, userId, expectedSeq: 0, command, now: Date.now() }))
    const logged = (signals: Signals[]) => signals.some((one) => one.battles.get(battleId)?.has('log'))
    expect({ seated: scopes(created, userId), refused: logged(refused), accepted: logged(accepted) }).toEqual({
      seated: expect.arrayContaining(['battles']),
      refused: false,
      accepted: true,
    })
  })
})
