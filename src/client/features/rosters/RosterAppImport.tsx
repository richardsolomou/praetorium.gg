import { groupBy, toggled } from '../../../core/collections'
import { newRecruitShareId } from '../../../core/newRecruit'
import { useMutation } from '@tanstack/react-query'
import { Copy, LoaderCircle, TriangleAlert } from 'lucide-react'
import { posthog } from 'posthog-js'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Problem } from '../../components/Problem'
import { ProgressBar } from '../../components/ProgressBar'
import { findImportableRosters } from '../../functions'
import { countLabel } from '../../text'
import { reportImportFailure } from './importReport'
import { isMatchedImport, type MatchedImport } from './importedSetup'

type Found = Awaited<Awaited<ReturnType<typeof findImportableRosters>>['rosters'][number]>

const matched = (found: Found): found is Extract<Found, { kind: 'read' }> & { imported: MatchedImport } =>
  found.kind === 'read' && isMatchedImport(found.imported)
const complete = (imported: MatchedImport) => !imported.unknown.length && !imported.unplaced.length
/** Counted this page load, by outcome and list, so a repeated search, which mounts a new picker, doesn't count again. */
const counted = new Set<string>()

/**
 * A list that matched completely can be imported with others in one go, any other opens the review; `onImport` is absent
 * where only one list may be kept.
 */
