import { createHash, createPrivateKey } from 'node:crypto'
import { and, eq, lt } from 'drizzle-orm'
import type { NativeAuthPlatform } from '../contracts/nativeAuth'
import type { AppDatabase } from '../db/database'
import { nativeAppKey } from '../db/authSchema'
import { verifyAppAssertion, verifyAppAttestation, type AppAttestEnvironment, type AttestedKey } from './appAttest'
import { androidCertificateFingerprints, iosAppId } from './mobileAssociations'
import type { NativeProofOutcome } from './nativeSignInProgress'
import {
  PlayDecodeFailed,
  playIntegrityDecoder,
  PlayQuotaSpent,
  playServiceAccount,
  playVerdictOutcome,
  type PlayVerdict,
} from './playIntegrity'

const APP_ID = 'gg.praetorium'
const HOUR_MS = 60 * 60 * 1000
const pacificHour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' })
const pacificDate = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'numeric', day: 'numeric' })

/** The next midnight in Pacific time, when Google resets a spent daily quota, as epoch milliseconds. */
function nextPacificMidnight(now: number) {
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(pacificDate.formatToParts(now).find((p) => p.type === type)!.value)
  const nextDay = Date.UTC(part('year'), part('month') - 1, part('day') + 1)
  // Pacific midnight is 07:00 UTC in daylight time and 08:00 UTC in standard time.
  const daylight = nextDay + 7 * HOUR_MS
  return Number(pacificHour.format(daylight)) === 0 ? daylight : nextDay + 8 * HOUR_MS
}
/**
 * Until when this process sends no token to Google. Anyone can spend the quota with tokens of the right shape, so while it
 * is spent `verifiedNative` says so and Android shells take the route they would without keys, instead of a start that
 * would fail.
 */
let playQuotaPausedUntil = 0
const playQuotaPaused = () => Date.now() < playQuotaPausedUntil

/** Ends a pause on Play Integrity, for tests. */
export function resetPlayQuotaPause() {
  playQuotaPausedUntil = 0
}
/**
 * The characters an integrity token may hold: base64 in either alphabet, and dots. Google documents a shape, a compact JWE,
 * only for Classic requests. The app makes Standard ones, whose token need not have it, so only Google says what is a token.
 */
const TOKEN_CHARACTERS = /^[\w.+/=-]+$/

/** What a log may say of a token: never any of its text, only how many dots it has and its length, rounded up to a kilobyte. */
const tokenShape = (token: string) => ({ dots: token.split('.').length - 1, kilobytes: Math.ceil(token.length / 1024) })

/** What a shell sends to prove a verified start came from it: an App Attest assertion, or a Play Integrity token. */
export type NativeStartProof = { keyId?: string; assertion?: string; integrityToken?: string }

/**
 * What proves a native sign-in start came from the real app. Each platform is on only when its configuration is
 * complete; with none, the verified path is off and the shell offers password sign-in.
 */
export type NativeAttestation = {
  platforms: ReadonlySet<NativeAuthPlatform>
  /** What the shell needs before it can ask for a proof, sent with the nonce: Play's cloud project number. */
  shellSettings: (platform: NativeAuthPlatform) => Record<string, string>
  /** Keeps an iOS key whose attestation of `challenge` holds; false for any other. */
  registerKey: (input: { keyId: string; attestation: string; challenge: string }) => Promise<boolean>
  /**
   * `verified` only when `proof` is the platform's proof of exactly `clientData`, spending what it must so it never counts
   * twice, and otherwise why not.
   */
  verifyStart: (platform: NativeAuthPlatform, proof: NativeStartProof, clientData: string) => Promise<NativeProofOutcome>
}

export type AppAttestKeys = {
  /** The key attested against `environment`; a key from Apple's other service is no key at all. */
  find: (keyId: string, environment: AppAttestEnvironment) => Promise<AttestedKey | null>
  save: (key: AttestedKey, environment: AppAttestEnvironment) => Promise<void>
  /** Moves a key's counter from `from` to `to`, and says whether it did: false when another assertion moved it first. */
  advance: (keyId: string, from: number, to: number) => Promise<boolean>
}

