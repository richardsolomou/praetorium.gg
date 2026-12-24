import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { freshDatabase } from '../db/testDatabase'
import { databaseAppAttestKeys, nativeAttestation } from './nativeAttestation'

const ios = { NATIVE_APP_ATTEST_ENVIRONMENT: 'production', APPLE_TEAM_ID: 'ABCDE12345' }

/** An App Attest assertion over `start`, signed by `privateKey` at `counter`, in the CBOR Apple sends. */
function assertion(privateKey: KeyObject, counter: number, start: string) {
  const count = Buffer.alloc(4)
  count.writeUInt32BE(counter)
  const data = Buffer.concat([createHash('sha256').update('ABCDE12345.gg.praetorium').digest(), Buffer.from([0x40]), count])
  const signed = createHash('sha256').update(data).update(createHash('sha256').update(start).digest()).digest()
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

describe.skipIf(!process.env.DATABASE_URL)('App Attest keys', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  function attestedKey(keyId: string) {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    return { privateKey, key: { keyId, publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'), counter: 0 } }
  }

  it('accepts an assertion once, moving its key past the counter it signed', async () => {
    const keys = databaseAppAttestKeys(fresh.database)
    const { privateKey, key } = attestedKey('install-replay')
    await keys.save(key, 'production')
    const attestation = nativeAttestation(ios, keys)
    const first = assertion(privateKey, 1, 'the start')
    expect([
      await attestation.verifyStart('ios', { keyId: 'install-replay', assertion: first }, 'the start'),
      await attestation.verifyStart('ios', { keyId: 'install-replay', assertion: first }, 'the start'),
      await attestation.verifyStart('ios', { keyId: 'unknown', assertion: assertion(privateKey, 2, 'the start') }, 'the start'),
      (await keys.find('install-replay', 'production'))?.counter,
    ]).toEqual(['verified', 'assertion_refused', 'unknown_key', 1])
  })

  it("knows no key that Apple's other service attested", async () => {
    const keys = databaseAppAttestKeys(fresh.database)
    const { privateKey, key } = attestedKey('install-development')
    await keys.save(key, 'development')
    const attestation = nativeAttestation(ios, keys)
    expect([
      await attestation.verifyStart('ios', { keyId: 'install-development', assertion: assertion(privateKey, 1, 'the start') }, 'the start'),
      await keys.find('install-development', 'production'),
      (await keys.find('install-development', 'development'))?.counter,
    ]).toEqual(['unknown_key', null, 0])
  })
})
