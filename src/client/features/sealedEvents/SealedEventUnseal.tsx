import { useMutation } from '@tanstack/react-query'
import { LockKeyholeOpen } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { unsealSealedEventRoster } from '../../functions'
import { useSealedEventRefresh } from './sealedEvent'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { IconAction } from './SealedEventEntrants'

export function UnsealRoster({
  token,
  eventToken,
  userId,
  label,
  labelled = false,
}: {
  token: string
  eventToken: string
  userId: string
  label: string
  labelled?: boolean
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
      {labelled ? (
        <Button
          variant="ghost"
          size="sm"
          className="text-dim hover:text-discarded"
          aria-label={`Unseal ${label}’s roster`}
          disabled={unseal.isPending}
          onClick={() => {
            unseal.reset()
            setConfirming(true)
          }}
        >
          <LockKeyholeOpen aria-hidden /> Unseal
        </Button>
      ) : (
        <IconAction
          tooltip="Unseal roster"
          trigger={
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-dim hover:text-discarded pointer-coarse:size-11"
              aria-label={`Unseal ${label}’s roster`}
              disabled={unseal.isPending}
              onClick={() => {
                unseal.reset()
                setConfirming(true)
              }}
            />
          }
        >
          <LockKeyholeOpen aria-hidden />
        </IconAction>
      )}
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
