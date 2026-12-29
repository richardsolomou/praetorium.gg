import { randomInt, randomUUID } from 'node:crypto'
import { randomToken } from '../random'
import {
  byLatestGame,
  type GroupAdmission,
  type GroupVisibility,
  hiddenFromViewer,
  isGroupOrganizer,
  visibleGroupMembers,
} from '../../core/group'
import { GROUP_LEAGUE_PLAYERS_MAX, GROUP_LEAGUE_PLAYERS_MIN, GROUP_LEAGUE_SEED_MAX } from '../../core/groupLeague'
import { LEAGUE_LISTS_MAX } from '../../core/leagueElimination'
import type { Notifier } from '../pushNotifier'
import type { RepositoryPort } from '../productRepository'

type GroupDetails = { name: string; description: string; visibility: GroupVisibility; admission: GroupAdmission }

type GroupRecord = Omit<NonNullable<Awaited<ReturnType<RepositoryPort['groupByToken']>>>, 'id' | 'league' | 'battlesRevision'>

/** Named field by field, so a field added to a group stays its members' alone until it is named here too. */
const invitationOf = ({
  token,
  ownerId,
  ownerName,
  ownerImage,
  ownerColour,
  name,
  description,
  visibility,
  admission,
  createdAt,
  members,
}: GroupRecord): GroupRecord => ({
  token,
  ownerId,
  ownerName,
  ownerImage,
  ownerColour,
  name,
  description,
  visibility,
  admission,
  createdAt,
  members,
  formerToken: null,
  games: [],
  pastLeagues: [],
})

export class GroupService {
  constructor(
    private readonly repository: RepositoryPort,
    private readonly clock: () => number,
    private readonly notifier: Notifier,
  ) {}

  async createGroup(ownerId: string, details: GroupDetails & { memberIds?: readonly string[] }) {
    const token = randomToken()
    const { added } = await this.repository.createGroup({ id: randomUUID(), token, ownerId, memberIds: [], ...details, now: this.clock() })
    this.tellAdded(token, ownerId, added)
    return { token }
  }

  async addGroupMembers(token: string, actorId: string, userIds: readonly string[]) {
    const result = await this.repository.addGroupMembers(token, actorId, userIds, this.clock())
    if (typeof result === 'object') {
      this.tellAdded(token, actorId, result.added)
      return { added: result.added.length }
    }
    if (result === 'missing') throw new Response('no such group', { status: 404 })
    if (result === 'full') throw new Response('this group is full', { status: 409 })
    throw new Response('only people in the group can add to it', { status: 403 })
  }

  private tellAdded(token: string, actorId: string, recipientIds: string[]) {
    if (recipientIds.length) this.notifier.notify([{ kind: 'group-member-accepted', actorId, recipientIds, groupToken: token }])
  }

  async updateGroup(token: string, actorId: string, details: { name: string; description: string }) {
    const result = await this.repository.updateGroup(token, actorId, details)
    if (result === 'updated') return
    if (result === 'missing') throw new Response('no such group', { status: 404 })
    throw new Response('only people in the group can edit it', { status: 403 })
  }

  async deleteGroup(token: string, actorId: string) {
    const result = await this.repository.deleteGroup(token, actorId)
    if (result === 'deleted') return
    if (result === 'missing') throw new Response('no such group', { status: 404 })
    throw new Response('only the person who made the group can delete it', { status: 403 })
  }

  async joinGroup(token: string, userId: string) {
    const result = await this.repository.joinGroup(token, userId, this.clock())
    if (typeof result === 'object') {
      if (result.organizerIds.length)
        this.notifier.notify([{ kind: 'group-member-requested', actorId: userId, recipientIds: result.organizerIds, groupToken: token }])
      return result.status
    }
    if (result === 'missing') throw new Response('no such group', { status: 404 })
    throw new Response('this group is full', { status: 409 })
  }

  async leaveGroup(token: string, userId: string) {
    const result = await this.repository.leaveGroup(token, userId)
    if (result === 'left') return
    if (result === 'missing') throw new Response('you are not in this group', { status: 404 })
    throw new Response('the owner cannot leave their own group', { status: 409 })
  }

  async moderateGroupMember(token: string, actorId: string, userId: string, accept: boolean) {
    const result = await this.repository.moderateGroupMember(token, actorId, userId, accept)
    if (result === 'accepted') this.notifier.notify([{ kind: 'group-member-accepted', actorId, recipientIds: [userId], groupToken: token }])
    if (result === 'accepted' || result === 'rejected') return result
    if (result === 'missing') throw new Response('no such request to join', { status: 404 })
    throw new Response('only people in the group can answer requests', { status: 403 })
  }

  async removeGroupMember(token: string, actorId: string, userId: string) {
    const result = await this.repository.removeGroupMember(token, actorId, userId)
    if (result === 'removed') return
    if (result === 'missing') throw new Response('no such member', { status: 404 })
    throw new Response('only the person who made the group can remove someone from it', { status: 403 })
  }

