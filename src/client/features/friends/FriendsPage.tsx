import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Plus, UserPlus, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../components/Dialog'
import { PageContent, PageHeader } from '../../components/Page'
import { SectionHeading } from '../../components/SectionHeading'
import { SignInRequired } from '../../components/SignInRequired'
import { fieldedIn } from '../../battleSummary'
import { battlesFrom, battlesQuery, meQuery } from '../../queries'
import { GuideHelp } from '../onboarding/GuideHelp'
import { advanceOnboarding, ONBOARDING_FOCUS_EVENT, storedOnboardingFocus, type OnboardingFocus } from '../onboarding/onboarding'
import { AddFriend } from './AddFriend'
import { FriendRequests } from './FriendRequests'
import { NewGroupDialog } from './PickFriends'
import { GroupsAndFriends, usePlayedWith } from './PlayedWith'

/** Who the reader plays with. Adding someone sits beside it from `lg`, and behind the header's buttons below that. */
export function FriendsPage() {
  const { data: me } = useQuery(meQuery())
  const { played, unplayed } = usePlayedWith()
  const feed = useInfiniteQuery({ ...battlesQuery(), enabled: Boolean(me) })
  const alone = !played.length && !unplayed.length
  if (!me) return <SignInRequired title="Friends & groups" explanation="Sign in to connect with the people you play against." />
  return (
    <main className="w-full">
      <PageHeader
        icon={Users}
        listed={fieldedIn(battlesFrom(feed.data), (id) => id !== me?.id)}
        title="Friends & groups"
        description="Open a friend or group to start a battle and see your score together."
        actions={
          <>
            <AddFriendButton userId={me.id} />
            <NewGroupButton className="lg:hidden" />
          </>
        }
      />
      <PageContent className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:pt-6">
        <div className="min-w-0">
          <FriendRequests />
          <div data-onboarding="friend-list">
            {alone ? (
              <p className="text-sm text-dim">No friends yet. Find someone by name, or send an invite link to someone new to Praetorium.</p>
            ) : (
              <GroupsAndFriends played={played} unplayed={unplayed} />
            )}
          </div>
          {/* Nobody to list yet, so adding someone is the page. */}
          {alone ? <AddFriendSection className="mt-8 hidden lg:block" /> : null}
        </div>
        <div className="hidden min-w-0 space-y-8 lg:block">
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

/** Matches `lg`, from which the page itself holds what the sheet does. */
const BESIDE = '(min-width: 64rem)'

function AddFriendButton({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false)
  // The guide's steps are partly in the sheet and partly on the page it covers.
  useEffect(() => {
    const follow = (focus: OnboardingFocus | undefined) => {
      if (focus?.task !== 'friend') return
      setOpen((focus.step === 'friend-start' || focus.step === 'friend-invite') && !window.matchMedia(BESIDE).matches)
    }
    follow(storedOnboardingFocus(userId))
    const changed = (event: Event) => follow((event as CustomEvent<OnboardingFocus | undefined>).detail)
    window.addEventListener(ONBOARDING_FOCUS_EVENT, changed)
    return () => window.removeEventListener(ONBOARDING_FOCUS_EVENT, changed)
  }, [userId])
  return (
    <>
      <Button variant="outline" className="lg:hidden" onClick={() => setOpen(true)}>
        <UserPlus /> Add friend
      </Button>
      <Dialog sheet="tall" open={open} onOpenChange={setOpen}>
        <DialogContent size="sm" hung actions={<GuideHelp task="friend">Friend guide</GuideHelp>}>
          <DialogHeader>
            <DialogTitle className="text-2xl">Add a friend</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <AddFriend />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  )
}

function NewGroup() {
  return (
    <section>
      <SectionHeading title="Start a group" detail={<GuideHelp task="group">Group guide</GuideHelp>} />
      <p className="mb-3 text-sm text-dim">Battles you play together get their own score and history.</p>
      <NewGroupButton />
    </section>
  )
}

function NewGroupButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        variant="outline"
        className={className}
        data-onboarding="create-group"
        onClick={() => {
          advanceOnboarding('group', 'group-start', 'group-create')
          setOpen(true)
        }}
      >
        <Plus /> New group
      </Button>
      <NewGroupDialog open={open} onOpenChange={setOpen} />
    </>
  )
}
