import { expect, it } from 'vitest'
import { type Command, reduceBattle, openPlaces } from '../core/battle'
import { ALICE, BOB, CAROL, builtRoster, log } from '../core/battle.fixtures'
import { battleFoldArgs } from '../core/offlineBattle'
import { stillFilling } from '../core/battleSeats'
import { type ScoringDraft, scoringMoment } from '../core/scoringDraft'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'

const DAN = 'dan'
const NAMES: Record<string, string> = { [ALICE]: 'Alice', [BOB]: 'Bob', [CAROL]: 'Carol', [DAN]: 'Dan' }
const configure = (limit: number | null, places: [number, number]): Command => ({
  kind: 'configure-battle',
  limit,
  missionPackId: null,
  terrainLayoutId: null,
  twistId: null,
  clockLimitMinutes: null,
  teamBattle: places[0] + places[1] > 2,
  playerCount: (places[0] + places[1]) as 2 | 3 | 4,
  places,
})

/**
 * Alice's draft and the product database behind it, keeping its link, seats and scoring drafts as the
 * `battle_invite`, `stop_battle_invite`, `seat_battle_player` and `save_scoring_draft` procedures do: a join that
 * fills the last place with every army chosen lists the battle and retires its link (`settleDraft`).
 * `seats` join Alice before the test starts. `friends` are Alice's accepted friends; `asked` has a request from her
 * nobody answered yet. `deleteAccount` drops an account and its friendships but, like `delete_user_data`, leaves it
 * in another battle's invitations.
 */
function aliceDraft({
  setup = [[ALICE, configure(2000, [1, 1])]] as Parameters<typeof log>,
  seats = [] as { id: string; side: number; automated?: boolean }[],
  friends = [BOB, CAROL],
  asked = [] as string[],
} = {}) {
  const battle = { id: 'battle-id', token: 'battle-token', createdAt: 0 }
  const players = [
    { id: ALICE, name: 'Alice', image: 'alice.png' as string | null, colour: 'red' as string | null, side: 0, automated: false },
    ...seats.map(({ id, side, automated = false }) => ({ id, name: NAMES[id] ?? id, image: null, colour: null, side, automated })),
  ]
  const commands = log(...setup)
  let link: { invite: string; invitedIds: string[] } | null = null
  const drafts = new Map<string, ScoringDraft & { updatedAt: number }>()
  const state = () => reduceBattle(...battleFoldArgs(players, commands))
  const history = () => structuredClone({ battle, players, log: commands })
  const seated = (userId: string) => players.some((player) => player.id === userId)
  const ours = (battleId: string) => battleId === battle.id
  let draft = stillFilling(state())
  const deleted = new Set<string>()
  const repository = {
    battleByToken: async (token: string) => (token === battle.token ? history() : undefined),
    battleHistoryByToken: async (token: string) => (token === battle.token ? history() : undefined),
    battleHistoryByInvite: async (invite: string) => (invite === link?.invite ? history() : undefined),
    battleTokenByGuestInvite: async (invite: string) => (invite === 'guest-link' ? battle.token : null),
    relationships: async (userId: string) =>
      (userId === ALICE ? [...friends, ...asked] : [])
        .filter((id) => !deleted.has(id))
        .map((id) => ({
          requesterId: ALICE,
          addresseeId: id,
          acceptedAt: asked.includes(id) ? null : 1,
          otherId: id,
          otherName: NAMES[id]!,
          otherImage: null,
          otherColour: null,
        })),
    namesByIds: async (ids: readonly string[]) =>
      new Map(ids.flatMap((id) => (deleted.has(id) ? [] : [[id, { id, name: NAMES[id]!, image: null }]]))),
    battleInvite: async (battleId: string, by: string, invite: string, inviteeId?: string) => {
      if (!ours(battleId) || !seated(by)) return null
      link = { invite: link?.invite ?? invite, invitedIds: [...new Set([...(link?.invitedIds ?? []), ...(inviteeId ? [inviteeId] : [])])] }
      return structuredClone(link)
    },
    stopBattleInvite: async (battleId: string, by: string) => {
      const stopped = ours(battleId) && seated(by) && link !== null
      if (stopped) link = null
      return stopped
    },
    battleDraftState: async (battleId: string) =>
      ours(battleId) ? { draft, invite: structuredClone(link) } : { draft: false, invite: null },
    seatBattlePlayer: async ({
      battleId,
      userId,
      side,
      by,
      invite,
    }: {
      battleId: string
      userId: string
      side: 0 | 1
      by: string
      invite?: string
    }) => {
      if (!ours(battleId)) return 'missing'
      if (by !== userId) return 'not-yours'
      if (!link || link.invite !== invite) return 'missing'
      if (seated(userId)) return 'seated'
      if (state().status !== 'setup') return 'started'
      if (!openPlaces(state())[side]) return 'full'
      players.push({ id: userId, name: NAMES[userId]!, image: null, colour: null, side, automated: false })
      link.invitedIds = link.invitedIds.filter((id) => id !== userId)
      if (draft && !stillFilling(state())) [draft, link] = [false, null]
      return 'joined'
    },
    saveScoringDraft: async (battleId: string, userId: string, answers: ScoringDraft) => {
      if (!ours(battleId) || !seated(userId) || !seated(answers.playerId)) throw new Error('Battle unavailable')
      if (scoringMoment(state()) !== answers.moment) return { outcome: 'stale' }
      drafts.set(answers.playerId, { ...answers, updatedAt: 5 })
      return { outcome: 'saved', updatedAt: 5 }
    },
    scoringDrafts: async (battleId: string) => (ours(battleId) ? [...drafts.values()] : []),
  } as unknown as RepositoryPort
  const notices: unknown[] = []
  const service = new PraetoriumService(
    repository,
    () => 5,
    () => 0,
    { notify: (sent: readonly unknown[]) => void notices.push(...sent) },
  )
  return { service, notices, token: battle.token, moment: () => scoringMoment(state()), deleteAccount: (id: string) => deleted.add(id) }
}

