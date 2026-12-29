import { useMutation } from '@tanstack/react-query'
import { LockKeyholeOpen } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { unsealSealedEventRoster } from '../../functions'
import { useSealedEventRefresh } from './sealedEvent'
import { ConfirmDialog } from '../../components/ConfirmDialog'

export function UnsealRoster({
  token,
  eventToken,
  userId,
  label,
  compact = false,
}: {
  token: string
  eventToken: string
  userId: string
  label: string
  /** Its icon alone, where every line has one. */
  compact?: boolean
}) {
  const refresh = useSealedEventRefresh(token)
  const [confirming, setConfirming] = useState(false)
  const unseal = useMutation({
    mutationFn: () => unsealSealedEventRoster({ data: { token, eventToken, userId } }),
    onSuccess: async () => {
      setConfirming(false)
      await refresh()
    },
  })
  return (
    <>
      <Button
        variant="ghost"
        size={compact ? 'icon' : 'sm'}
        className="text-dim hover:text-discarded"
        aria-label={`Unseal ${label}’s roster`}
        title={compact ? 'Unseal' : undefined}
        disabled={unseal.isPending}
        onClick={() => {
          unseal.reset()
          setConfirming(true)
        }}
      >
        <LockKeyholeOpen aria-hidden /> {compact ? null : 'Unseal'}
      </Button>
      <ConfirmDialog
        open={confirming}
        title={`Unseal ${label}’s roster?`}
        description="Their revealed roster is discarded and they can seal another one. Battles already started keep the roster they were created with."
        cancel="Keep it sealed"
        confirm="Unseal roster"
        pendingLabel="Unsealing…"
        pending={unseal.isPending}
        error={unseal.error}
        onClose={() => {
          unseal.reset()
          setConfirming(false)
        }}
        onConfirm={() => unseal.mutate()}
      >
        {unseal.isPending ? <output className="sr-only">Unsealing roster…</output> : null}
      </ConfirmDialog>
    </>
  )
}
