import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Link2, RotateCw, UserPlus, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { PLAYER_SEARCH_MAX_LENGTH, PLAYER_SEARCH_MIN_LENGTH } from '../../../core/playerSearch'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { SearchField } from '../../components/SearchField'
import { removeFriend, requestFriend } from '../../functions'
import { useNativeShare } from '../../nativeBridge'
import { friendshipsQuery, playerSearchKey, playerSearchQuery } from '../../queries'
import { useSettled } from '../../useSettled'
import { shareButtonLabel } from '../../useShareLink'
import { InviteQr, useFriendInvite } from './friendInvite'
import { inFlight, People, PersonRow, PersonRowSkeleton, type Person } from './People'
import { refreshFriends } from './refreshFriends'

export function AddFriendDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog sheet="tall" open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a friend</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <AddFriend />
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

/** Finding a player, inviting someone new, and the requests already sent. The friend guide points at the `guided` one. */
export function AddFriend({ guided = false }: { guided?: boolean }) {
  const { data: friendships } = useQuery(friendshipsQuery())
  const [query, setQuery] = useState('')
  const [cancelling, setCancelling] = useState<Person | null>(null)
  const settledQuery = useSettled(query.trim())
  const search = playerSearchQuery(settledQuery)
  const { data: matches = [], isFetching } = useQuery({ ...search, placeholderData: keepPreviousData })
  const queryClient = useQueryClient()
  const refresh = async () => {
    await Promise.all([refreshFriends(queryClient), queryClient.invalidateQueries({ queryKey: playerSearchKey() })])
  }
  const request = useMutation({ mutationFn: (userId: string) => requestFriend({ data: { userId } }), onSuccess: refresh })
  const remove = useMutation({ mutationFn: (userId: string) => removeFriend({ data: { userId } }), onSuccess: refresh })
  const typed = query.trim()
  const tooShort = typed.length < PLAYER_SEARCH_MIN_LENGTH
  // `keepPreviousData` keeps results even once the query is disabled, so a name cut back below the minimum has to drop them here.
  const found = search.enabled && !tooShort ? matches : []
  // Judged from what is typed rather than what has settled, so the invitation does
  // not stay up for the length of a burst of typing.
  const searching = !tooShort && (typed !== settledQuery || isFetching) && !found.length
  const error = request.error ?? remove.error

  return (
    <div className="space-y-8">
      {error ? <Problem error={error} className="border border-destructive/50 bg-destructive/10 p-3" /> : null}
      <section>
        <SearchField
          onboarding={guided ? 'friend-search' : undefined}
          value={query}
          onChange={setQuery}
          placeholder="Search by account name"
          label="Search by account name"
          clearLabel="Empty the player search"
          maxLength={PLAYER_SEARCH_MAX_LENGTH}
        />
        <div className="mt-3 phone-bleed border-t border-edge empty:border-0">
          {found.map((person) => (
            <PersonRow
              key={person.id}
              person={person}
              action="Add friend"
              pending={inFlight(request) === person.id}
              onAction={() => request.mutate(person.id)}
            />
          ))}
          {searching ? (
            <>
              <output className="sr-only">Searching</output>
              <PersonRowSkeleton />
              <PersonRowSkeleton />
            </>
          ) : null}
          {typed && tooShort ? (
            <p className="bleed-px-0 py-2 text-sm text-dim">Type at least {PLAYER_SEARCH_MIN_LENGTH} letters of a player’s name.</p>
          ) : null}
          {!tooShort && !searching && !found.length ? (
            <p className="bleed-px-0 py-2 text-sm text-dim">No players match that name.</p>
          ) : null}
        </div>
      </section>
      <InviteFriend guided={guided} />
      {friendships?.outgoing.length ? (
        <People title="Sent requests" people={friendships.outgoing} action="Cancel" pendingId={inFlight(remove)} onAction={setCancelling} />
      ) : null}
      {cancelling ? (
        <ConfirmDialog
          title={`Cancel your request to ${cancelling.name}?`}
          description="It disappears from their friend requests. You can send another."
          cancel="Keep request"
          confirm="Cancel request"
          destructive
          onClose={() => setCancelling(null)}
          onConfirm={() => {
            remove.mutate(cancelling.id)
            setCancelling(null)
          }}
        />
      ) : null}
    </div>
  )
}

function InviteFriend({ guided }: { guided: boolean }) {
  const invite = useFriendInvite()
  const nativeShare = useNativeShare()
  const [cancelling, setCancelling] = useState(false)

  return (
    <section>
      <h3 className="eyebrow text-dim">Not on Praetorium yet?</h3>
      <p className="mt-1 text-sm text-dim">Send them a one-time invite link.</p>
      <div data-onboarding={guided ? 'friend-invite' : undefined} className="mt-3 flex flex-wrap gap-2">
        {invite.url ? (
          <>
            <Button variant="outline" disabled={invite.busy} onClick={() => void invite.share()}>
              {invite.feedback ? <Check /> : <Link2 />}
              {shareButtonLabel(invite.feedback, nativeShare, 'invite')}
            </Button>
            <InviteQr url={invite.url} disabled={invite.busy} />
            <Button variant="ghost" disabled={invite.busy} onClick={() => void invite.shareNew()}>
              <RotateCw /> New link
            </Button>
            <Button variant="ghost" disabled={invite.busy} onClick={() => setCancelling(true)}>
              <X /> Cancel link
            </Button>
          </>
        ) : (
          <Button variant="outline" disabled={invite.busy} onClick={() => void invite.share()}>
            <UserPlus /> {invite.creating ? 'Creating…' : 'Create invite link'}
          </Button>
        )}
      </div>
      {invite.problem ? <Problem className="mt-3">{invite.problem}</Problem> : null}
      <ConfirmDialog
        open={cancelling}
        title="Cancel your invite link?"
        description="A link you already sent stops working. You can make a new one."
        cancel="Keep link"
        confirm="Cancel link"
        destructive
        onClose={() => setCancelling(false)}
        onConfirm={() => {
          invite.cancel()
          setCancelling(false)
        }}
      />
    </section>
  )
}
