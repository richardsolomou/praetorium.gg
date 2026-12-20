import { describe, expect, it } from 'vitest'
import { nativePlatform } from './nativeSocialSignIn'

describe('nativePlatform', () => {
  it.each([
    {
      client: 'the Android app',
      userAgent:
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36 PraetoriumNative/1.5.1',
      platform: 'android',
    },
    {
      client: 'Chrome on an Android tablet, which asks for desktop sites',
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      platform: 'android',
    },
    {
      client: 'the iOS app',
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 PraetoriumNative/1.5.1',
      platform: 'ios',
    },
    {
      client: "an iPad's browser, which presents as a Mac",
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      platform: 'ios',
    },
    { client: 'no user agent', userAgent: null, platform: 'ios' },
  ])('reads $client as the $platform app', ({ userAgent, platform }) => {
    expect(nativePlatform(userAgent)).toBe(platform)
  })
})
