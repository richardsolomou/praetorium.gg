import { useMutation, useQueryClient } from '@tanstack/react-query'
import { posthog } from 'posthog-js'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { STALE_SAVE_MESSAGE } from '../../../core/rosterLock'
import { ROSTER_SESSION_IDLE_MS, type RosterSession } from '../../../core/rosterRevisions'
import type { OlderCopy } from '../../../core/savedRoster'
import type { RosterPick } from '../../../core/roster'
import type { DiscoverList } from '../../../core/rosterTrending'
import { saveRoster } from '../../functions'
import { invalidateSavedRosters } from '../../queries'
import { rosterAccessKey, rosterBootstrapKey } from '../../queries/queryKeys'
import { localEngine } from '../../offline/localRuntime'
import { useSettled } from '../../useSettled'
import { draftKey, editedDraft, type RosterDraft, rosterDraftOf, savedDraft } from './rosterDraft'
import type { RosterSetup } from './RosterSetupDialog'
import { saveFailureReason } from './saveFailure'

type OpenedRoster = Parameters<typeof savedDraft>[0] & { picks: RosterPick[]; updatedAt?: number }
type SavedPrep = Parameters<typeof savedDraft>[1]

/**
 * One edit session while the editor stays open: a new one after the idle time with no save, and after the player names
 * or restores a version (`endSession`). Leaving the editor ends it, since the next opening starts another.
 */
function useEditSession() {
  const session = useRef<{ id: string; startedAt: number; at: number } | null>(null)
  const next = useCallback((): RosterSession => {
    const now = Date.now()
    const held = session.current
    session.current =
      held && now - held.at <= ROSTER_SESSION_IDLE_MS && now >= held.at
        ? { ...held, at: now }
        : { id: crypto.randomUUID(), startedAt: now, at: now }
    return { ...session.current }
  }, [])
  const end = useCallback(() => {
    session.current = null
  }, [])
  return { next, end }
}

