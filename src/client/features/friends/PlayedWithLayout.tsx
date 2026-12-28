import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { PageContent } from '../../components/Page'
import { SectionHeading } from '../../components/SectionHeading'
import { meQuery } from '../../queries'
import { NewGroupButton } from './PickFriends'
import { PlayedWith } from './PlayedWith'

/** From a desktop's width the list stays beside whoever is open, so moving between them never goes back a page. */
export function PlayedWithLayout({ current, children }: { current: string; children: ReactNode }) {
  const { data: me } = useQuery(meQuery())
  if (!me) return <PageContent>{children}</PageContent>
  return (
    <PageContent className="grid grid-cols-1 items-start lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-x-10">
      <aside className="hidden min-w-0 lg:block">
        <SectionHeading title="Friends & groups" action={<NewGroupButton variant="ghost" />} />
        <PlayedWith current={current} />
      </aside>
      <div className="min-w-0 space-y-8">{children}</div>
    </PageContent>
  )
}
