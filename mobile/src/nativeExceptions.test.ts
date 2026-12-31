import { describe, expect, it } from 'vitest'
import { codedError, nativeException } from './nativeExceptions'
import { rendererCrashReport } from './rendererCrashes'

const group = (...report: Parameters<typeof nativeException>) => nativeException(...report).properties.$exception_fingerprint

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

  it('leaves a lost page in the issue its own report names', () => {
    const report = rendererCrashReport({ away: false, stopped: false })!

    expect(group('web_renderer', undefined, report)).toBe('web-renderer')
  })
})
