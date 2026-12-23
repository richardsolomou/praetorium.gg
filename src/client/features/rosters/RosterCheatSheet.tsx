import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { attachedUnitList, attachedUnitName } from '../../../core/attachedUnits'
import { cheatSheet } from '../../../core/cheatSheet'
import type { RosterPick } from '../../../core/roster'
import { Problem } from '../../components/Problem'
import { combatantDatasheetsQuery } from '../../queries'
import { CheatSheetCards, CheatSheetSkeleton } from './CheatSheetCards'

/** A roster's cheat sheet on a page of its own, for a phone at the table or one sheet of paper, with nothing else of the list. */
export function RosterCheatSheet({
  name,
  headline,
  catalogueId,
  detachmentIds,
  picks,
  units,
  onClose,
}: {
  name: string
  headline: string
  catalogueId: string
  detachmentIds: readonly string[]
  picks: readonly RosterPick[]
  /** The list's priced units, each keyed by its pick. */
  units: readonly { key: number; name: string }[]
  onClose: () => void
}) {
  const { rows, request } = useMemo(() => {
    const groups = attachedUnitList(units.map(({ key, name: unit }) => ({ key, name: unit, attachedTo: picks[key]?.attachedTo })))
    const listed = groups.map(({ host, joined }) => ({
      key: String(host.key),
      name: attachedUnitName(
        host.name,
        joined.map((unit) => unit.name),
      ),
      pickIndex: host.key,
    }))
    return { rows: listed, request: { picks: [...picks], pickIndices: listed.map((row) => row.pickIndex), inactivePicks: [] } }
  }, [picks, units])
  const { data, error } = useQuery(combatantDatasheetsQuery({ catalogueId, detachmentIds: [...detachmentIds], ...request }))
  const sheet = useMemo(() => cheatSheet(rows, data), [rows, data])
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-roster-print-screen data-roster-cheat-sheet>
      <div className="mx-auto max-w-5xl px-3 pb-8 sm:px-5">
        <div className="flex gap-2 py-3" data-print-hide>
          <Button variant="outline" onClick={onClose}>
            Return to roster
          </Button>
          <Button disabled={!data} onClick={() => window.print()}>
            Print
          </Button>
        </div>
        <header className="mb-3 border-b border-edge pb-2">
          <p className="text-sm text-dim print:text-[7pt]">Cheat sheet</p>
          <h1 className="font-display text-2xl leading-tight font-semibold text-bone print:text-[15pt]">{name}</h1>
          <p className="text-sm text-dim print:text-[8pt]">{headline}</p>
        </header>
        {error && !data ? (
          <Problem className="text-sm">The datasheets could not be loaded. Try again shortly.</Problem>
        ) : data ? (
          <CheatSheetCards units={sheet} catalogueId={catalogueId} picks={picks} />
        ) : (
          <CheatSheetSkeleton />
        )}
      </div>
    </div>
  )
}