  async joinLeague(token: string, userId: string) {
    const result = await this.repository.joinGroupLeague(token, userId, this.clock())
    if (result === 'joined') return
    if (result === 'missing') throw new Response('this group has no game to join', { status: 404 })
    if (result === 'forbidden') throw new Response('only the group’s members can join its games', { status: 403 })
    if (result === 'full') throw new Response(`at most ${GROUP_LEAGUE_PLAYERS_MAX} players can join`, { status: 409 })
    if (result === 'seal') throw new Response('this game seals lists, so seal one to join it', { status: 409 })
    throw new Response('the fixtures are published, so nobody else can join it', { status: 409 })
  }

  async leaveLeague(token: string, userId: string) {
    if ((await this.repository.leaveGroupLeague(token, userId)) === 'missing')
      throw new Response('you are not playing in this game', { status: 404 })
  }

  async drawLeague(token: string, actorId: string) {
    const result = await this.repository.drawGroupLeague(token, actorId, {
      id: randomUUID(),
      seed: randomInt(GROUP_LEAGUE_SEED_MAX + 1),
      now: this.clock(),
    })
    if (result === 'drawn') return
    if (result === 'missing') throw new Response('no such group', { status: 404 })
    if (result === 'forbidden') throw new Response('only people in the group can run its games', { status: 403 })
    throw new Response('published fixtures cannot be drawn again', { status: 409 })
  }

  async publishLeague(token: string, actorId: string, draw: { seed: number; playerIds: readonly string[] }) {
    const result = await this.repository.publishGroupLeague(token, actorId, { ...draw, now: this.clock() })
    if (result === 'published') {
      // A list elimination league's players choose a list each round, the first one included.
      if ((await this.repository.groupByToken(token))?.league?.elimination)
        this.notifier.notify([
          { kind: 'group-league-round', actorId, recipientIds: [...draw.playerIds], groupToken: token, round: 1, ready: false },
        ])
      return
    }
    if (result === 'missing') throw new Response('this group has no fixtures', { status: 404 })
    if (result === 'forbidden') throw new Response('only people in the group can publish fixtures', { status: 403 })
    if (result === 'too-few') throw new Response(`at least ${GROUP_LEAGUE_PLAYERS_MIN} players need to join first`, { status: 409 })
    if (result === 'unsealed')
      throw new Response('every player needs all their lists sealed and still fitting before the fixtures are published', { status: 409 })
    throw new Response('the draw changed while you were reviewing it; check it again', { status: 409 })
  }

  async setLeagueDeadline(token: string, actorId: string, round: number, deadline: number | null) {
    const result = await this.repository.setGroupLeagueDeadline(token, actorId, round, deadline)
    if (result === 'set') return
    if (result === 'missing') throw new Response('no such round', { status: 404 })
    throw new Response('only people in the group can set deadlines', { status: 403 })
  }

  async reorderLeagueRounds(token: string, actorId: string, order: readonly number[], seen: readonly string[]) {
    const result = await this.repository.reorderGroupLeagueRounds(token, actorId, order, seen)
    if (result === 'reordered') return
    if (result === 'missing') throw new Response('this group has no published fixtures', { status: 404 })
    if (result === 'stale') throw new Response('the rounds changed while you were reordering them; check them again', { status: 409 })
    if (result === 'locked')
      throw new Response('a round with a game started or scored can’t move, and no round can move past it', { status: 409 })
    throw new Response('only people in the group can reorder rounds', { status: 403 })
  }

  async setLeagueClock(token: string, actorId: string, minutes: number | null) {
    const result = await this.repository.setGroupLeagueClock(token, actorId, minutes)
    if (result === 'set') return
    if (result === 'missing') throw new Response('this group has no fixtures', { status: 404 })
    throw new Response('only people in the group can set the chess clock', { status: 403 })
  }

  async remindLeagueDeadlines() {
    for (const { groupToken, round, recipientIds } of await this.repository.claimLeagueDeadlineReminders())
      // No player sent it, so no recipient is left out as its sender.
      this.notifier.notify([{ kind: 'group-league-deadline-reminder', actorId: '', recipientIds, groupToken, round }])
  }

  async announceCompleteLeagues() {
    for (const { groupToken, recipientIds } of await this.repository.claimCompleteLeagues())
      this.notifier.notify([{ kind: 'group-league-complete', actorId: '', recipientIds, groupToken }])
  }

  async endSettledLeagues() {
    await this.repository.endSettledLeagues()
  }

  async announceFinishedLeagueRounds() {
    for (const { groupToken, round, recipientIds } of await this.repository.claimFinishedLeagueRounds())
      this.notifier.notify([{ kind: 'group-league-round-finished', actorId: '', recipientIds, groupToken, round }])
  }

