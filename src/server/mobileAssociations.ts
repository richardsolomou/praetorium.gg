import { notFound } from './notFound'

const IOS_BUNDLE_ID = 'gg.praetorium'
const ANDROID_PACKAGE = 'gg.praetorium'

/**
 * Which pages open the app instead of the browser, first match wins. A provider sign-in the app starts runs in the system
 * browser and only finishes there: opened in the app, the sign-in page and the provider's callback strand the player.
 * Devices that ignore these rules go by the Android manifest in `mobile/app.json`, which claims each page's prefix
 * instead of the host; `mobileAssociations.test.ts` checks that both open the same pages.
 */
const APP_LINK_COMPONENTS = [
  { '/': '/native-auth', exclude: true },
  { '/': '/native-auth/', exclude: true },
  // The verified sign-in's https return reaches the app through its authentication session or Auth Tab, never as a link.
  { '/': '/native-auth/*', exclude: true },
  { '/': '/api/auth/callback/*', exclude: true },
  { '/': '*' },
]

/** The iOS app's identifier for `APPLE_TEAM_ID`, as the association, App Attest and web credentials name it. */
export function iosAppId(teamId: string) {
  const normalized = teamId.trim().toUpperCase()
  if (!/^[A-Z0-9]{10}$/.test(normalized)) throw new Error('APPLE_TEAM_ID must be a 10-character Apple team identifier')
  return `${normalized}.${IOS_BUNDLE_ID}`
}

/** `ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS` as colon-separated uppercase hex, the certificates the Android app may carry. */
export function androidCertificateFingerprints(fingerprints: string) {
  const normalized = fingerprints
    .split(',')
    .map((fingerprint) => fingerprint.trim().toUpperCase())
    .filter(Boolean)
  if (!normalized.length || normalized.some((fingerprint) => !/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(fingerprint))) {
    throw new Error('ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS must contain comma-separated SHA-256 certificate fingerprints')
  }
  return normalized
}

export function appleAppSiteAssociation(teamId: string | undefined) {
  if (!teamId?.trim()) return null
  const appID = iosAppId(teamId)
  return {
    applinks: { details: [{ appIDs: [appID], components: APP_LINK_COMPONENTS }] },
    // iOS hands an authentication session's https callback, the verified sign-in's return, only to an app named here.
    webcredentials: { apps: [appID] },
  }
}

export function androidAssetLinks(fingerprints: string | undefined) {
  if (!fingerprints?.trim()) return null
  const normalized = androidCertificateFingerprints(fingerprints)
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: normalized },
      // Android 15 and later with Google Play services apply these within the manifest's page prefixes; other devices ignore them.
      relation_extensions: {
        'delegate_permission/common.handle_all_urls': { dynamic_app_link_components: APP_LINK_COMPONENTS },
      },
    },
  ]
}

export function mobileAssociationResponse(value: unknown) {
  if (!value) return notFound()
  return Response.json(value, { headers: { 'Cache-Control': 'public, max-age=3600' } })
}
