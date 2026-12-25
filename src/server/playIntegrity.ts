import { importPKCS8, SignJWT } from 'jose'
import { z } from 'zod'
import type { NativeProofOutcome, NoVerdict } from './nativeSignInProgress'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/playintegrity'
const REQUEST_MS = 5000
/** How old a verdict may be: the shell asks for it moments before it starts, so anything older is a replay. */
const VERDICT_MS = 2 * 60 * 1000

const serviceAccountSchema = z.object({ client_email: z.string().min(1), private_key: z.string().min(1) })
export type PlayServiceAccount = z.infer<typeof serviceAccountSchema>

/** The service account from `PLAY_INTEGRITY_SERVICE_ACCOUNT_BASE64`, its JSON key in base64, or a refusal naming the variable. */
export function playServiceAccount(value: string) {
  const parsed = serviceAccountSchema.safeParse(
    (() => {
      try {
        return JSON.parse(Buffer.from(value, 'base64').toString('utf8')) as unknown
      } catch {
        return null
      }
    })(),
  )
  if (!parsed.success) throw new Error('PLAY_INTEGRITY_SERVICE_ACCOUNT_BASE64 must be a base64 Google service account JSON key')
  return parsed.data
}

const verdictSchema = z.object({
  tokenPayloadExternal: z.object({
    requestDetails: z.object({
      requestPackageName: z.string(),
      requestHash: z.string().optional(),
      timestampMillis: z.coerce.number(),
    }),
    appIntegrity: z.object({
      appRecognitionVerdict: z.string(),
      packageName: z.string().optional(),
      certificateSha256Digest: z.array(z.string()).optional(),
    }),
    deviceIntegrity: z.object({ deviceRecognitionVerdict: z.array(z.string()).optional() }).optional(),
    /** Present on a test response, which Play Console gives a license tester as set there, whatever the device. */
    testingDetails: z.object({ isTestingResponse: z.boolean() }).optional(),
  }),
})
export type PlayVerdict = z.infer<typeof verdictSchema>

/**
 * `verified` when Google's decoded verdict shows the request came from this package, signed by one of its certificates, as Play
 * installed it, on a device that meets device integrity, asking for exactly this request hash within the last two
 * minutes, and not a test response, which Play Console makes up for a license tester. Play licensing is not required:
 * the store build is free, and side-loaded copies already fail recognition. Any other verdict answers with the first check
 * it fails, ordered so the word names the cause: Google leaves the app unevaluated on a device it doesn't trust, and calls
 * an app signed with another certificate unrecognized.
 */
export function playVerdictOutcome(
  verdict: PlayVerdict,
  expected: { packageName: string; requestHash: string; certificates: readonly Buffer[]; now?: number },
): NativeProofOutcome {
  const { requestDetails, appIntegrity, deviceIntegrity, testingDetails } = verdict.tokenPayloadExternal
  const age = (expected.now ?? Date.now()) - requestDetails.timestampMillis
  const digests = (appIntegrity.certificateSha256Digest ?? []).map((digest) => Buffer.from(digest, 'base64'))
  const signedByUs = digests.some((digest) => expected.certificates.some((certificate) => certificate.equals(digest)))
  if (testingDetails?.isTestingResponse === true) return 'test_response'
  if (requestDetails.requestPackageName !== expected.packageName) return 'wrong_package'
  if (requestDetails.requestHash !== expected.requestHash) return 'request_mismatch'
  if (!(age >= -VERDICT_MS && age <= VERDICT_MS)) return 'stale_verdict'
  if (!(deviceIntegrity?.deviceRecognitionVerdict ?? []).includes('MEETS_DEVICE_INTEGRITY')) return 'device_integrity'
  if (digests.length > 0 && !signedByUs) return 'certificate_mismatch'
  if (appIntegrity.appRecognitionVerdict === 'UNEVALUATED') return 'not_evaluated'
  if (appIntegrity.appRecognitionVerdict !== 'PLAY_RECOGNIZED') return 'not_from_play'
  if (appIntegrity.packageName !== expected.packageName) return 'wrong_package'
  return signedByUs ? 'verified' : 'certificate_mismatch'
}

/** Google's answer once the project's daily decode quota is spent. */
export class PlayQuotaSpent extends Error {
  constructor() {
    super('Play Integrity decode quota spent')
  }
}

/** Why Google gave no verdict, without its answer's text, which can quote the token or the payload. */
export class PlayDecodeFailed extends Error {
  constructor(
    readonly reason: Exclude<NoVerdict, 'quota_spent'> | 'unreadable_token',
    readonly status?: number,
  ) {
    super(`Play Integrity ${reason}`)
  }
}

/** Asks Google and reads the whole answer in the time allowed; one that never arrives is Google being unreachable. */
async function askGoogle(url: string, init: RequestInit) {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_MS) })
    return { ok: response.ok, status: response.status, text: await response.text() }
  } catch {
    throw new PlayDecodeFailed('google_unreachable')
  }
}

function readAnswer<T>(schema: z.ZodType<T>, { status, text }: { status: number; text: string }) {
  try {
    return schema.parse(JSON.parse(text))
  } catch {
    throw new PlayDecodeFailed('decode_error', status)
  }
}

const accessTokenSchema = z.object({ access_token: z.string(), expires_in: z.number() })

/** Decodes integrity tokens through Google's server API, with one cached access token per service account. */
export function playIntegrityDecoder(account: PlayServiceAccount, packageName: string) {
  let cached: { token: string; expiresAt: number } | null = null
  const accessToken = async () => {
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token
    const now = Math.floor(Date.now() / 1000)
    const assertion = await new SignJWT({ scope: SCOPE })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(account.client_email)
      .setAudience(TOKEN_URL)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(await importPKCS8(account.private_key, 'RS256'))
    const answer = await askGoogle(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    })
    // Too many token requests says nothing about the credential, and isn't the day's decode quota, which pauses Android.
    const busy = answer.status === 429 || answer.status >= 500
    if (!answer.ok) throw new PlayDecodeFailed(busy ? 'google_unreachable' : 'credential_refused', answer.status)
    const body = readAnswer(accessTokenSchema, answer)
    cached = { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 }
    return cached.token
  }
  return async (integrityToken: string): Promise<PlayVerdict> => {
    const answer = await askGoogle(`https://playintegrity.googleapis.com/v1/${encodeURIComponent(packageName)}:decodeIntegrityToken`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ integrity_token: integrityToken }),
    })
    if (answer.status === 429) throw new PlayQuotaSpent()
    if (answer.status >= 500) throw new PlayDecodeFailed('google_unreachable', answer.status)
    // Google refuses a service account that may not read this app's verdicts here, not at the token endpoint.
    if (answer.status === 401 || answer.status === 403) throw new PlayDecodeFailed('credential_refused', answer.status)
    if (answer.status === 400) throw new PlayDecodeFailed('unreadable_token', answer.status)
    if (!answer.ok) throw new PlayDecodeFailed('decode_error', answer.status)
    return readAnswer(verdictSchema, answer)
  }
}
