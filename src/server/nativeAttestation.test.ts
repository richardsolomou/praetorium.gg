import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { AttestedKey } from './appAttest'
import { nativeAttestation, verifiedNativePlatforms, type AppAttestKeys } from './nativeAttestation'
import type { PlayVerdict } from './playIntegrity'

const fingerprint = Array(32).fill('AB').join(':')
const account = Buffer.from(JSON.stringify({ client_email: 'verifier@example.test', private_key: 'unused' })).toString('base64')
const ios = { NATIVE_APP_ATTEST_ENVIRONMENT: 'production', APPLE_TEAM_ID: 'ABCDE12345' }
const android = {
  PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER: '123456789',
  PLAY_INTEGRITY_SERVICE_ACCOUNT_BASE64: account,
  ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS: fingerprint,
}

function memoryKeys(initial: AttestedKey[] = []): AppAttestKeys & { saved: Map<string, AttestedKey> } {
  const saved = new Map(initial.map((key) => [key.keyId, key]))
  return {
    saved,
    find: async (keyId) => saved.get(keyId) ?? null,
    save: async (key) => void saved.set(key.keyId, key),
    advance: async (keyId, from, to) => {
      const key = saved.get(keyId)
      if (!key || key.counter !== from || to <= from) return false
      saved.set(keyId, { ...key, counter: to })
      return true
    },
  }
}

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
  ])('turns on verified sign-in for %s', (_case, environment, platforms) => {
    const logged: string[] = []
    const attestation = nativeAttestation(environment, memoryKeys(), { log: (event) => logged.push(event) })
    expect([...attestation.platforms]).toEqual(platforms)
    expect([...verifiedNativePlatforms(environment)]).toEqual(platforms)
  })

  it('reports a setting it cannot read instead of failing the site', () => {
    const logged: string[] = []
    nativeAttestation(
      { ...ios, NATIVE_APP_ATTEST_ENVIRONMENT: 'staging', ...android, PLAY_INTEGRITY_CLOUD_PROJECT_NUMBER: 'x' },
      memoryKeys(),
      {
        log: (event) => logged.push(event),
      },
    )
    expect(logged).toEqual(['native_app_attest_unreadable', 'native_play_integrity_unreadable'])
  })
})

describe('verified start proofs', () => {
  it("checks Play's verdict for the hex SHA-256 of exactly this start", async () => {
    const asked: string[] = []
    const decodePlayToken = async (token: string): Promise<PlayVerdict> => {
      asked.push(token)
      return {
        tokenPayloadExternal: {
          requestDetails: {
            requestPackageName: 'gg.praetorium',
            requestHash: createHash('sha256').update('the start').digest('hex'),
            timestampMillis: Date.now(),
          },
          appIntegrity: {
            appRecognitionVerdict: 'PLAY_RECOGNIZED',
            packageName: 'gg.praetorium',
            certificateSha256Digest: [Buffer.alloc(32, 0xab).toString('base64url')],
          },
          deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] },
        },
      }
    }
    const attestation = nativeAttestation(android, memoryKeys(), { decodePlayToken })
    expect([
      await attestation.verifyStart('android', { integrityToken: 'token' }, 'the start'),
      await attestation.verifyStart('android', { integrityToken: 'token' }, 'another start'),
      await attestation.verifyStart('android', {}, 'the start'),
      await attestation.verifyStart('ios', { integrityToken: 'token' }, 'the start'),
      attestation.shellSettings('android'),
      asked.length,
    ]).toEqual([true, false, false, false, { cloudProjectNumber: '123456789' }, 2])
  })

  it('accepts an App Attest assertion once, moving its key past the counter it signed', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const keys = memoryKeys([
      { keyId: 'install', publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'), counter: 0 },
    ])
    const assertion = (counter: number) => {
      const count = Buffer.alloc(4)
      count.writeUInt32BE(counter)
      const data = Buffer.concat([createHash('sha256').update('ABCDE12345.gg.praetorium').digest(), Buffer.from([0x40]), count])
      const signed = createHash('sha256').update(data).update(createHash('sha256').update('the start').digest()).digest()
      const signature = sign('sha256', signed, privateKey)
      return Buffer.concat([
        Buffer.from([0xa2, 0x69]),
        Buffer.from('signature'),
        Buffer.from([0x58, signature.length]),
        signature,
        Buffer.from([0x71]),
        Buffer.from('authenticatorData'),
        Buffer.from([0x58, data.length]),
        data,
      ]).toString('base64')
    }
    const attestation = nativeAttestation(ios, keys)
    const first = assertion(1)
    expect([
      await attestation.verifyStart('ios', { keyId: 'install', assertion: first }, 'the start'),
      await attestation.verifyStart('ios', { keyId: 'install', assertion: first }, 'the start'),
      await attestation.verifyStart('ios', { keyId: 'unknown', assertion: assertion(2) }, 'the start'),
      keys.saved.get('install')?.counter,
    ]).toEqual([true, false, false, 1])
  })
})
