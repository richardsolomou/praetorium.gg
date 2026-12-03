import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { freshDatabase } from '../db/testDatabase'
import { ProductOperator } from './productOperator'

describe.skipIf(!process.env.DATABASE_URL)('friendships', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  let operator: ProductOperator
  beforeAll(async () => {
    fresh = await freshDatabase()
    operator = new ProductOperator(fresh.database)
  })
  afterAll(() => fresh?.close())

  it('keeps friendship requests and invite acceptance atomic', async () => {
    const left = randomUUID()
    const right = randomUUID()
    const now = Date.now()
    const requested = await Promise.all([operator.requestFriend(left, right, now), operator.requestFriend(right, left, now)])
    expect(new Set(requested)).toEqual(new Set([false, true]))
    const [relationship] = await operator.friendshipsByUser(left)
    expect(relationship).toMatchObject({ acceptedAt: null })
    expect(await operator.acceptFriend(relationship!.requesterId, relationship!.addresseeId, now + 1)).toBe(true)
    expect(await operator.acceptFriend(relationship!.requesterId, relationship!.addresseeId, now + 2)).toBe(false)
    expect(await operator.removeFriend(left, right)).toBe(true)

    const inviteToken = randomUUID()
    await operator.replaceFriendInvite(left, inviteToken, now)
    expect(await operator.friendInviteByToken(inviteToken)).toEqual({ token: inviteToken, inviterId: left })
    expect(await operator.acceptFriendInvite(inviteToken, right, now + 3)).toEqual({ inviterId: left })
    expect(await operator.friendInviteByInviter(left)).toBeNull()
    expect((await operator.friendshipsByUser(right))[0]).toMatchObject({ acceptedAt: now + 3 })
  })

  it('rejects only a pending request from the named requester', async () => {
    const requester = randomUUID()
    const addressee = randomUUID()
    const now = Date.now()
    expect(await operator.requestFriend(requester, addressee, now)).toBe(true)
    expect(await operator.rejectFriend(addressee, requester)).toBe(false)
    expect(await operator.rejectFriend(requester, addressee)).toBe(true)
    expect(await operator.rejectFriend(requester, addressee)).toBe(false)
    expect(await operator.requestFriend(requester, addressee, now + 1)).toBe(true)
    expect(await operator.acceptFriend(requester, addressee, now + 2)).toBe(true)
    expect(await operator.rejectFriend(requester, addressee)).toBe(false)
    expect((await operator.friendshipsByUser(requester))[0]).toMatchObject({ acceptedAt: now + 2 })
  })
})
