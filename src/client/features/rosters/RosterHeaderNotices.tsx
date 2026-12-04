import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Lock, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Problem } from '../../components/Problem'
import { endRosterLoan } from '../../functions'
import { useNativeShare } from '../../nativeBridge'
import { rostersLentToMeQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { type LineContext, RosterConversionChanges } from './RosterConversionChanges'
import { type CarrierCheck, CarrierCheckNotice } from './carrierCheck'
import { RosterDataChanges } from './RosterDataChanges'
import { RosterRulesNotice } from './RosterRulesNotice'
import type { RosterActions } from './useRosterActions'

/** What the roster header says below the name: the lock, what an action could not do, and what its setup needs. */
export function RosterHeaderNotices({
  editable,
  locked,
  frozen,
  savedId,
  signedInAs,
  actions: { lockRoster, duplicateRoster, createVariant, splitVariant, share, exchange },
  requestRefusal,
  lentBy,
  edition,
  currentRules,
  onSetup,
  onConvert,
  detachmentError,
  savedAt,
  conversion,
  onSelectUnit,
  carrierChecks,
}: {
  editable: boolean
  locked: boolean
  frozen: boolean
  savedId: string
  signedInAs?: string
  actions: RosterActions
  requestRefusal: string | null
  lentBy: { id: string; name: string } | null
  edition: Parameters<typeof RosterRulesNotice>[0]['edition']
  currentRules: string | null
  onSetup: () => void
  onConvert?: () => void
  detachmentError?: string | null
  /** When the list as opened was saved. */
  savedAt?: number
  /** What the line about a move off a retired rules version reads from the list as it is now. */
  conversion: Omit<LineContext, 'rulesVersion'>
  /** Opens the card of the unit at a pick the move recorded. */
  onSelectUnit: (pick: number) => void
  /** Units whose item a translation put on a model the list never named, for their owner to check. */
  carrierChecks?: readonly { unit: string; check: CarrierCheck }[]
}) {
  const nativeShare = useNativeShare()
  return (
    <>
      {locked ? (
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-dim">
          <Lock className="size-3 shrink-0" aria-hidden />
          Locked. Unlock to edit, or create a variant.
          <Button variant="link" size="xs" className="h-auto p-0" disabled={lockRoster.isPending} onClick={() => lockRoster.mutate(false)}>
            Unlock
          </Button>
        </p>
      ) : null}
      {lockRoster.isError ? <Problem error={lockRoster.error} className="mt-1 text-xs" /> : null}
      {!editable && duplicateRoster.isError ? (
        <Problem className="mt-1 text-xs">That roster could not be duplicated. Try again.</Problem>
      ) : null}
      {/* The menu closes on the click, and the copy can wait behind an autosave, so this says the click took. */}
      <output className="mt-1 block text-xs text-dim empty:hidden">{duplicateRoster.isPending ? 'Duplicating roster…' : null}</output>
      {createVariant.isError ? <Problem className="mt-1 text-xs">The variant could not be created. Try again.</Problem> : null}
      {splitVariant.isError ? <Problem error={splitVariant.error} className="mt-1 text-xs" /> : null}
      {share.isError ? (
        <Problem className="mt-1 text-xs">Could not share the link: {errorMessage(share.error)}</Problem>
      ) : (
        <output className="mt-1 block text-xs text-dim empty:hidden">
          {share.isPending
            ? nativeShare
              ? 'Sharing link…'
              : 'Copying link…'
            : share.data === 'shared'
              ? 'Link shared.'
              : share.data === 'copied'
                ? 'Link copied.'
                : null}
        </output>
      )}
      {exchange.isError ? (
        <Problem className="mt-1 text-xs">Could not make an exchange code: {errorMessage(exchange.error)}</Problem>
      ) : null}
      {requestRefusal ? (
        <p role="alert" className="mt-1 flex items-center gap-1.5 text-xs text-discarded">
          <TriangleAlert className="size-3 shrink-0" aria-hidden />
          The unit was not added. {requestRefusal}
        </p>
      ) : null}
      {lentBy && savedId && signedInAs ? <LentBy rosterId={savedId} borrowerId={signedInAs} lender={lentBy} /> : null}
      {savedId && !frozen ? <RosterDataChanges rosterId={savedId} /> : null}
      {savedId && !frozen ? (
        <RosterConversionChanges
          rosterId={savedId}
          savedAt={savedAt}
          rulesVersion={edition?.name ?? 'the current rules'}
          {...conversion}
          onSelectUnit={onSelectUnit}
        />
      ) : null}
      {carrierChecks?.length ? <CarrierCheckNotice checks={carrierChecks} /> : null}
      {!frozen ? <RosterRulesNotice edition={edition} current={currentRules} onConvert={onConvert} /> : null}
      {editable && detachmentError ? (
        <Problem className="mt-1 flex items-center gap-1.5 text-xs">
          <TriangleAlert className="size-3 shrink-0" aria-hidden />
          {detachmentError}
          <Button variant="ghost" size="xs" className="h-auto p-0 text-destructive underline hover:text-destructive" onClick={onSetup}>
            Review setup
          </Button>
        </Problem>
      ) : null}
    </>
  )
}

/** A borrowed list, which its borrower can give back to the friend who lent it. */
function LentBy({ rosterId, borrowerId, lender }: { rosterId: string; borrowerId: string; lender: { id: string; name: string } }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [returning, setReturning] = useState(false)
  const returnLoan = useMutation({
    mutationFn: () => endRosterLoan({ data: { id: rosterId, borrowerId } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: rostersLentToMeQuery().queryKey })
      await navigate({ to: '/rosters' })
    },
  })
  return (
    <div data-roster-lent-by className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-dim">
      <span>
        Lent to you by{' '}
        <Link to="/users/$userId" params={{ userId: lender.id }} className="text-info hover:text-parchment">
          {lender.name}
        </Link>
        . You can field it in your battles.
      </span>
      <Button
        variant="outline"
        size="xs"
        onClick={() => {
          returnLoan.reset()
          setReturning(true)
        }}
      >
        Return it
      </Button>
      <ConfirmDialog
        open={returning}
        title={`Return ${lender.name}’s roster?`}
        description={`You can no longer field it in your battles. Only ${lender.name} can lend it to you again.`}
        cancel="Keep it"
        confirm="Return it"
        pendingLabel="Returning…"
        destructive
        pending={returnLoan.isPending}
        error={returnLoan.error}
        onClose={() => setReturning(false)}
        onConfirm={() => returnLoan.mutate()}
      />
    </div>
  )
}
