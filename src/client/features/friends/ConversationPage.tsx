import { Link, useRouter } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { buttonClass } from '../../components/buttonClass'
import { meQuery } from '../../queries'

/** A friend's or a group's own page. On a phone it takes the place of the app's header, so its bar leads back to the list. */
export function ConversationPage({ children }: { children: ReactNode }) {
  const { data: me } = useQuery(meQuery())
  // Somebody signed out has no list to go back to, so they keep the app's header.
  return (
    <main data-conversation={me ? '' : undefined} className="w-full flex-1">
      {children}
    </main>
  )
}

/** The bar over whoever is open, which stays put while their battles scroll. On a phone `primary` is pinned over the tabs. */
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
    <header className="sticky top-(--app-header) z-20 border-b border-edge bg-masthead lg:top-0">
      <div className="mx-auto flex min-h-16 max-w-5xl items-center gap-3 px-3 py-2 sm:px-4 lg:min-h-18">
        {me ? (
          <Link
            to="/friends"
            aria-label="Back to Friends & groups"
            className={buttonClass({ variant: 'ghost', size: 'icon', className: '-mr-1 -ml-2 in-data-[native-shell=true]:hidden' })}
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
      </div>
    </header>
  )
}

export function ConversationContent({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 px-(--gutter) pt-4 pb-8 [--gutter:--spacing(3)] sm:space-y-8 sm:px-4 lg:pt-6 max-lg:in-[main:has([data-conversation-action])]:pb-24">
      {children}
    </div>
  )
}
