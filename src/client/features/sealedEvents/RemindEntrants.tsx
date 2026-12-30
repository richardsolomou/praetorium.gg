import { useMutation } from '@tanstack/react-query'
import { BellRing } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  SEALED_EVENT_REMINDER_COOLDOWN_MS,
  sealedEventReminderRecipients,
  sealedEventSealingClosed,
  mayRemindSealedEvent,
} from '../../../core/sealedEvent'
import { remindSealedEventEntrants } from '../../functions'
import { namesPhrase, useSealedEventRefresh, type SealedEvent } from './sealedEvent'
import { Problem } from '../../components/Problem'
import { entrantLabels } from '../../playerLabels'
import { useAgo } from '../../components/TimeAgo'
import { useMoment } from '../../dates'
import { useNow } from '../../useNow'

/** Spaced out, so nobody hears about one deadline over and over. */
export function RemindEntrants({ token, sealedEvent, viewerId }: { token: string; sealedEvent: SealedEvent; viewerId: string | null }) {
  const moment = useMoment()
  const ago = useAgo()
  const refresh = useSealedEventRefresh(token)
  const nextAt = sealedEvent.remindedAt === null ? null : sealedEvent.remindedAt + SEALED_EVENT_REMINDER_COOLDOWN_MS
  const now = useNow([sealedEvent.sealBy, nextAt])
  const waiting = sealedEventReminderRecipients(sealedEvent, sealedEvent.entries, now).filter((userId) => userId !== viewerId)
  const cooling = !mayRemindSealedEvent(sealedEvent.remindedAt, now)
  const remind = useMutation({
    mutationFn: () => remindSealedEventEntrants({ data: { token, eventToken: sealedEvent.eventToken } }),
    onSuccess: refresh,
  })
  if (sealedEvent.revealedAt !== null || sealedEventSealingClosed(sealedEvent, now) || (!waiting.length && sealedEvent.remindedAt === null))
    return null
  const labels = entrantLabels(sealedEvent.entries)
  const note = [
    waiting.length && !cooling ? `Notifies ${namesPhrase(waiting.map((userId) => labels.get(userId) ?? 'a player'))}.` : null,
    sealedEvent.remindedAt === null ? null : `Last reminder ${ago(sealedEvent.remindedAt)}.`,
    cooling && nextAt !== null && waiting.length ? `You can send another from ${moment(nextAt)}.` : null,
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <div data-sealed-event-reminder className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Button size="sm" variant="outline" disabled={!waiting.length || cooling || remind.isPending} onClick={() => remind.mutate()}>
          <BellRing /> {remind.isPending ? 'Reminding…' : 'Remind players'}
        </Button>
        <p className="min-w-0 flex-1 text-xs text-dim">{note}</p>
      </div>
      {remind.error ? <Problem error={remind.error} /> : null}
    </div>
  )
}
