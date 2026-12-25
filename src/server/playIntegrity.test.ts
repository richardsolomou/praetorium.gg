import { generateKeyPairSync } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { playIntegrityDecoder, playServiceAccount, playVerdictOutcome, type PlayVerdict } from './playIntegrity'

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
    expect(playVerdictOutcome(verdict(), expected)).toBe('verified')
  })

  it.each<[string, string, (payload: PlayVerdict['tokenPayloadExternal']) => void]>([
    ['another request', 'request_mismatch', (payload) => (payload.requestDetails.requestHash = 'b'.repeat(64))],
    ['another package', 'wrong_package', (payload) => (payload.requestDetails.requestPackageName = 'gg.other')],
    ['an app of another package', 'wrong_package', (payload) => (payload.appIntegrity.packageName = 'gg.other')],
    ['a stale request', 'stale_verdict', (payload) => (payload.requestDetails.timestampMillis = now - 10 * 60 * 1000)],
    ['an app Play does not recognize', 'not_from_play', (payload) => (payload.appIntegrity.appRecognitionVerdict = 'UNRECOGNIZED_VERSION')],
    [
      'another signing certificate',
      'certificate_mismatch',
      (payload) => (payload.appIntegrity.certificateSha256Digest = [Buffer.alloc(32, 1).toString('base64url')]),
    ],
    ['an app that names no certificate', 'certificate_mismatch', (payload) => (payload.appIntegrity.certificateSha256Digest = undefined)],
    ['an app Play did not evaluate', 'not_evaluated', (payload) => (payload.appIntegrity = { appRecognitionVerdict: 'UNEVALUATED' })],
    [
      'a device without device integrity',
      'device_integrity',
      (payload) => (payload.deviceIntegrity = { deviceRecognitionVerdict: ['MEETS_BASIC_INTEGRITY'] }),
    ],
    [
      'an emulator, whose app Google leaves unevaluated',
      'device_integrity',
      (payload) => {
        payload.deviceIntegrity = {}
        payload.appIntegrity = { appRecognitionVerdict: 'UNEVALUATED' }
      },
    ],
  ])('refuses %s as %s', (_case, reason, change) => {
    expect(playVerdictOutcome(verdict(change), expected)).toBe(reason)
  })

  it.each<[string, { token?: () => Response; verdict?: () => Response }, { reason: string; status?: number }]>([
    ['a refused service account', { token: () => Response.json({}, { status: 400 }) }, { reason: 'credential_refused', status: 400 }],
    ['too many token requests', { token: () => Response.json({}, { status: 429 }) }, { reason: 'google_unreachable', status: 429 }],
    [
      'an account without access to the app',
      { verdict: () => Response.json({}, { status: 403 }) },
      { reason: 'credential_refused', status: 403 },
    ],
    ['a token Google cannot read', { verdict: () => Response.json({}, { status: 400 }) }, { reason: 'unreadable_token', status: 400 }],
    ['an app Google does not know', { verdict: () => Response.json({}, { status: 404 }) }, { reason: 'decode_error', status: 404 }],
    ['an answer that is no verdict', { verdict: () => new Response('<html>secret-payload') }, { reason: 'decode_error', status: 200 }],
    ["Google's own failure", { verdict: () => Response.json({}, { status: 503 }) }, { reason: 'google_unreachable', status: 503 }],
    [
      'no answer',
      {
        verdict: () => {
          throw new TypeError('fetch failed for secret-token')
        },
      },
      { reason: 'google_unreachable' },
    ],
  ])('names %s without quoting the token or the answer', async (_case, answers, failure) => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const account = { client_email: 'verifier@example.test', private_key: privateKey.export({ format: 'pem', type: 'pkcs8' }) }
    vi.stubGlobal('fetch', async (url: string) =>
      url === 'https://oauth2.googleapis.com/token'
        ? (answers.token?.() ?? Response.json({ access_token: 'access', expires_in: 3600 }))
        : answers.verdict!(),
    )
    const error: unknown = await playIntegrityDecoder(account, 'gg.praetorium')('secret-token').catch((thrown: unknown) => thrown)
    expect(error).toMatchObject(failure)
    expect(String(error)).not.toContain('secret')
  })

  it('refuses a test response, which Play Console gives a license tester whatever the device', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const account = { client_email: 'verifier@example.test', private_key: privateKey.export({ format: 'pem', type: 'pkcs8' }) }
    let answer: unknown
    vi.stubGlobal('fetch', async (url: string) =>
      url === 'https://oauth2.googleapis.com/token' ? Response.json({ access_token: 'access', expires_in: 3600 }) : Response.json(answer),
    )
    // Read through the decoder, as Google answers, so a verdict that drops the testing details is caught too.
    const outcome = async (payload: object) => {
      answer = { tokenPayloadExternal: payload }
      return playVerdictOutcome(await playIntegrityDecoder(account, 'gg.praetorium')('integrity-token'), expected)
    }
    const { tokenPayloadExternal } = verdict()
    expect([
      await outcome(tokenPayloadExternal),
      await outcome({ ...tokenPayloadExternal, testingDetails: { isTestingResponse: true } }),
    ]).toEqual(['verified', 'test_response'])
  })

  it('names the variable when the service account key cannot be read', () => {
    expect(() => playServiceAccount(Buffer.from('{"client_email":""}').toString('base64'))).toThrow('PLAY_INTEGRITY_SERVICE_ACCOUNT_BASE64')
  })
})