export function RosterAppImport({
  links,
  formId,
  className,
  working,
  onSearching,
  onReview,
  onImport,
}: {
  links: string[]
  formId: string
  className?: string
  working: boolean
  onSearching: (searching: boolean) => void
  onReview: (imported: MatchedImport) => void
  onImport?: (imported: readonly MatchedImport[]) => void
}) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [progress, setProgress] = useState<{ read: number; total: number } | null>(null)
  const find = useMutation({
    mutationFn: async () => {
      setProgress(null)
      if (links.length > 20) throw new Error('Paste up to 20 New Recruit share links at a time.')
      const result = await findImportableRosters({ data: { source: 'newrecruit', links } })
      const total = result.rosters.length
      let read = 0
      setProgress({ read, total })
      return Promise.all(
        result.rosters.map((pending) =>
          pending.then((found) => {
            setProgress({ read: ++read, total })
            return found
          }),
        ),
      )
    },
    onMutate: () => onSearching(true),
    onSettled: () => onSearching(false),
    onError: () => posthog.capture('roster_app_import_failed', { source: 'newrecruit', reason: 'request' }),
    onSuccess: (rosters) => {
      const whole = rosters.filter((found) => matched(found) && complete(found.imported))
      posthog.capture('roster_app_import_found', {
        source: 'newrecruit',
        found: true,
        rosters: rosters.length,
        complete: whole.length,
        unread: rosters.filter((found) => found.kind === 'unread').length,
      })
      setChosen(new Set(whole.map((found) => found.key)))
      // Each link is one the player chose, so a list it cannot import whole counts when found, reviewed or not.
      rosters.forEach(countShortfall)
    },
  })
  const count = (outcome: string, key: string, capture: () => void) => {
    if (counted.has(`${outcome}:${key}`)) return
    counted.add(`${outcome}:${key}`)
    capture()
  }
  const countReview = (key: string, imported: MatchedImport) =>
    count('review_required', key, () =>
      posthog.capture('roster_import_review_required', {
        source: 'newrecruit',
        missing_count: imported.unknown.length,
        unplaced_count: imported.unplaced.length,
      }),
    )
  /** Counts a list that cannot be imported whole the way the pasted link would be, without a report. */
  const countShortfall = (found: Found) => {
    if (matched(found)) {
      if (!complete(found.imported)) countReview(found.key, found.imported)
      return
    }
    const reason = found.kind === 'unread' ? 'share_link' : 'catalogue_unmatched'
    count(reason, found.key, () =>
      posthog.capture('roster_import_failed', { reason, source: 'newrecruit', input: 'text', format: 'newrecruit' }),
    )
  }
  /** Lists already reported, so going back and forth between reviews files each one once. */
  const reported = useRef(new Set<string>())
  const review = (key: string, imported: MatchedImport) => {
    if (!complete(imported)) {
      countReview(key, imported)
      // Only a review files the report, so a search of many links sends no burst.
      if (!reported.current.has(key)) {
        reported.current.add(key)
        reportImportFailure({
          reason: 'review_required',
          inputKind: 'newrecruit-link',
          unknown: imported.unknown,
          unplaced: imported.unplaced,
          input: `https://www.newrecruit.eu/app/list/${key}`,
        })
      }
    }
    onReview(imported)
  }
  const rosters = find.data ?? null
  const unread = groupBy(rosters?.filter((found) => found.kind === 'unread') ?? [], (found) => found.problem)
  const picked =
    rosters?.filter((found) => matched(found) && chosen.has(found.key)).map((found) => (found as { imported: MatchedImport }).imported) ??
    []

  return (
    <div className={className ? `space-y-3 ${className}` : 'space-y-3'}>
      {/* The dialog's own button submits it. */}
      <form
        id={formId}
        hidden
        onSubmit={(event) => {
          event.preventDefault()
          if (!find.isPending && !working) find.mutate()
        }}
      />
      {find.isPending ? (
        <ProgressBar
          label="Lists read"
          value={progress?.read}
          max={progress?.total}
          status={progress?.total ? `Read ${progress.read} of ${countLabel(progress.total, 'list')}…` : 'Finding lists…'}
        />
      ) : null}
      {find.error ? <Problem error={find.error} /> : null}
      {rosters?.length ? (
        <ul className="space-y-1.5" aria-label="Lists found">
          {rosters.map((found) => {
            if (found.kind === 'unread') {
              const affected = unread.get(found.problem)!
              if (affected[0] !== found) return null
              return (
                <li key={found.key} className="flex items-start gap-2 rounded-lg border border-edge bg-sunken p-3 text-sm text-dim">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-discarded" aria-hidden />
                  <div className="min-w-0">
                    <p>{found.problem}</p>
                    {affected.map(({ key }) => (
                      <p key={key} className="text-xs break-all">
                        {links.find((url) => (newRecruitShareId(url) ?? url) === key) ?? key}
                      </p>
                    ))}
                  </div>
                </li>
              )
            }
            if (!matched(found))
              return (
                <li key={found.key} className="flex items-start gap-2 rounded-lg border border-edge bg-sunken p-3 text-sm text-dim">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-discarded" aria-hidden />
                  <span>
                    {found.imported.name}: {found.imported.unknown[0]?.reason ?? 'its army was not recognised'}
                  </span>
                </li>
              )
            const { imported } = found
            const whole = complete(imported)
            const id = `import-app-${found.key}`
            return (
              <li key={found.key} className="flex items-center gap-3 rounded-lg border border-edge bg-sunken p-3">
                {onImport && whole ? (
                  <input
                    id={id}
                    type="checkbox"
                    className="size-5 shrink-0 accent-parchment"
                    checked={chosen.has(found.key)}
                    disabled={working}
                    onChange={(event) => setChosen((current) => toggled(current, found.key, event.target.checked))}
                  />
                ) : null}
                <label htmlFor={onImport && whole ? id : undefined} className="min-w-0 flex-1 text-sm">
                  <span className="block truncate font-semibold">{imported.name}</span>
                  <span className="block text-xs text-dim">
                    {imported.catalogueName?.split(' - ').at(-1)} · {imported.units.length} of{' '}
                    {countLabel(imported.sourceUnitCount, 'entry', 'entries')}
                    {imported.currentPoints === null ? '' : ` · ${imported.currentPoints} points`}
                  </span>
                  {whole ? null : (
                    <span className="block text-xs text-discarded">
                      {countLabel(imported.unknown.length + imported.unplaced.length, 'thing')} to check before importing
                    </span>
                  )}
                </label>
                {!onImport || !whole ? (
                  <Button size="sm" variant="outline" disabled={working} onClick={() => review(found.key, imported)}>
                    Review
                  </Button>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
      {onImport && rosters?.length ? (
        <Button className="w-full" disabled={!picked.length || working} onClick={() => onImport(picked)}>
          {working ? <LoaderCircle className="animate-spin" /> : <Copy />}
          {picked.length ? `Import ${countLabel(picked.length, 'roster')}` : 'Choose rosters to import'}
        </Button>
      ) : null}
    </div>
  )
}
