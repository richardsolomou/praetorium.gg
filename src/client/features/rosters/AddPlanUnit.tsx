import { useQuery } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { UnitPicker } from '../../components/UnitPicker'
import { priceQuery, unitsQuery } from '../../queries'
import type { PlannedBase } from '../reference/missions/deploymentPlanModel'
import { type PlannedRoster, useRosterBases } from '../reference/missions/useRosterBases'

/** What a datasheet starts as doesn't depend on the battle size, which a price asks for. */
const ANY_SIZE = 2_000

/** Adds a unit of the roster's faction to the plan alone, with the models and bases its datasheet starts with. */
export function AddPlanUnit({
  roster,
  onAdd,
}: {
  roster: Pick<PlannedRoster, 'catalogueId' | 'detachmentIds'>
  onAdd: (unit: { name: string; bases: PlannedBase[] }) => void
}) {
  const { catalogueId, detachmentIds } = roster
  const [adding, setAdding] = useState<{ entryId: string; name: string } | null>(null)
  const { data: units, isError, refetch } = useQuery(unitsQuery(catalogueId, undefined, [], detachmentIds))
  const index = useMemo(() => [{ catalogueId, name: 'Units', units: units?.filter((unit) => !unit.allied) ?? [] }], [catalogueId, units])
  if (isError && !units)
    return (
      <div className="flex items-center gap-3 text-sm text-dim">
        <p className="min-w-0 flex-1">Units to add couldn’t be loaded.</p>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    )
  return (
    <>
      <UnitPicker
        ariaLabel="Add a unit not in your list"
        placeholder={adding ? `Adding ${adding.name}…` : 'Add a unit not in your list'}
        searchPlaceholder="Search units…"
        emptyText="No units match."
        className="w-full"
        loading={!units}
        disabled={adding !== null}
        index={index}
        onUnitChange={(_, entryId) => setAdding({ entryId, name: units?.find((each) => each.id === entryId)?.name ?? '' })}
      />
      {adding ? (
        <StartingBases
          roster={roster}
          entryId={adding.entryId}
          onRead={(bases) => {
            if (bases) onAdd({ name: adding.name, bases })
            else toast.error(`${adding.name} couldn’t be added. Try again shortly.`)
            setAdding(null)
          }}
        />
      ) : null}
    </>
  )
}

/** Reads the bases a unit starts with, priced as the builder first adds it; null where they can't be told. */
function StartingBases({
  roster: { catalogueId, detachmentIds },
  entryId,
  onRead,
}: {
  roster: Pick<PlannedRoster, 'catalogueId' | 'detachmentIds'>
  entryId: string
  onRead: (bases: PlannedBase[] | null) => void
}) {
  const starts = useQuery(priceQuery(catalogueId, detachmentIds, null, ANY_SIZE, [], [], null, [], true))
  const first = starts.data?.unitLimits?.find((unit) => unit.id === entryId)?.vs
  const picks = useMemo(() => [{ entryId, ...(first ? { vs: first } : {}) }], [entryId, first])
  const priced = useQuery({ ...priceQuery(catalogueId, detachmentIds, null, ANY_SIZE, picks), enabled: starts.isSuccess })
  const bases = useRosterBases({ catalogueId, detachmentIds, picks, nicknames: [], units: priced.data?.units })?.[0]?.bases
  const failed = starts.isError || priced.isError || (priced.isSuccess && !priced.data?.units.length)
  const read = failed ? null : bases
  const reported = useRef(false)
  const report = useEffectEvent(onRead)
  useEffect(() => {
    // An effect can run again on the same answer, which would add the unit twice.
    if (read === undefined || reported.current) return
    reported.current = true
    report(read)
  }, [read])
  return null
}
