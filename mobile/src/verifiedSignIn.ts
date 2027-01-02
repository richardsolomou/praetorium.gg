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

/**
 * What the integrity module answers when the phone's Play Store is missing, too old or does not respond. Its
 * `api_not_available` stays out, since Google also gives it when the check is off in our own Play Console.
 */
const PLAY_STORE_CODES = new Set<string | undefined>(['cannot_bind_service', 'play_store_not_found', 'play_store_outdated'])

/** `code` is the integrity module's own fixed word, never an error's message. */
type Ending = { reason: NativeAuthEnding; code?: string }

function startFailure(error: unknown): Ending {
  if (error instanceof VerifiedAuthFailed) return { reason: error.reason }
  const code = INTEGRITY_CODE.exec(String((error as { code?: unknown } | null)?.code))?.[1]?.toLowerCase()
  if (!code) return { reason: 'app_check_failed' }
  if (code === 'network_error') return { reason: 'network', code }
  return { reason: UNAVAILABLE_CODES.has(code) ? 'app_check_unavailable' : 'app_check_failed', code }
}

/** A refusal never reads as a lost connection, nor the reverse, and a sign-in they closed says nothing. */
function endingAlert({ reason, code }: Ending, action: VerifiedAuthRequest['action']): [title: string, message: string] | null {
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
      if (PLAY_STORE_CODES.has(code)) {
        return [
          'Could not open sign-in',
          `Google Play on this phone could not check the app. Update the Play Store and try again, ${otherwise}`,
        ]
      }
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
  /** Null when the player closed it. */
  open(url: string): Promise<string | null>
  collect(callback: Extract<NativeAuthCallback, { kind: 'success' }>): void
  /** The page records how it ended, since it knows what the player asked for. */
  tellPage(ending: Ending): void
  alert(title: string, message: string): void
  captureException(error: unknown): void
}

export async function runVerifiedSignIn(request: VerifiedAuthRequest, shell: VerifiedSignInShell) {
  const end = (ending: Ending) => {
    // The player still hears how it ended when the page can't be told.
    try {
      shell.tellPage(ending)
    } catch (error) {
      shell.captureException(error)
    }
    const alert = endingAlert(ending, request.action)
    if (alert) shell.alert(...alert)
  }
  let start: VerifiedAuthStart
  try {
    start = await startVerifiedAuth(request, shell.device)
  } catch (error) {
    const ending = startFailure(error)
    // The page records these with their code, and nothing in the app can fix a phone's connection or its Play Store.
    if (ending.reason !== 'network' && !PLAY_STORE_CODES.has(ending.code)) shell.captureException(error)
    return end(ending)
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
