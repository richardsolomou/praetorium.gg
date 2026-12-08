import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Command } from '../../../../core/battle'
import { dispositionTone } from '../../../components/rosterSetup'
import { formatList } from '../../../text'
import { type Side, sideName } from '../../../sides'
import { DispositionChip } from './chrome'

/**
 * The Force Disposition a side plays, as one row under its mission.
 *
 * A side whose lists offer several picks one here. On an allied side, who brought each
 * is in its tooltip, because the row is for the choice, not the roster. Until the side
 * picks, every option shows at full strength, since its primary waits on the choice.
 */
export function SideDispositionChoice({
  side,
  nameDisposition,
  send,
}: {
  side: Side
  nameDisposition: (id: string | null | undefined) => { id: string; name: string } | null
  send: (command: Command) => void
}) {
  if (side.dispositionChoices.length < 2) {
    const played = nameDisposition(side.disposition)
    return played ? (
      <p className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-dim">Force Disposition</span>
        <DispositionChip disposition={played} />
      </p>
    ) : null
  }

  const decided = Boolean(side.disposition)
  return (
    <fieldset className="space-y-2">
      <legend className={cn('text-sm font-medium', decided ? 'text-dim' : 'text-bone')}>
        Force Disposition<span className="sr-only"> for {sideName(side)}</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {side.dispositionChoices.map((id) => {
          const chosen = side.disposition === id
          const named = nameDisposition(id)?.name ?? id
          const broughtBy =
            side.armies.length > 1
              ? side.armies.filter((army) => army.roster?.built?.disposition === id).map((army) => army.playerName)
              : []
          return (
            <button
              key={id}
              type="button"
              aria-pressed={chosen}
              aria-label={`Play ${named} for ${sideName(side)}`}
              title={broughtBy.length ? `Brought by ${formatList(broughtBy)}` : undefined}
              className={cn(
                'inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm font-medium transition-colors',
                dispositionTone(id, chosen),
                decided && !chosen && 'opacity-70 hover:opacity-100',
              )}
              onClick={() => send({ kind: 'set-side-disposition', side: side.index, disposition: id })}
            >
              {/* The ring carries the choice in form as well as colour. */}
              <span
                aria-hidden
                className={cn(
                  'flex size-4 shrink-0 items-center justify-center rounded-full border',
                  chosen ? 'border-bone bg-bone text-void' : 'border-current/60',
                )}
              >
                {chosen ? <Check className="size-3" strokeWidth={3} /> : null}
              </span>
              {named}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}
