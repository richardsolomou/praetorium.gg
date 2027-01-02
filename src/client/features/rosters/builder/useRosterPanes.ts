import { useNavigate, useRouterState } from '@tanstack/react-router'
import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { afterPaint } from '../../../afterPaint'
import { usePageHistory } from '../../../dialogHistory'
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

/** Each mount of a roster numbers its units afresh, so an entry an earlier mount wrote names its unit by position instead. */
export function paneUnitIndex(pane: PaneUnit, picks: readonly { key: number }[], mount: string) {
  if (pane.mount === undefined || pane.mount === mount) return picks.findIndex((pick) => pick.key === pane.selectedKey)
  return pane.position !== undefined && pane.position >= 0 && pane.position < picks.length ? pane.position : -1
}

const ROSTER_PANE_HASH = 'roster-pane'

/** The width from which the loadout sits beside the roster instead of over it: `roster-split` in styles.css. */
export const LOADOUT_INLINE = '(min-width: 860px)'

export function useRosterPanes({ path, workspacePath, picks }: { path: string; workspacePath: string; picks: readonly KeyedPick[] }) {
  const navigate = useNavigate()
  const { stepBack, pageIndex } = usePageHistory()
  const [selected, setSelected] = useState<number | null>(null)
  const [preview, setPreview] = useState<{ catalogueId: string; entryId: string; name: string } | null>(null)
  const [showing, setShowing] = useState<'picker' | 'loadout' | null>(null)
  // The server draws the desktop workspace, corrected before the first paint; this width is `roster-wide` in styles.css,
  // from which the picker joins as a third column.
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
  const openedAt = useRef(pageIndex())
  /*
   * Stepping back is only safe over an entry stacked on the one this workspace opened on; a restored tab, a reload or a
   * shared link mounts straight onto an open pane, so that entry is replaced in place instead.
   */
  const backFromPane = useCallback(
    (next: RosterPaneHistory | null = null) => {
      if (paneHistoryBackPending.current) {
        paneAfterHistoryBack.current = next
        return
      }
      paneHistoryBackPending.current = true
      paneAfterHistoryBack.current = next
      if (pageIndex() > openedAt.current) stepBack()
      else void navigate({ href: path, replace: true, resetScroll: false, state: (current) => ({ ...current, rosterPane: undefined }) })
    },
    [navigate, pageIndex, path, stepBack],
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

  /**
   * The entry of a pane a press just opened, added once the pane is painted, as the router redraws the roster for it.
   * Never for one opened from a menu or dialog, which is stepping back over its own entry by then.
   */
  const opening = useRef<RosterPaneHistory | null>(null)
  const pushAfterPaint = useCallback(
    (next: RosterPaneHistory, stack = false) => {
      opening.current = next
      void afterPaint().then(() => {
        if (opening.current !== next) return
        opening.current = null
        pushPaneHistory(next, stack)
      })
    },
    [pushPaneHistory],
  )
  useEffect(
    () => () => {
      opening.current = null
    },
    [],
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
      // The entry then names the unit by this mount's key and by where it now sits, which the next mount reads; one
      // reached by Forward can predate a deletion.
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
    const unrecorded = opening.current !== null
    opening.current = null
    if (unrecorded && paneHistory?.pane === 'picker') setShowing('picker')
    else if (paneHistory) backFromPane()
    else {
      paneHistoryRef.current = null
      setShowing(null)
    }
  }, [backFromPane, paneHistory])

  /** Includes a preview stacked over the picker on a narrow screen, where one step back would land on the picker. */
  const closeAllPanes = useCallback(() => {
    const stacked = paneHistory?.pane === 'loadout' && Boolean(paneHistory.returnToPicker) && pageIndex() - 1 > openedAt.current
    if (!stacked) return closePane()
    paneHistoryBackPending.current = true
    paneAfterHistoryBack.current = null
    stepBack(2)
  }, [closePane, pageIndex, paneHistory, stepBack])

  const openPicker = useCallback(() => {
    if (!wideWorkspace) pushAfterPaint({ workspace: workspacePath, pane: 'picker' })
    startTransition(() => setShowing('picker'))
  }, [pushAfterPaint, wideWorkspace, workspacePath])

  const updateLoadoutHistory = useCallback(
    (pane: Extract<RosterPaneHistory, { pane: 'loadout' }>, shown = false) => {
      const returnToPicker = paneHistory?.pane === 'picker' || (paneHistory?.pane === 'loadout' && Boolean(paneHistory.returnToPicker))
      const next = returnToPicker ? { ...pane, returnToPicker: true } : pane
      if (!loadoutInline) (shown ? pushAfterPaint : pushPaneHistory)(next, paneHistory?.pane === 'picker')
      else if (paneHistory?.pane === 'picker') {
        backFromPane(next)
      }
    },
    [backFromPane, loadoutInline, paneHistory, pushAfterPaint, pushPaneHistory],
  )

  // The widths are the desktop defaults until the workspace is measured, so a mount that lands on an open pane has to wait for that.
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
    if (!workspaceMeasured || paneHistory || paneHistoryRef.current || opening.current || paneClosing.current) return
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
    loadoutInline,
    workspaceMeasured,
    paneHistory,
    closePane,
    closeAllPanes,
    openPicker,
    updateLoadoutHistory,
  }
}
