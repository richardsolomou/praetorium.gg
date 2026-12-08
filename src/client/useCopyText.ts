import { posthog } from 'posthog-js'
import { useCallback, useRef, useState } from 'react'
import { downloadFile } from './downloadFile'
import { nativeBridgeVersion } from './nativeBridge'
import { useClientValue } from './useClientValue'

/** Why there is nothing to copy, shown to the player as it is in place of the write's failure. */
export class CopyRefusal extends Error {}

/** A superseded copy's text, refused so its `ClipboardItem` never reaches the clipboard. */
class SupersededCopy extends Error {}

/**
 * The app's latest clipboard write. There is one clipboard behind every copy, so starting one anywhere supersedes the rest;
 * it counts during the tap itself, ahead of any render a busy button waits for, so two taps in one tick still take turns.
 */
let clipboardWrite = 0

/**
 * Clipboard writes whose outcome is shown, where only the latest attempt may set `copied` or `problem`, and only the app's
 * latest copy may write: an earlier one, from this or any other copy, gives way rather than land after it.
 */
export function useCopyText() {
  const [copied, setCopied] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const attempt = useRef(0)
  const reset = useCallback(() => {
    attempt.current++
    setCopied(false)
    setProblem(null)
  }, [])
  /**
   * Resolves whether the write reached the clipboard; it must start during the tap, which browsers require of a write.
   * `write` resolves false when it gave way to a later attempt without writing; a write overtaken once it finished
   * resolves false too, as the clipboard no longer holds it.
   */
  const settle = async (
    write: (latest: () => boolean) => Promise<boolean | void>,
    { failure, operation }: { failure: string; operation: string },
  ) => {
    reset()
    const current = attempt.current
    // `reset` only moves this copy's attempt on; starting a copy anywhere moves the app's write on.
    const writeId = ++clipboardWrite
    const latest = () => current === attempt.current && writeId === clipboardWrite
    try {
      if ((await write(latest)) === false || !latest()) return false
      setCopied(true)
      return true
    } catch (error) {
      const refused = error instanceof CopyRefusal
      if (!refused) posthog.captureException(error, { operation })
      if (latest()) setProblem(refused ? error.message : failure)
      return false
    }
  }
  /**
   * Resolves whether the text reached the clipboard; text worked out during the tap may refuse with a `CopyRefusal`.
   * Text still on its way, such as a read the tap started, is written as a `ClipboardItem` started now: Safari keeps the
   * tap's permission only for a write started during it. A browser without `ClipboardItem` writes the text once it arrives.
   */
  const copy = (text: string | (() => string) | Promise<string>, outcome: { failure: string; operation: string }) =>
    settle(async (latest) => {
      if (!(text instanceof Promise)) return navigator.clipboard.writeText(typeof text === 'string' ? text : text())
      if (typeof ClipboardItem === 'undefined' || typeof navigator.clipboard.write !== 'function') {
        const value = await text
        // A copy started since has the clipboard, or will once its own text arrives; this older text must not replace it.
        if (!latest()) return false
        return navigator.clipboard.writeText(value)
      }
      const blob = text.then((value) => {
        // The item was handed to the browser during the tap, so a copy started since can only stop it by failing it.
        if (!latest()) throw new SupersededCopy()
        return new Blob([value], { type: 'text/plain' })
      })
      // A write refused before the browser reads the item leaves `blob` unobserved, so its own rejection is caught here;
      // the write still rejects when `blob` does.
      void blob.catch(() => undefined)
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })])
      } catch (error) {
        // A copy started since owns the outcome, so this one's failure, its own stop included, is not the player's.
        if (!latest()) return false
        // The browser reports a failed item as its own error, so the text's reason, such as a `CopyRefusal`, comes first.
        await text
        throw error
      }
    }, outcome)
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
  // Text still on its way goes to `copy` during the tap, so the app's write keeps the tap's permission; a download waits for it.
  const exportText = async (
    text: string | Promise<string>,
    { name, type, operation }: { name: string; type: string; operation: string },
  ) => {
    if (inNativeApp()) await copy(text, { failure: 'Copy failed. Try again.', operation })
    else downloadFile(name, await text, type)
  }
  return { exportText, native, copied, problem }
}
