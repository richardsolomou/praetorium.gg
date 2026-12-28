import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { useCallback, useEffect, useRef } from 'react'
import { usePageHistory } from './dialogHistory'

type DialogLocationState = { historyDialog?: { hash: string; value: string }; historyDialogOver?: string }

/**
 * The dialog's value lives in its own history entry behind `#hash`, so Back closes it; only `open` pushes that entry,
 * so a dialog that closes by navigating, or that the address opens, would leave a stale one behind.
 */
export function useHistoryDialog(hash: string) {
  const navigate = useNavigate()
  const router = useRouter()
  const { stepBack } = usePageHistory()
  const value = useRouterState({
    select: (state) => {
      const dialog = (state.location.state as DialogLocationState).historyDialog
      return state.location.hash === hash && dialog?.hash === hash ? dialog.value : null
    },
  })
  /** The entry a close already stepped back from, so a second close before the step lands does not leave the page. */
  const leaving = useRef<string | undefined>(undefined)

  const open = useCallback(
    (next: string) => {
      const current = router.history.location.state as DialogLocationState
      void navigate({
        to: '.',
        search: true,
        hash,
        hashScrollIntoView: false,
        resetScroll: false,
        replace: current.historyDialog?.hash === hash,
        state: (state) => ({ ...state, historyDialog: { hash, value: next } }) as typeof state,
      })
    },
    [hash, navigate, router],
  )

  const close = useCallback(() => {
    const entry = router.history.location.state as DialogLocationState & { __TSR_index: number; __TSR_key?: string }
    if (entry.historyDialog?.hash !== hash || leaving.current === entry.__TSR_key) return
    leaving.current = entry.__TSR_key
    if (entry.__TSR_index > 0) stepBack()
    else
      void navigate({
        to: '.',
        search: true,
        hash: '',
        replace: true,
        resetScroll: false,
        state: (state) => ({ ...state, historyDialog: undefined }),
      })
  }, [hash, navigate, router, stepBack])

  return [value, open, close] as const
}

/** A dialog opened over one `useHistoryDialog` holds, in an entry of its own that keeps the first one's, so Back closes only this one. */
export function useDialogOverHistoryDialog() {
  const navigate = useNavigate()
  const router = useRouter()
  const { stepBack } = usePageHistory()
  const value = useRouterState({ select: (state) => (state.location.state as DialogLocationState).historyDialogOver ?? null })
  const leaving = useRef<string | undefined>(undefined)
  // The browser's Forward opens the entry it left again, which has to close too.
  useEffect(() => {
    if (value === null) leaving.current = undefined
  }, [value])

  const open = useCallback(
    (next: string) =>
      void navigate({
        to: '.',
        search: true,
        hash: true,
        hashScrollIntoView: false,
        resetScroll: false,
        state: (state) => ({ ...state, historyDialogOver: next }) as typeof state,
      }),
    [navigate],
  )

  const close = useCallback(() => {
    const entry = router.history.location.state as DialogLocationState & { __TSR_key?: string }
    if (entry.historyDialogOver === undefined || leaving.current === entry.__TSR_key) return
    leaving.current = entry.__TSR_key
    stepBack()
  }, [router, stepBack])

  return [value, open, close] as const
}
