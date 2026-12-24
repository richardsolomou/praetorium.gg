import { z } from 'zod'

export const hiddenListGameTimeZoneSchema = z
  .string()
  .min(1)
  .max(100)
  .refine((timeZone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone }).format(0)
      return true
    } catch {
      return false
    }
  }, 'choose a valid timezone')

/** The first instant after this calendar day, including days shortened or lengthened by daylight saving. */
const dayFormats = new Map<string, Intl.DateTimeFormat>()

function dayEndsAt(at: number, timeZone: string) {
  let date = dayFormats.get(timeZone)
  if (!date) dayFormats.set(timeZone, (date = new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' })))
  const day = date.format(at)
  let before = at
  let after = at + 48 * 60 * 60_000
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2)
    if (date.format(middle) === day) before = middle
    else after = middle
  }
  return after
}

/** An undated game has no day to end, so only a newer game makes it past: its players may reveal late and read the lists for days. */
export function hiddenListGamePastAt(game: { playsAt: number | null; supersededAt: number | null; timeZone: string }) {
  const endsAt = game.playsAt === null ? null : dayEndsAt(game.playsAt, game.timeZone)
  return game.supersededAt === null ? endsAt : endsAt === null ? game.supersededAt : Math.min(endsAt, game.supersededAt)
}

export function hiddenListGameOpen(game: { pastAt: number | null }, now: number) {
  return game.pastAt === null || now < game.pastAt
}

/** The revealed game a player last sealed a list for: the only one of a group's games that asks them to share it. */
export function latestHiddenListGameSealedBy<
  Game extends { revealedAt: number | null; players: readonly { userId: string; sealed: boolean }[] },
>(games: readonly Game[], userId: string | null) {
  let latest: Game | null = null
  for (const game of games)
    if (
      game.revealedAt !== null &&
      game.players.some((player) => player.userId === userId && player.sealed) &&
      (latest === null || game.revealedAt > latest.revealedAt!)
    )
      latest = game
  return latest
}

export const GROUP_MEMBER_STATUSES = ['pending', 'accepted'] as const
export type GroupMemberStatus = (typeof GROUP_MEMBER_STATUSES)[number]

export const GROUP_ROLES = ['member', 'admin'] as const
export type GroupRole = (typeof GROUP_ROLES)[number]

/** The seats a group's team game offers: one solo player against an allied pair, or two pairs. */
export const HIDDEN_LIST_GAME_SIDES = ['solo', 'pair', 'team-1', 'team-2'] as const

export const GROUP_NAME_MAX_LENGTH = 100
export const GROUP_DESCRIPTION_MAX_LENGTH = 2_000
export const GROUP_MEMBER_MAX = 256
export const GROUP_ADMIN_MAX = 16

/** Whether someone runs this group: its owner, or an accepted member the owner made an admin. */
export function isGroupOrganizer(
  group: { ownerId: string },
  members: readonly { userId: string; status: GroupMemberStatus; role: GroupRole }[],
  userId: string | null,
) {
  if (userId === null) return false
  if (userId === group.ownerId) return true
  return members.some((member) => member.userId === userId && member.status === 'accepted' && member.role === 'admin')
}

/** Organizers see who is waiting to join; everyone else sees the accepted members and their own request. */
export function visibleGroupMembers<T extends { userId: string; status: GroupMemberStatus }>(
  members: readonly T[],
  organizer: boolean,
  viewerId: string | null,
) {
  return members.filter((member) => member.status === 'accepted' || organizer || member.userId === viewerId)
}

/** Whether a private group keeps what it plays from this reader, who is not one of its accepted members. */
export const hiddenFromViewer = (
  group: { visibility: string; members: readonly { userId: string; status: string }[] },
  viewerId: string | null,
) => group.visibility === 'private' && !group.members.some((member) => member.userId === viewerId && member.status === 'accepted')

/** How many groups and tournaments a player's home page lists, which bounds the per-group summary it asks for. */
export const HOME_GROUPS_SHOWN = 5

/** Orders groups by their latest game, most recent first, with groups that have none last. */
export const byLatestGame = (one: { lastBattleAt: number | null }, other: { lastBattleAt: number | null }) =>
  (other.lastBattleAt ?? 0) - (one.lastBattleAt ?? 0)

/** Why a league's fixture can't be moved to another group, as the product database refuses it and the service codes it. */
export const FIXTURE_GROUP_LOCKED = 'a league game counts for its league’s group'
