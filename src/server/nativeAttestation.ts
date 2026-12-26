import { hash, createPrivateKey } from 'node:crypto'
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

/** Google resets a spent daily quota at midnight Pacific time. */
function nextPacificMidnight(now: number) {
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(pacificDate.formatToParts(now).find((p) => p.type === type)!.value)
  const nextDay = Date.UTC(part('year'), part('month') - 1, part('day') + 1)
  // Pacific midnight is 07:00 UTC in daylight time and 08:00 UTC in standard time.
  const daylight = nextDay + 7 * HOUR_MS
  return Number(pacificHour.format(daylight)) === 0 ? daylight : nextDay + 8 * HOUR_MS
}
/**
 * Anyone can spend the quota with tokens of the right shape, so while it is spent `verifiedNative` says so and the page
 * tells an Android player to try later or use a password.
 */
let playQuotaPausedUntil = 0
const playQuotaPaused = () => Date.now() < playQuotaPausedUntil

export function resetPlayQuotaPause() {
  playQuotaPausedUntil = 0
}
/**
 * Google documents a shape, a compact JWE, only for Classic requests, and the app makes Standard ones, so this drops
 * only text no token could be.
 */
const TOKEN_CHARACTERS = /^[\w.+/=-]+$/

export type NativeStartProof = { keyId?: string; assertion?: string; integrityToken?: string }

/** Each platform is on only when its configuration is complete; with none, the shell offers password sign-in. */
export type NativeAttestation = {
  platforms: ReadonlySet<NativeAuthPlatform>
  /** What the shell needs before it can ask for a proof, sent with the nonce: Play's cloud project number. */
  shellSettings: (platform: NativeAuthPlatform) => Record<string, string>
  /** False for any key whose attestation of `challenge` does not hold. */
  registerKey: (input: { keyId: string; attestation: string; challenge: string }) => Promise<boolean>
  /**
   * `verified` only when `proof` is the platform's proof of exactly `clientData`, spending what it must so it never
   * counts twice.
   */
  verifyStart: (platform: NativeAuthPlatform, proof: NativeStartProof, clientData: string) => Promise<NativeProofOutcome>
}

export type AppAttestKeys = {
  /** The key attested against `environment`; a key from Apple's other service is no key at all. */
  find: (keyId: string, environment: AppAttestEnvironment) => Promise<AttestedKey | null>
  save: (key: AttestedKey, environment: AppAttestEnvironment) => Promise<void>
  /** False when another assertion moved the counter first. */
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

/** A setting it cannot read leaves the app on password sign-in, which beats failing the whole site. */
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

/** On when all three settings are set and readable, the Play app-signing certificate among the fingerprints. */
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

/** Before any kill switch. */
export function verifiedNativePlatforms(environment: NodeJS.ProcessEnv): ReadonlySet<NativeAuthPlatform> {
  const ios = appAttestConfig(environment)
  const android = playIntegrityConfig(environment)
  return new Set([
    ...(ios && 'appId' in ios ? ['ios' as const] : []),
    ...(android && 'project' in android && !playQuotaPaused() ? ['android' as const] : []),
  ])
}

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
      // Each decode spends Play's daily quota, which the start's rate limit, single-use nonce and token length bound; a
      // forged token can take any shape, so this drops only text that no token could be.
      if (!proof.integrityToken || !TOKEN_CHARACTERS.test(proof.integrityToken)) return 'malformed_proof'
      if (playQuotaPaused()) return 'quota_spent'
      const requestHash = hash('sha256', clientData)
      const asked = Date.now()
      try {
        return playVerdictOutcome(await verdictOf(proof.integrityToken), { packageName: APP_ID, requestHash, certificates })
      } catch (error) {
        if (error instanceof PlayQuotaSpent) {
          // Timed from the request: a pause that ended sooner would offer Android a start that fails again, and one
          // timed from a late answer would skip a reset that already happened.
          playQuotaPausedUntil = Math.max(playQuotaPausedUntil, nextPacificMidnight(asked))
          log('native_play_integrity_quota_spent')
          return 'quota_spent'
        }
        // An error's own message can quote the token or Google's answer.
        const failed = error instanceof PlayDecodeFailed ? error : new PlayDecodeFailed('decode_error')
        log('native_play_integrity_failed', { reason: failed.reason, status: failed.status })
        return failed.reason
      }
    },
  }
}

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
