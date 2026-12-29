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

/**
 * Past once a newer game replaces it, its day ends, or everybody in it has played everybody they face. An undated game has no day
 * to end, since its players may reveal late and read the lists for days.
 */
export function hiddenListGamePastAt(game: {
  playsAt: number | null
  supersededAt: number | null
  /** When the last of its battles finished, once none is left to play. */
  playedOutAt: number | null
  timeZone: string
}) {
  const ends = [game.playsAt === null ? null : dayEndsAt(game.playsAt, game.timeZone), game.supersededAt, game.playedOutAt].filter(
    (at) => at !== null,
  )
  return ends.length ? Math.min(...ends) : null
}

export function hiddenListGameOpen(game: { pastAt: number | null }, now: number) {
  return game.pastAt === null || now < game.pastAt
}

/** Only this one of a group's games asks its players to share the list. */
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

export const GROUP_VISIBILITIES = ['public', 'private'] as const
export type GroupVisibility = (typeof GROUP_VISIBILITIES)[number]
export const GROUP_ADMISSIONS = ['automatic', 'approval'] as const
export type GroupAdmission = (typeof GROUP_ADMISSIONS)[number]

export const GROUP_MEMBER_STATUSES = ['pending', 'accepted'] as const
export type GroupMemberStatus = (typeof GROUP_MEMBER_STATUSES)[number]

export const GROUP_ROLES = ['member', 'admin'] as const
export type GroupRole = (typeof GROUP_ROLES)[number]

/** One solo player against an allied pair, or two pairs. */
export const HIDDEN_LIST_GAME_SIDES = ['solo', 'pair', 'team-1', 'team-2'] as const

export const GROUP_NAME_MAX_LENGTH = 100
export const GROUP_DESCRIPTION_MAX_LENGTH = 2_000
export const GROUP_MEMBER_MAX = 256
/** How many friends one player adds in a go. */
export const GROUP_ADDED_AT_ONCE = 32

/** Only people with the group's link find it, and the link lets them straight in. */
export const GROUP_DOOR = { visibility: 'private', admission: 'automatic' } as const

/** Everyone in a group runs its games, renames it and adds to it; removing people and deleting it stay its owner's. */
export function isGroupOrganizer(
  group: { ownerId: string },
  members: readonly { userId: string; status: GroupMemberStatus }[],
  userId: string | null,
) {
  if (userId === null) return false
  if (userId === group.ownerId) return true
  return members.some((member) => member.userId === userId && member.status === 'accepted')
}

/** People in the group see who is waiting to join; everyone else sees the accepted members and their own request. */
export function visibleGroupMembers<T extends { userId: string; status: GroupMemberStatus }>(
  members: readonly T[],
  organizer: boolean,
  viewerId: string | null,
) {
  return members.filter((member) => member.status === 'accepted' || organizer || member.userId === viewerId)
}

export const hiddenFromViewer = (
  group: { visibility: string; members: readonly { userId: string; status: string }[] },
  viewerId: string | null,
) => group.visibility === 'private' && !group.members.some((member) => member.userId === viewerId && member.status === 'accepted')

/** Bounds the per-group summary the home page asks for. */
export const HOME_GROUPS_SHOWN = 5

/** Groups with no games come last. */
export const byLatestGame = (one: { lastBattleAt: number | null }, other: { lastBattleAt: number | null }) =>
  (other.lastBattleAt ?? 0) - (one.lastBattleAt ?? 0)

/** The product database refuses with this text and the service codes it. */
export const FIXTURE_GROUP_LOCKED = 'a fixture counts for the group that drew it'
