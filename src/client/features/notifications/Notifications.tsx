import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useRouterState } from '@tanstack/react-router'
import { Bell, X } from 'lucide-react'
import { posthog } from 'posthog-js'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { TimeAgo } from '../../components/TimeAgo'
import { deleteNotices, markNoticesRead } from '../../functions'
import { supportsNativeNotices, syncNativeNotices } from '../../nativeBridge'
import { NOTICE_ID, NOTICES_PER_USER } from '../../../core/notificationConfig'
import { type QueryData, deletedNoticeIdsQuery, noticesQuery } from '../../queries'
import { countLabel } from '../../text'
import { NotificationsOffer } from './NotificationsOffer'
import { type Outstanding, pressing, toldAsToDo, useOutstanding } from './outstanding'
import { ToDoList } from './ToDoList'
import { useHydrated } from '../../useClientValue'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../../components/Popover'
import { fadeY } from '../../scrollEdges'

type Notices = QueryData<typeof noticesQuery>

/** News alone, past what the to-do list already says. */
const newsIn = (notices: Notices | undefined, outstanding: Outstanding) =>
  notices?.filter((notice) => !toldAsToDo(outstanding, notice)) ?? []

const FRIENDS_PATH = /^\/(?:friends|groups)(?:\/|$)/

/** Those that open Friends or somebody in it, by the page they open. */
export function useUnreadFriendPaths(enabled = true): readonly string[] {
  const hydrated = useHydrated()
  const { data } = useQuery({ ...noticesQuery(), enabled })
  if (!hydrated || !data) return []
  return data.flatMap(({ read, path }) => {
    const { pathname } = new URL(path, 'https://praetorium.gg')
    return !read && FRIENDS_PATH.test(pathname) ? [pathname] : []
  })
}

/** The router reads a link's search apart from its path. */
function linkTo(path: string) {
  const url = new URL(path, 'https://praetorium.gg')
  return { to: url.pathname, search: Object.fromEntries(url.searchParams) }
}

const { queryKey } = noticesQuery()
const NOTICE_CHANGE = ['notice-change']

/** Waits for the last of several quick changes, as an earlier refetch would bring back a notice still being deleted. */
const refetchNotices = (queryClient: QueryClient) =>
  queryClient.isMutating({ mutationKey: NOTICE_CHANGE }) > 1 ? undefined : queryClient.invalidateQueries({ queryKey })

/** The server's signal then refreshes every other device. */
function useMarkRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: NOTICE_CHANGE,
    mutationFn: (ids: string[]) => markNoticesRead({ data: { ids } }),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey })
      const read = new Set(ids)
      queryClient.setQueryData<Notices>(queryKey, (notices) =>
        notices?.map((notice) => (read.has(notice.id) ? { ...notice, read: true } : notice)),
      )
    },
    onSettled: () => refetchNotices(queryClient),
  })
}

function useDeleteNotices() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: NOTICE_CHANGE,
    mutationFn: (ids: string[]) => deleteNotices({ data: { ids } }),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey })
      const deleted = new Set(ids)
      queryClient.setQueryData<Notices>(queryKey, (notices) => notices?.filter((notice) => !deleted.has(notice.id)))
    },
    onSettled: () => refetchNotices(queryClient),
  })
}

/** What a press removes takes the focus with it, so it moves on to the next notice, or the panel once none is left. */
function focusPast(removed: HTMLElement) {
  const row = removed.closest('li')
  const next = (row?.nextElementSibling ?? row?.previousElementSibling)?.querySelector<HTMLElement>('[data-delete-notice]')
  const panel = removed.closest<HTMLElement>('[data-slot="popover-content"], [role="dialog"]')
  ;(next ?? panel)?.focus({ preventScroll: true })
}

/** Reads the notices about something still to do, for the row that opens it. */
export function useReadAnnounced() {
  const { data: notices } = useQuery(noticesQuery())
  const markRead = useMarkRead()
  return (about: (notice: Notices[number]) => boolean) => {
    const announced = notices?.filter((notice) => !notice.read && about(notice)).map((notice) => notice.id) ?? []
    if (announced.length) markRead.mutate(announced)
  }
}

