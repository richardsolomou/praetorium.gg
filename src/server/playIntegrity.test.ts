import { generateKeyPairSync } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { acceptsPlayVerdict, playIntegrityDecoder, playServiceAccount, type PlayVerdict } from './playIntegrity'

afterEach(() => {
  vi.unstubAllGlobals()
})

const certificate = Buffer.alloc(32, 9)
const now = Date.UTC(2027, 0, 10)
const expected = { packageName: 'gg.praetorium', requestHash: 'a'.repeat(64), certificates: [certificate], now }

function verdict(change: (payload: PlayVerdict['tokenPayloadExternal']) => void = () => {}): PlayVerdict {
  const payload: PlayVerdict['tokenPayloadExternal'] = {
    requestDetails: { requestPackageName: 'gg.praetorium', requestHash: 'a'.repeat(64), timestampMillis: now - 1000 },
    appIntegrity: {
      appRecognitionVerdict: 'PLAY_RECOGNIZED',
      packageName: 'gg.praetorium',
      certificateSha256Digest: [certificate.toString('base64url')],
    },
    deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] },
  }
  change(payload)
  return { tokenPayloadExternal: payload }
}

describe('Play Integrity verdicts', () => {
  it('accepts a fresh verdict for this request from the Play-installed app on a device with integrity', () => {
    expect(acceptsPlayVerdict(verdict(), expected)).toBe(true)
  })

  it.each<[string, (payload: PlayVerdict['tokenPayloadExternal']) => void]>([
    ['another request', (payload) => (payload.requestDetails.requestHash = 'b'.repeat(64))],
    ['another package', (payload) => (payload.requestDetails.requestPackageName = 'gg.other')],
    ['a stale request', (payload) => (payload.requestDetails.timestampMillis = now - 10 * 60 * 1000)],
    ['an app Play does not recognize', (payload) => (payload.appIntegrity.appRecognitionVerdict = 'UNRECOGNIZED_VERSION')],
    [
      'another signing certificate',
      (payload) => (payload.appIntegrity.certificateSha256Digest = [Buffer.alloc(32, 1).toString('base64url')]),
    ],
    ['a device without device integrity', (payload) => (payload.deviceIntegrity = { deviceRecognitionVerdict: ['MEETS_BASIC_INTEGRITY'] })],
    ['an emulator with no device verdict', (payload) => (payload.deviceIntegrity = {})],
  ])('refuses %s', (_case, change) => {
    expect(acceptsPlayVerdict(verdict(change), expected)).toBe(false)
  })

  it("refuses a license tester's verdict, which Play Console answers as it was set to on any device", async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const account = { client_email: 'verifier@example.test', private_key: privateKey.export({ format: 'pem', type: 'pkcs8' }) }
    let answer: unknown
    vi.stubGlobal('fetch', async (url: string) =>
      url === 'https://oauth2.googleapis.com/token' ? Response.json({ access_token: 'access', expires_in: 3600 }) : Response.json(answer),
    )
    // Read through the decoder, as Google answers, so a verdict that drops the testing details is caught too.
    const accepted = async (payload: object) => {
      answer = { tokenPayloadExternal: payload }
      return acceptsPlayVerdict(await playIntegrityDecoder(account, 'gg.praetorium')('integrity-token'), expected)
    }
    const { tokenPayloadExternal } = verdict()
    expect([
      await accepted(tokenPayloadExternal),
      await accepted({ ...tokenPayloadExternal, testingDetails: { isTestingResponse: true } }),
    ]).toEqual([true, false])
  })

  it('names the variable when the service account key cannot be read', () => {
    expect(() => playServiceAccount(Buffer.from('{"client_email":""}').toString('base64'))).toThrow('PLAY_INTEGRITY_SERVICE_ACCOUNT_BASE64')
  })
})
