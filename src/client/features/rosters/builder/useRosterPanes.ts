import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyedPick } from '../rosterPicks'
import { useMediaQuery } from '../../../useMediaQuery'
import { useHydrated } from '../../../useClientValue'

type RosterPaneHistory =
  | { workspace: string; pane: 'picker' }
  | ({ workspace: string; pane: 'loadout'; returnToPicker?: boolean } & (
      | PaneUnit
      | { preview: { catalogueId: string; entryId: string; name: string } }
    ))

type RosterLocationState = { rosterPane?: RosterPaneHistory }

type PaneUnit = { selectedKey: number; mount?: string; position?: number }

/**
 * The position in `picks` of the unit a loadout entry names, or -1. Each mount of a roster numbers its units afresh, so
 * an entry an earlier mount wrote, such as one gone back to from a datasheet, names its unit by position instead.
 */
export function paneUnitIndex(pane: PaneUnit, picks: readonly { key: number }[], mount: string) {
  if (pane.mount === undefined || pane.mount === mount) return picks.findIndex((pick) => pick.key === pane.selectedKey)
  return pane.position !== undefined && pane.position >= 0 && pane.position < picks.length ? pane.position : -1
}

const ROSTER_PANE_HASH = 'roster-pane'

/** The width from which the loadout sits beside the roster instead of over it: `roster-split` in styles.css. */
export const LOADOUT_INLINE = '(min-width: 860px)'

