import { notFound } from './notFound'

const IOS_BUNDLE_ID = 'gg.praetorium'
const ANDROID_PACKAGE = 'gg.praetorium'

/**
 * First match wins; a provider sign-in finishes only in the system browser it started in, so its pages stay out of the
 * app, and Android versions that ignore these rules go by the prefixes in `mobile/app.json`, which
 * `mobileAssociations.test.ts` checks open the same pages.
 */
const APP_LINK_COMPONENTS = [
  { '/': '/native-auth', exclude: true },
  { '/': '/native-auth/', exclude: true },
  // The verified sign-in's https return reaches the app through its authentication session or Auth Tab, never as a link.
  { '/': '/native-auth/*', exclude: true },
  { '/': '/api/auth/callback/*', exclude: true },
  { '/': '*' },
]

export function iosAppId(teamId: string) {
  const normalized = teamId.trim().toUpperCase()
  if (!/^[A-Z0-9]{10}$/.test(normalized)) throw new Error('APPLE_TEAM_ID must be a 10-character Apple team identifier')
  return `${normalized}.${IOS_BUNDLE_ID}`
}

/** As colon-separated uppercase hex. */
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
