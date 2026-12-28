import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Problem } from '../../components/Problem'
import { acceptFriend, rejectFriend } from '../../functions'
import { friendshipsQuery, playerSearchKey } from '../../queries'
import { inFlight, People, type Person } from './People'
import { refreshFriends } from './refreshFriends'

/** Those waiting on the reader's answer, over the list they would join. */
export function FriendRequests() {
  const queryClient = useQueryClient()
  const { data: friendships } = useQuery(friendshipsQuery())
  const [rejecting, setRejecting] = useState<Person | null>(null)
  const refresh = async () => {
    await Promise.all([refreshFriends(queryClient), queryClient.invalidateQueries({ queryKey: playerSearchKey() })])
  }
  const accept = useMutation({ mutationFn: (userId: string) => acceptFriend({ data: { userId } }), onSuccess: refresh })
  const reject = useMutation({ mutationFn: (userId: string) => rejectFriend({ data: { userId } }), onSuccess: refresh })
  const error = accept.error ?? reject.error
  return (
    <>
      {error ? <Problem error={error} className="my-4 border border-destructive/50 bg-destructive/10 p-3 lg:mx-4" /> : null}
      {friendships?.incoming.length ? (
        <People
          onboarding="friend-requests"
          className="part my-4 px-4 pt-3 [--gutter:0px] [--phone-bleed:0px] lg:mx-4 [&_[data-person]:last-child]:border-b-0"
          title="Friend requests"
          people={friendships.incoming}
          action="Accept"
          secondaryAction="Reject"
          pendingId={inFlight(accept) ?? inFlight(reject)}
          onAction={(person) => accept.mutate(person.id)}
          onSecondaryAction={setRejecting}
        />
      ) : null}
      {rejecting ? (
        <ConfirmDialog
          title={`Reject ${rejecting.name}?`}
          description="Their friend request goes away. They can send another."
          cancel="Keep request"
          confirm="Reject"
          destructive
          onClose={() => setRejecting(null)}
          onConfirm={() => {
            reject.mutate(rejecting.id)
            setRejecting(null)
          }}
        />
      ) : null}
    </>
  )
}