export function databaseAppAttestKeys(database: AppDatabase): AppAttestKeys {
  return {
    find: async (keyId, environment) => {
      const [row] = await database
        .select()
        .from(nativeAppKey)
        .where(and(eq(nativeAppKey.keyId, keyId), eq(nativeAppKey.environment, environment)))
        .limit(1)
      return row ? { keyId: row.keyId, publicKey: row.publicKey, counter: row.counter } : null
    },
    save: async (key, environment) => {
      // An install that attests a key again, after a reinstall restored its identifier, starts its counter over.
      await database
        .insert(nativeAppKey)
        .values({ ...key, environment })
        .onConflictDoUpdate({ target: nativeAppKey.keyId, set: { publicKey: key.publicKey, counter: key.counter, environment } })
    },
    advance: async (keyId, from, to) => {
      const moved = await database
        .update(nativeAppKey)
        .set({ counter: to })
        .where(and(eq(nativeAppKey.keyId, keyId), eq(nativeAppKey.counter, from), lt(nativeAppKey.counter, to)))
        .returning({ keyId: nativeAppKey.keyId })
      return moved.length === 1
    },
  }
}

const NOTHING: NativeAttestation = {
  platforms: new Set(),
  shellSettings: () => ({}),
  registerKey: async () => false,
  verifyStart: async () => 'malformed_proof',
}

type Log = (event: string, details?: Record<string, unknown>) => void

/**
 * App Attest's settings: on when `NATIVE_APP_ATTEST_ENVIRONMENT` names Apple's service and `APPLE_TEAM_ID` is set. A
 * setting it cannot read leaves the app on password sign-in, which beats failing the whole site.
 */
function appAttestConfig(environment: NodeJS.ProcessEnv) {
  const service = environment.NATIVE_APP_ATTEST_ENVIRONMENT?.trim()
  if (!service) return null
  const team = environment.APPLE_TEAM_ID?.trim() ?? ''
  const apple: AppAttestEnvironment | null = service === 'production' || service === 'development' ? service : null
  try {
    if (!apple) throw new Error('unknown App Attest environment')
    return { appId: iosAppId(team), service: apple }
  } catch {
    return { unreadable: { environment: service, teamIdSet: Boolean(team) } }
  }
}

/**
 * Play Integrity's settings: on when `PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER`, `PLAY_INTEGRITY_SERVICE_ACCOUNT_BASE64` and
 * `ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS` (the Play app-signing certificate among them) are all set and readable.
 */
function playIntegrityConfig(environment: NodeJS.ProcessEnv) {
  const project = environment.PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER?.trim()
  const account = environment.PLAY_INTEGRITY_SERVICE_ACCOUNT_BASE64?.trim()
  if (!project && !account) return null
  const fingerprints = environment.ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS ?? ''
  try {
    if (!project || !/^\d+$/.test(project) || !account) throw new Error('incomplete')
    const certificates = androidCertificateFingerprints(fingerprints).map((value) => Buffer.from(value.replaceAll(':', ''), 'hex'))
    const serviceAccount = playServiceAccount(account)
    // A key that won't import would fail every decode, so it leaves Android off the verified path instead.
    createPrivateKey(serviceAccount.private_key)
    return { project, account: serviceAccount, certificates }
  } catch {
    return { unreadable: { projectSet: Boolean(project), accountSet: Boolean(account), certificatesSet: Boolean(fingerprints.trim()) } }
  }
}

/** The apps this deployment's configuration lets start a verified sign-in now, before any kill switch. */
export function verifiedNativePlatforms(environment: NodeJS.ProcessEnv): ReadonlySet<NativeAuthPlatform> {
  const ios = appAttestConfig(environment)
  const android = playIntegrityConfig(environment)
  return new Set([
    ...(ios && 'appId' in ios ? ['ios' as const] : []),
    ...(android && 'project' in android && !playQuotaPaused() ? ['android' as const] : []),
  ])
}

