import { createHash, generateKeyPairSync } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nativeAttestation, resetPlayQuotaPause, verifiedNativePlatforms, type AppAttestKeys } from './nativeAttestation'
import { PlayQuotaSpent, type PlayVerdict } from './playIntegrity'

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
/** A token in the shape every integrity token has: a compact JWE. */
const integrityToken = 'eyJhbGciOiJBMjU2S1cifQ.a2V5.aXY.Y2lwaGVy.dGFn'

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
    ]).toEqual([true, false, false, false, { cloudProjectNumber: '123456789' }])
  })

  it('takes Android off the verified path for an hour once Google says the quota is spent', async () => {
    let quotaSpent = true
    const attestation = nativeAttestation(android, noKeys, {
      log: () => {},
      decodePlayToken: async () => {
        if (quotaSpent) throw new PlayQuotaSpent()
        return verdict('the start')
      },
    })
    const spent = await attestation.verifyStart('android', { integrityToken }, 'the start')
    quotaSpent = false
    const paused = [await attestation.verifyStart('android', { integrityToken }, 'the start'), [...verifiedNativePlatforms(android)]]
    vi.setSystemTime(Date.now() + 61 * 60 * 1000)
    const resumed = [await attestation.verifyStart('android', { integrityToken }, 'the start'), [...verifiedNativePlatforms(android)]]
    expect([spent, paused, resumed]).toEqual([false, [false, []], [true, ['android']]])
  })

  it.each(['token', 'a.b.c', 'a.b.c.d.e.f', 'a.b.c.d.e f', ''])(
    'refuses %j, which is no integrity token, before asking Play',
    async (token) => {
      const attestation = nativeAttestation(android, noKeys, { decodePlayToken: async () => verdict('the start') })
      expect(await attestation.verifyStart('android', { integrityToken: token }, 'the start')).toBe(false)
    },
  )
})
