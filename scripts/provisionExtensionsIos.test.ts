import { createRequire } from 'node:module'
import { expect, test, vi } from 'vitest'

const { provisionTargetIos } = createRequire(import.meta.url)('./provisionExtensionsIos.js') as {
  provisionTargetIos: (...args: unknown[]) => Promise<void>
}

const appAttest = { name: 'App Attest', entitlement: 'com.apple.developer.devicecheck.appattest-environment', capability: 'APP_ATTEST' }
const appGroups = { name: 'App Groups', entitlement: 'com.apple.security.application-groups', capability: 'APP_GROUPS' }

function appleProfile(entitlements: Record<string, unknown>) {
  return JSON.stringify(entitlements)
}

function setup() {
  const certificate = { id: 'phone-certificate' }
  const entitlements: Record<string, unknown> = { 'com.apple.security.application-groups': ['group.gg.praetorium'] }
  const profile = { id: 'watch-profile', provisioningProfile: appleProfile(entitlements) }
  const credentials = { distributionCertificate: certificate, provisioningProfile: profile }
  const ctx = { appStore: { ensureAuthenticatedAsync: vi.fn(), ensureBundleIdExistsAsync: vi.fn() } }
  const app = { account: { name: 'owner' }, projectName: 'praetorium', bundleIdentifier: 'gg.praetorium.watch' }
  const target = { targetName: 'PraetoriumWatch', parentBundleIdentifier: 'gg.praetorium', entitlements }
  const remoteCapabilities = ['APP_GROUPS', 'APPLE_ID_AUTH', 'PUSH_NOTIFICATIONS']
  const bundleId = {
    attributes: { identifier: app.bundleIdentifier },
    getBundleIdCapabilitiesAsync: async () => remoteCapabilities.map((type) => ({ isType: (other: string) => other === type })),
    updateBundleIdCapabilityAsync: vi.fn(async (request: { capabilityType: string; option: string }[]) => {
      for (const { capabilityType, option } of request) {
        if (option === 'ON') remoteCapabilities.push(capabilityType)
        else remoteCapabilities.splice(remoteCapabilities.indexOf(capabilityType), 1)
      }
    }),
  }
  const api = {
    IosDistributionType: { AppStore: 'APP_STORE' },
    CapabilityMapping: [appGroups, appAttest],
    CapabilityTypeOption: { ON: 'ON', OFF: 'OFF' },
    findBundleIdAsync: async () => bundleId,
    parseProvisioningProfile: (data: string) => ({ Entitlements: JSON.parse(data) }),
    getBuildCredentialsAsync: vi.fn().mockResolvedValueOnce({ distributionCertificate: certificate }).mockResolvedValueOnce(null),
    validateProvisioningProfileAsync: vi.fn(async (...args: unknown[]) =>
      Boolean((args[3] as typeof credentials | null)?.provisioningProfile),
    ),
    CreateProvisioningProfile: vi.fn(
      class {
        runAsync = vi.fn().mockResolvedValue(profile)
      },
    ),
    assignBuildCredentialsAsync: vi.fn().mockResolvedValue(credentials),
  }
  return { ctx, app, target, api, certificate, profile, credentials, remoteCapabilities }
}

test('assigns the iPhone certificate to the new Watch App Store profile', async () => {
  const { ctx, app, target, api, certificate, profile } = setup()
  await provisionTargetIos(ctx, app, target, api)
  expect(api.assignBuildCredentialsAsync).toHaveBeenCalledWith(ctx, app, 'APP_STORE', certificate, profile)
})

test('preserves an existing valid Watch profile on a repeated run', async () => {
  const { ctx, app, target, api, credentials } = setup()
  api.getBuildCredentialsAsync.mockReset().mockResolvedValue(credentials)
  await provisionTargetIos(ctx, app, target, api)
  expect(api.CreateProvisioningProfile).not.toHaveBeenCalled()
})

