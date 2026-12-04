import { groupBy, toggled } from '../../../core/collections'
import { newRecruitShareId } from '../../../core/newRecruit'
import { useMutation } from '@tanstack/react-query'
import { Copy, LoaderCircle, Search, TriangleAlert } from 'lucide-react'
import { posthog } from 'posthog-js'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Problem } from '../../components/Problem'
import { ProgressBar } from '../../components/ProgressBar'
import { findImportableRosters } from '../../functions'
import { countLabel } from '../../text'
import { reportImportFailure } from './importReport'
import { isMatchedImport, type MatchedImport } from './importedSetup'

type Found = Awaited<Extract<Awaited<ReturnType<typeof findImportableRosters>>, { found: true }>['rosters'][number]>
type RosterAppSearch = { app: 'battlebase' } | { app: 'newrecruit'; links: string[]; formId: string }

const matched = (found: Found): found is Extract<Found, { kind: 'read' }> & { imported: MatchedImport } =>
  found.kind === 'read' && isMatchedImport(found.imported)
const complete = (imported: MatchedImport) => !imported.unknown.length && !imported.unplaced.length
/**
 * Outcomes already counted this page load, by outcome and list, so a link whose outcome changes counts again but a
 * search repeated after any edit of the pasted text, which mounts a new picker, does not.
 */
const counted = new Set<string>()

/**
 * Lists another app holds, found by player or by link and read the way pasted text is. A list that
 * matched completely can be imported with others in one go; any other opens the usual review first.
 * `onImport` saves the chosen lists, or is absent where only one list may be kept, as for a visitor.
 */