  /** The next league's draft keeps the players who are still in the group. */
  async nextLeague(token: string, actorId: string) {
    const result = await this.repository.nextGroupLeague(token, actorId, {
      id: randomUUID(),
      seed: randomInt(GROUP_LEAGUE_SEED_MAX + 1),
      eventId: randomUUID(),
      eventToken: randomToken(),
      moreEvents: Array.from({ length: LEAGUE_LISTS_MAX - 1 }, () => ({ id: randomUUID(), token: randomToken() })),
      now: this.clock(),
    })
    if (result === 'drawn') return
    if (result === 'missing') throw new Response('this group has no published fixtures', { status: 404 })
    if (result === 'unfinished') throw new Response('some games are still to finish', { status: 409 })
    throw new Response('only people in the group can run its games', { status: 403 })
  }

  /** Pairs a list elimination league's next round and tells everyone still in it. */
  async startLeagueRound(token: string, actorId: string, round: number) {
    const result = await this.repository.startGroupLeagueRound(token, actorId, round)
    if (typeof result === 'object') {
      const notice = { kind: 'group-league-round' as const, actorId, groupToken: token, round: result.round }
      const ready = new Set(result.readyIds)
      const choosing = result.playerIds.filter((userId) => !ready.has(userId))
      this.notifier.notify([
        ...(choosing.length ? [{ ...notice, recipientIds: choosing, ready: false }] : []),
        // Players on their last list have nothing to choose, so a game between two of them can start at once.
        ...(ready.size ? [{ ...notice, recipientIds: [...ready], ready: true }] : []),
      ])
      return
    }
    if (result === 'missing') throw new Response('this group is not playing last list standing', { status: 404 })
    if (result === 'forbidden') throw new Response('only people in the group can start a round', { status: 403 })
    if (result === 'unfinished') throw new Response('finish every game of this round first', { status: 409 })
    if (result === 'complete') throw new Response('the game is over, so there is no round to pair', { status: 409 })
    throw new Response('that round has already started', { status: 409 })
  }

  /** `actorId` is the player, or somebody else in the group choosing for one who can't. */
  async pickLeagueList(token: string, actorId: string, input: { userId: string; fixture: string; list: number }) {
    const result = await this.repository.pickGroupLeagueList(token, actorId, input)
    if (typeof result === 'object') {
      if (result.revealed)
        this.notifier.notify([
          {
            kind: 'group-league-round',
            actorId,
            recipientIds: [input.userId, result.opponentId],
            groupToken: token,
            round: result.round,
            ready: true,
          },
        ])
      return { revealed: result.revealed }
    }
    if (result === 'forbidden')
      throw new Response('only the player, or someone in the group who isn’t in that game, can choose their list', { status: 403 })
    if (result === 'revealed') throw new Response('both lists are already out, so they can’t change', { status: 409 })
    if (result === 'chosen') throw new Response('they have chosen their list already', { status: 409 })
    if (result === 'replacing')
      throw new Response('their list was unsealed; choose yours once they have sealed a replacement', { status: 409 })
    if (result === 'unsealed') throw new Response('that list was unsealed; seal a replacement before choosing it', { status: 409 })
    if (result === 'eliminated') throw new Response('that list has been eliminated; choose one still in the game', { status: 409 })
    throw new Response('no such game to choose a list for', { status: 404 })
  }

  async deleteLeague(token: string, actorId: string) {
    const result = await this.repository.deleteGroupLeague(token, actorId)
    if (result === 'deleted') return
    if (result === 'missing') throw new Response('this group has no fixtures', { status: 404 })
    throw new Response('only people in the group can end this game', { status: 403 })
  }

  async groups(userId: string | null) {
    const groups = await this.repository.groupsVisibleTo(userId)
    return groups
      .map(({ id: _id, ...group }) => {
        const members = userId && group.ownMember ? [{ userId, status: group.ownMember.status }] : []
        return hiddenFromViewer({ visibility: group.visibility, members }, userId)
          ? { ...group, battleCount: null, lastBattleAt: null }
          : group
      })
      .toSorted(byLatestGame)
  }

  async group(token: string, viewerId: string | null) {
    return (await this.groupWithLeague(token, viewerId))?.group ?? null
  }

  /**
   * Every read of one group goes through here, so a private group keeps its games and leagues from everybody but its accepted
   * members.
   */
  async groupWithLeague(token: string, viewerId: string | null) {
    const record = await this.repository.groupByToken(token)
    if (!record) return null
    const { id, league, battlesRevision, ...group } = record
    const organizer = isGroupOrganizer(group, group.members, viewerId)
    const hidden = hiddenFromViewer(group, viewerId)
    // Strangers may hold a group's former token, which is why its link was replaced.
    if (hidden && token !== group.token) return null
    const members = visibleGroupMembers(group.members, organizer, viewerId)
    return {
      id,
      group: { ...(hidden ? invitationOf(group) : group), organizer, members },
      league: hidden ? null : league,
      battlesRevision,
    }
  }
}
