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
  /** Resolves whether the text reached the clipboard. */
  const copy = async (text: string, { failure, operation }: { failure: string; operation: string }) => {
    reset()
    const current = attempt.current
    try {
      await navigator.clipboard.writeText(text)
      if (current === attempt.current) setCopied(true)
      return true
    } catch (error) {
      posthog.captureException(error, { operation })
      if (current === attempt.current) setProblem(failure)
      return false
    }
  }
  return { copy, copied, problem, reset }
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
