import { z } from 'zod'
import { ROSTER_NAME_MAX_LENGTH } from './battle'

const SEALED_EVENT_KINDS = [
  'sealed-event-entry-requested',
  'sealed-event-entry-accepted',
  'sealed-event-entry-added',
  'sealed-event-entry-rejected',
  'sealed-event-roster-reseal',
  'sealed-event-revealed',
  'sealed-event-roster-unsealed',
  'sealed-event-roster-reminder',
  'sealed-event-battlefield-set',
  'sealed-event-battlefield-cleared',
] as const

const token = z.string().min(1).max(128)

/** The rest are counted. */
export const NAMED_ROSTERS = 2

/** The rest are counted. */
export const NAMED_UNITS = 3

export const NOT_LEGAL_REASON_MAX = 300

const namedRoster = z.object({ id: token, name: z.string().max(ROSTER_NAME_MAX_LENGTH) })
const namedRosters = <T extends z.ZodType>(roster: T) => z.array(roster).min(1).max(NAMED_ROSTERS)

export const noticeSubjectSchema = z.union([
  z.object({
    kind: z.literal('battle-created'),
    battleToken: token,
    sealedEvent: z.boolean(),
    /** The link an invited friend joins through, while their place is open. */
    invite: token.optional(),
    /** Set up by a group organizer who referees it rather than plays. */
    refereed: z.boolean().optional(),
  }),
  z.object({ kind: z.enum(['friend-requested', 'friend-accepted']) }),
  z.object({ kind: z.enum(SEALED_EVENT_KINDS), sealedEventToken: token, eventToken: token.optional() }),
  z.object({
    kind: z.literal('sealed-event-round-paired'),
    sealedEventToken: token,
    eventToken: token.optional(),
    round: z.number().int().positive(),
  }),
  /** Both teams have chosen a step: the next is theirs, or with `seated` its games have tables. */
  z.object({
    kind: z.literal('sealed-event-team-picks'),
    sealedEventToken: token,
    eventToken: token.optional(),
    round: z.number().int().positive(),
    seated: z.boolean(),
  }),
  z.object({ kind: z.enum(['group-member-requested', 'group-member-accepted']), groupToken: token }),
  z.object({ kind: z.literal('group-league-deadline-reminder'), groupToken: token, round: z.number().int().positive() }),
  z.object({ kind: z.literal('group-league-complete'), groupToken: token }),
  /** `ready` once both players of a game have chosen their lists; before that the round is paired and waits for them to. */
  z.object({ kind: z.literal('group-league-round-finished'), groupToken: token, round: z.number().int().positive() }),
  z.object({ kind: z.literal('group-league-round'), groupToken: token, round: z.number().int().positive(), ready: z.boolean() }),
  /** `count` is every affected list; only the ones it names are kept. */
  z.object({
    kind: z.literal('roster-points-changed'),
    rosters: namedRosters(namedRoster.extend({ from: z.number().int().nonnegative(), to: z.number().int().nonnegative() })),
    count: z.number().int().positive(),
  }),
  /**
   * Lists holding units kept as last built (`servedFrozenPick`), each to reselect; `count` is every such list, of which it
   * keeps only those and the units it names. Nothing sends it, but stored notices still hold it.
   */
  z.object({
    kind: z.literal('roster-units-to-reselect'),
    rosters: namedRosters(
      namedRoster.extend({
        units: z
          .array(z.object({ name: z.string().min(1).max(200), count: z.number().int().positive() }))
          .min(1)
          .max(NAMED_UNITS),
        count: z.number().int().positive(),
      }),
    ),
    count: z.number().int().positive(),
  }),
  /**
   * Lists that were legal and are not now, at the same points and with nothing to reselect, each with `rosterUseError`'s
   * reason; `count` is every such list. Nothing sends it, but stored notices still hold it.
   */
  z.object({
    kind: z.literal('roster-not-legal'),
    rosters: namedRosters(namedRoster.extend({ reason: z.string().min(1).max(NOT_LEGAL_REASON_MAX) })),
    count: z.number().int().positive(),
  }),
])

export type NoticeSubject = z.infer<typeof noticeSubjectSchema>

/**
 * Carries ids rather than words, so the request that caused it never waits on looking names up; only rare events that ask
 * something of a player who is not looking are notices, never a command at a watched table.
 */
export type Notice = { actorId: string; recipientIds: readonly string[] } & NoticeSubject

export type StoredNotice = { actorId: string } & NoticeSubject

type NoticeMessage = { title: string; body: string; path: string }

export const pushTokenSchema = z
  .string()
  .max(256)
  .regex(/^Expo(?:nent)?PushToken\[[^[\]\s]+\]$/)

/**
 * The server posts to whatever endpoint a page hands it, so only known push services pass, or a player could point that
 * post at any host.
 */