export function useRosterPanes({ path, workspacePath, picks }: { path: string; workspacePath: string; picks: readonly KeyedPick[] }) {
  const navigate = useNavigate()
  const router = useRouter()
  const [selected, setSelected] = useState<number | null>(null)
  const [preview, setPreview] = useState<{ catalogueId: string; entryId: string; name: string } | null>(null)
  const [showing, setShowing] = useState<'picker' | 'loadout' | null>(null)
  // The server draws the desktop workspace; the browser corrects it before the first paint.
  // `roster-wide` in styles.css, from which the picker joins as a third column.
  const wideWorkspace = useMediaQuery('(min-width: 1172px)', true)
  const loadoutInline = useMediaQuery(LOADOUT_INLINE, true)
  const workspaceMeasured = useHydrated()
  const paneHistory = useRouterState({
    select: (state) => {
      if (state.location.hash !== ROSTER_PANE_HASH) return null
      const pane = (state.location.state as RosterLocationState).rosterPane
      return pane?.workspace === workspacePath ? pane : null
    },
  })
  const paneHistoryRef = useRef<RosterPaneHistory | null>(null)
  const paneAfterHistoryBack = useRef<RosterPaneHistory | null>(null)
  const paneHistoryBackPending = useRef(false)
  const paneClosing = useRef(false)
  /** The history entry this workspace opened on, which nothing here may step behind. */
  const openedAt = useRef(router.history.location.state.__TSR_index)
  /*
   * Leave the pane entry, keeping `next` open behind it.
   *
   * Stepping back is only safe over an entry stacked on top of the one this workspace
   * opened on. A restored tab, a reload or a shared link mounts straight onto an open
   * pane, and what sits behind that belongs to whatever opened the roster — the same
   * step would leave the roster altogether. That entry is replaced in place instead.
   */
  const backFromPane = useCallback(
    (next: RosterPaneHistory | null = null) => {
      if (paneHistoryBackPending.current) {
        paneAfterHistoryBack.current = next
        return
      }
      paneHistoryBackPending.current = true
      paneAfterHistoryBack.current = next
      if (router.history.location.state.__TSR_index > openedAt.current) router.history.back()
      else void navigate({ href: path, replace: true, resetScroll: false, state: (current) => ({ ...current, rosterPane: undefined }) })
    },
    [navigate, path, router],
  )

  const [mount] = useState(() => crypto.randomUUID())
  // Read when a pane opens rather than a dependency, so opening a pane keeps the callbacks the roster's cards hold.
  const shownPaneHistory = useRef(paneHistory)
  const shownPicks = useRef(picks)
  useLayoutEffect(() => {
    shownPaneHistory.current = paneHistory
    shownPicks.current = picks
  }, [paneHistory, picks])
  const pushPaneHistory = useCallback(
    (next: RosterPaneHistory, stack = false) => {
      const pane =
        'selectedKey' in next ? { ...next, mount, position: shownPicks.current.findIndex((pick) => pick.key === next.selectedKey) } : next
      paneHistoryRef.current = pane
      void navigate({
        href: `${path}#${ROSTER_PANE_HASH}`,
        hashScrollIntoView: false,
        replace: Boolean(shownPaneHistory.current) && !stack,
        resetScroll: false,
        state: (current) => ({ ...current, rosterPane: pane }) as typeof current,
      })
    },
    [mount, navigate, path],
  )

  useEffect(() => {
    if (!paneHistory) {
      paneHistoryBackPending.current = false
      const closed = paneHistoryRef.current
      if (!closed) return
      paneHistoryRef.current = null
      const next = paneAfterHistoryBack.current
      paneAfterHistoryBack.current = null
      if (next) {
        paneClosing.current = false
        setShowing(next.pane)
        return
      }
      paneClosing.current = true
      setShowing(null)
      if (closed.pane === 'loadout' && loadoutInline) {
        setSelected(null)
        setPreview(null)
      }
      return
    }

    if (paneHistoryRef.current !== paneHistory) paneHistoryBackPending.current = false
    paneHistoryRef.current = paneHistory
    setShowing(paneHistory.pane)
    if (paneHistory.pane === 'picker') return
    if ('preview' in paneHistory) {
      setPreview(paneHistory.preview)
      setSelected(null)
      return
    }
    const selectedIndex = paneUnitIndex(paneHistory, picks, mount)
    if (selectedIndex !== -1) {
      setPreview(null)
      setSelected(selectedIndex)
      // From here on the entry names the unit by this mount's key, which follows it while units are removed or moved, and
      // by where the unit now sits, which the next mount reads; an entry reached by Forward can predate a deletion.
      if (paneHistory.mount !== mount || paneHistory.position !== selectedIndex) {
        pushPaneHistory({ ...paneHistory, selectedKey: picks[selectedIndex]!.key })
      }
      return
    }
    paneHistoryRef.current = null
    setShowing(null)
    setPreview(null)
    setSelected(null)
    backFromPane()
  }, [backFromPane, loadoutInline, mount, paneHistory, picks, pushPaneHistory])

  const closePane = useCallback(() => {
    if (paneHistory) backFromPane()
    else {
      paneHistoryRef.current = null
      setShowing(null)
    }
  }, [backFromPane, paneHistory])

  /**
   * Leave every pane, including a preview stacked over the picker on a narrow screen, so the roster shows beneath; one
   * step back would land on the picker that opened the preview.
   */
  const closeAllPanes = useCallback(() => {
    const stacked =
      paneHistory?.pane === 'loadout' &&
      Boolean(paneHistory.returnToPicker) &&
      router.history.location.state.__TSR_index - 1 > openedAt.current
    if (!stacked) return closePane()
    paneHistoryBackPending.current = true
    paneAfterHistoryBack.current = null
    router.history.go(-2)
  }, [closePane, paneHistory, router])

  const openPicker = useCallback(() => {
    setShowing('picker')
    if (!wideWorkspace) pushPaneHistory({ workspace: workspacePath, pane: 'picker' })
  }, [pushPaneHistory, wideWorkspace, workspacePath])

  const updateLoadoutHistory = useCallback(
    (pane: Extract<RosterPaneHistory, { pane: 'loadout' }>) => {
      const returnToPicker = paneHistory?.pane === 'picker' || (paneHistory?.pane === 'loadout' && Boolean(paneHistory.returnToPicker))
      const next = returnToPicker ? { ...pane, returnToPicker: true } : pane
      if (!loadoutInline) pushPaneHistory(next, paneHistory?.pane === 'picker')
      else if (paneHistory?.pane === 'picker') {
        backFromPane(next)
      }
    },
    [backFromPane, loadoutInline, paneHistory, pushPaneHistory],
  )

  // A pane the workspace is wide enough to draw in place no longer needs a history
  // entry of its own. The widths are the desktop defaults until the workspace is
  // measured, so a mount that lands on an open pane has to wait for that.
  useEffect(() => {
    if (!paneHistory || !workspaceMeasured) return
    const becameInline = paneHistory.pane === 'picker' ? wideWorkspace : loadoutInline
    if (!becameInline) return
    backFromPane(paneHistory)
  }, [backFromPane, loadoutInline, paneHistory, wideWorkspace, workspaceMeasured])

  useEffect(() => {
    if (showing === null) {
      paneClosing.current = false
      return
    }
    if (!workspaceMeasured || paneHistory || paneHistoryRef.current || paneClosing.current) return
    if (showing === 'picker' && !wideWorkspace) pushPaneHistory({ workspace: workspacePath, pane: 'picker' })
    if (showing !== 'loadout' || loadoutInline) return
    if (preview) pushPaneHistory({ workspace: workspacePath, pane: 'loadout', preview })
    else if (selected !== null && picks[selected]) {
      pushPaneHistory({ workspace: workspacePath, pane: 'loadout', selectedKey: picks[selected].key })
    }
  }, [loadoutInline, paneHistory, picks, preview, pushPaneHistory, selected, showing, wideWorkspace, workspaceMeasured, workspacePath])

  return {
    selected,
    setSelected,
    preview,
    setPreview,
    showing,
    setShowing,
    wideWorkspace,
    workspaceMeasured,
    paneHistory,
    closePane,
    closeAllPanes,
    openPicker,
    updateLoadoutHistory,
  }
}