test('enables App Attest on the App ID without disabling capabilities app.json does not list', async () => {
  const { ctx, app, target, api, credentials, profile, remoteCapabilities } = setup()
  target.entitlements = { ...target.entitlements, [appAttest.entitlement]: 'production' }
  const attested = { ...profile, provisioningProfile: appleProfile(target.entitlements) }
  api.assignBuildCredentialsAsync.mockResolvedValue({ ...credentials, provisioningProfile: attested })
  await provisionTargetIos(ctx, app, target, api)
  expect(new Set(remoteCapabilities)).toEqual(new Set(['APP_GROUPS', 'APPLE_ID_AUTH', 'PUSH_NOTIFICATIONS', 'APP_ATTEST']))
})

test('replaces a valid profile made before the App Attest entitlement was added', async () => {
  const { ctx, app, target, api, credentials, profile } = setup()
  target.entitlements = { ...target.entitlements, [appAttest.entitlement]: 'production' }
  api.getBuildCredentialsAsync.mockReset().mockResolvedValueOnce(credentials).mockResolvedValueOnce(credentials)
  const attested = { ...profile, provisioningProfile: appleProfile(target.entitlements) }
  api.CreateProvisioningProfile.mockImplementation(
    class {
      runAsync = vi.fn().mockResolvedValue(attested)
    },
  )
  api.assignBuildCredentialsAsync.mockResolvedValue({ ...credentials, provisioningProfile: attested })
  await provisionTargetIos(ctx, app, target, api)
  expect(api.assignBuildCredentialsAsync).toHaveBeenCalledWith(ctx, app, 'APP_STORE', credentials.distributionCertificate, attested)
})

test('fails if the assigned Watch profile does not pass validation', async () => {
  const { ctx, app, target, api } = setup()
  api.validateProvisioningProfileAsync.mockReset().mockResolvedValue(false)
  await expect(provisionTargetIos(ctx, app, target, api)).rejects.toThrow('The PraetoriumWatch provisioning profile failed validation.')
})

test('requires the existing iPhone distribution certificate', async () => {
  const { ctx, app, target, api } = setup()
  api.getBuildCredentialsAsync.mockReset().mockResolvedValue(null)
  await expect(provisionTargetIos(ctx, app, target, api)).rejects.toThrow(
    'The iPhone App Store distribution certificate must already be configured in EAS.',
  )
})

test('does not write signing credentials when Apple authentication fails', async () => {
  const { ctx, app, target, api } = setup()
  ctx.appStore.ensureAuthenticatedAsync.mockRejectedValue(new Error('Apple rejected the key'))
  await provisionTargetIos(ctx, app, target, api).catch(() => {})
  expect(api.assignBuildCredentialsAsync).not.toHaveBeenCalled()
})

test('stops when registering the Watch bundle identifier fails', async () => {
  const { ctx, app, target, api } = setup()
  ctx.appStore.ensureBundleIdExistsAsync.mockRejectedValue(new Error('Apple rejected the identifier'))
  await expect(provisionTargetIos(ctx, app, target, api)).rejects.toThrow('Apple rejected the identifier')
})

test('surfaces an EAS write failure so a partial setup cannot be reported as ready', async () => {
  const { ctx, app, target, api } = setup()
  api.assignBuildCredentialsAsync.mockRejectedValue(new Error('EAS write failed'))
  await expect(provisionTargetIos(ctx, app, target, api)).rejects.toThrow('EAS write failed')
})

test('names the portal step and keeps the old profile when Apple refuses App Attest', async () => {
  const { ctx, app, target, api } = setup()
  target.entitlements = { ...target.entitlements, [appAttest.entitlement]: 'production' }
  const bundleId = await api.findBundleIdAsync()
  bundleId.updateBundleIdCapabilityAsync.mockRejectedValue(new Error('Forbidden'))
  await expect(provisionTargetIos(ctx, app, target, api)).rejects.toThrow(
    'Apple refused to enable App Attest for gg.praetorium.watch: Forbidden\nEnable it on the identifier in Certificates, Identifiers & Profiles',
  )
  expect(api.assignBuildCredentialsAsync).not.toHaveBeenCalled()
})
