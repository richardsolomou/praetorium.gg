import { useState, type ReactNode } from 'react'
import { Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { PageTabsList } from '../../components/PageTabs'
import type { BattleClock } from '../../../core/battleClock'
import type { ReportEntry } from '../../../core/battleReport'
import type { Side } from '../../sides'
import { Report } from './Report'
import { TurnTimes } from './TurnTimes'

/** A flex column that takes the height left in the one around it, from `lg`, where the battle has columns. */
export const FILL = 'lg:flex lg:min-h-0 lg:flex-1 lg:flex-col'

type Player = { id: string; name: string; className: string }

type Props = {
  token: string
  players?: readonly Player[]
  sides?: readonly Side[]
  entries?: readonly ReportEntry[]
  clock: BattleClock
  /** Opens the box for a line of the table's own record, beside the log it joins. */
  onWriteNote?: () => void
  /** The open note box, shown above the log. */
  note?: ReactNode
  /** From `lg`, the log takes the height the panel's flex column has left. */
  fill?: boolean
}

/**
 * The battle's own record: what happened, and how long each side took.
 *
 * Both belong to the same history, so they share one panel and one tab rail rather
 * than stacking a log and a table down the centre column. The log leads, because it
 * is the one people watch while they play; the times are a glance away.
 */
export function BattleEvents({ token, players, sides, entries, clock, onWriteNote, note, fill = false }: Props) {
  const [tab, setTab] = useState('events')
  const writeNote = () => {
    setTab('events')
    onWriteNote?.()
  }
  return (
    <section data-battle-events className={cn(fill && FILL)}>
      <Tabs value={tab} onValueChange={setTab} className={cn('flex flex-col gap-0', fill && FILL)}>
        {/*
         * The note button shares the rail's row, so the rail stays inside the gutter, its tabs and the button where they
         * were. On a phone the row runs to the screen's edges instead and draws the baseline there, on the rail's own.
         */}
        <div className="phone-bleed flex items-center gap-1 bleed-px-0 max-sm:bg-[linear-gradient(var(--color-edge),var(--color-edge))] max-sm:bg-size-[100%_1px] max-sm:bg-bottom max-sm:bg-no-repeat">
          <div className="min-w-0 flex-1">
            <PageTabsList
              bleed={false}
              tabs={[
                { value: 'events', label: 'Battle events' },
                { value: 'times', label: 'Turn times' },
              ]}
              aria-label="Battle events and turn times"
            />
          </div>
          {onWriteNote ? (
            <Button variant="ghost" size="icon-sm" aria-label="Write a note" title="Write a note" onClick={writeNote}>
              <Pencil />
            </Button>
          ) : null}
        </div>
        {/* Kept mounted so the log holds its filter and place while someone glances at the times. */}
        <TabsContent value="events" keepMounted className={cn(fill && FILL)}>
          {note ? <div className="mt-3">{note}</div> : null}
          <Report token={token} players={players} sides={sides} entries={entries} fill={fill} />
        </TabsContent>
        <TabsContent value="times" className="mt-3">
          <TurnTimes clock={clock} sides={sides ?? []} />
        </TabsContent>
      </Tabs>
    </section>
  )
}
