import { posthog } from 'posthog-js'
import { useCallback, useRef, useState } from 'react'
import { downloadFile } from './downloadFile'
import { nativeBridgeVersion } from './nativeBridge'
import { useClientValue } from './useClientValue'

/** Clipboard writes whose outcome is shown, where only the latest attempt may set `copied` or `problem`. */
export function useCopyText() {
  const [copied, setCopied] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const attempt = useRef(0)
  const reset = useCallback(() => {
    attempt.current++
    setCopied(false)
    setProblem(null)
  }, [])
  /** Resolves whether the write reached the clipboard; it must start during the tap, which browsers require of a write. */
  const settle = async (write: () => Promise<void>, { failure, operation }: { failure: string; operation: string }) => {
    reset()
    const current = attempt.current
    try {
      await write()
      if (current === attempt.current) setCopied(true)
      return true
    } catch (error) {
      posthog.captureException(error, { operation })
      if (current === attempt.current) setProblem(failure)
      return false
    }
  }
  /** Resolves whether the text reached the clipboard. */
  const copy = (text: string, outcome: { failure: string; operation: string }) => settle(() => navigator.clipboard.writeText(text), outcome)
  /**
   * Copies text still on its way, such as a read the tap started. Safari keeps the tap's permission only for a write
   * started during it, so the write starts now and waits on the text; a browser without `ClipboardItem` writes it once it arrives.
   */
  const copyLater = (text: Promise<string>, outcome: { failure: string; operation: string }) =>
    settle(
      async () =>
        typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard.write === 'function'
          ? navigator.clipboard.write([
              new ClipboardItem({ 'text/plain': text.then((value) => new Blob([value], { type: 'text/plain' })) }),
            ])
          : navigator.clipboard.writeText(await text),
      outcome,
    )
  return { copy, copyLater, copied, problem, reset }
}

const inNativeApp = () => nativeBridgeVersion() !== undefined

/** Text a player takes away: copied in the app, where a download goes nowhere, and saved as a file elsewhere. */
export function useExportText() {
  const { copy, copied, problem } = useCopyText()
  // The shell sets the bridge before hydration, so reading it during render would make the app's
  // first render ("Copy") differ from the server's ("Export") and break hydration.
  const native = useClientValue(inNativeApp, false)
  // A tap replayed after hydration runs the hydration render's handler, so the action reads the bridge itself.
  const exportText = async (text: string, { name, type, operation }: { name: string; type: string; operation: string }) => {
    if (inNativeApp()) await copy(text, { failure: 'Copy failed. Try again.', operation })
    else downloadFile(name, text, type)
  }
  return { exportText, native, copied, problem }
}
