import { posthog } from 'posthog-js'
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Copy, Ellipsis, Eye, Trash2, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { AdminUser, AdminUserSort } from '../../../admin'
import { deleteUserAsAdmin } from '../../functions'
import { authClient } from '../../authClient'
import { useDateFormatting } from '../../dates'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/Select'
import { nameColour } from '../../playerName'
import { type AdminSearch, DEFAULT_SORT } from './adminSearch'

const SORTS: { value: AdminUserSort; label: string }[] = [
  { value: 'joined', label: 'Newest first' },
  { value: 'seen', label: 'Last seen first' },
  { value: 'name', label: 'Name' },
]

export function AdminPlayers({
  currentUserId,
  search,
  onSearch,
}: {
  currentUserId: string
  search: AdminSearch
  onSearch: (change: Omit<AdminSearch, 'tab'>) => void
}) {
  const queryClient = useQueryClient()
  const query = useSettled(search.q?.trim() ?? '')
  const sort = search.sort ?? DEFAULT_SORT
  const players = useInfiniteQuery(adminUsersQuery({ query, sort }))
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
      <div className="flex items-center gap-2">
        <SearchField
          className="min-w-0 flex-1 sm:max-w-md"
          value={search.q ?? ''}
          onChange={(value) => onSearch({ q: value || undefined })}
          placeholder="Name or email"
          label="Search players"
          clearLabel="Empty the search"
          maxLength={100}
        />
        <Select
          value={sort}
          items={SORTS}
          onValueChange={(value: AdminUserSort | null) => value && onSearch({ sort: value === DEFAULT_SORT ? undefined : value })}
        >
          <SelectTrigger aria-label="Sort players" className="shrink-0 sm:ml-auto">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORTS.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {viewAs.error ? <Problem error={viewAs.error} /> : null}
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
                current={user.id === currentUserId}
                opening={viewAs.variables?.id === user.id && (viewAs.isPending || viewAs.isSuccess)}
                disabled={viewAs.isPending || viewAs.isSuccess}
                onViewAs={() => viewAs.mutate(user)}
                onDelete={() => setDeleting(user)}
              />
            ))}
        {players.isSuccess && !listed.length ? <li className="py-8 text-center text-sm text-dim">No players match this search.</li> : null}
      </ul>
      {total ? <p className="readout text-sm text-dim">{countLabel(total, 'player')}</p> : null}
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
  current,
  opening,
  disabled,
  onViewAs,
  onDelete,
}: {
  user: AdminUser
  current: boolean
  opening: boolean
  disabled: boolean
  onViewAs: () => void
  onDelete: () => void
}) {
  const dates = useDateFormatting()
  const { copy } = useCopyText()
  const isAdmin = user.role === 'admin'
  const seen = user.lastSeenAt ? `Seen ${dates.date(user.lastSeenAt)}` : 'Never seen'
  return (
    <li className="flex items-center gap-3 py-2.5">
      <PlayerAvatar name={user.name} image={user.image} className="size-9 shrink-0 text-2xs" />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2 text-sm">
          <span className="truncate font-semibold" style={nameColour(user)}>
            {user.name}
          </span>
          {current ? <span className="chip shrink-0">You</span> : isAdmin ? <span className="chip shrink-0 text-admin">Admin</span> : null}
        </p>
        <p className="truncate text-xs text-dim">{user.email}</p>
        <p className="readout truncate text-xs text-faint sm:hidden">{seen}</p>
      </div>
      <p className="readout w-32 shrink-0 text-xs text-dim max-sm:hidden">
        <span className="block">{seen}</span>
        <span className="block text-faint">Joined {dates.date(user.createdAt)}</span>
      </p>
      {/* The server refuses to open or delete an administrator's account. */}
      {isAdmin ? null : (
        <Button variant="outline" size="sm" className="shrink-0" disabled={disabled} aria-label={`View as ${user.name}`} onClick={onViewAs}>
          <Eye /> {opening ? 'Opening…' : 'View as'}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="shrink-0" aria-label={`More for ${user.name}`} />}>
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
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
    </li>
  )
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
