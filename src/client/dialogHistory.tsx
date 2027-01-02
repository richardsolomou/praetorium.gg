import { useRouter, type AnyRouter, type RouterHistory } from '@tanstack/react-router'
import { createContext, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'

/** The index of the entry a dialog took, not a flag, because entries stacked on it copy its state. */
type DialogState = { dialogEntry?: number }
type OpenDialog = { close: () => void; finished: () => void; index?: number }
type DialogEntry = { key: string | undefined; dialog: OpenDialog | null }

/** Long enough for a dialog that closes by changing the address to have closed. */
const REVIEW_MS = 250

const isDialogEntry = (state: unknown) => {
  const { dialogEntry, __TSR_index: index } = state as DialogState & { __TSR_index: number }
  return dialogEntry !== undefined && dialogEntry === index
}

/** Whether going back from here closes a dialog rather than leaving the page. */
export const backClosesDialog = isDialogEntry

/**
 * A page opened from a dialog takes the dialog's entry over: left beneath the page, it would be a stop of its own on the
 * way back, previewed by a back swipe with the dialog open.
 */
export function leaveFromDialogs(history: RouterHistory) {
  const { push } = history
  history.push = (path, state, options) => {
    const { location } = history
    if (!isDialogEntry(location.state) || new URL(path, window.location.origin).pathname === location.pathname)
      return push(path, state, options)
    history.replace(path, { ...state, dialogEntry: undefined }, options)
  }
}

/**
 * Gives every open dialog a history entry of its own on the page's address, so Back, and a phone's back swipe, closes the
 * one on top. A dialog closed any other way takes its entry back out.
 */
function createDialogHistory(router: AnyRouter) {
  const history: RouterHistory = router.history
  const open: OpenDialog[] = []
  const entries = new Map<number, DialogEntry>()
  let last = history.location
  let timer: ReturnType<typeof setTimeout> | undefined
  let reviewTimer: ReturnType<typeof setTimeout> | undefined
  /** Steps back the page itself asked for, taken together with those of the dialogs closing with it. */
  let asked = 0
  let returning = 0
  let overtaken = false
  let listening = false
  /** Another page is loading, which a step back now would cancel. Spare entries wait in case it never arrives. */
  let leaving = false

  const here = () => history.location.state
  const vacant = (index: number) => entries.has(index) && !entries.get(index)!.dialog

  const navigate = (options: { href: string; replace?: boolean; state: (state: object) => object }) =>
    void router.navigate({
      ...options,
      // The check for a newer build waits a tick, and this has to be on the page's own address before anything else moves.
      ignoreBlocker: true,
      resetScroll: false,
      hashScrollIntoView: false,
    } as Parameters<typeof router.navigate>[0])

  const enter = (dialog: OpenDialog) => {
    // Pushing now would leave the step back under way landing on the entry it was meant to take out.
    if (returning) return
    const index = here().__TSR_index
    // An entry already spare, such as one whose dialog is opening another or one a reload kept, serves as it is.
    const spare = vacant(index) || (isDialogEntry(here()) && !entries.has(index))
    if (!spare) {
      // The history joins what one tick writes into a single entry, but dialogs that open together each step back over one.
      history.flush()
      navigate({ href: history.location.href, state: (state) => ({ ...state, dialogEntry: index + 1 }) })
      history.flush()
    }
    const own = here().__TSR_index
    dialog.index = own
    entries.set(own, { key: here().__TSR_key, dialog })
  }

  const settle = () => {
    timer = undefined
    if (leaving) return
    // Another step now would go back twice; landing looks again.
    if (returning) return
    let below = here().__TSR_index
    // The page's own step passes a dialog that stays open too, which then takes an entry over where the page lands.
    while (asked ? entries.has(below) : vacant(below)) below--
    const steps = asked + here().__TSR_index - below
    asked = 0
    if (!steps) return
    returning = steps
    history.go(-steps)
  }
  const settleSoon = () => {
    // After the click that closed the dialog, which may also open another or leave the page.
    timer ??= setTimeout(settle)
  }

  const review = () => {
    if (returning) return
    if (isDialogEntry(here()) && !entries.has(here().__TSR_index)) {
      entries.set(here().__TSR_index, { key: here().__TSR_key, dialog: null })
    }
    // One that refused to close, such as while it saves.
    for (const dialog of open) if (dialog.index === undefined) enter(dialog)
    settle()
  }

  const landed = (location: typeof last) => {
    leaving = false
    const left = last
    last = location
    const index = location.state.__TSR_index
    const steps = returning
    returning = 0
    if (overtaken) {
      overtaken = false
      return history.go(steps)
    }
    const samePage = location.pathname === left.pathname
    const top = entries.get(left.state.__TSR_index)
    // The router would scroll to the top for the browser to scroll back, and from stacked dialogs WebKit draws the page where it
    // was yet takes taps as if it were at the top.
    if (samePage && top) router._scroll.n = false
    let page = left.state.__TSR_index
    while (entries.has(page)) page--
    // What the page wrote to its address or state while a dialog was open belongs to the page, not to the dialog's entry.
    if (samePage && top && index < left.state.__TSR_index && index >= page && top.key !== left.state.__TSR_key) {
      const { dialogEntry } = location.state as DialogState
      navigate({ href: left.href, replace: true, state: () => ({ ...left.state, dialogEntry }) })
      const entry = entries.get(index)
      if (entry) entry.key = here().__TSR_key
    }
    const passed = open.filter((dialog) => dialog.index !== undefined && dialog.index > index)
    for (const dialog of passed.toReversed()) {
      entries.get(dialog.index!)!.dialog = null
      dialog.index = undefined
      if (samePage && !steps) dialog.close()
    }
    if (steps) for (const dialog of open) if (dialog.index === undefined) enter(dialog)
    clearTimeout(reviewTimer)
    reviewTimer = setTimeout(review, REVIEW_MS)
  }

  return {
    listen: () => {
      last = history.location
      listening = true
      open.forEach((dialog) => dialog.index ?? enter(dialog))
      const leave = () => {
        leaving = true
      }
      window.addEventListener('beforeunload', leave)
      const stop = history.subscribe(({ location, action }) => {
        if (action.type !== 'PUSH' && action.type !== 'REPLACE') return landed(location)
        const left = last
        last = location
        if (action.type === 'REPLACE') {
          // `leaveFromDialogs`, whose entry is a page's from here on.
          if (location.pathname !== left.pathname && entries.delete(location.state.__TSR_index)) overtaken = returning > 0
          return
        }
        for (const index of entries.keys()) if (index >= location.state.__TSR_index) entries.delete(index)
        // Pushed before the browser took a step back, which now lands on the page this left.
        overtaken = returning > 0
      })
      return () => {
        stop()
        window.removeEventListener('beforeunload', leave)
        listening = false
        clearTimeout(timer)
        clearTimeout(reviewTimer)
        timer = undefined
      }
    },
    opened: (dialog: OpenDialog) => {
      leaving = false
      open.push(dialog)
      if (listening) enter(dialog)
    },
    closed: (dialog: OpenDialog, dismissed: boolean) => {
      const at = open.indexOf(dialog)
      const below = open[at - 1]
      open.splice(at, 1)
      // Waits, as one dialog often makes way for another.
      if (!dismissed && below) setTimeout(() => open.at(-1) === below && below.finished())
      const entry = dialog.index === undefined ? undefined : entries.get(dialog.index)
      dialog.index = undefined
      if (entry?.dialog !== dialog) return
      entry.dialog = null
      settleSoon()
    },
    /** Goes back as the page, past the entries of dialogs over it that are closing. */
    stepBack: (steps = 1) => {
      if (!entries.has(here().__TSR_index)) {
        returning = steps
        return history.go(-steps)
      }
      asked += steps
      settleSoon()
    },
    /** The index of the page's own entry, beneath any dialog's. */
    pageIndex: () => {
      let index = here().__TSR_index
      while (entries.has(index)) index--
      return index
    },
  }
}

const DialogHistoryContext = createContext<ReturnType<typeof createDialogHistory> | null>(null)

export function DialogHistoryProvider({ children }: { children: ReactNode }) {
  const router = useRouter()
  const [dialogs] = useState(() => createDialogHistory(router))
  // Not before the router itself listens, which it does once laid out.
  useEffect(() => dialogs.listen(), [dialogs])
  return <DialogHistoryContext value={dialogs}>{children}</DialogHistoryContext>
}

/** Steps a page takes through its own history, wherever dialogs over it have entries too. */
export function usePageHistory() {
  const dialogs = useContext(DialogHistoryContext)
  const { history } = useRouter()
  return useMemo(
    () => ({
      stepBack: (steps = 1) => (dialogs ? dialogs.stepBack(steps) : history.go(-steps)),
      pageIndex: () => (dialogs ? dialogs.pageIndex() : history.location.state.__TSR_index),
    }),
    [dialogs, history],
  )
}

type Actions = { close: () => void }
type ChangeDetails = { isCanceled: boolean }

export type BackCloses = {
  /** False for a dialog whose page already holds it in history, or that nothing closes. */
  history?: boolean
  /** What Back does where it doesn't close the dialog. */
  onBack?: () => void
  /** Called when a dialog opened over this one closes because it did its work, not because the reader dismissed it. */
  onFinished?: () => void
}

/** The root props that let Back close a Base UI dialog, alert dialog or drawer. */
export function useBackCloses<A extends Actions, D extends ChangeDetails>({
  open,
  defaultOpen = false,
  onOpenChange,
  history = true,
  onBack,
  onFinished,
}: BackCloses & { open?: boolean; defaultOpen?: boolean; onOpenChange?: (open: boolean, details: D) => void }) {
  const dialogs = useContext(DialogHistoryContext)
  const [ownOpen, setOwnOpen] = useState(defaultOpen)
  const actionsRef = useRef<A>(null)
  const dismissed = useRef(false)
  const close = useEffectEvent(() => (onBack ? onBack() : actionsRef.current?.close()))
  const finished = useEffectEvent(() => onFinished?.())
  const shown = open ?? ownOpen
  // Before the dialog paints, so a back swipe previews the page without it.
  useLayoutEffect(() => {
    if (!dialogs || !history || !shown) return
    const dialog: OpenDialog = { close: () => close(), finished: () => finished() }
    dismissed.current = false
    dialogs.opened(dialog)
    return () => dialogs.closed(dialog, dismissed.current)
  }, [dialogs, history, shown])
  return {
    open: shown,
    actionsRef,
    onOpenChange: (next: boolean, details: D) => {
      dismissed.current = !next
      onOpenChange?.(next, details)
      if (!details.isCanceled) setOwnOpen(next)
    },
  }
}
