import { useQuery } from '@tanstack/react-query'
import { Link, Outlet, useLocation, useParams } from '@tanstack/react-router'
import { UserPlus } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { buttonClass } from '../../components/buttonClass'
import { meQuery } from '../../queries'
import { GuideHelp } from '../onboarding/GuideHelp'
import { FriendRequests } from './FriendRequests'
import { NewGroupButton } from './PickFriends'
import { PlayedWith, usePlayedWith } from './PlayedWith'

/** From a desktop's width the list and whoever is open fill the window side by side, each scrolling on its own. */
export function FriendsLayout() {
  const { data: me } = useQuery(meQuery())
  const { token, userId } = useParams({ strict: false })
  const shown = token ?? userId
  // The address moves before the page does, so the row pressed is marked at once.
  const opening = useLocation({ select: ({ pathname }) => /^\/(?:friends|groups)\/([^/]+)/.exec(pathname)?.[1] })
  const empty = !usePlayedWith().length
  if (!me) return <Outlet />
  const Title = shown ? 'p' : 'h1'
  return (
    <div data-friends-layout className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[22rem_minmax(0,1fr)] lg:grid-rows-1">
      <aside
        aria-label="Friends & groups"
        className={cn('flex min-h-0 min-w-0 flex-col lg:border-r lg:border-edge', shown && 'max-lg:hidden')}
      >
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-edge bg-masthead px-3 py-4 sm:px-4 lg:h-18 lg:py-0">
          <div className="flex items-center gap-1">
            <Title className="font-display text-3xl leading-tight font-bold normal-case lg:text-xl">Friends & groups</Title>
            <GuideHelp task="group">Group guide</GuideHelp>
          </div>
          <div className="flex items-center gap-1">
            <NewGroupButton variant="outline" />
            <Link
              to="/friends"
              aria-label="Add a friend"
              title="Add a friend"
              className={buttonClass({ variant: 'ghost', size: 'icon-sm', className: 'max-lg:hidden' })}
            >
              <UserPlus />
            </Link>
          </div>
        </header>
        <div className="min-h-0 flex-1 px-(--gutter) [--gutter:--spacing(3)] sm:px-4 lg:overflow-y-auto lg:overscroll-contain lg:p-0 lg:[--phone-bleed:--spacing(4)]">
          <FriendRequests />
          <section data-onboarding="friend-list">
            {empty ? (
              <p className="py-3 text-sm text-dim lg:px-4">
                No friends yet. Find someone by name, or send an invite link to someone new to Praetorium.
              </p>
            ) : (
              <PlayedWith current={opening && decodeURIComponent(opening)} />
            )}
          </section>
        </div>
      </aside>
      {/* Keyed, so each opens at its top with nothing left from the last one. */}
      <div key={shown} className="flex min-w-0 flex-1 flex-col lg:overflow-y-auto lg:overscroll-contain [&>main]:flex-1">
        <Outlet />
      </div>
    </div>
  )
}

/** The bar over whoever is open, which stays put while their battles scroll beside the list. */
export function ConversationHeader({
  title,
  media,
  actions,
  children,
}: {
  title: string
  media: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-edge bg-masthead px-3 py-3 sm:px-4 lg:sticky lg:top-0 lg:z-20 lg:min-h-18 lg:px-6 lg:py-2">
      {media}
      <div className="min-w-0 flex-1">
        <h1 className="line-clamp-2 font-display text-xl leading-tight font-bold normal-case">{title}</h1>
        {children}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  )
}

export function ConversationContent({ children }: { children: ReactNode }) {
  return <div className="w-full space-y-8 px-(--gutter) pt-4 pb-8 [--gutter:--spacing(3)] sm:px-4 lg:px-6">{children}</div>
}
