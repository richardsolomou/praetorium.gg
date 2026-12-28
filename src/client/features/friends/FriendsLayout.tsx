import { useQuery } from '@tanstack/react-query'
import { Link, Outlet, useLocation, useParams, useRouter } from '@tanstack/react-router'
import { ChevronLeft, Plus, UserPlus, Users } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { buttonClass } from '../../components/buttonClass'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/Menu'
import { meQuery } from '../../queries'
import { GuideHelp } from '../onboarding/GuideHelp'
import { advanceOnboarding } from '../onboarding/onboarding'
import { AddFriendDialog } from './AddFriend'
import { FriendRequests } from './FriendRequests'
import { NewGroupDialog } from './PickFriends'
import { PlayedWith, usePlayedWith } from './PlayedWith'

/** From a desktop's width the list and whoever is open fill the window side by side, each scrolling on its own. */
export function FriendsLayout() {
  const { data: me } = useQuery(meQuery())
  const { token, userId } = useParams({ strict: false })
  const shown = token ?? userId
  // The address moves before the page does, so the row pressed is marked at once.
  const opening = useLocation({ select: ({ pathname }) => /^\/(?:friends|groups)\/([^/]+)/.exec(pathname)?.[1] })
  const { played, unplayed } = usePlayedWith()
  const empty = !played.length && !unplayed.length
  if (!me) return <Outlet />
  const Title = shown ? 'p' : 'h1'
  return (
    <div data-friends-layout className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[22rem_minmax(0,1fr)] lg:grid-rows-1">
      <aside
        aria-label="Friends & groups"
        className={cn('flex min-h-0 min-w-0 flex-col lg:border-r lg:border-edge', shown && 'max-lg:hidden')}
      >
        <header className="flex min-h-15 shrink-0 items-center gap-1.5 border-b border-edge bg-masthead px-3 py-2 sm:px-4 lg:h-18 lg:pr-3">
          <Title className="min-w-0 truncate font-display text-xl leading-tight font-bold whitespace-nowrap normal-case lg:text-lg">
            Friends & groups
          </Title>
          <span className="mr-auto shrink-0 max-sm:hidden">
            <GuideHelp task="group">Group guide</GuideHelp>
          </span>
          <AddMenu />
        </header>
        <div className="min-h-0 flex-1 px-(--gutter) [--gutter:--spacing(3)] sm:px-4 lg:overflow-y-auto lg:overscroll-contain lg:p-0 lg:[--phone-bleed:--spacing(4)]">
          <FriendRequests />
          <section data-onboarding="friend-list">
            {empty ? (
              <div className="flex items-start gap-1.5 py-3 lg:px-4">
                <p className="min-w-0 flex-1 text-sm text-dim">
                  No friends yet. Find someone by name, or send an invite link to someone new to Praetorium.
                </p>
                <span className="shrink-0 sm:hidden">
                  <GuideHelp task="group">Group guide</GuideHelp>
                </span>
              </div>
            ) : (
              <PlayedWith current={opening && decodeURIComponent(opening)} />
            )}
          </section>
        </div>
      </aside>
      {/* Keyed, so each opens at its top with nothing left from the last one. */}
      <div
        key={shown}
        data-conversation={shown ? '' : undefined}
        className="flex min-w-0 flex-1 flex-col lg:overflow-y-auto lg:overscroll-contain [&>main]:flex-1"
      >
        <Outlet />
      </div>
    </div>
  )
}

function AddMenu() {
  const [adding, setAdding] = useState(false)
  const [grouping, setGrouping] = useState(false)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              size="icon"
              aria-label="Add a friend or group"
              data-onboarding="create-group"
              className="shrink-0 max-sm:ml-auto"
            />
          }
        >
          <Plus />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem opens onClick={() => setAdding(true)}>
            <UserPlus /> Add a friend
          </DropdownMenuItem>
          <DropdownMenuItem
            opens
            onClick={() => {
              advanceOnboarding('group', 'group-start', 'group-create')
              setGrouping(true)
            }}
          >
            <Users /> New group
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AddFriendDialog open={adding} onOpenChange={setAdding} />
      <NewGroupDialog open={grouping} onOpenChange={setGrouping} />
    </>
  )
}

/**
 * The bar over whoever is open, which stays put while their battles scroll. Without the list beside it, it takes the place of the app's
 * own header, and `primary` is pinned over the tabs.
 */
export function ConversationHeader({
  title,
  media,
  primary,
  actions,
  children,
}: {
  title: string
  media: ReactNode
  primary?: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  const { data: me } = useQuery(meQuery())
  const router = useRouter()
  return (
    <header className="sticky top-(--app-header) z-20 flex min-h-16 items-center gap-3 border-b border-edge bg-masthead px-3 py-2 sm:px-4 lg:top-0 lg:min-h-18 lg:px-6">
      {me ? (
        <Link
          to="/friends"
          aria-label="Back to Friends & groups"
          className={buttonClass({ variant: 'ghost', size: 'icon', className: '-mr-1 -ml-2 lg:hidden in-data-[native-shell=true]:hidden' })}
          onClick={(event) => {
            if (!router.history.location.state.fromFriends) return
            // Back to the list where it was left, rather than a new one from the top.
            event.preventDefault()
            router.history.back()
          }}
        >
          <ChevronLeft className="size-5" />
        </Link>
      ) : null}
      {media}
      <div className="min-w-0 flex-1">
        <h1 className="truncate font-display text-xl leading-tight font-bold normal-case">{title}</h1>
        {children}
      </div>
      {primary ? (
        <div
          data-conversation-action
          className="shrink-0 max-lg:fixed max-lg:right-0 max-lg:bottom-0 max-lg:left-(--app-chrome-left) max-lg:border-t max-lg:border-edge max-lg:bg-sunken max-lg:px-3 max-lg:py-2 max-lg:*:h-11 max-lg:*:w-full"
        >
          {primary}
        </div>
      ) : null}
      {actions}
    </header>
  )
}

export function ConversationContent({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-(--gutter) pt-4 pb-8 [--gutter:--spacing(3)] sm:space-y-8 sm:px-4 max-lg:in-[main:has([data-conversation-action])]:pb-24 lg:px-6">
      {children}
    </div>
  )
}