function NoticeList({ outstanding, onOpen }: { outstanding: Outstanding; onOpen: () => void }) {
  const { data, isPending, isError, refetch } = useQuery(noticesQuery())
  const notices = newsIn(data, outstanding)
  const markRead = useMarkRead()
  const deleteNotice = useDeleteNotices()
  const hydrated = useHydrated()
  if (isPending) return <p className="px-3 py-6 text-center text-sm text-dim">Loading notifications…</p>
  if (isError)
    return (
      <div className="flex flex-col items-center gap-2 px-3 py-6 text-center text-sm text-dim">
        <p>Your notifications didn’t load.</p>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    )
  const toDo = outstanding.due.length + outstanding.friendRequests.length + outstanding.changedRosters > 0
  // Under something to do, saying that nothing is new would contradict it.
  if (!notices.length && toDo) return null
  if (!notices.length)
    return (
      <div className="px-3 py-6 text-center text-sm text-dim">
        <p className="font-semibold text-bone">Nothing new</p>
        <p className="mt-1 text-balance">Friend requests, new battles, and news from your groups show up here.</p>
      </div>
    )
  return (
    <>
      {toDo ? <h3 className="px-3 pt-2.5 pb-1 text-xs font-bold text-dim">News</h3> : null}
      <ul data-notice-list className="divide-y divide-edge">
        {notices.map((notice) => (
          <li key={notice.id} className="flex items-start bleed-px-3 transition-colors hover:bg-raised">
            <Link
              {...linkTo(notice.path)}
              data-notice={notice.read ? 'read' : 'unread'}
              // Capture, because a link into another phone tab is taken over before the router's own click handler runs.
              onClickCapture={() => {
                posthog.capture('notice_opened', { kind: notice.kind, unread: !notice.read })
                if (!notice.read) markRead.mutate([notice.id])
                onOpen()
              }}
              className="flex min-w-0 flex-1 gap-2.5 py-2.5 focus-visible:bg-raised"
            >
              <span
                aria-hidden
                className={`mt-1.5 size-2 shrink-0 rounded-full ${notice.read ? 'border border-runner-hi' : 'bg-unread'}`}
              />
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm font-semibold ${notice.read ? 'text-dim' : 'text-bone'}`}>
                  {notice.read ? null : <span className="sr-only">Unread: </span>}
                  {notice.title}
                </span>
                <span className={`block text-sm leading-snug text-pretty ${notice.read ? 'text-faint' : 'text-dim'}`}>{notice.body}</span>
                {/* Relative time depends on the clock, so it waits for the browser rather than mismatch the server's frame. */}
                {hydrated ? (
                  <span className="mt-0.5 block text-xs text-faint">
                    <TimeAgo at={notice.at} />
                  </span>
                ) : null}
              </span>
            </Link>
            <Button
              variant="ghost"
              size="icon"
              data-delete-notice
              className="my-1 -mr-2 size-9 shrink-0 text-faint hover:text-bone max-sm:size-11"
              aria-label={`Delete notification: ${notice.title}, ${notice.body}`}
              onClick={({ currentTarget }) => {
                focusPast(currentTarget)
                deleteNotice.mutate([notice.id])
              }}
            >
              <X aria-hidden className="size-4" />
            </Button>
          </li>
        ))}
      </ul>
    </>
  )
}

/**
 * A push opens its page with the notice as `notice`, and reading or deleting one on any device clears the delivered pushes
 * and icon badge. A friend's or group's page shows what its notices are about, so being on it reads them.
 */
export function NoticeSync() {
  const { data: notices } = useQuery(noticesQuery())
  const native = supportsNativeNotices()
  const { data: deleted } = useQuery({ ...deletedNoticeIdsQuery(), enabled: native })
  const markRead = useMarkRead()
  const opened = useRouterState({ select: (state) => (state.location.search as Record<string, unknown>).notice })
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const marked = useRef(new Set<string>())
  useEffect(() => {
    const id = typeof opened === 'number' || typeof opened === 'string' ? String(opened) : null
    if (!id || !NOTICE_ID.test(id) || marked.current.has(id)) return
    marked.current.add(id)
    markRead.mutate([id])
  }, [opened, markRead])
  useEffect(() => {
    if (!notices || !FRIENDS_PATH.test(pathname)) return
    const seen = notices.flatMap(({ id, read, path }) =>
      !read && !marked.current.has(id) && new URL(path, 'https://praetorium.gg').pathname === pathname ? [id] : [],
    )
    if (!seen.length) return
    for (const id of seen) marked.current.add(id)
    markRead.mutate(seen)
  }, [notices, pathname, markRead])
  useEffect(() => {
    if (!native || !notices) return
    // The two reads can overlap for a moment, and the shell refuses more ids than a player keeps notices.
    const done = new Set([...(deleted ?? []), ...notices.filter((notice) => notice.read).map((notice) => notice.id)])
    syncNativeNotices([...done].slice(0, NOTICES_PER_USER), notices.filter((notice) => !notice.read).length)
  }, [native, notices, deleted])
  return null
}

function NewsActions({ outstanding }: { outstanding: Outstanding }) {
  const { data } = useQuery(noticesQuery())
  const notices = newsIn(data, outstanding)
  const markRead = useMarkRead()
  const deleteAll = useDeleteNotices()
  const unread = notices.filter((notice) => !notice.read).map((notice) => notice.id)
  if (!notices.length) return null
  return (
    <div className="flex shrink-0 items-center">
      {unread.length ? (
        <Button variant="ghost" size="xs" className="text-dim hover:text-bone" onClick={() => markRead.mutate(unread)}>
          Mark all read
        </Button>
      ) : null}
      <Button
        variant="ghost"
        size="xs"
        className="text-dim hover:text-bone"
        onClick={({ currentTarget }) => {
          focusPast(currentTarget)
          deleteAll.mutate(notices.map((notice) => notice.id))
        }}
      >
        Clear all
      </Button>
    </div>
  )
}

export function NotificationsButton({
  side = 'bottom',
  className = '',
}: {
  /** Where the panel opens from the bell; above it at the foot of the desktop rail. */
  side?: 'top' | 'bottom'
  className?: string
}) {
  const [open, setOpen] = useState(false)
  // Said once hydrated, so the browser's first frame matches the server's; `NavigationReads` asks for it.
  const hydrated = useHydrated()
  const { outstanding } = useOutstanding(false)
  const { data: notices } = useQuery(noticesQuery())
  const readAnnounced = useReadAnnounced()
  const toDo = hydrated ? pressing(outstanding) : 0
  const unread = hydrated ? newsIn(notices, outstanding).filter((notice) => !notice.read).length : 0
  const waiting = toDo + unread
  const openToDo = (about: (notice: Notices[number]) => boolean) => {
    readAnnounced(about)
    setOpen(false)
  }
  return (
    <Popover sheet open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            data-notifications-button
            className={`shrink-0 text-dim hover:bg-raised hover:text-bone ${className}`}
            aria-label={['Notifications', toDo ? `${toDo} to do` : null, unread ? countLabel(unread, 'unread notification') : null]
              .filter(Boolean)
              .join(', ')}
          />
        }
      >
        <span className="relative flex">
          <Bell aria-hidden className="size-4.5" />
          {waiting ? (
            <span
              aria-hidden
              data-unread-notices
              className="absolute -top-2 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full border-2 border-void bg-unread px-0.5 font-mono text-3xs leading-none font-bold text-void tabular-nums box-content"
            >
              {waiting > 9 ? '9+' : waiting}
            </span>
          ) : null}
        </span>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align={side === 'top' ? 'start' : 'end'}
        sideOffset={6}
        className="w-[min(24rem,calc(100vw-1.5rem))] gap-0 overflow-hidden p-0"
      >
        <div className="flex items-center justify-between gap-2 border-b border-edge py-2 pr-2 pl-3">
          <PopoverTitle className="text-sm font-semibold text-bone">Notifications</PopoverTitle>
          <NewsActions outstanding={outstanding} />
        </div>
        <div ref={fadeY} className="max-h-[min(28rem,65dvh)] overflow-y-auto overscroll-contain">
          <NotificationsOffer />
          <ToDoList outstanding={outstanding} onOpen={openToDo} />
          <NoticeList outstanding={outstanding} onOpen={() => setOpen(false)} />
        </div>
      </PopoverContent>
    </Popover>
  )
}