const PUSH_SERVICE_ENDPOINT =
  /^https:\/\/(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\/[^\s]*$/

/** Keys are unpadded base64url. */
export const webPushSubscriptionSchema = z.object({
  endpoint: z.string().max(1024).regex(PUSH_SERVICE_ENDPOINT, 'Not a browser push service'),
  // A P-256 public key is 65 bytes and the authentication secret 16.
  p256dh: z.string().regex(/^[\w-]{87}$/),
  auth: z.string().regex(/^[\w-]{22}$/),
})
export type WebPushSubscription = z.infer<typeof webPushSubscriptionSchema>

/** Never the player who caused it. */
export function noticeRecipients(notice: Notice): string[] {
  return [...new Set(notice.recipientIds)].filter((id) => id !== notice.actorId)
}

/**
 * Null when its subject has gone; says only what the recipient can already read, and `inBattle` leads one already seated to
 * the battle, whose link stops joining once every army is in.
 */
export function noticeMessage(
  notice: StoredNotice & { inBattle?: boolean },
  names: { actor?: string; sealedEvent?: string; group?: string },
): NoticeMessage | null {
  const actor = names.actor ?? 'A player'
  switch (notice.kind) {
    case 'battle-created':
      if (notice.invite)
        return {
          title: 'Battle invite',
          body: `${actor} invited you to a battle.`,
          path: notice.inBattle ? battlePath(notice.battleToken) : battleInvitePath(notice.invite),
        }
      if (notice.refereed)
        return { title: 'New battle', body: `${actor} set up a battle for you and is refereeing it.`, path: battlePath(notice.battleToken) }
      return {
        title: 'New battle',
        body: `${actor} started ${notice.sealedEvent ? 'a sealed-roster battle' : 'a battle'} with you.`,
        path: battlePath(notice.battleToken),
      }
    case 'friend-requested':
      return { title: 'Friend request', body: `${actor} wants to be friends.`, path: '/friends' }
    case 'friend-accepted':
      return { title: 'New friend', body: `${actor} is now your friend.`, path: '/friends' }
    case 'sealed-event-entry-requested':
    case 'sealed-event-entry-accepted':
    case 'sealed-event-entry-added':
    case 'sealed-event-entry-rejected':
    case 'sealed-event-roster-reseal':
    case 'sealed-event-revealed':
    case 'sealed-event-roster-unsealed':
    case 'sealed-event-roster-reminder':
    case 'sealed-event-battlefield-set':
    case 'sealed-event-battlefield-cleared': {
      if (!names.sealedEvent) return null
      const body = {
        'sealed-event-entry-requested': `${actor} requested to join. Review their entry.`,
        'sealed-event-entry-accepted': 'The organizer accepted your entry.',
        'sealed-event-entry-added': `${actor} added you as a player. Seal your list.`,
        'sealed-event-entry-rejected': 'The organizer declined your entry.',
        'sealed-event-roster-reseal': 'Your sealed list was cleared after a size or team change. Seal a replacement.',
        'sealed-event-revealed': 'The rosters are out. Start your battles.',
        'sealed-event-roster-unsealed': 'The organizer unsealed your roster. Seal a replacement.',
        // The recipient's timezone is unknown here, so the deadline stays on the page they open.
        'sealed-event-roster-reminder': 'Seal your list before the deadline.',
        'sealed-event-battlefield-set': 'The organizer set your battlefield. Take a look before the game.',
        'sealed-event-battlefield-cleared': 'The organizer cleared your battlefield, so you’ll choose it at the table.',
      }[notice.kind]
      return { title: names.sealedEvent, body, path: sealedEventPath(notice) }
    }
    case 'sealed-event-round-paired':
      if (!names.sealedEvent) return null
      return { title: names.sealedEvent, body: `Round ${notice.round} is paired. See your table.`, path: sealedEventPath(notice) }
    case 'sealed-event-team-picks':
      if (!names.sealedEvent) return null
      return {
        title: names.sealedEvent,
        body: notice.seated
          ? `Round ${notice.round}: your team’s games are paired. See your table.`
          : `Round ${notice.round}: both teams have chosen. Make your team’s next pick.`,
        path: sealedEventPath(notice),
      }
    case 'group-member-requested':
    case 'group-member-accepted':
      if (!names.group) return null
      return {
        title: names.group,
        body:
          notice.kind === 'group-member-requested' ? `${actor} asked to join. Let them in from the group page.` : 'You’re in the group.',
        path: `/groups/${encodeURIComponent(notice.groupToken)}`,
      }
    case 'group-league-deadline-reminder':
      if (!names.group) return null
      return {
        title: names.group,
        // As with the seal reminder, the deadline itself stays on the page, in the recipient's own timezone.
        body: `Round ${notice.round} of the league ends soon. Finish your game before the deadline.`,
        path: `/groups/${encodeURIComponent(notice.groupToken)}?tab=league`,
      }
    case 'group-league-round-finished':
      if (!names.group) return null
      return {
        title: names.group,
        body: `Round ${notice.round} of the league is finished. Start the next one.`,
        path: `/groups/${encodeURIComponent(notice.groupToken)}?tab=league`,
      }
    case 'group-league-round':
      if (!names.group) return null
      return {
        title: names.group,
        body: notice.ready
          ? `Round ${notice.round}: both lists are out. You can start your game.`
          : `Round ${notice.round} of the league is paired. See who you play.`,
        path: `/groups/${encodeURIComponent(notice.groupToken)}?tab=league`,
      }
    case 'group-league-complete':
      if (!names.group) return null
      return {
        title: names.group,
        body: 'Every league game is played. See who won and the final table.',
        path: `/groups/${encodeURIComponent(notice.groupToken)}?tab=league`,
      }
    case 'roster-points-changed':
      return rosterPointsMessage(notice.rosters, notice.count)
    case 'roster-units-to-reselect':
      return reselectMessage(notice.rosters, notice.count)
    case 'roster-not-legal':
      return notLegalMessage(notice.rosters, notice.count)
  }
}

// As the reselect notice, it says what the list shows and leaves the fix to the player.
function notLegalMessage(rosters: readonly { id: string; name: string; reason: string }[], count: number): NoticeMessage | null {
  const [only] = rosters
  if (!only) return null
  if (count === 1)
    return {
      title: 'List no longer legal',
      body: `${only.name} is no longer legal, at the same points. ${sentence(only.reason)}`,
      path: `/rosters/${encodeURIComponent(only.id)}`,
    }
  const named = rosters.map((roster) => `${roster.name} (${roster.reason})`)
  const rest = count - named.length
  return {
    title: 'Lists no longer legal',
    body: `${count} of your lists are no longer legal, at the same points: ${named.join(', ')}${rest ? `, and ${rest} more` : ''}.`,
    path: '/rosters',
  }
}

const sentence = (reason: string) => (/[.!?]$/.test(reason) ? reason : `${reason}.`)

type KeptUnits = { name: string; units: readonly { name: string; count: number }[]; count: number }

/** Copies counted, as "Captain, Hellblasters ×2 and 1 more". */
function keptUnitNames({ units, count }: KeptUnits) {
  const named = units.map((unit) => (unit.count > 1 ? `${unit.name} ×${unit.count}` : unit.name))
  const rest = count - units.reduce((total, unit) => total + unit.count, 0)
  const said = rest > 0 ? [...named, `${rest} more`] : named
  return said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said.at(-1)}` : said.join('')
}

// It says what the list shows and leaves what to do with each unit to the player.
function reselectMessage(rosters: readonly (KeptUnits & { id: string })[], count: number): NoticeMessage | null {
  const [only] = rosters
  if (!only) return null
  const marked = 'They’re marked to reselect their options.'
  if (count === 1)
    return {
      title: 'Units to reselect',
      body:
        only.count === 1
          ? `${only.name} keeps ${keptUnitNames(only)} as last built, at the same points. It’s marked to reselect its options.`
          : `${only.name} keeps ${only.count} units as last built, at the same points: ${keptUnitNames(only)}. ${marked}`,
      path: `/rosters/${encodeURIComponent(only.id)}`,
    }
  const named = rosters.map((roster) => `${roster.name} (${keptUnitNames(roster)})`)
  const rest = count - named.length
  return {
    title: 'Units to reselect',
    body: `${count} of your lists keep units as last built, at the same points: ${named.join(', ')}${rest ? `, and ${rest} more` : ''}. ${marked}`,
    path: '/rosters',
  }
}

type RosterPointsChange = { name: string; from: number; to: number }

function rosterPointsMessage(rosters: readonly (RosterPointsChange & { id: string })[], count: number): NoticeMessage | null {
  const [only] = rosters
  if (!only) return null
  const change = ({ from, to }: RosterPointsChange) => `${to > from ? '+' : '−'}${Math.abs(to - from)} pts`
  if (count === 1)
    return {
      title: 'Points update',
      body: `${only.name} is now ${only.to.toLocaleString('en')} pts (${change(only)}).`,
      path: `/rosters/${encodeURIComponent(only.id)}`,
    }
  const named = rosters.map((roster) => `${roster.name} (${change(roster)})`)
  const rest = count - named.length
  return {
    title: 'Points update',
    body: `${count} of your lists changed: ${named.join(', ')}${rest ? `, and ${rest} more` : ''}.`,
    path: '/rosters',
  }
}

const battlePath = (battleToken: string) => `/battles/${encodeURIComponent(battleToken)}`

export function battleInvitePath(invite: string) {
  return `/battles/join/${encodeURIComponent(invite)}`
}

function sealedEventPath(notice: { sealedEventToken: string; eventToken?: string }) {
  const query = notice.eventToken ? `?event=${encodeURIComponent(notice.eventToken)}` : ''
  return `/tournaments/${encodeURIComponent(notice.sealedEventToken)}${query}`
}
