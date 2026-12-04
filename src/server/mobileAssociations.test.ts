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

  it('fails closed when release identity is absent or malformed', () => {
    expect(appleAppSiteAssociation(undefined)).toBeNull()
    expect(androidAssetLinks('')).toBeNull()
    expect(() => appleAppSiteAssociation('team')).toThrow('APPLE_TEAM_ID')
    expect(() => androidAssetLinks('not-a-fingerprint')).toThrow('ANDROID_APP_CERTIFICATE_SHA256_FINGERPRINTS')
    expect(mobileAssociationResponse(null).status).toBe(404)
  })
})
