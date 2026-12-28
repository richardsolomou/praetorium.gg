import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { androidAssetLinks, appleAppSiteAssociation, mobileAssociationResponse } from './mobileAssociations'

const fingerprint = Array.from({ length: 32 }, (_, index) => index.toString(16).padStart(2, '0')).join(':')
// The system browser finishes a provider sign-in only if these pages stay in it; every other page opens the app.
const leftToTheBrowser = [
  { '/': '/native-auth', exclude: true },
  { '/': '/native-auth/', exclude: true },
  { '/': '/native-auth/*', exclude: true },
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
const signInPaths = ['/native-auth', '/native-auth/', '/native-auth/return', '/api/auth/callback/google', '/api/auth/callback/apple']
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

type AndroidLinkData = { scheme?: string; host?: string; path?: string; pathPrefix?: string }
const androidLinks = (
  JSON.parse(readFileSync(new URL('../../mobile/app.json', import.meta.url), 'utf8')) as {
    expo: { android: { intentFilters: { autoVerify?: boolean; data: AndroidLinkData[] }[] } }
  }
).expo.android.intentFilters
  .filter((filter) => filter.autoVerify)
  .flatMap((filter) => filter.data)

const androidPaths = androidLinks.filter((data) => data.path !== undefined || data.pathPrefix !== undefined)
/** Whether Android opens `path` in the app from the manifest alone, as Android 14 and earlier do; a filter naming no path claims every one. */
const androidClaims = (path: string) =>
  !androidPaths.length ||
  androidPaths.some((data) => data.path === path || (data.pathPrefix !== undefined && path.startsWith(data.pathPrefix)))

/** An address of each page route, with `x` for every parameter and no layout's name: `battles.$token_.overlay.tsx` is `/battles/x/overlay`. */
const pagePaths = readdirSync(new URL('../routes', import.meta.url), { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.tsx') && !file.endsWith('.test.tsx') && !/(^|\/)(-|__|_\w+\.tsx$)/.test(file))
  .map(
    (file) =>
      `/${file
        .replace(/\.tsx$/, '')
        .split(/[./]/)
        .filter((segment) => segment !== 'index' && !segment.startsWith('_'))
        .map((segment) => (segment.startsWith('$') ? 'x' : segment.replace(/_$/, '')))
        .join('/')}`,
  )

describe('mobile application associations', () => {
  it('builds the Apple association from a real release identifier', () => {
    expect(appleAppSiteAssociation('abcde12345')).toEqual({
      applinks: { details: [{ appIDs: ['ABCDE12345.gg.praetorium'], components: leftToTheBrowser }] },
      // iOS hands an authentication session's https callback only to an app this domain names for web credentials.
      webcredentials: { apps: ['ABCDE12345.gg.praetorium'] },
    })
  })

  it('names the domain for web credentials in the app, so its sign-in session takes the https return', () => {
    const config = JSON.parse(readFileSync(new URL('../../mobile/app.json', import.meta.url), 'utf8')) as {
      expo: { ios: { associatedDomains: string[]; entitlements: Record<string, unknown> } }
    }
    expect(config.expo.ios.associatedDomains).toEqual(expect.arrayContaining(['applinks:praetorium.gg', 'webcredentials:praetorium.gg']))
    expect(config.expo.ios.entitlements['com.apple.developer.devicecheck.appattest-environment']).toBe('production')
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

  it('claims on Android exactly the pages the associations open in the app, for devices that ignore them', () => {
    const apple = appleAppSiteAssociation('abcde12345')!.applinks.details[0]!.components

    expect(androidLinks[0]).toMatchObject({ scheme: 'https', host: 'praetorium.gg' })
    expect(pagePaths).toContain('/rosters/x/edit')
    expect(pagePaths.filter((path) => androidClaims(path) !== opensApp(apple, path))).toEqual([])
    expect(signInPaths.filter(androidClaims)).toEqual([])
    expect(['/api/auth/verify-email', '/api/auth/reset-password/token', '/b/abc', '/r/abc'].filter((path) => !androidClaims(path))).toEqual(
      [],
    )
    expect(['/t/flags', '/api/realtime/token', '/mcp', '/robots.txt'].filter(androidClaims)).toEqual([])
  })

  it('fails closed when release identity is absent or malformed', () => {
    expect(appleAppSiteAssociation(undefined)).toBeNull()
    expect(androidAssetLinks('')).toBeNull()
    expect(() => appleAppSiteAssociation('team')).toThrow('APPLE_TEAM_ID')
    expect(() => androidAssetLinks('not-a-fingerprint')).toThrow('ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS')
    expect(mobileAssociationResponse(null).status).toBe(404)
  })
})
