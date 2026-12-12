import { PHASES } from '../../../core/battle'
import { SideNames } from './PlayerName'
import { runsIn, type BattleClock, type ClockMatch } from '../../../core/battleClock'
import type { Side } from '../../sides'
import { Elapsed } from './Elapsed'
import { tint } from './battleTints'

type Props = { clock: BattleClock; sides: readonly Side[] }

/** How long each side took, by round and by phase, for reading back a finished battle's pace or the pace so far. */
export function TurnTimes({ clock, sides }: Props) {
  const rounds = [...new Set([...clock.spans, ...(clock.running ? [clock.running] : [])].map((span) => span.round))].toSorted(
    (left, right) => left - right,
  )
  if (!rounds.length) return <p className="text-sm text-dim">No turns have been timed yet.</p>
  const rows: { key: string; label: string; match: ClockMatch; divided?: boolean }[] = [
    ...rounds.map((round) => ({ key: `round-${round}`, label: `Round ${round}`, match: { round } })),
    ...PHASES.map((phase, index) => ({ key: phase, label: phase, match: { phase }, divided: index === 0 })),
    { key: 'total', label: 'Total', match: {}, divided: true },
  ]

  return (
    // On a phone the table's rules run to the screen's edges, its outer columns taking the gutter as padding.
    <section data-turn-times className="phone-bleed">
      <table className="w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className="border-b border-edge text-left text-xs">
            <th
              scope="col"
              className="w-24 py-1.5 pr-2 font-normal max-sm:w-[calc(--spacing(24)+var(--phone-bleed,0px))] max-sm:pl-(--phone-bleed)"
            >
              <span className="sr-only">Stretch</span>
            </th>
            {sides.map((side) => (
              <th
                key={side.index}
                scope="col"
                className={`truncate py-1.5 pl-2 text-right font-semibold max-sm:last:pr-(--phone-bleed) ${tint(side.index).text}`}
              >
                <SideNames side={side} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            // The round and phase being played read like the total, so a glance finds the stretch still counting up.
            const current = row.key !== 'total' && runsIn(clock, row.match)
            return (
              <tr
                key={row.key}
                data-current={current || undefined}
                className={`border-b border-edge ${row.divided ? 'border-t-2 border-t-edge' : ''}`}
              >
                <th
                  scope="row"
                  className={`py-1.5 pr-2 text-left capitalize max-sm:pl-(--phone-bleed) ${row.key === 'total' || current ? 'font-semibold text-bone' : 'font-normal text-dim'}`}
                >
                  {row.label}
                </th>
                {sides.map((side) => (
                  <td key={side.index} className="py-1.5 pl-2 text-right max-sm:last:pr-(--phone-bleed)">
                    <Elapsed
                      clock={clock}
                      match={{ ...row.match, side: side.index }}
                      className={row.key === 'total' ? 'font-semibold text-bone' : 'text-dim'}
                    />
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
