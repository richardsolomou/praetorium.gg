import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { quickStartPractice } from '../../../functions'
import { errorMessage } from '../../../queryClient'
import { refreshTable } from './OpponentStep'

/**
 * Sets the draft up as a practice battle on the sample armies, begun at round 1. The page counts it as a command in flight,
 * so the cards it records itself once both armies are in wait rather than race the server's own setup of them.
 */
export function useQuickStartPractice(token: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => quickStartPractice({ data: { token } }),
    onSuccess: () => refreshTable(queryClient, token),
    onError: (error) => toast.error(errorMessage(error)),
  })
}

/** One quiet way past setup for someone only looking around. */
export function QuickStartPractice({ start }: { start: ReturnType<typeof useQuickStartPractice> }) {
  return (
    <p className="text-sm text-dim">
      Just looking around?{' '}
      <Button variant="link" className="h-auto p-0 text-info" disabled={start.isPending} onClick={() => start.mutate()}>
        Skip setup with sample armies
      </Button>{' '}
      · a practice battle, kept out of your records
    </p>
  )
}