/** Alice and Bob's battle, begun with Alice's turn. */
const begun = {
  setup: [
    [ALICE, configure(2000, [1, 1])],
    [ALICE, builtRoster('Necrons', ['Warriors'])],
    [BOB, builtRoster('Orks', ['Boyz'])],
    [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
  ] as Parameters<typeof log>,
  seats: [{ id: BOB, side: 1 }],
}

/** The status and words of a refusal the service throws as a `Response`. */
const refusal = (pending: Promise<unknown>) =>
  pending.then(
    () => null,
    async (thrown: Response) => ({ status: thrown.status, text: await thrown.text() }),
  )

it('shows a stranger the table a link joins, then seats them on the side they chose', async () => {
  const { service, token } = aliceDraft()
  const { invite } = await service.shareBattle(token, ALICE)
  expect(await service.battleInvitation(invite, BOB)).toEqual({
    token: null,
    hostName: 'Alice',
    sides: [[{ name: 'Alice', image: 'alice.png', colour: 'red', army: null }], []],
    limit: 2000,
    armyPoints: 2000,
    open: [0, 1],
    started: false,
  })
  expect(await service.joinBattle(invite, BOB, 1)).toEqual({ battleId: 'battle-id', token, joined: true })
  expect(await service.battleInvitation(invite, BOB)).toMatchObject({
    token,
    sides: [[{ name: 'Alice' }], [{ name: 'Bob', army: null }]],
    open: [0, 0],
  })
  // Opening the link again answers with the battle, so a second tap is no new join.
  expect(await service.joinBattle(invite, BOB, 1)).toEqual({ battleId: 'battle-id', token, joined: false })
})

it('names each chosen army, and sizes a draft with no points limit by its biggest list, halved for doubles', async () => {
  const { service, token } = aliceDraft({
    setup: [
      [ALICE, configure(null, [2, 2])],
      [ALICE, builtRoster('Necrons', ['Warriors', 'Overlord'])],
    ],
    seats: [{ id: BOB, side: 1 }],
  })
  const { invite } = await service.shareBattle(token, ALICE)
  expect(await service.battleInvitation(invite, null)).toMatchObject({
    sides: [[{ name: 'Alice', army: { name: 'Necrons', points: 200 } }], [{ name: 'Bob', army: null }]],
    limit: 2000,
    armyPoints: 1000,
    open: [1, 1],
  })
})

it('refuses a link that no longer joins and a place already taken, in words the player can act on', async () => {
  const { service, token } = aliceDraft()
  const { invite } = await service.shareBattle(token, ALICE)
  expect(await service.battleInvitation('unknown-link', BOB)).toBeNull()
  expect(await refusal(service.joinBattle('unknown-link', BOB, 1))).toEqual({ status: 404, text: 'this link no longer joins a battle' })
  expect(await refusal(service.joinBattle(invite, BOB, 0))).toEqual({
    status: 409,
    text: 'everyone has already joined this battle',
  })
  await service.joinBattle(invite, BOB, 1)
  expect(await refusal(service.joinBattle(invite, CAROL, 1))).toEqual({
    status: 409,
    text: 'everyone has already joined this battle',
  })
})

it('shows a link to a battle that has begun as started, and joins nobody through it', async () => {
  const { service, token } = aliceDraft(begun)
  const { invite } = await service.shareBattle(token, ALICE)
  expect(await service.battleInvitation(invite, CAROL)).toMatchObject({ token: null, open: [0, 0], started: true })
  expect(await refusal(service.joinBattle(invite, CAROL, 1))).toEqual({ status: 409, text: 'this battle has already started' })
})

it('names a seat its creator plays by the army it brings, never by the account behind it', async () => {
  const { service, token } = aliceDraft({
    setup: [
      [ALICE, configure(null, [2, 2])],
      [ALICE, { ...builtRoster('Necrons', ['Warriors']), playerId: 'practice-ally' } as Command],
    ],
    seats: [
      { id: 'practice-ally', side: 0, automated: true },
      { id: 'practice-foe', side: 1, automated: true },
    ],
  })
  const { invite } = await service.shareBattle(token, ALICE)
  expect(await service.battleInvitation(invite, BOB)).toMatchObject({
    sides: [[{ name: 'Alice' }, { name: 'Necrons' }], [{ name: 'Opponent', army: null }]],
    open: [0, 1],
  })
})

it('sends a friend the battle’s link and lists them as invited until they join', async () => {
  const { service, notices, token, deleteAccount } = aliceDraft({ friends: [BOB, DAN] })
  const { invite } = await service.inviteToBattle(token, ALICE, BOB)
  expect(notices).toEqual([{ kind: 'battle-created', actorId: ALICE, recipientIds: [BOB], battleToken: token, sealedEvent: false, invite }])
  // The link a friend gets is the battle's one link, not a second one, and an account deleted since leaves the list.
  expect((await service.inviteToBattle(token, ALICE, DAN)).invite).toBe(invite)
  deleteAccount(DAN)
  expect((await service.shareBattle(token, ALICE)).invite).toBe(invite)
  expect(await service.battleDraft(token, ALICE)).toEqual({ draft: true, invite: { invite, invited: [{ id: BOB, name: 'Bob' }] } })
  // Only a seated player sees the link and who it went to.
  expect(await service.battleDraft(token, CAROL)).toEqual({ draft: true, invite: null })
  expect(await service.battleDraft(token, null)).toEqual({ draft: true, invite: null })
  await service.joinBattle(invite, BOB, 1)
  // Bob has no army yet, so the battle stays a draft and keeps its link.
  expect(await service.battleDraft(token, ALICE)).toEqual({ draft: true, invite: { invite, invited: [] } })
  expect(await refusal(service.battleDraft('unknown', ALICE))).toEqual({ status: 404, text: 'no such battle' })
})

it('invites only a friend who is not at the table yet, and only from a seat in the battle', async () => {
  const { service, notices, token } = aliceDraft({ friends: [BOB], asked: [CAROL] })
  expect(await refusal(service.inviteToBattle(token, ALICE, CAROL))).toEqual({ status: 403, text: 'invite one of your friends' })
  expect(await refusal(service.inviteToBattle(token, BOB, CAROL))).toEqual({ status: 403, text: 'you are not in this battle' })
  expect(await refusal(service.inviteToBattle('unknown', ALICE, BOB))).toEqual({ status: 404, text: 'no such battle' })
  const { invite } = await service.shareBattle(token, ALICE)
  await service.joinBattle(invite, BOB, 1)
  expect(await refusal(service.inviteToBattle(token, ALICE, BOB))).toEqual({ status: 409, text: 'they are already in this battle' })
  expect(notices).toEqual([])
})

it('stops a link joining once a seated player stops sharing it, and lets nobody else stop it', async () => {
  const { service, token } = aliceDraft()
  const { invite } = await service.shareBattle(token, ALICE)
  expect(await refusal(service.stopSharingBattle(token, BOB))).toEqual({ status: 403, text: 'you are not in this battle' })
  expect(await service.battleInvitation(invite, BOB)).toMatchObject({ open: [0, 1] })
  expect(await service.stopSharingBattle(token, ALICE)).toEqual({ battleId: 'battle-id' })
  expect(await service.battleInvitation(invite, BOB)).toBeNull()
  expect(await refusal(service.joinBattle(invite, BOB, 1))).toEqual({ status: 404, text: 'this link no longer joins a battle' })
  expect(await service.battleDraft(token, ALICE)).toEqual({ draft: true, invite: null })
})

it('opens a guest seat’s battle from its own link only', async () => {
  const { service, token } = aliceDraft()
  expect(await service.guestInviteBattle('guest-link')).toBe(token)
  expect(await service.guestInviteBattle('another-link')).toBeNull()
})

it('keeps a seated player’s unconfirmed scoring answers for the table, and refuses anyone else', async () => {
  const { service, token, moment } = aliceDraft(begun)
  const draft = { moment: moment()!, playerId: ALICE, answers: { 'card-1': [1] } }
  expect(await service.saveScoringDraft(token, ALICE, draft)).toEqual({ outcome: 'saved', updatedAt: 5 })
  expect(await service.scoringDrafts(token, BOB)).toEqual([{ ...draft, updatedAt: 5 }])
  expect(await refusal(service.saveScoringDraft(token, CAROL, { ...draft, playerId: CAROL }))).toEqual({
    status: 403,
    text: 'you are not in this battle',
  })
  expect(await refusal(service.scoringDrafts(token, CAROL))).toEqual({ status: 403, text: 'you are not in this battle' })
  expect(await refusal(service.scoringDrafts('unknown', ALICE))).toEqual({ status: 404, text: 'no such battle' })
})
