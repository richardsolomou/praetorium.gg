import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { RosterPick } from '../../../core/roster'
import { comparedDatasheets, unitsByDatasheet } from '../../../core/variantComparison'
import { comparedPicks } from '../../../shared/comparedPicks'
import { copyRosterRevision, nameRosterRevision, restoreRosterRevision, type rosterHistory } from '../../functions'
import { localEngine } from '../../offline/localRuntime'
import { useOnline } from '../../offline/reads'
import { rosterAccessKey, rosterBootstrapKey, rosterHistoryKey } from '../../queries/queryKeys'
import { invalidateSavedRosters, rosterHistoryQuery, rosterRevisionComparisonQuery } from '../../queries/rosters'
import { useMediaQuery } from '../../useMediaQuery'
import { LOADOUT_INLINE } from './builder/useRosterPanes'
import type { KeyedPick } from './rosterPicks'
import { type RosterMarks, rosterMarks } from './variantCompare'

type HistoryPage = NonNullable<Awaited<ReturnType<typeof rosterHistory>>>
export type RosterVersion = HistoryPage['versions'][number]

/**
 * `unavailable` is a version, or the list as edited, that the current army data can't build as it was saved, so nothing
 * can be marked; `offline` is before the version was read.
 */
export type VersionCompareStatus = 'ready' | 'loading' | 'offline' | 'failed' | 'unavailable' | 'unpriced'

/**
 * The list's version history in the unit pane, and the changes since a chosen version marked on the roster. The list as
 * it is being edited is compared, so the marks follow every edit before it saves.
 */
