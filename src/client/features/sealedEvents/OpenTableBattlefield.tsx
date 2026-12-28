import { eventTableSides } from '../../../core/sealedEvent'
import type { SealedEvent } from './sealedEvent'
import { TableBattlefield } from './TableBattlefield'

/** Only an event with exactly two sides has one table to set it for. */
export function OpenTableBattlefield({
  sealedEvent,
  token,
  organizes,
  battles,
  className,
}: {
  sealedEvent: Pick<SealedEvent, 'eventToken' | 'battlefields' | 'format' | 'entries'>
  token: string
  organizes: boolean
  battles: readonly { status: string }[]
  className?: string
}) {
  const sealed = sealedEvent.entries.filter((entry) => entry.status === 'accepted' && entry.submitted)
  if (!eventTableSides(sealedEvent.format, sealed)) return null
  const canChange = organizes && battles.every((battle) => battle.status === 'setup')
  const set = sealedEvent.battlefields.length > 0
  if (!set && !canChange) return null
  return (
    <div data-table-battlefield className={`flex flex-wrap items-center justify-between gap-2 ${className ?? ''}`}>
      <p className="min-w-0 flex-1 basis-48 text-sm text-dim">
        {set ? 'This game’s battlefield is set.' : 'Set this game’s battlefield so the players can prepare.'}
      </p>
      <TableBattlefield sealedEvent={sealedEvent} token={token} canChange={canChange} />
    </div>
  )
}
