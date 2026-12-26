import { describe, expect, it } from 'vitest'
import { NATIVE_AUTH_CALLBACK_URL } from '../../src/contracts/nativeAuth'
import appConfig from '../app.json'

describe('mobile application configuration', () => {
  it('keeps repeated PostHog source map uploads from failing a release build', () => {
    expect(appConfig.expo.plugins).toContainEqual(['posthog-react-native/expo', { skipOnConflict: true }])
  })

  it('registers the scheme the sign-in callback returns on', () => {
    expect(`${appConfig.expo.scheme}:`).toBe(new URL(NATIVE_AUTH_CALLBACK_URL).protocol)
  })

  it('tells iOS why the web pages open the camera, without which it kills the app', () => {
    expect(appConfig.expo.ios.infoPlist).toHaveProperty('NSCameraUsageDescription', expect.stringMatching(/\S/))
  })
})
