import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { type InvulnerableSave, type KillScore, killScores, rosterDefences, rosterWounds, saveSpread } from '../../../core/rosterStats'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { gameReferencesQuery } from '../../queries'
import { countLabel } from '../../text'
import { rosterCombatSnapshot } from '../simulator/rosterCombat'
import { type ReadRoster, useRosterCombatants } from './useRosterReading'

/** What a list is made of, counted from the units it fields. */
export function RosterStatsDialog({
  roster,
  drops,
  onClose,
}: {
  roster: ReadRoster
  /** Null while the builder still works out which units start in a transport. */
  drops: number | null
  onClose: () => void
}) {
  const { rows, data, isError, refetch } = useRosterCombatants(roster)
  const references = useQuery(gameReferencesQuery())
  const { units, unread } = rosterDefences(
    data ? rows.map(({ name }, at) => ({ name, unit: data[at] ? rosterCombatSnapshot(data[at], roster.picks) : null })) : [],
  )
  const models = units.reduce((count, { groups }) => count + groups.reduce((sum, group) => sum + group.models, 0), 0)
  const packs = references.data?.packs ?? []
  const kills = references.data
    ? killScores(
        references.data.secondaries,
        units,
        (card) => packs.find((pack) => card.startsWith(`${pack.id}.`))?.fixedSecondaryCap ?? null,
      )
    : null
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>List stats</DialogTitle>
          <DialogDescription>Counted from the units as the roster fields them.</DialogDescription>
        </DialogHeader>
        <DialogBody data-roster-stats className="gap-5">
          {data ? (
            <>
              {unread.length ? (
                <p className="text-sm text-discarded">
                  Datasheets that could not be read, so only drops and units count them: {unread.join(', ')}.
                </p>
              ) : null}
              <dl className="grid grid-cols-4 divide-x divide-edge rounded-lg border border-edge bg-sunken">
                <Figure label="Drops" value={drops ?? '–'} />
                <Figure label="Units" value={rows.length} />
                <Figure label="Models" value={models} />
                <Figure label="Wounds" value={rosterWounds(units)} />
              </dl>
              <p className="-mt-3 text-xs text-dim">
                Drops are the units you set up one at a time. An attached unit is one drop, and a unit that starts in a transport goes down
                with it.
              </p>
              <StatsTable title="Saves" columns={['Save', 'Invulnerable', 'Models', 'Wounds']}>
                {saveSpread(units).map(({ save, invulnerable, models: count, wounds }) => (
                  <tr key={`${save}:${invulnerable.ranged}:${invulnerable.melee}`} className="border-t border-edge">
                    <th scope="row" className={CELL}>
                      {save}+
                    </th>
                    <td className={CELL}>{invulnerableLabel(invulnerable)}</td>
                    <td className={CELL}>{count}</td>
                    <td className={CELL}>{wounds}</td>
                  </tr>
                ))}
              </StatsTable>
              {kills?.scores.length ? (
                <div className="space-y-2">
                  <StatsTable title="VP given up to kill secondaries" columns={['Card', 'Fixed', 'Tactical']} wide>
                    {kills.scores.map((score) => (
                      <tr key={score.key} className="border-t border-edge">
                        <th scope="row" className="py-1.5 bleed-px-2 text-left text-sm font-semibold text-bone">
                          {score.name}
                          <span className="block text-xs font-normal text-dim">{targetsLabel(score)}</span>
                        </th>
                        <td className={CELL}>{score.fixed ?? '–'}</td>
                        <td className={CELL}>{score.tactical ?? '–'}</td>
                      </tr>
                    ))}
                  </StatsTable>
                  <p className="text-xs text-dim">
                    Fixed is the most over the whole battle, and Tactical the most each time the card is scored, if everything it counts is
                    destroyed.
                  </p>
                  {kills.uncalculated.length ? (
                    <p className="text-xs text-dim">
                      Not calculated: {kills.uncalculated.map(({ name }) => name).join(', ')}. The mission data doesn’t record what these
                      cards count.
                    </p>
                  ) : null}
                </div>
              ) : references.isError ? (
                <Problem>The secondary missions could not be loaded.</Problem>
              ) : null}
            </>
          ) : isError ? (
            <div className="space-y-2">
              <Problem>The roster’s datasheets could not be loaded.</Problem>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            <output className="space-y-3" aria-label="Loading list stats">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-40 w-full" />
            </output>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

const CELL = 'readout px-1 py-1.5 text-base font-normal last:bleed-px-1'
const CHARACTERISTICS = { wounds: 'Wounds', 'starting-strength': 'Starting Strength' } as const

/** "5+", or "5+ ranged" where only one kind of attack meets it. */
function invulnerableLabel({ ranged, melee }: InvulnerableSave) {
  if (ranged === melee) return ranged ? `${ranged}+` : '–'
  return [ranged ? `${ranged}+ ranged` : '', melee ? `${melee}+ melee` : ''].filter(Boolean).join(', ')
}

/** "3 models with Wounds 10+". */
const targetsLabel = ({ targets, counts: { entity, characteristic, min } }: KillScore) =>
  `${countLabel(targets, entity)} with ${CHARACTERISTICS[characteristic]} ${min}+`

function Figure({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="flex min-w-0 flex-col px-1 py-2 text-center">
      <dt className="eyebrow">{label}</dt>
      <dd className="readout mt-0.5 text-xl font-semibold text-bone">{value}</dd>
    </div>
  )
}

/** Figures under a small heading, the table running to a phone's edges as the simulator's defences do. */
function StatsTable({
  title,
  columns,
  wide = false,
  children,
}: {
  title: string
  columns: readonly string[]
  /** Its first column holds names, so it takes the room the figures leave. */
  wide?: boolean
  children: ReactNode
}) {
  return (
    <section className="space-y-2">
      <h3 className="font-display text-lg leading-tight font-bold text-bone">{title}</h3>
      <div className="phone-bleed">
        <table className="w-full table-fixed border-y border-edge text-center">
          <thead>
            <tr className="eyebrow">
              {columns.map((column, at) => (
                <th
                  key={column}
                  scope="col"
                  className={wide && !at ? 'w-3/5 py-1.5 bleed-px-2 text-left font-normal' : 'px-1 py-1.5 font-normal last:bleed-px-1'}
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </section>
  )
}
