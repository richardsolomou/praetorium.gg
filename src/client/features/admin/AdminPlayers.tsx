import { posthog } from 'posthog-js'
import { Fragment, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronsUpDown, Copy, Ellipsis, Eye, Trash2, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { AdminUser, AdminUserSort } from '../../../admin'
import { deleteUserAsAdmin } from '../../functions'
import { authClient } from '../../authClient'
import { TimeAgo } from '../../components/TimeAgo'
import { adminUsersQuery, refreshAdminQueries } from '../../queries'
import { countLabel, formatList } from '../../text'
import { useCopyText } from '../../useCopyText'
import { useSettled } from '../../useSettled'
import { uniqueBy } from '../../../core/collections'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { LoadMore } from '../../components/LoadMore'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../../components/Menu'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { Problem } from '../../components/Problem'
import { SearchField } from '../../components/SearchField'
import { nameColour } from '../../playerName'
import {
  type AdminListSearch,
  type AdminSearch,
  DEFAULT_SORT,
  keepAdminListSearch,
  startsDescending,
  useAdminListSearch,
} from './adminSearch'

const COLUMNS: { sort: AdminUserSort; label: string }[] = [
  { sort: 'name', label: 'Name' },
  { sort: 'seen', label: 'Last seen' },
  { sort: 'joined', label: 'Joined' },
]

/** The headings line up with the rows' columns from `sm`; on a phone they are one row of sort buttons. */
const GRID =
  'sm:grid sm:grid-cols-[minmax(0,1fr)_7rem_7rem_8.5rem] sm:items-center sm:gap-x-4 xl:grid-cols-[minmax(0,5fr)_1fr_1fr_2fr_2fr_8.5rem] xl:gap-x-8'

export function AdminPlayers({
  currentUserId,
  address,
  onSearch: onAddress,
}: {
  currentUserId: string
  address: AdminSearch
  onSearch: (next: AdminListSearch) => void
}) {
  const queryClient = useQueryClient()
  const search = useAdminListSearch(address)
  const onSearch = (change: AdminListSearch) => {
    const next = { ...search, ...change }
    keepAdminListSearch(next)
    onAddress(next)
  }
  const query = useSettled(search.q?.trim() ?? '')
  const sort = search.sort ?? DEFAULT_SORT
  const descending = search.order ? search.order === 'desc' : startsDescending(sort)
  const players = useInfiniteQuery(adminUsersQuery({ query, sort, descending }))
  // Someone joining between two pages moves the last player of one onto the next.
  const listed = uniqueBy(players.data?.pages.flatMap((page) => page.users) ?? [], (user) => user.id)
  const total = players.data?.pages[0]?.total
  const [deleting, setDeleting] = useState<AdminUser>()
  const viewAs = useMutation({
    mutationFn: async (user: AdminUser) => {
      const result = await authClient.admin.impersonateUser({ userId: user.id })
      if (result.error) throw new Error(result.error.message || `Could not view Praetorium as ${user.name}.`)
    },
    onSuccess: () => {
      posthog.capture('admin_impersonation_started')
      window.location.assign('/')
    },
  })
  const remove = useMutation({
    mutationFn: (user: AdminUser) => deleteUserAsAdmin({ data: { userId: user.id } }),
    onSuccess: async () => {
      await refreshAdminQueries(queryClient)
      setDeleting(undefined)
    },
  })
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <SearchField
          className="min-w-0 flex-1 sm:max-w-md"
          value={search.q ?? ''}
          onChange={(value) => onSearch({ q: value || undefined })}
          placeholder="Name or email"
          label="Search players"
          clearLabel="Empty the search"
          maxLength={100}
        />
        {/* Above the list, because more players load before its end can be reached. */}
        {total ? <p className="readout shrink-0 text-sm text-dim">{countLabel(total, 'player')}</p> : null}
      </div>
      {viewAs.error ? <Problem error={viewAs.error} /> : null}
      <div>
        <fieldset aria-label="Sort players" className={cn('flex items-center gap-4', GRID)}>
          {COLUMNS.map((column) => {
            const current = column.sort === sort
            const Arrow = current ? (descending ? ArrowDown : ArrowUp) : ChevronsUpDown
            return (
              <Fragment key={column.sort}>
                <button
                  type="button"
                  aria-pressed={current}
                  aria-label={current ? `${column.label}, ${descending ? 'descending' : 'ascending'}` : column.label}
                  className="flex h-9 items-center gap-1 text-left text-sm text-dim hover:text-bone aria-pressed:font-semibold aria-pressed:text-bone"
                  onClick={() => {
                    const next = current ? !descending : startsDescending(column.sort)
                    onSearch({
                      sort: column.sort === DEFAULT_SORT ? undefined : column.sort,
                      order: next === startsDescending(column.sort) ? undefined : next ? 'desc' : 'asc',
                    })
                  }}
                >
                  {column.label}
                  <Arrow className={cn('size-3.5', current ? 'text-parchment' : 'text-faint')} aria-hidden />
                </button>
                {/* Counted after a page of players is chosen, so the list cannot be sorted by them. */}
                {column.sort === 'name' ? (
                  <>
                    <span className="text-right text-sm text-dim max-xl:hidden">Rosters</span>
                    <span className="text-right text-sm text-dim max-xl:hidden">Battles</span>
                  </>
                ) : null}
              </Fragment>
            )
          })}
        </fieldset>
        <ul aria-label="Players" aria-busy={players.isPending} className="divide-y divide-edge border-y border-edge">
          {players.isPending
            ? Array.from({ length: 5 }, (_, index) => (
                <li key={index} aria-hidden className="py-3">
                  <Skeleton className="h-9 w-full" />
                </li>
              ))
            : listed.map((user) => (
                <PlayerRow
                  key={user.id}
                  user={user}
                  sort={sort}
                  current={user.id === currentUserId}
                  opening={viewAs.variables?.id === user.id && (viewAs.isPending || viewAs.isSuccess)}
                  disabled={viewAs.isPending || viewAs.isSuccess}
                  onViewAs={() => viewAs.mutate(user)}
                  onDelete={() => setDeleting(user)}
                />
              ))}
          {players.isSuccess && !listed.length ? (
            <li className="py-8 text-center text-sm text-dim">No players match this search.</li>
          ) : null}
        </ul>
      </div>
      {players.hasNextPage ? (
        <LoadMore loading={players.isFetchingNextPage} onLoad={() => void players.fetchNextPage()} className="w-full">
          Show more players
        </LoadMore>
      ) : null}
      {players.error ? <Problem error={players.error} /> : null}
      {deleting ? (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          description={deletionImpact(deleting)}
          cancel="Keep account"
          confirm="Delete account"
          pendingLabel="Deleting…"
          destructive
          uncaptured
          pending={remove.isPending}
          error={remove.error}
          onClose={() => {
            remove.reset()
            setDeleting(undefined)
          }}
          onConfirm={() => remove.mutate(deleting)}
        />
      ) : null}
    </div>
  )
}

