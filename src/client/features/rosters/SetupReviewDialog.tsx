import { useMutation } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { errorMessage } from '../../queryClient'
import { type RosterSetupReview, verifySetupReview } from './rosterSetupReview'
import { SetupConsequences } from './SetupConsequences'

/** What a change made from the roster's bar does to its units, read before it saves. */
export function SetupReviewDialog({
  review,
  guest,
  onBack,
  onCancel,
  onConfirm,
}: {
  review: RosterSetupReview
  guest: boolean
  onBack: () => void
  onCancel: () => void
  onConfirm: (review: RosterSetupReview) => Promise<void>
}) {
  const confirming = useMutation({
    mutationFn: async () => {
      await verifySetupReview(review)
      await onConfirm(review)
    },
  })
  return (
    <Dialog open onOpenChange={(open) => !open && !confirming.isPending && onCancel()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle className="text-2xl">Review roster changes</DialogTitle>
          <DialogDescription>Check the changes before saving.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <SetupConsequences review={review} guest={guest} />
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
