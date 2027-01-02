import { describe, expect, it } from 'vitest'
import { codedError, nativeException } from './nativeExceptions'
import { rendererCrashReport } from './rendererCrashes'

const group = (...report: Parameters<typeof nativeException>) => nativeException(...report)!.properties.$exception_fingerprint

describe('nativeException', () => {
  it('keeps failures of different operations, and different failures of one, in issues of their own', () => {
    const groups = [
      group('native_haptic', new Error('No such haptic')),
      group('native_verified_auth', new Error('Play Store not found')),
      group('native_verified_auth', codedError('Play Store out of date', 'ERR_APP_INTEGRITY_PLAY_STORE_OUTDATED')),
      group('web_http', codedError('WebView HTTP error 504', 504)),
      group('web_http', codedError('WebView HTTP error 404', 404)),
    ]

    expect(new Set(groups).size).toBe(groups.length)
  })

  it('keeps one failure in one issue whatever its message says', () => {
    expect(group('native_push', new Error('Could not reach host a'))).toBe(group('native_push', new Error('Could not reach host b')))
  })

  it.each([
    ['web_load', codedError('net::ERR_NAME_NOT_RESOLVED', -2)],
    ['web_load', codedError('net::ERR_CONNECTION_ABORTED', -6)],
    ['web_load', codedError('The request timed out.', -1001)],
    ['web_load', codedError('The Internet connection appears to be offline.', -1009)],
    ['native_push', codedError('Error encountered while fetching Expo token', 'ERR_NOTIFICATIONS_NETWORK_ERROR')],
  ])('reports nothing when %s lost the connection: %s', (operation, error) => {
    expect(nativeException(operation, error)).toBeNull()
  })

  it.each([
    ['web_load', codedError('net::ERR_QUIC_PROTOCOL_ERROR', -1)],
    ['web_load', codedError('SSL error: The certificate has expired', -11)],
    ['web_load', codedError('The certificate for this server is invalid.', -1202)],
    ['web_http', codedError('WebView HTTP error 504', 504)],
    ['native_push', codedError('Expected a JSON response', 'ERR_NOTIFICATIONS_SERVER_ERROR')],
  ])('still reports %s: %s', (operation, error) => {
    expect(nativeException(operation, error)?.error).toBe(error)
  })

  it('leaves a lost page in the issue its own report names', () => {
    const report = rendererCrashReport({ away: false, stopped: false })!

    expect(group('web_renderer', undefined, report)).toBe('web-renderer')
  })
})
