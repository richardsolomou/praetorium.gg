import { ShieldCheck } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { heldCollectionPhotosQuery } from '../../queries'
import { PageContent, PageHeader } from '../../components/Page'
import { PageTabsList } from '../../components/PageTabs'
import { AdminPhotos } from './AdminPhotos'
import { AdminPlayers } from './AdminPlayers'
import type { AdminListSearch, AdminSearch, AdminTab } from './adminSearch'

export function AdminPage({
  currentUserId,
  search,
  onTab,
  onSearch,
}: {
  currentUserId: string
  search: AdminSearch
  onTab: (tab: AdminTab) => void
  /** Replaces the players' part of the address; `undefined` restores a default. */
  onSearch: (next: AdminListSearch) => void
}) {
  const held = useQuery(heldCollectionPhotosQuery())
  return (
    <main className="ph-no-capture w-full">
      <PageHeader icon={ShieldCheck} title="Admin" />
      <PageContent>
        {/* The primitive's root is a flex row by default, which would sit the panel beside the tab bar. */}
        <Tabs value={search.tab ?? 'players'} className="flex-col gap-0" onValueChange={(value) => onTab(value as AdminTab)}>
          <PageTabsList
            tabs={[
              { value: 'players', label: 'Players' },
              // The count is what waits for review, so none says nothing rather than reading as no photos at all.
              { value: 'photos', label: 'Photos', count: held.data?.length || undefined },
            ]}
          />
          <TabsContent value="players" className="mt-4">
            <AdminPlayers currentUserId={currentUserId} address={search} onSearch={onSearch} />
          </TabsContent>
          <TabsContent value="photos" className="mt-4">
            <AdminPhotos />
          </TabsContent>
        </Tabs>
      </PageContent>
    </main>
  )
}