/** App Attest for the iOS app. */
function appAttest(environment: NodeJS.ProcessEnv, keys: AppAttestKeys, log: Log) {
  const config = appAttestConfig(environment)
  if (!config) return null
  if ('unreadable' in config) {
    log('native_app_attest_unreadable', config.unreadable)
    return null
  }
  const { appId, service } = config
  return {
    register: async (input: { keyId: string; attestation: string; challenge: string }) => {
      const key = verifyAppAttestation({ ...input, appId, environment: service })
      if (!key) return false
      await keys.save(key, service)
      return true
    },
    verify: async (proof: NativeStartProof, clientData: string): Promise<NativeProofOutcome> => {
      if (!proof.keyId || !proof.assertion) return 'malformed_proof'
      const key = await keys.find(proof.keyId, service)
      if (!key) return 'unknown_key'
      const counter = verifyAppAssertion({ appId, assertion: proof.assertion, clientData, key })
      if (counter === null) return 'assertion_refused'
      return (await keys.advance(key.keyId, key.counter, counter)) ? 'verified' : 'assertion_replayed'
    },
  }
}

/** Play Integrity for the Android app. */
function playIntegrity(environment: NodeJS.ProcessEnv, log: Log, decode?: (token: string) => Promise<PlayVerdict>) {
  const config = playIntegrityConfig(environment)
  if (!config) return null
  if ('unreadable' in config) {
    log('native_play_integrity_unreadable', config.unreadable)
    return null
  }
  const { account, certificates, project } = config
  const verdictOf = decode ?? playIntegrityDecoder(account, APP_ID)
  return {
    project,
    verify: async (proof: NativeStartProof, clientData: string): Promise<NativeProofOutcome> => {
      const { integrityToken } = proof
      if (!integrityToken) return 'malformed_proof'
      // Each decode spends Play's daily quota. What bounds that is the start's rate limit, single-use nonce and token length:
      // a forged token can take any shape, so this drops only text that no token could be.
      if (!TOKEN_CHARACTERS.test(integrityToken)) {
        log('native_play_integrity_failed', { reason: 'malformed_proof', ...tokenShape(integrityToken) })
        return 'malformed_proof'
      }
      if (playQuotaPaused()) return 'quota_spent'
      const requestHash = createHash('sha256').update(clientData, 'utf8').digest('hex')
      const asked = Date.now()
      try {
        return playVerdictOutcome(await verdictOf(integrityToken), { packageName: APP_ID, requestHash, certificates })
      } catch (error) {
        if (error instanceof PlayQuotaSpent) {
          // Until the reset after the request: a pause that ended sooner would offer Android a start that fails again, and
          // one timed from a late answer would skip a reset that already happened.
          playQuotaPausedUntil = Math.max(playQuotaPausedUntil, nextPacificMidnight(asked))
          log('native_play_integrity_quota_spent')
          return 'quota_spent'
        }
        // The reason, status and token's shape alone: an error's own message can quote the token or Google's answer.
        const failed = error instanceof PlayDecodeFailed ? error : new PlayDecodeFailed('decode_error')
        log('native_play_integrity_failed', { reason: failed.reason, status: failed.status, ...tokenShape(integrityToken) })
        return failed.reason
      }
    },
  }
}

/** The attestation this deployment's configuration turns on; with none of it, nothing passes and the shells offer passwords. */
export function nativeAttestation(
  environment: NodeJS.ProcessEnv,
  keys: AppAttestKeys,
  options: { log?: Log; decodePlayToken?: (token: string) => Promise<PlayVerdict> } = {},
): NativeAttestation {
  const log: Log = options.log ?? ((event, details) => console.error({ event, ...details }))
  const ios = appAttest(environment, keys, log)
  const android = playIntegrity(environment, log, options.decodePlayToken)
  if (!ios && !android) return NOTHING
  const platforms = new Set<NativeAuthPlatform>([...(ios ? ['ios' as const] : []), ...(android ? ['android' as const] : [])])
  return {
    platforms,
    shellSettings: (platform): Record<string, string> => (platform === 'android' && android ? { cloudProjectNumber: android.project } : {}),
    registerKey: async (input) => (ios ? ios.register(input) : false),
    verifyStart: async (platform, proof, clientData) => {
      const app = platform === 'ios' ? ios : android
      return app ? app.verify(proof, clientData) : 'malformed_proof'
    },
  }
}
