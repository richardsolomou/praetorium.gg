import { useMutation } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { errorMessage } from '../../queryClient'
import { type RosterSetupReview, verifySetupReview } from './rosterSetupReview'
import { SetupConsequences } from './SetupConsequences'

/** What a setup change does to the list's units, read before it saves. */
export function SetupReviewDialog({
  review,
  guest,
  onBack,
  onCancel,
  onConfirm,
  children,
}: {
  review: RosterSetupReview
  guest: boolean
  onBack: () => void
  onCancel: () => void
  onConfirm: (review: RosterSetupReview) => void | Promise<void>
  /** What else the player settles as they confirm, held still once they have. */
  children?: (saving: boolean) => ReactNode
}) {
  const confirming = useMutation({
    mutationFn: async () => {
      await verifySetupReview(review)
      await onConfirm(review)
    },
  })
  return (
    <Dialog sheet="fit" open onOpenChange={(open) => !open && !confirming.isPending && onCancel()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle className="text-2xl">Review roster changes</DialogTitle>
          <DialogDescription>Check the changes before saving.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <SetupConsequences review={review} guest={guest} />
          {children?.(confirming.isPending)}
        </DialogBody>
        <DialogFooter className="flex-row flex-wrap items-center justify-end">
          {confirming.isError ? (
            <Problem className="mr-auto self-center">Could not save roster: {errorMessage(confirming.error)}</Problem>
          ) : null}
          <Button variant="outline" disabled={confirming.isPending} onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="outline" disabled={confirming.isPending} onClick={onBack}>
            Back
          </Button>
          <Button className="sm:min-w-40" disabled={confirming.isPending} onClick={() => confirming.mutate()}>
            {confirming.isPending ? 'Saving…' : 'Confirm changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
