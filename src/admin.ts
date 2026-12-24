import type { BattleStatus } from './core/battle'
import type { LeaderboardHint } from './core/leaderboardCheck'

export type AdminUser = {
  id: string
  name: string
  email: string
  image: string | null
  colour: string | null
  role: 'admin' | 'user'
  emailVerified: boolean
  twoFactorEnabled: boolean
  createdAt: Date
  /** The latest sign-in or refresh of the player's own sessions, which refresh at most once a day. */
  lastSeenAt: Date | null
  rosterCount: number
  battleCount: number
  /** Sealed events the player organizes, which deleting the account removes. */
  sealedEventCount: number
  friendCount: number
  signInMethods: { providerId: string; linkedAt: Date }[]
}

/** Orders that need counts from the product database rather than an account column. */
const ADMIN_USER_COUNT_SORTS = ['rosters', 'battles', 'friends', 'sealedEvents'] as const
export type AdminUserCountSort = (typeof ADMIN_USER_COUNT_SORTS)[number]
export const ADMIN_USER_SORTS = ['name', 'email', 'joined', 'seen', ...ADMIN_USER_COUNT_SORTS] as const
export type AdminUserSort = (typeof ADMIN_USER_SORTS)[number]
export const isAdminUserCountSort = (sort: AdminUserSort): sort is AdminUserCountSort =>
  (ADMIN_USER_COUNT_SORTS as readonly string[]).includes(sort)
export const ADMIN_USER_ROLES = ['admin', 'user'] as const
export const ADMIN_USER_PAGE_SIZES = [10, 25, 50, 100] as const

export type AdminUsersRequest = {
  query: string
  /** Players holding any of these roles; empty keeps everyone. */
  role: AdminUser['role'][]
  sort: AdminUserSort
  descending: boolean
  page: number
  pageSize: number
}
export type AdminUserPage = {
  users: AdminUser[]
  total: number
  /** How many players each role holds under the search, whichever roles are chosen. */
  roles: Record<AdminUser['role'], number>
}

/** What an administrator did, as counted in analytics. */
export type AdminAction =
  | 'role-changed'
  | 'user-deleted'
  | 'session-revoked'
  | 'sessions-revoked'
  | 'password-reset-sent'
  | 'profile-renamed'
  | 'profile-image-removed'
  | 'collection-photo-removed'
  | 'collection-photo-kept'
  | 'verification-sent'
  | 'email-verified'
  | 'sign-in-method-unlinked'
  | 'connection-revoked'
  | 'battle-deleted'
  | 'battle-kept-off-leaderboard'
  | 'battle-put-back-on-leaderboard'
  | 'battle-marked-fine'
  | 'battle-checked-again'
  | 'player-kept-off-leaderboard'
  | 'player-put-back-on-leaderboard'

export type AdminSession = {
  id: string
  userAgent: string | null
  ipAddress: string | null
  createdAt: Date
  updatedAt: Date
  impersonatedBy: string | null
}

export type AdminConnection = {
  id: string
  clientId: string
  name: string
  scopes: string[]
  createdAt: Date
  /** When the app last called the MCP server, to within five minutes; null when it has not since this was recorded. */
  lastUsedAt: Date | null
}

/** Which administrator decided something and when; the name is null once their account is deleted. */
export type AdminDecision = { by: string | null; at: number }

/** A finished battle the leaderboard check found unusual, and why. */
export type AdminCheckedBattle = { battle: AdminBattle; hints: LeaderboardHint[] }
export const LEADERBOARD_CHECKS_PAGE_SIZE = 20

/** Everything kept off the leaderboard, latest first. */
export type AdminLeaderboardExclusions = {
  players: { id: string; name: string; image: string | null; colour: string | null; keptOff: AdminDecision }[]
  battles: AdminBattle[]
}

export type AdminBattle = {
  token: string
  createdAt: number
  lastActivity: number
  status: BattleStatus
  round: number
  players: { id: string; name: string; side: number }[]
  /** How a finished battle's score was entered by hand, which keeps it off the leaderboard without anyone deciding so. */
  byHand: 'as-played' | 'afterwards' | null
  /** Set while the battle itself is kept off the leaderboard, whatever is decided about its players. */
  keptOff: AdminDecision | null
  /** Set once judged fine, which leaves it out of the leaderboard check until a new reason applies. */
  judgedFine: AdminDecision | null
}
