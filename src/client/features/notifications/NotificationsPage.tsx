import { useQuery } from '@tanstack/react-query'
import { Bell } from 'lucide-react'
import { PageContent, PageHeader } from '../../components/Page'
import { PageState } from '../../components/PageState'
import { SignInRequired } from '../../components/SignInRequired'
import { meQuery } from '../../queries'
import { MarkAllRead, NoticeList } from './Notifications'

/** The same notices as the bell, as a page: where the app's More screen leads, since the app has no header bell. */
export function NotificationsPage() {
  const { data: me } = useQuery(meQuery())
  if (!me) return <SignInRequired title="Notifications" explanation="Sign in to see friend requests, new battles and event news." />
  return (
    <main className="w-full">
      <PageHeader
        title="Notifications"
        description="Friend requests, new battles, and news from your groups and tournaments."
        actions={<MarkAllRead />}
      />
      <PageContent>
        <NoticeList
          // First under the page's header, so on a phone it sits on the header's bottom rule rather than drawing a second one under it.
          className="phone-bleed border-y border-edge max-sm:-mt-4 max-sm:border-t-0"
          empty={
            <PageState
              headingLevel={2}
              title="Nothing new"
              explanation="Friend requests, new battles, and news from your groups and tournaments show up here."
              icon={Bell}
            />
          }
        />
      </PageContent>
    </main>
  )
}
