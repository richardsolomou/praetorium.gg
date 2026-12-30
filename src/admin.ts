export type AdminUser = {
  id: string
  name: string
  email: string
  image: string | null
  colour: string | null
  role: 'admin' | 'user'
  createdAt: Date
  /** The latest sign-in or refresh of the player's own sessions, which refresh at most once a day. */
  lastSeenAt: Date | null
  rosterCount: number
  battleCount: number
}

/** Newest first, latest seen first, or by name. */
export const ADMIN_USER_SORTS = ['joined', 'seen', 'name'] as const
export type AdminUserSort = (typeof ADMIN_USER_SORTS)[number]
export const ADMIN_USERS_PAGE_SIZE = 25

export type AdminUsersRequest = { query: string; sort: AdminUserSort; page: number }
export type AdminUserPage = { users: AdminUser[]; total: number }

/** What an administrator did, as counted in analytics. */
export type AdminAction = 'user-deleted' | 'collection-photo-removed' | 'collection-photo-kept'