function PlayerRow({
  user,
  sort,
  current,
  opening,
  disabled,
  onViewAs,
  onDelete,
}: {
  user: AdminUser
  /** A phone has room for one date, the one the list is sorted by. */
  sort: AdminUserSort
  current: boolean
  opening: boolean
  disabled: boolean
  onViewAs: () => void
  onDelete: () => void
}) {
  const { copy } = useCopyText()
  const isAdmin = user.role === 'admin'
  const seen = user.lastSeenAt ? <TimeAgo at={user.lastSeenAt} /> : 'Never'
  const joined = <TimeAgo at={user.createdAt} />
  return (
    <li className={cn('flex items-center gap-3 py-2.5', GRID)}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <PlayerAvatar name={user.name} image={user.image} className="size-9 shrink-0 text-2xs" />
        <div className="min-w-0">
          <p className="flex min-w-0 items-center gap-2 text-sm">
            <span className="truncate font-semibold" style={nameColour(user)}>
              {user.name}
            </span>
            {current ? (
              <span className="chip shrink-0">You</span>
            ) : isAdmin ? (
              <span className="chip shrink-0 text-admin">Admin</span>
            ) : null}
          </p>
          <p className="truncate text-xs text-dim">{user.email}</p>
          <p className="readout truncate text-xs text-faint sm:hidden">
            {sort === 'joined' ? <>Joined {joined}</> : user.lastSeenAt ? <>Seen {seen}</> : 'Never seen'}
          </p>
          <p className="readout truncate text-xs text-faint xl:hidden">
            {countLabel(user.rosterCount, 'roster')} · {countLabel(user.battleCount, 'battle')}
          </p>
        </div>
      </div>
      <Count value={user.rosterCount} />
      <Count value={user.battleCount} />
      <p className={cn('readout text-sm max-sm:hidden', user.lastSeenAt ? 'text-dim' : 'text-faint')}>{seen}</p>
      <p className="readout text-sm text-dim max-sm:hidden">{joined}</p>
      <div className="flex shrink-0 items-center justify-end gap-1">
        {/* The server refuses to open or delete an administrator's account. */}
        {isAdmin ? null : (
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={disabled}
            aria-label={`View as ${user.name}`}
            onClick={onViewAs}
          >
            <Eye /> {opening ? 'Opening…' : 'View as'}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="shrink-0" aria-label={`More for ${user.name}`} />}>
            <Ellipsis />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48" uncaptured>
            <DropdownMenuItem render={<Link to="/users/$userId" params={{ userId: user.id }} />}>
              <UserRound /> Public profile
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={async () => {
                if (await copy(user.email, { failure: 'Copy failed', operation: 'admin_copy' })) toast('Email copied')
                else toast.error('Could not copy the email.')
              }}
            >
              <Copy /> Copy email
            </DropdownMenuItem>
            {isAdmin ? null : (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={onDelete}>
                  <Trash2 /> Delete account
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  )
}

/** A column from `xl`; narrower, the counts are a line under the email. */
function Count({ value }: { value: number }) {
  return <p className={cn('readout text-right text-sm max-xl:hidden', value ? 'text-dim' : 'text-faint')}>{value.toLocaleString()}</p>
}

function deletionImpact(user: AdminUser) {
  const parts = [
    user.rosterCount ? countLabel(user.rosterCount, 'roster') : '',
    user.battleCount ? countLabel(user.battleCount, 'battle') : '',
  ].filter(Boolean)
  const deletes = parts.length ? `Deletes the account, ${formatList(parts)}.` : 'Deletes the account.'
  const shared = user.battleCount ? ' Battles are removed for every player in them.' : ''
  return `${deletes}${shared} This cannot be undone.`
}