export function RosterAppImport({
  search,
  className,
  working,
  onSearching,
  onReview,
  onImport,
}: {
  search: RosterAppSearch
  className?: string
  working: boolean
  onSearching: (searching: boolean) => void
  onReview: (imported: MatchedImport) => void
  onImport?: (imported: readonly MatchedImport[]) => void
}) {
  const { app } = search
  const [username, setUsername] = useState('')
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [progress, setProgress] = useState<{ read: number; total: number } | null>(null)
  const find = useMutation({
    mutationFn: async () => {
      setProgress(null)
      if (search.app === 'newrecruit' && search.links.length > 20) throw new Error('Paste up to 20 New Recruit share links at a time.')
      const result = await findImportableRosters({
        data: app === 'battlebase' ? { source: 'battlebase', username: username.trim() } : { source: 'newrecruit', links: search.links },
      })
      if (!result.found) return result
      const total = result.rosters.length
      let read = 0
      setProgress({ read, total })
      const rosters = await Promise.all(
        result.rosters.map((pending) =>
          pending.then((found) => {
            setProgress({ read: ++read, total })
            return found
          }),
        ),
      )
      return { found: true as const, rosters }
    },
    onMutate: () => onSearching(true),
    onSettled: () => onSearching(false),
    onError: () => posthog.capture('roster_app_import_failed', { source: app, reason: 'request' }),
    onSuccess: (result) => {
      posthog.capture('roster_app_import_found', {
        source: app,
        found: result.found,
        rosters: result.found ? result.rosters.length : 0,
        complete: result.found ? result.rosters.filter((found) => matched(found) && complete(found.imported)).length : 0,
        unread: result.found ? result.rosters.filter((found) => found.kind === 'unread').length : 0,
      })
      if (!result.found) return
      setChosen(new Set(result.rosters.filter((found) => matched(found) && complete(found.imported)).map((found) => found.key)))
      // Each New Recruit link is one the player chose, so a list it cannot import whole counts when found, reviewed or not.
      if (app === 'newrecruit') result.rosters.forEach(countShortfall)
    },
  })
  const count = (outcome: string, key: string, capture: () => void) => {
    if (counted.has(`${outcome}:${key}`)) return
    counted.add(`${outcome}:${key}`)
    capture()
  }
  const captureReview = (imported: MatchedImport) =>
    posthog.capture('roster_import_review_required', {
      source: app,
      missing_count: imported.unknown.length,
      unplaced_count: imported.unplaced.length,
    })
  const countReview = (key: string, imported: MatchedImport) => count('review_required', key, () => captureReview(imported))
  /** Counts a New Recruit list that cannot be imported whole the way the pasted link would be, without a report. */
  const countShortfall = (found: Found) => {
    if (matched(found)) {
      if (!complete(found.imported)) countReview(found.key, found.imported)
      return
    }
    const reason = found.kind === 'unread' ? 'share_link' : 'catalogue_unmatched'
    count(reason, found.key, () => posthog.capture('roster_import_failed', { reason, source: app, input: 'text', format: 'newrecruit' }))
  }
  /** Lists already reported, so going back and forth between reviews files each one once. */
  const reported = useRef(new Set<string>())
  const review = (key: string, imported: MatchedImport) => {
    if (!complete(imported)) {
      // A New Recruit list counts once a page load, as when found; a BattleBase list counts on its first review here.
      if (app === 'newrecruit') countReview(key, imported)
      else if (!reported.current.has(key)) captureReview(imported)
      // Only a review files the report, so a search of many links sends no burst of them.
      // A New Recruit link is the player's own live list, as when pasted; a BattleBase player's public list can predate a data update.
      if (!reported.current.has(key)) {
        reported.current.add(key)
        if (app === 'newrecruit')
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
  const restart = () => {
    find.reset()
    setChosen(new Set())
  }
  const rosters = find.data?.found ? find.data.rosters : null
  const unread = groupBy(rosters?.filter((found) => found.kind === 'unread') ?? [], (found) => found.problem)
  const picked =
    rosters?.filter((found) => matched(found) && chosen.has(found.key)).map((found) => (found as { imported: MatchedImport }).imported) ??
    []

  return (
    <div className={className ? `space-y-3 ${className}` : 'space-y-3'}>
      <form
        id={search.app === 'newrecruit' ? search.formId : undefined}
        hidden={search.app === 'newrecruit'}
        className="space-y-1"
        onSubmit={(event) => {
          event.preventDefault()
          if (!find.isPending && !working) find.mutate()
        }}
      >
        {app === 'battlebase' ? (
          <>
            <Label htmlFor="import-battlebase-player">BattleBase username</Label>
            <div className="flex gap-2">
              <Input
                id="import-battlebase-player"
                value={username}
                maxLength={64}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                className="h-11"
                onChange={(event) => {
                  setUsername(event.target.value)
                  restart()
                }}
              />
              <Button type="submit" className="h-11" disabled={!username.trim() || find.isPending || working}>
                {find.isPending ? <LoaderCircle className="animate-spin" /> : <Search />} Find
              </Button>
            </div>
            <p className="text-xs text-dim">Anyone’s public rosters, yours or another player’s.</p>
          </>
        ) : null}
      </form>
      {find.isPending ? (
        <ProgressBar
          label="Lists read"
          value={progress?.read}
          max={progress?.total}
          status={progress?.total ? `Read ${progress.read} of ${countLabel(progress.total, 'list')}…` : 'Finding lists…'}
        />
      ) : null}
      {find.error ? <Problem error={find.error} /> : null}
      {find.data && !find.data.found ? <Problem>No BattleBase player is called {username.trim()}.</Problem> : null}
      {rosters && !rosters.length ? <p className="text-sm text-dim">{username.trim()} has no public rosters.</p> : null}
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
                    {search.app === 'newrecruit'
                      ? affected.map(({ key }) => (
                          <p key={key} className="text-xs break-all">
                            {search.links.find((url) => (newRecruitShareId(url) ?? url) === key) ?? key}
                          </p>
                        ))
                      : affected.length > 1 && <p className="text-xs">{countLabel(affected.length, 'list')}</p>}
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
