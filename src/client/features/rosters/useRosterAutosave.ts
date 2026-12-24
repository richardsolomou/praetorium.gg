import { useMutation, useQueryClient } from '@tanstack/react-query'
import { posthog } from 'posthog-js'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { OlderCopy } from '../../../core/customUnits'
import type { RosterPick } from '../../../core/roster'
import type { DiscoverList } from '../../../core/rosterTrending'
import { saveRoster } from '../../functions'
import { invalidateSavedRosters } from '../../queries'
import { localEngine } from '../../offline/localRuntime'
import { useSettled } from '../../useSettled'
import { draftKey, type RosterDraft, rosterDraftOf, savedDraft } from './rosterDraft'
import type { RosterSetup } from './RosterSetupDialog'
import { saveFailureReason } from './saveFailure'

type OpenedRoster = Parameters<typeof savedDraft>[0] & { picks: RosterPick[]; updatedAt?: number }
type SavedPrep = Parameters<typeof savedDraft>[1]

/**
 * The builder's draft and the autosave that keeps the saved row in step with it.
 *
 * `reload` takes the copy the page was opened with into the builder again, once a
 * newer saved copy arrives and nothing on this page is waiting to be saved.
 */
export function useRosterAutosave({
  initial,
  olderCopy = false,
  prep,
  name,
  setup,
  savedPrep,
  annotated,
  editable,
  guest,
  discoverySource,
  remindersPending,
  reload,
}: {
  initial: OpenedRoster
  /** Whether `initial` is a copy an older app left on this device, and what of the server's it lacks. */
  olderCopy?: OlderCopy
  prep: SavedPrep
  name: string
  setup: Omit<RosterSetup, 'name'>
  savedPrep: SavedPrep
  annotated: RosterDraft['picks']
  editable: boolean
  guest?: { onDraftChange: (draft: RosterDraft) => boolean }
  discoverySource?: DiscoverList['source']
  remindersPending: boolean
  reload: () => void
}) {
  const savedId = initial.id
  const queryClient = useQueryClient()
  const listName = name.trim()
  const storedPrep = useMemo(
    () => ({ stratagems: savedPrep.stratagems, secondaries: savedPrep.secondaries, remindersEnabled: true }),
    [savedPrep],
  )
  const draft = rosterDraftOf({ ...setup, name }, { id: savedId || undefined, picks: annotated, prep: storedPrep, source: initial.source })
  const currentDraftKey = draftKey(draft)
  // The last draft sent, starting from the row the list was opened from. A list nobody
  // has saved yet has no row, so its first draft is always sent.
  const [openedAs] = useState(() => (savedId ? draftKey(savedDraft(initial, prep)) : null))
  const lastSaved = useRef(openedAs)
  const lastApplied = useRef(openedAs)
  // A refetch can settle this save while the page still holds the copy from before it,
  // so a copy is only adopted if the server wrote it at or after the newest save.
  const savedAt = useRef(initial.updatedAt ?? 0)
  // Whether the picks this page edits came from a copy without the customisations. A refetch can mark the device copy while
  // the page keeps the picks it opened with, so the mark comes from the copy the page last took in, never the device's.
  const fromOlderCopy = useRef(olderCopy)
  // A copy is taken in from an effect, after the render that adopts it built its draft from the picks before it, so any
  // other effect of that render, or the save on leaving from it, would send that draft over the copy (`saveDraft`).
  const adoptions = useRef(0)
  // Read at render on purpose: what counts is how many copies were taken in before this render's draft was built.
  const adoptedBefore = adoptions.current
  const reportedDiscoverEdit = useRef(false)
  const reportDiscoverEdit = () => {
    if (!discoverySource || reportedDiscoverEdit.current) return
    reportedDiscoverEdit.current = true
    posthog.capture('roster_discovery_copy_edited', { source: discoverySource, guest: Boolean(guest) })
  }
  const save = useMutation({
    scope: { id: 'roster-autosave' },
    // One of a run of edits: what follows a save is done once they pause (`createQueryClient`).
    meta: { settles: true },
    mutationFn: async () => {
      // An edit that lands just as a save starts is the draft it sends, so record that one: going back to the draft the
      // save was started for would otherwise read as already sent.
      lastSaved.current = currentDraftKey
      const { updatedAt } = await saveRoster({ data: draft, fromOlderCopy: fromOlderCopy.current, settling: true })
      return { key: currentDraftKey, updatedAt }
    },
    onSuccess: async ({ key, updatedAt }) => {
      lastApplied.current = key
      savedAt.current = Math.max(savedAt.current, updatedAt)
      reportDiscoverEdit()
      // A queued save reaches the server later; its acknowledgement refreshes saved rosters then.
      if (!localEngine()) await invalidateSavedRosters(queryClient)
    },
    // What the row holds is unknown after a failure, so the next draft is sent whatever it is.
    onError: (error) => {
      lastSaved.current = null
      posthog.capture('roster_save_failed', { reason: saveFailureReason(error) })
    },
  })

  // Held steppers and typed names change many times a second; the service is sent one save per pause while the mutation
  // still reads the newest draft.
  const settledPicks = useSettled(annotated)
  const settledListName = useSettled(listName)
  const adoptSaved = useEffectEvent(reload)
  useEffect(() => {
    if (!savedId) return
    const incoming = draftKey(savedDraft(initial, prep))
    if (incoming === lastApplied.current) {
      // The page already shows this copy, so a marked one holds no customisation the page lacks.
      if (!olderCopy) fromOlderCopy.current = false
      return
    }
    if ((initial.updatedAt ?? 0) < savedAt.current) return
    if (save.isPending || currentDraftKey !== lastSaved.current || settledListName !== listName || settledPicks !== annotated) return

    lastApplied.current = incoming
    lastSaved.current = incoming
    fromOlderCopy.current = olderCopy
    adoptions.current += 1
    adoptSaved()
  }, [annotated, currentDraftKey, initial, listName, olderCopy, prep, save.isPending, savedId, settledListName, settledPicks])
  const saveDraft = () => {
    if (!editable || !setup.catalogueId) return
    // Taking a copy in needs this draft to be the one last sent, so nothing unsent is lost; the next render sends edits.
    if (adoptedBefore !== adoptions.current) return
    if (currentDraftKey === lastSaved.current) return
    lastSaved.current = currentDraftKey
    if (guest) {
      if (guest.onDraftChange(draft)) reportDiscoverEdit()
    } else save.mutate()
  }
  // Without a device's store, leaving inside a settle pause would otherwise drop the last edit, and a seal right after would
  // read the list without it. A full page load or a closed tab runs no unmount, so only a device keeps those.
  const saveDraftOnLeave = useRef(saveDraft)
  // Kept to the latest committed render's save, as leaving runs after the last commit.
  useEffect(() => {
    saveDraftOnLeave.current = saveDraft
  })
  useEffect(() => () => saveDraftOnLeave.current(), [])
  useEffect(() => {
    // A device keeps each edit at once, so leaving the page a moment after one keeps it, and its queue sends the list to
    // the service once the edits pause (`SyncEngine.sync`). A visitor's list is only ever kept here. Without a device's
    // store, as on a phone shell too old to keep saved work, the service is sent the list once it settles.
    // Saved when what it saves changes, the list below, not whenever saveDraft, new each render, is, nor a visitor's
    // handlers, which stay a visitor's.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
    if (!guest && !localEngine() && (settledListName !== listName || settledPicks !== annotated)) return
    saveDraft()
    // The mutation reads the complete rendered draft. A later render queues behind
    // this one, so the final request always contains the newest state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editable, listName, annotated, settledListName, settledPicks, setup, storedPrep])

  /** Whether the server holds the draft this page shows. */
  const applied = useCallback(() => currentDraftKey === lastApplied.current, [currentDraftKey])
  /** Records a save made outside the autosave, so the autosave does not send the same row again. */
  const markSaved = useCallback((key: string, updatedAt: number) => {
    lastSaved.current = key
    lastApplied.current = key
    savedAt.current = Math.max(savedAt.current, updatedAt)
  }, [])
  // Between an edit settling and its save starting, nothing is pending yet, so an
  // unconfirmed draft counts as saving too; otherwise the page reads saved for a render.
  const saving =
    !guest &&
    (save.isPending ||
      remindersPending ||
      settledPicks !== annotated ||
      settledListName !== listName ||
      // Read at render on purpose: every write to it comes with a render, as a save settling, the adopted row's reload,
      // or the save that calls `markSaved`, so it is never stale here.
      // eslint-disable-next-line react/refs
      (editable && currentDraftKey !== lastApplied.current))

  return { draft, storedPrep, save, saving, applied, markSaved }
}