/**
 * `reload` takes the page's opening copy into the builder again, once a newer saved copy arrives and nothing here is
 * waiting to be saved. `revision` is the version of the list the page read, undefined for a copy only the device read,
 * which every save names, straight to the service or through the device's queue, so one written over a version restored
 * since is refused rather than undo it.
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
  revision,
}: {
  initial: OpenedRoster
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
  revision?: string | null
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
  // A list nobody has saved yet has no row, so its first draft is always sent.
  const [openedAs] = useState(() => (savedId ? draftKey(savedDraft(initial, prep)) : null))
  const lastSaved = useRef(openedAs)
  const lastApplied = useRef(openedAs)
  /** Who sees the plan as this page last read or saved it, which a save says only once the page changed it (`editedDraft`). */
  const switchRead = useRef(initial.startingPlanShown)
  // A refetch can settle this save while the page still holds the copy from before it, so only a copy written at or
  // after the newest save is adopted.
  const savedAt = useRef(initial.updatedAt ?? 0)
  // The mark comes from the copy the page last took in, never the device's, which a refetch can mark while the page
  // keeps the picks it opened with.
  const fromOlderCopy = useRef(olderCopy)
  // The render that adopts a copy built its draft from the picks before it, so any other effect of that render, or the
  // save on leaving, would send that draft over the copy (`saveDraft`).
  const adoptions = useRef(0)
  // Read at render on purpose: what counts is how many copies were taken in before this render's draft was built.
  const adoptedBefore = adoptions.current
  const session = useEditSession()
  // Moved on by each answer from the service, and by each copy the page takes in. A device's queue answers before the
  // service names a version, so there it stays the one the page read.
  const headRevision = useRef(revision)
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
      // An edit that lands just as a save starts is the draft it sends, so record that one, or going back to the first
      // draft would read as already sent.
      lastSaved.current = currentDraftKey
      const device = Boolean(localEngine())
      const read = headRevision.current
      const saved = await saveRoster({
        data: {
          ...editedDraft(draft, { startingPlanShown: switchRead.current }),
          session: session.next(),
          // A device's queue checks its own version too, which follows the device's copy, so a restore another tab made
          // there would pass it; one that leaves the version out, as after a copy only the device read, checks that alone.
          ...(device ? (read === undefined ? {} : { expectedRevision: read }) : { expectedRevision: read ?? null }),
        },
        fromOlderCopy: fromOlderCopy.current,
        settling: true,
      })
      return {
        key: currentDraftKey,
        startingPlanShown: draft.startingPlanShown,
        updatedAt: saved.updatedAt,
        revision: !device && 'revision' in saved ? saved.revision : undefined,
      }
    },
    onSuccess: async ({ key, startingPlanShown, updatedAt, revision: saved }) => {
      if (saved !== undefined) headRevision.current = saved
      lastApplied.current = key
      switchRead.current = startingPlanShown
      savedAt.current = Math.max(savedAt.current, updatedAt)
      reportDiscoverEdit()
      // A queued save reaches the server later; its acknowledgement refreshes saved rosters then.
      if (!localEngine()) await invalidateSavedRosters(queryClient)
    },
    // What the row holds is unknown after a failure, so the next draft is sent whatever it is.
    onError: (error) => {
      lastSaved.current = null
      posthog.capture('roster_save_failed', { reason: saveFailureReason(error) })
      // The list moved on without this page, as after a restore elsewhere: the page reads it again and takes it in, and
      // the edit it could not save is left behind rather than undo that.
      if (error instanceof Error && error.message === STALE_SAVE_MESSAGE && savedId) {
        lastSaved.current = currentDraftKey
        // Taken in even when it holds what the page opened with, as a restore of it does, so the edit shown is replaced.
        lastApplied.current = null
        void queryClient.invalidateQueries({ queryKey: rosterAccessKey(savedId), exact: true })
        void queryClient.invalidateQueries({ queryKey: rosterBootstrapKey(savedId), exact: true })
      }
    },
  })

  // Held steppers and typed names change many times a second, so one save is sent per pause while the mutation still
  // reads the newest draft.
  const settledPicks = useSettled(annotated)
  const settledListName = useSettled(listName)
  const adoptSaved = useEffectEvent(reload)
  useEffect(() => {
    if (!savedId) return
    const incoming = draftKey(savedDraft(initial, prep))
    if (incoming === lastApplied.current) {
      // The page already shows this copy, so a marked one holds no customisation the page lacks.
      if (!olderCopy) fromOlderCopy.current = false
      // A version can hold what the page shows, as one restored to the same list, so its version is taken in alone. Only
      // with no edit waiting: an edit made against the list before that version would otherwise pass as made after it,
      // so it is sent with the version it began on, and a restore since refuses it.
      const unchanged = currentDraftKey === lastApplied.current && settledListName === listName && settledPicks === annotated
      if (revision !== undefined && !save.isPending && unchanged) headRevision.current = revision
      return
    }
    if ((initial.updatedAt ?? 0) < savedAt.current) return
    if (save.isPending || currentDraftKey !== lastSaved.current || settledListName !== listName || settledPicks !== annotated) return

    lastApplied.current = incoming
    lastSaved.current = incoming
    headRevision.current = revision
    switchRead.current = initial.startingPlanShown
    fromOlderCopy.current = olderCopy
    adoptions.current += 1
    adoptSaved()
  }, [annotated, currentDraftKey, initial, listName, olderCopy, prep, revision, save.isPending, savedId, settledListName, settledPicks])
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
  // Without a device's store, leaving inside a settle pause would drop the last edit, and a seal right after would read
  // the list without it; a full page load or closed tab runs no unmount.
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

  const applied = useCallback(() => currentDraftKey === lastApplied.current, [currentDraftKey])
  /** Records a save made outside the autosave, so the autosave does not send the same row again. */
  const markSaved = useCallback((key: string, updatedAt: number) => {
    lastSaved.current = key
    lastApplied.current = key
    savedAt.current = Math.max(savedAt.current, updatedAt)
  }, [])
  // Between an edit settling and its save starting nothing is pending yet, so an unconfirmed draft counts as saving too.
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

  /** When the list was last saved as this page knows it, which a restore checks the list against. */
  const lastSavedAt = useCallback(() => savedAt.current, [])
  /**
   * Takes in the list as a restore this page made left it, dated by the service's version: a device's own saves carry its
   * clock, which can run ahead of the service's and would otherwise leave the restored copy looking older than the edits
   * it replaced. The page made the restore, so a device's queue never reads its next edits as written before it.
   * The restore waits for the autosave, so the page's last save is what it shows: a version holding that same list leaves
   * the row as it was, and there is nothing to take in.
   */
  const adoptRestored = useCallback((updatedAt: number) => {
    savedAt.current = updatedAt
    if (localEngine()) headRevision.current = undefined
  }, [])

  return {
    draft,
    storedPrep,
    save,
    saving,
    applied,
    markSaved,
    // A reviewed setup change is an edit made in this editor too, so it joins the session its other saves are in.
    nextSession: session.next,
    endSession: session.end,
    savedAt: lastSavedAt,
    adoptRestored,
  }
}
