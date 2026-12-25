import type { NativeAuthEnding } from '../../src/contracts/nativeAuth'
import type { NativeAuthCallback } from './nativeAuth'
import {
  parseVerifiedReturn,
  startVerifiedAuth,
  verifiedAuthCallback,
  VerifiedAuthFailed,
  type VerifiedAuthDevice,
  type VerifiedAuthRequest,
  type VerifiedAuthStart,
} from './verifiedAuth'

const INTEGRITY_CODE = /^ERR_APP_INTEGRITY_([A-Z_]{1,60})$/
const UNAVAILABLE_CODES = new Set(['google_server_unavailable', 'server_unavailable', 'client_transient_error', 'too_many_requests'])

/** How a sign-in ended, and the integrity module's own code when it had one: a fixed word, never an error's message. */
type Ending = { reason: NativeAuthEnding; code?: string }

function startFailure(error: unknown): Ending {
  if (error instanceof VerifiedAuthFailed) return { reason: error.reason }
  const code = INTEGRITY_CODE.exec(String((error as { code?: unknown } | null)?.code))?.[1]?.toLowerCase()
  if (!code) return { reason: 'app_check_failed' }
  if (code === 'network_error') return { reason: 'network', code }
  return { reason: UNAVAILABLE_CODES.has(code) ? 'app_check_unavailable' : 'app_check_failed', code }
}

/** What the player reads: a refusal never reads as a lost connection, nor the reverse. A sign-in they closed says nothing. */
function endingAlert(reason: NativeAuthEnding, action: VerifiedAuthRequest['action']): [title: string, message: string] | null {
  const linking = action === 'link'
  const otherwise = linking ? 'or link it from praetorium.gg in your browser.' : 'or sign in with your email and password on this page.'
  switch (reason) {
    case 'cancelled':
      return null
    case 'network':
      return ['No connection', 'Praetorium could not be reached. Check your connection and try again.']
    case 'app_refused':
      return [
        'This app could not be verified',
        linking
          ? "Your connection is fine, but this copy of the app can't link sign-in methods. Install Praetorium from the app store, or link it from praetorium.gg in your browser."
          : "Your connection is fine, but this copy of the app can't sign in this way. Sign in with your email and password on this page instead. If you have no password, enter your email and choose Forgot password? to set one.",
      ]
    case 'app_check_unavailable':
      return ['Could not check this app', `Praetorium can't check the app right now. Try again later, ${otherwise}`]
    case 'app_check_failed':
      return ['Could not open sign-in', `This device could not finish the sign-in check. Try again, ${otherwise}`]
    case 'browser_failed':
      return ['Could not open sign-in', `The sign-in page could not be opened. Try again, ${otherwise}`]
    case 'provider_refused':
    case 'collect_failed':
      return ['Sign-in did not finish', 'Return to Praetorium and try the provider again.']
  }
}

export type VerifiedSignInShell = {
  device: VerifiedAuthDevice
  /** Opens the provider and answers the address it returned on, or null when the player closed it. */
  open(url: string): Promise<string | null>
  collect(callback: Extract<NativeAuthCallback, { kind: 'success' }>): void
  /** The page records how it ended, since it knows what the player asked for. */
  tellPage(ending: Ending): void
  alert(title: string, message: string): void
  captureException(error: unknown): void
}

/**
 * Proves the start, opens the provider, and on the verified https return collects the session through the same exchange as
 * the custom-scheme flow. Any other ending reaches the page, and the player when they did not choose it.
 */
export async function runVerifiedSignIn(request: VerifiedAuthRequest, shell: VerifiedSignInShell) {
  const end = (ending: Ending) => {
    // The player still hears how it ended when the page can't be told.
    try {
      shell.tellPage(ending)
    } catch (error) {
      shell.captureException(error)
    }
    const alert = endingAlert(ending.reason, request.action)
    if (alert) shell.alert(...alert)
  }
  let start: VerifiedAuthStart
  try {
    start = await startVerifiedAuth(request, shell.device)
  } catch (error) {
    shell.captureException(error)
    return end(startFailure(error))
  }
  let returned: string | null
  try {
    returned = await shell.open(start.url)
  } catch (error) {
    // The app's proof already passed, so this is the browser's failure and not the check's.
    shell.captureException(error)
    return end({ reason: 'browser_failed' })
  }
  if (returned === null) return end({ reason: 'cancelled' })
  const answer = parseVerifiedReturn(returned)
  if (answer?.kind !== 'success') return end({ reason: 'provider_refused' })
  try {
    shell.collect(verifiedAuthCallback(request, start, answer.code))
  } catch (error) {
    shell.captureException(error)
    end({ reason: 'collect_failed' })
  }
}
