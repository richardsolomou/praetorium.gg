import { useQuery } from '@tanstack/react-query'
import { Plus, Users } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { PageContent, PageHeader } from '../../components/Page'
import { SectionHeading } from '../../components/SectionHeading'
import { SignInRequired } from '../../components/SignInRequired'
import { meQuery } from '../../queries'
import { GuideHelp } from '../onboarding/GuideHelp'
import { advanceOnboarding } from '../onboarding/onboarding'
import { AddFriend } from './AddFriend'
import { FriendRequests } from './FriendRequests'
import { NewGroupDialog } from './PickFriends'
import { PlayedWith, usePlayedWith } from './PlayedWith'

/** Who the reader plays with, and beside it, or under it on a phone, everything about adding someone. */
export function FriendsPage() {
  const { data: me } = useQuery(meQuery())
  const { played, unplayed } = usePlayedWith()
  const alone = !played.length && !unplayed.length
  if (!me) return <SignInRequired title="Friends" explanation="Sign in to connect with the people you play against." />
  return (
    <main className="w-full">
      <PageHeader icon={Users} title="Friends" description="Open a friend or group to start a battle and see your score together." />
      <PageContent className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:pt-6">
        <div className="min-w-0">
          <FriendRequests />
          <section data-onboarding="friend-list" aria-label="Friends and groups">
            {alone ? (
              <p className="text-sm text-dim">No friends yet. Find someone by name, or send an invite link to someone new to Praetorium.</p>
            ) : (
              <PlayedWith played={played} unplayed={unplayed} />
            )}
          </section>
          {/* Nobody to list yet, so adding someone is the page. */}
          {alone ? <AddFriendSection className="mt-8" /> : null}
        </div>
        <div className="min-w-0 space-y-8">
          {alone ? null : <AddFriendSection />}
          <NewGroup />
        </div>
      </PageContent>
    </main>
  )
}

function AddFriendSection({ className }: { className?: string }) {
  return (
    <div className={className}>
      <SectionHeading title="Add a friend" detail={<GuideHelp task="friend">Friend guide</GuideHelp>} />
      <AddFriend />
    </div>
  )
}

function NewGroup() {
  const [open, setOpen] = useState(false)
  return (
    <section>
      <SectionHeading title="Start a group" detail={<GuideHelp task="group">Group guide</GuideHelp>} />
      <p className="mb-3 text-sm text-dim">Battles you play together get their own score and history.</p>
      <Button
        variant="outline"
        data-onboarding="create-group"
        onClick={() => {
          advanceOnboarding('group', 'group-start', 'group-create')
          setOpen(true)
        }}
      >
        <Plus /> New group
      </Button>
      <NewGroupDialog open={open} onOpenChange={setOpen} />
    </section>
  )
}
