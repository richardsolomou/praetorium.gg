import { createHash, generateKeyPairSync } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nativeAttestation, resetPlayQuotaPause, verifiedNativePlatforms, type AppAttestKeys } from './nativeAttestation'
import { PlayDecodeFailed, PlayQuotaSpent, type PlayVerdict } from './playIntegrity'

afterEach(() => {
  vi.useRealTimers()
  resetPlayQuotaPause()
})

const fingerprint = Array(32).fill('AB').join(':')
const serviceAccount = (privateKey: string) =>
  Buffer.from(JSON.stringify({ client_email: 'verifier@example.test', private_key: privateKey })).toString('base64')
const { privateKey: playKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const account = serviceAccount(playKey.export({ format: 'pem', type: 'pkcs8' }))
const ios = { NATIVE_APP_ATTEST_ENVIRONMENT: 'production', APPLE_TEAM_ID: 'ABCDE12345' }
const android = {
  PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER: '123456789',
  PLAY_INTEGRITY_SERVICE_ACCOUNT_BASE64: account,
  ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS: fingerprint,
}
/** A token as a Standard request, the kind the app makes, can give it: base64url with no dots. Its bytes are made up. */
const integrityToken = Buffer.alloc(900, 'standard token').toString('base64url')

/** Keys nothing reads: these settings tests never reach App Attest's store. */
const noKeys: AppAttestKeys = { find: async () => null, save: async () => {}, advance: async () => false }

describe('native app attestation settings', () => {
  it.each<[string, NodeJS.ProcessEnv, string[]]>([
    ['nothing configured', {}, []],
    ['App Attest', ios, ['ios']],
    ['Play Integrity', android, ['android']],
    ['both', { ...ios, ...android }, ['ios', 'android']],
    ['an unknown Apple service', { ...ios, NATIVE_APP_ATTEST_ENVIRONMENT: 'staging' }, []],
    ['App Attest without a team', { NATIVE_APP_ATTEST_ENVIRONMENT: 'production' }, []],
    ['Play Integrity without the signing certificate', { ...android, ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS: '' }, []],
    ['Play Integrity with an unreadable key', { ...android, PLAY_INTEGRITY_SERVICE_ACCOUNT_BASE64: 'not-json' }, []],
    [
      'Play Integrity with a private key that will not import',
      { ...android, PLAY_INTEGRITY_SERVICE_ACCOUNT_BASE64: serviceAccount('-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----') },
      [],
    ],
  ])('turns on verified sign-in for %s', (_case, environment, platforms) => {
    const logged: string[] = []
    const attestation = nativeAttestation(environment, noKeys, { log: (event) => logged.push(event) })
    expect([...attestation.platforms]).toEqual(platforms)
    expect([...verifiedNativePlatforms(environment)]).toEqual(platforms)
  })

  it('reports a setting it cannot read instead of failing the site', () => {
    const logged: string[] = []
    nativeAttestation({ ...ios, NATIVE_APP_ATTEST_ENVIRONMENT: 'staging', ...android, PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER: 'x' }, noKeys, {
      log: (event) => logged.push(event),
    })
    expect(logged).toEqual(['native_app_attest_unreadable', 'native_play_integrity_unreadable'])
  })
})

describe('verified start proofs', () => {
  const verdict = (start: string): PlayVerdict => ({
    tokenPayloadExternal: {
      requestDetails: {
        requestPackageName: 'gg.praetorium',
        requestHash: createHash('sha256').update(start).digest('hex'),
        timestampMillis: Date.now(),
      },
      appIntegrity: {
        appRecognitionVerdict: 'PLAY_RECOGNIZED',
        packageName: 'gg.praetorium',
        certificateSha256Digest: [Buffer.alloc(32, 0xab).toString('base64url')],
      },
      deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] },
    },
  })

  it("checks Play's verdict for the hex SHA-256 of exactly this start", async () => {
    const attestation = nativeAttestation(android, noKeys, { decodePlayToken: async () => verdict('the start') })
    expect([
      await attestation.verifyStart('android', { integrityToken }, 'the start'),
      await attestation.verifyStart('android', { integrityToken }, 'another start'),
      await attestation.verifyStart('android', {}, 'the start'),
      await attestation.verifyStart('ios', { integrityToken }, 'the start'),
      attestation.shellSettings('android'),
    ]).toEqual(['verified', 'request_mismatch', 'malformed_proof', 'malformed_proof', { cloudProjectNumber: '123456789' }])
  })

  it.each([
    { clock: 'standard time', spentAt: '2027-01-10T20:00:00Z', lastPaused: '2027-01-11T07:59:59Z', reset: '2027-01-11T08:00:00Z' },
    { clock: 'daylight time', spentAt: '2027-07-11T07:30:00Z', lastPaused: '2027-07-12T06:59:59Z', reset: '2027-07-12T07:00:00Z' },
  ])(
    "takes Android off the verified path until Google's daily quota resets once it says the quota is spent, in $clock",
    async ({ spentAt, lastPaused, reset }) => {
      vi.setSystemTime(new Date(spentAt))
      const attestation = nativeAttestation(android, noKeys, {
        log: () => {},
        decodePlayToken: async () => {
          if (Date.now() < Date.parse(reset)) throw new PlayQuotaSpent()
          return verdict('the start')
        },
      })
      // What a shell reads before it starts, then whether that start passes.
      const answer = async () => {
        const offered = [...verifiedNativePlatforms(android)]
        return [offered, await attestation.verifyStart('android', { integrityToken }, 'the start')]
      }
      const spent = await attestation.verifyStart('android', { integrityToken }, 'the start')
      vi.setSystemTime(new Date(lastPaused))
      const paused = await answer()
      vi.setSystemTime(new Date(reset))
      const resumed = await answer()
      expect([spent, paused, resumed]).toEqual(['quota_spent', [[], 'quota_spent'], [['android'], 'verified']])
    },
  )

  it("keeps Android's pause to the reset a spent answer was asked before, when that answer arrives after it", async () => {
    vi.setSystemTime(new Date('2027-01-11T07:59:59.800Z'))
    const attestation = nativeAttestation(android, noKeys, {
      log: () => {},
      decodePlayToken: async () => {
        // Google answers the day's last request after its quota reset.
        vi.setSystemTime(new Date('2027-01-11T08:00:00.300Z'))
        throw new PlayQuotaSpent()
      },
    })
    await attestation.verifyStart('android', { integrityToken }, 'the start')

    expect([...verifiedNativePlatforms(android)]).toEqual(['android'])
  })

  it.each([
    { error: new PlayDecodeFailed('credential_refused', 403), outcome: 'credential_refused', status: 403 },
    { error: new PlayDecodeFailed('unreadable_token', 400), outcome: 'unreadable_token', status: 400 },
    { error: new Error('unexpected answer quoting the-token'), outcome: 'decode_error', status: undefined },
  ])("refuses a start Google gave no verdict on as $outcome, logging the token's shape and no text", async ({ error, outcome, status }) => {
    const logged: unknown[] = []
    const attestation = nativeAttestation(android, noKeys, {
      log: (event, details) => logged.push({ event, ...details }),
      decodePlayToken: () => Promise.reject(error),
    })
    expect(await attestation.verifyStart('android', { integrityToken }, 'the start')).toBe(outcome)
    expect(logged).toEqual([{ event: 'native_play_integrity_failed', reason: outcome, status, dots: 0, kilobytes: 2 }])
  })

  it.each([
    ['a Standard request, without dots', integrityToken],
    ["a Classic request, in a compact JWE's five parts", 'eyJhbGciOiJBMjU2S1cifQ.a2V5.aXY.Y2lwaGVy.dGFn'],
    ['padded base64', 'c3RhbmRhcmQgdG9r+/=='],
  ])('lets Google judge a token of %s', async (_case, token) => {
    const asked: string[] = []
    const attestation = nativeAttestation(android, noKeys, {
      decodePlayToken: async (sent) => {
        asked.push(sent)
        return verdict('the start')
      },
    })
    expect([await attestation.verifyStart('android', { integrityToken: token }, 'the start'), asked]).toEqual(['verified', [token]])
  })

  it.each([
    { what: 'a space', token: 'a.secret token', shape: { dots: 1, kilobytes: 1 } },
    { what: 'a line break at its end', token: 'secret\n', shape: { dots: 0, kilobytes: 1 } },
    { what: 'JSON', token: '{"secret":1}', shape: { dots: 0, kilobytes: 1 } },
  ])("refuses a token with $what before asking Play, logging only the token's shape", async ({ token, shape }) => {
    const logged: unknown[] = []
    const decodePlayToken = vi.fn(async () => verdict('the start'))
    const attestation = nativeAttestation(android, noKeys, {
      log: (event, details) => logged.push({ event, ...details }),
      decodePlayToken,
    })
    expect(await attestation.verifyStart('android', { integrityToken: token }, 'the start')).toBe('malformed_proof')
    expect(decodePlayToken).not.toHaveBeenCalled()
    expect(logged).toEqual([{ event: 'native_play_integrity_failed', reason: 'malformed_proof', ...shape }])
  })
})
