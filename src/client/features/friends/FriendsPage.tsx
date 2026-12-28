import { useQuery } from '@tanstack/react-query'
import { SectionHeading } from '../../components/SectionHeading'
import { SignInRequired } from '../../components/SignInRequired'
import { meQuery } from '../../queries'
import { GuideHelp } from '../onboarding/GuideHelp'
import { AddFriend } from './AddFriend'
import { ConversationContent } from './FriendsLayout'

/** Beside the list on a wide screen, and under it on a phone: everything about adding someone to it. */
export function FriendsPage() {
  const { data: me } = useQuery(meQuery())
  if (!me) return <SignInRequired title="Friends & groups" explanation="Sign in to connect with the people you play against." />
  return (
    <main className="w-full">
      <ConversationContent>
        <div className="max-w-xl space-y-3">
          <SectionHeading title="Add a friend" detail={<GuideHelp task="friend">Friend guide</GuideHelp>} />
          <AddFriend guided />
        </div>
      </ConversationContent>
    </main>
  )
}
