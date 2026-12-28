import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Command } from '../core/battle'
import type { Notice } from '../core/notifications'
import { builtRoster } from '../core/battle.fixtures'
import { scoringMoment } from '../core/scoringDraft'
import { user } from '../db/authSchema'
import { freshDatabase } from '../db/testDatabase'
import type { Signals } from './product/runtime'
import { foldHistory } from './services/battleHistory'
import { configure, refusal, seedAccounts, serviceOn } from './service.fixtures'

describe.skipIf(!process.env.DATABASE_URL)('joining a battle through its link', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  /** Alice's 2000-point draft for two, with Bob, Carol and Dan holding accounts and Alice's accepted `friends` among them. */
  async function aliceDraft({ friends = ['Bob', 'Dan'] } = {}) {
    const signals: Signals[] = []
    const { operator, repository, service, notices } = serviceOn(fresh.database, { publish: (one) => signals.push(one) })
    /** The scopes signalled to `userId` since the last call. */
    const signalledTo = (userId: string) => [...new Set(signals.splice(0).flatMap((one) => [...(one.users.get(userId) ?? [])]))]
    const ids = { Alice: randomUUID(), Bob: randomUUID(), Carol: randomUUID(), Dan: randomUUID() }
    await seedAccounts(fresh.database, ids)
    await fresh.database.update(user).set({ image: 'alice.png' }).where(eq(user.id, ids.Alice))
    for (const name of friends) {
      await operator.requestFriend(ids.Alice, ids[name as keyof typeof ids], Date.now())
      await operator.acceptFriend(ids.Alice, ids[name as keyof typeof ids], Date.now())
    }
    const { battle } = await operator.createBattle({
      id: randomUUID(),
      token: randomUUID(),
      userId: ids.Alice,
      draft: true,
      initialCommands: [configure({ places: [1, 1] })],
      now: Date.now(),
    })
    const send = async (by: string, command: Command) => {
      const { log } = await operator.battleForOperator(battle.id)
      const { result } = await operator.submit({ battleId: battle.id, userId: by, expectedSeq: log.length, command, now: Date.now() })
      expect(result.outcome).toBe('appended')
    }
    /** Alice and Bob choose their armies and Alice begins. */
    const begin = async () => {
      await send(ids.Alice, builtRoster('Necrons', ['Warriors']))
      await send(ids.Bob, builtRoster('Orks', ['Boyz']))
      await send(ids.Alice, { kind: 'begin-battle', firstPlayerId: ids.Alice })
    }
    return { service, operator, repository, notices, ids, battleId: battle.id, token: battle.token, send, begin, signalledTo }
  }

  it('shows a stranger the table a link joins, then seats them on the side they chose', async () => {
    const { service, ids, battleId, token } = await aliceDraft()
    const { invite } = await service.shareBattle(token, ids.Alice)
    expect(await service.battleInvitation(invite, ids.Bob)).toEqual({
      token: null,
      hostName: 'Alice',
      sides: [[{ name: 'Alice', image: 'alice.png', colour: null, army: null }], []],
      limit: 2000,
      armyPoints: 2000,
      open: [0, 1],
      started: false,
    })
    expect(await service.joinBattle(invite, ids.Bob, 1)).toEqual({ battleId, token, joined: true })
    expect(await service.battleInvitation(invite, ids.Bob)).toMatchObject({
      token,
      sides: [[{ name: 'Alice' }], [{ name: 'Bob', army: null }]],
      open: [0, 0],
    })
    // Opening the link again answers with the battle, so a second tap is no new join.
    expect(await service.joinBattle(invite, ids.Bob, 1)).toEqual({ battleId, token, joined: false })
  })

  it('names each chosen army with its points', async () => {
    const { service, ids, token, send } = await aliceDraft()
    const { invite } = await service.shareBattle(token, ids.Alice)
    await send(ids.Alice, builtRoster('Necrons', ['Warriors', 'Overlord']))
    await service.joinBattle(invite, ids.Bob, 1)
    expect(await service.battleInvitation(invite, null)).toMatchObject({
      sides: [[{ name: 'Alice', army: { name: 'Necrons', points: 200 } }], [{ name: 'Bob', army: null }]],
    })
  })

  it('refuses a link that no longer joins and a place already taken, in words the player can act on', async () => {
    const { service, ids, token } = await aliceDraft()
    const { invite } = await service.shareBattle(token, ids.Alice)
    expect(await service.battleInvitation(randomUUID(), ids.Bob)).toBeNull()
    expect(await refusal(service.joinBattle(randomUUID(), ids.Bob, 1))).toEqual({ status: 404, text: 'this link no longer joins a battle' })
    expect(await refusal(service.joinBattle(invite, ids.Bob, 0))).toEqual({ status: 409, text: 'everyone has already joined this battle' })
    await service.joinBattle(invite, ids.Bob, 1)
    expect(await refusal(service.joinBattle(invite, ids.Carol, 1))).toEqual({
      status: 409,
      text: 'everyone has already joined this battle',
    })
  })

  it('shows a link shared after the battle began as started, and joins nobody through it', async () => {
    const { service, ids, token, begin } = await aliceDraft()
    await service.joinBattle((await service.shareBattle(token, ids.Alice)).invite, ids.Bob, 1)
    await begin()
    // Choosing the last army retired the first link, so this is a new one.
    const { invite } = await service.shareBattle(token, ids.Alice)
    expect(await service.battleInvitation(invite, ids.Carol)).toMatchObject({ token: null, open: [0, 0], started: true })
    expect(await refusal(service.joinBattle(invite, ids.Carol, 1))).toEqual({ status: 409, text: 'this battle has already started' })
  })

  it('sends a friend the battle’s link and lists them as invited until they join', async () => {
    const { service, operator, notices, ids, token } = await aliceDraft()
    const { invite } = await service.inviteToBattle(token, ids.Alice, ids.Bob)
    expect(notices).toEqual([
      { kind: 'battle-created', actorId: ids.Alice, recipientIds: [ids.Bob], battleToken: token, sealedEvent: false, invite },
    ])
    // The link a friend gets is the battle's one link, not a second one.
    expect((await service.inviteToBattle(token, ids.Alice, ids.Dan)).invite).toBe(invite)
    expect((await service.shareBattle(token, ids.Alice)).invite).toBe(invite)
    // An invited account deleted since keeps its invitation row but leaves the list.
    await operator.deleteUserData(ids.Dan)
    await fresh.database.delete(user).where(eq(user.id, ids.Dan))
    expect(await service.battleDraft(token, ids.Alice)).toEqual({
      draft: true,
      invite: { invite, invited: [{ id: ids.Bob, name: 'Bob' }] },
    })
    // Only a seated player sees the link and who it went to.
    expect(await service.battleDraft(token, ids.Carol)).toEqual({ draft: true, invite: null })
    expect(await service.battleDraft(token, null)).toEqual({ draft: true, invite: null })
    await service.joinBattle(invite, ids.Bob, 1)
    // Bob has no army yet, so the battle stays a draft and keeps its link.
    expect(await service.battleDraft(token, ids.Alice)).toEqual({ draft: true, invite: { invite, invited: [] } })
    expect(await refusal(service.battleDraft(randomUUID(), ids.Alice))).toEqual({ status: 404, text: 'no such battle' })
  })

  /** Alice's draft with a mission pack or without, and the groups she runs. */
  async function groupedDraft(missionPackId: string | null = 'pack') {
    const draft = await aliceDraft()
    const { service, operator, ids, battleId, token, send } = draft
    await send(ids.Alice, configure({ places: [1, 1], missionPackId }))
    const group = async (name: string, ...members: string[]) => {
      const details = { name, description: '', visibility: 'private', admission: 'automatic' } as const
      const { token: groupToken } = await service.groupService.createGroup(ids.Alice, details)
      for (const id of members) await service.groupService.joinGroup(groupToken, id)
      return groupToken
    }
    /** Seats `id`, and answers with the group the battle then counts for, by its index and by its log. */
    const seat = async (id: string) => {
      await service.joinBattle((await service.shareBattle(token, ids.Alice)).invite, id, 1)
      const { current } = await service.groupResultsService.battleGroups(token, ids.Alice)
      const { screen } = await service.seatedBattle(token, ids.Alice)
      expect(screen.view.groupId !== null).toBe(current !== null)
      return current?.token ?? null
    }
    const remove = (id: string) => operator.removeBattlePlayer(battleId, ids.Alice, id)
    return { ...draft, group, seat, remove }
  }

  it('counts a full table for the one group everyone shares, whoever takes the seat', async () => {
    const { operator, battleId, ids, group, seat, remove, send } = await groupedDraft()
    // Alice's own group says nothing about a game against somebody outside it.
    const thursday = await group('Thursday', ids.Bob, ids.Dan)
    const sunday = await group('Sunday', ids.Carol)
    expect(await seat(ids.Bob)).toBe(thursday)
    await remove(ids.Bob)
    expect(await seat(ids.Dan)).toBe(thursday)
    // Taking back something else says nothing about the group.
    await send(ids.Alice, builtRoster('Necrons', ['Warriors']))
    await send(ids.Alice, { kind: 'undo', target: (await operator.battleForOperator(battleId)).log.at(-1)!.seq })
    await remove(ids.Dan)
    expect(await seat(ids.Carol)).toBe(sunday)
  })

  it('stops counting for a group the newcomer is not in', async () => {
    const { ids, group, seat, remove } = await groupedDraft()
    const thursday = await group('Thursday', ids.Bob)
    expect(await seat(ids.Bob)).toBe(thursday)
    await remove(ids.Bob)
    expect(await seat(ids.Carol)).toBeNull()
  })

  it('keeps a player’s own choice, and leaves a battle scored by hand alone', async () => {
    const { ids, group, seat, remove, send } = await groupedDraft()
    await group('Thursday', ids.Bob)
    await seat(ids.Bob)
    await send(ids.Alice, { kind: 'set-battle-group', groupId: null })
    await remove(ids.Bob)
    expect(await seat(ids.Bob)).toBeNull()

    const byHand = await groupedDraft(null)
    await byHand.group('Thursday', byHand.ids.Bob)
    expect(await byHand.seat(byHand.ids.Bob)).toBeNull()
  })

  it('leaves the group to the players when they share more than one', async () => {
    const { service, ids, token, group, seat } = await groupedDraft()
    for (const name of ['Thursday', 'Sunday']) await group(name, ids.Bob)
    await seat(ids.Bob)
    const { current, options } = await service.groupResultsService.battleGroups(token, ids.Alice)
    expect({ current, options: options.map((option) => option.name).toSorted() }).toEqual({
      current: null,
      options: ['Sunday', 'Thursday'],
    })
  })

  it('invites only a friend who is not at the table yet, and only from a seat in the battle', async () => {
    const { service, operator, notices, ids, token } = await aliceDraft({ friends: ['Bob'] })
    await operator.requestFriend(ids.Alice, ids.Carol, Date.now())
    const refused = (by: string, friend: string, at = token) => refusal(service.inviteToBattle(at, by, friend))
    expect(await refused(ids.Alice, ids.Carol)).toEqual({ status: 403, text: 'invite one of your friends' })
    expect(await refused(ids.Bob, ids.Alice)).toEqual({ status: 403, text: 'you are not in this battle' })
    expect(await refused(ids.Alice, ids.Bob, randomUUID())).toEqual({ status: 404, text: 'no such battle' })
    await service.joinBattle((await service.shareBattle(token, ids.Alice)).invite, ids.Bob, 1)
    expect(await refused(ids.Alice, ids.Bob)).toEqual({ status: 409, text: 'they are already in this battle' })
    expect(notices).toEqual([])
  })

  it('stops a link joining once a seated player stops sharing it, and lets nobody else stop it', async () => {
    const { service, ids, battleId, token } = await aliceDraft()
    const { invite } = await service.shareBattle(token, ids.Alice)
    expect(await refusal(service.stopSharingBattle(token, ids.Bob))).toEqual({ status: 403, text: 'you are not in this battle' })
    expect(await service.battleInvitation(invite, ids.Bob)).toMatchObject({ open: [0, 1] })
    expect(await service.stopSharingBattle(token, ids.Alice)).toEqual({ battleId })
    expect(await service.battleInvitation(invite, ids.Bob)).toBeNull()
    expect(await refusal(service.joinBattle(invite, ids.Bob, 1))).toEqual({ status: 404, text: 'this link no longer joins a battle' })
    expect(await service.battleDraft(token, ids.Alice)).toEqual({ draft: true, invite: null })
  })

  it('leads an invited player who joined to the battle from their notice, once its link has gone', async () => {
    const { service, repository, notices, ids, token, begin, signalledTo } = await aliceDraft()
    const { invite } = await service.inviteToBattle(token, ids.Alice, ids.Bob)
    await service.inviteToBattle(token, ids.Alice, ids.Dan)
    await repository.storeNotices(notices as Notice[], Date.now())
    const listed = async (userId: string) => (await service.preferencesService.notices(userId)).map(({ title, path }) => ({ title, path }))
    // Bob opens the invitation from the notice, which reads it, so joining leaves no unread notice to answer.
    const [held] = await service.preferencesService.notices(ids.Bob)
    await service.preferencesService.markNoticesRead(ids.Bob, [held!.id])
    signalledTo(ids.Bob)
    await service.joinBattle(invite, ids.Bob, 1)
    // The list Bob already holds still has to learn the notice now leads to the battle.
    expect(signalledTo(ids.Bob)).toContain('notifications')
    await begin()
    // Every army in retired the link, so only the battle itself still opens.
    expect(await service.battleInvitation(invite, ids.Bob)).toBeNull()
    expect(await listed(ids.Bob)).toEqual([{ title: 'Battle invite', path: `/battles/${token}` }])
    // Dan never joined: the battle is not theirs to open, and the link's page says it no longer works.
    expect(await listed(ids.Dan)).toEqual([{ title: 'Battle invite', path: `/battles/join/${invite}` }])
  })

  it('stops leading a player to a battle the opener took them out of', async () => {
    const { service, repository, notices, ids, token, signalledTo } = await aliceDraft()
    const { invite } = await service.inviteToBattle(token, ids.Alice, ids.Bob)
    await repository.storeNotices(notices as Notice[], Date.now())
    await service.joinBattle(invite, ids.Bob, 1)
    signalledTo(ids.Bob)
    await service.removeBattlePlayer(token, ids.Alice, ids.Bob)
    expect(signalledTo(ids.Bob)).toContain('notifications')
    expect((await service.preferencesService.notices(ids.Bob)).map(({ path }) => path)).toEqual([`/battles/join/${invite}`])
  })

  it('keeps a seated player’s unconfirmed scoring answers for the table, and refuses anyone else', async () => {
    const { service, repository, ids, token, begin } = await aliceDraft()
    await service.joinBattle((await service.shareBattle(token, ids.Alice)).invite, ids.Bob, 1)
    await begin()
    const moment = scoringMoment(foldHistory((await repository.battleHistoryByToken(token))!))!
    const draft = { moment, playerId: ids.Alice, answers: { 'card-1': [1] } }
    expect(await service.saveScoringDraft(token, ids.Alice, draft)).toEqual({ outcome: 'saved', updatedAt: expect.any(Number) })
    expect(await service.scoringDrafts(token, ids.Bob)).toEqual([{ ...draft, updatedAt: expect.any(Number) }])
    const outsider = { ...draft, playerId: ids.Carol }
    expect(await refusal(service.saveScoringDraft(token, ids.Carol, outsider))).toEqual({ status: 403, text: 'you are not in this battle' })
    expect(await refusal(service.scoringDrafts(token, ids.Carol))).toEqual({ status: 403, text: 'you are not in this battle' })
    expect(await refusal(service.scoringDrafts(randomUUID(), ids.Alice))).toEqual({ status: 404, text: 'no such battle' })
  })
})