export function useVersionHistory({
  savedId,
  offered,
  locked,
  saving,
  picks,
  takenIn,
  annotated,
  units,
  builtAsSaved,
  listBook,
  priceFailed,
  retryPrice,
  savedAt,
  endSession,
  adoptRestored,
}: {
  savedId: string | undefined
  /** Only the owner reads a list's history. */
  offered: boolean
  locked: boolean
  saving: boolean
  picks: readonly KeyedPick[]
  /** How many times the editor has taken in a list whole, numbering its units afresh. */
  takenIn: number
  annotated: readonly RosterPick[]
  units: Parameters<typeof comparedPicks>[1] | null
  builtAsSaved: boolean
  listBook: string
  priceFailed: boolean
  retryPrice: () => void
  savedAt: () => number
  endSession: () => void
  /** Takes the restored list into the editor by the service's version (`useRosterAutosave`). */
  adoptRestored: (updatedAt: number) => void
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const online = useOnline()
  const [open, setOpen] = useState(false)
  // A phone starts on the pane and puts it away to show the marked roster; a wide screen shows both at once.
  const inline = useMediaQuery(LOADOUT_INLINE, true)
  const [panelChoice, setPanelShown] = useState<boolean | null>(null)
  const panelShown = panelChoice ?? true
  const [viewing, setViewing] = useState<RosterVersion | null>(null)
  const [naming, setNaming] = useState<string | null>(null)
  const [restoring, setRestoringVersion] = useState<RosterVersion | null>(null)
  // The list's version as the history last read it when the player asked to restore, so a read that lands while they
  // confirm doesn't take in another device's edits they haven't seen.
  const seen = useRef(0)
  const reading = Boolean(open && offered && savedId)
  const history = useInfiniteQuery({ ...rosterHistoryQuery(savedId ?? ''), enabled: reading && online })
  const comparison = useQuery({
    ...rosterRevisionComparisonQuery(viewing?.id ?? ''),
    enabled: Boolean(reading && viewing?.id),
  })

  const priced = useMemo(
    () =>
      viewing && units && builtAsSaved
        ? { picks: comparedPicks(annotated, units, listBook), keys: picks.map((pick) => pick.key), takenIn }
        : null,
    [annotated, builtAsSaved, listBook, picks, takenIn, units, viewing],
  )
  // While the editor prices an edit the list as last priced stands in, set while rendering, so the marks don't blink.
  const [lastPriced, setLastPriced] = useState(priced)
  if (priced && priced !== lastPriced) setLastPriced(priced)
  const live = priced ?? (builtAsSaved && viewing ? lastPriced : null)
  const read = comparison.data

  const marks = useMemo((): RosterMarks | null => {
    // Marks from before a list was taken in whole may name units by keys that now belong to others.
    if (!viewing || priceFailed || !read?.units || !live?.picks || live.takenIn !== takenIn) return null
    return rosterMarks(comparedDatasheets([read.datasheets, live.picks]), unitsByDatasheet(live.picks), read.units, live.keys)
  }, [live, priceFailed, read, takenIn, viewing])

  const status = ((): VersionCompareStatus => {
    if (!read && !online) return 'offline'
    if (comparison.isError || (comparison.isSuccess && read === null)) return 'failed'
    if (!builtAsSaved || (read && !read.units)) return 'unavailable'
    if (priceFailed) return 'unpriced'
    if (!read || !live || live.takenIn !== takenIn) return 'loading'
    return 'ready'
  })()

  const close = () => {
    setOpen(false)
    setViewing(null)
    setNaming(null)
    setPanelShown(null)
  }
  const refresh = () => {
    if (!savedId) return
    void queryClient.invalidateQueries({ queryKey: rosterHistoryKey(savedId), exact: true })
  }

  const name = useMutation({
    mutationFn: (input: { id: string; name: string }) => nameRosterRevision({ data: input }),
    onSuccess: () => {
      // A named version is one the player meant to keep, so the next edit starts another.
      endSession()
      refresh()
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Couldn't name the version."),
  })
  // Queued behind the autosave, so the list as it is now is in its history before the version comes back.
  const restore = useMutation({
    scope: { id: 'roster-autosave' },
    mutationFn: (version: RosterVersion) =>
      restoreRosterRevision({
        rosterId: savedId ?? '',
        // A direct editor's saves answer with the server's time; the device store's are the device's own, and it sends
        // the server's version after its edits instead.
        data: { id: version.id ?? '', expectedUpdatedAt: localEngine() ? seen.current : Math.max(seen.current, savedAt()) },
      }),
    onSuccess: async (restored, version) => {
      endSession()
      // Before the reads below bring the restored list, so the editor takes it in whatever its own saves were dated.
      adoptRestored(restored.updatedAt)
      close()
      if (savedId)
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: rosterAccessKey(savedId), exact: true }),
          queryClient.invalidateQueries({ queryKey: rosterBootstrapKey(savedId), exact: true }),
          queryClient.invalidateQueries({ queryKey: rosterHistoryKey(savedId), exact: true }),
        ])
      void invalidateSavedRosters(queryClient)
      toast.success(`Restored ${version.name ? `“${version.name}”` : 'the earlier version'}`)
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Couldn't restore the version.")
      refresh()
    },
  })
  const copy = useMutation({
    mutationFn: (version: RosterVersion) => copyRosterRevision({ data: { id: version.id ?? '' } }),
    onSuccess: async ({ id }) => {
      close()
      await navigate({ to: '/rosters/$id', params: { id } })
      toast.success("You're editing the new roster. The list it came from is unchanged.")
      void invalidateSavedRosters(queryClient)
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Couldn't make the roster."),
  })

  // A list that turns into another's, as after the copy opens, starts with the history put away.
  const [shownFor, setShownFor] = useState(savedId)
  if (shownFor !== savedId) {
    setShownFor(savedId)
    setOpen(false)
    setViewing(null)
  }

  return {
    offered: Boolean(offered && savedId),
    open,
    toggle: () => (open ? close() : (setOpen(true), setPanelShown(true))),
    close,
    online,
    history,
    versions: history.data?.pages.flatMap((page) => page?.versions ?? []) ?? [],
    // The history's own read says so too, as the one after a restore refused on a list locked since the editor read it.
    locked: locked || Boolean(history.data?.pages[0]?.locked),
    saving,
    viewing,
    view: (version: RosterVersion) => {
      setViewing(version.current ? null : version)
      // A phone puts the pane away to show the roster with the version's changes.
      if (!inline && !version.current) setPanelShown(false)
    },
    naming,
    setNaming,
    name,
    restoring,
    setRestoring: (version: RosterVersion | null) => {
      if (version) seen.current = history.data?.pages[0]?.updatedAt ?? 0
      setRestoringVersion(version)
    },
    restore,
    copy,
    marks: open ? marks : null,
    status,
    retry: () => (status === 'unpriced' ? retryPrice() : void comparison.refetch()),
    panelShown: open && panelShown,
    setPanelShown,
    inline,
  }
}

export type VersionHistory = ReturnType<typeof useVersionHistory>
