import { describe, expect, it } from 'vitest'
import { androidAssetLinks, appleAppSiteAssociation, mobileAssociationResponse } from './mobileAssociations'

const fingerprint = Array.from({ length: 32 }, (_, index) => index.toString(16).padStart(2, '0')).join(':')
// The system browser finishes a provider sign-in only if these pages stay in it; every other page opens the app.
const leftToTheBrowser = [
  { '/': '/native-auth', exclude: true },
  { '/': '/native-auth/', exclude: true },
  { '/': '/api/auth/callback/*', exclude: true },
  { '/': '*' },
]

type Component = { '/': string; exclude?: boolean }

/**
 * Whether a phone opens `path` in the app under these rules, as both platforms document them: the first rule whose path
 * pattern matches decides, `*` matches any run of characters and `?` one, and a path no rule matches stays in the browser.
 */
function opensApp(components: Component[], path: string) {
  const matches = (pattern: string) =>
    new RegExp(
      `^${pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replaceAll('*', '.*')
        .replaceAll('?', '.')}$`,
    ).test(path)
  const rule = components.find((component) => matches(component['/']))
  return Boolean(rule && !rule.exclude)
}

const servedJson = (value: unknown) => mobileAssociationResponse(value).json()
const signInPaths = ['/native-auth', '/native-auth/', '/api/auth/callback/google', '/api/auth/callback/apple']
// Links players share or receive, which must keep opening the app; the sibling shows the exclusion is exact.
const sharedPaths = [
  '/',
  '/rosters/abc',
  '/battles/abc',
  '/b/abc',
  '/join/abc',
  '/invite/abc',
  '/r/abc',
  '/reset-password',
  '/api/auth/verify-email',
  '/native-auth-help',
]

describe('mobile application associations', () => {
  it('builds the Apple association from a real release identifier', () => {
    expect(appleAppSiteAssociation('abcde12345')).toEqual({
      applinks: { details: [{ appIDs: ['ABCDE12345.gg.praetorium'], components: leftToTheBrowser }] },
    })
  })

  it('builds Android links from one or more release fingerprints', () => {
    const [statement] = androidAssetLinks(`${fingerprint},${fingerprint}`) ?? []
    expect(statement?.target).toEqual({
      namespace: 'android_app',
      package_name: 'gg.praetorium',
      sha256_cert_fingerprints: [fingerprint.toUpperCase(), fingerprint.toUpperCase()],
    })
    expect(statement?.relation_extensions).toEqual({
      'delegate_permission/common.handle_all_urls': { dynamic_app_link_components: leftToTheBrowser },
    })
  })

  it('leaves sign-in pages to the browser and opens every shared link in the app, on both platforms', async () => {
    const apple = (await servedJson(appleAppSiteAssociation('abcde12345'))) as { applinks: { details: [{ components: Component[] }] } }
    const android = (await servedJson(androidAssetLinks(fingerprint))) as [
      { relation_extensions: { 'delegate_permission/common.handle_all_urls': { dynamic_app_link_components: Component[] } } },
    ]
    for (const components of [
      apple.applinks.details[0].components,
      android[0].relation_extensions['delegate_permission/common.handle_all_urls'].dynamic_app_link_components,
    ]) {
      expect(signInPaths.filter((path) => opensApp(components, path))).toEqual([])
      expect(sharedPaths.filter((path) => !opensApp(components, path))).toEqual([])
    }
  })

  it('fails closed when release identity is absent or malformed', () => {
    expect(appleAppSiteAssociation(undefined)).toBeNull()
    expect(androidAssetLinks('')).toBeNull()
    expect(() => appleAppSiteAssociation('team')).toThrow('APPLE_TEAM_ID')
    expect(() => androidAssetLinks('not-a-fingerprint')).toThrow('ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS')
    expect(mobileAssociationResponse(null).status).toBe(404)
  })
})
