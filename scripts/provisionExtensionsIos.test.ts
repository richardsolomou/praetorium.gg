import { createRequire } from 'node:module'
import { expect, test, vi } from 'vitest'

const { provisionTargetIos } = createRequire(import.meta.url)('./provisionExtensionsIos.js') as {
  provisionTargetIos: (...args: unknown[]) => Promise<void>
}

const appAttest = { name: 'App Attest', entitlement: 'com.apple.developer.devicecheck.appattest-environment', capability: 'APP_ATTEST' }
const appGroups = { name: 'App Groups', entitlement: 'com.apple.security.application-groups', capability: 'APP_GROUPS' }

type Credentials = { distributionCertificate: { id: string }; provisioningProfile: { id: string; provisioningProfile: string } }

function grantedEntitlements(credentials: Credentials | null) {
  return JSON.parse(credentials?.provisioningProfile.provisioningProfile ?? '{}') as Record<string, unknown>
}

// Fakes Apple's App ID, which issues profiles with only the entitlements its enabled capabilities allow, and EAS's credential store.
function setup() {
  const certificate = { id: 'phone-certificate' }
  const app = { account: { name: 'owner' }, projectName: 'praetorium', bundleIdentifier: 'gg.praetorium.watch' }
  const target = {
    targetName: 'PraetoriumWatch',
    parentBundleIdentifier: 'gg.praetorium',
    entitlements: { [appGroups.entitlement]: ['group.gg.praetorium'] } as Record<string, unknown>,
  }
  const remoteCapabilities = ['APP_GROUPS', 'APPLE_ID_AUTH', 'PUSH_NOTIFICATIONS']
  const issueProfile = () => ({
    id: 'watch-profile',
    provisioningProfile: JSON.stringify(
      Object.fromEntries(
        Object.entries(target.entitlements).filter(([key]) =>
          [appGroups, appAttest].some(({ entitlement, capability }) => entitlement === key && remoteCapabilities.includes(capability)),
        ),
      ),
    ),
  })
  const stored: { credentials: Credentials | null } = { credentials: null }
  const ctx = { appStore: { ensureAuthenticatedAsync: vi.fn(), ensureBundleIdExistsAsync: vi.fn() } }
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
    getBuildCredentialsAsync: vi.fn(async (_ctx: unknown, { bundleIdentifier }: { bundleIdentifier: string }) =>
      bundleIdentifier === target.parentBundleIdentifier ? { distributionCertificate: certificate } : stored.credentials,
    ),
    validateProvisioningProfileAsync: vi.fn(async (...args: unknown[]) => Boolean((args[3] as Credentials | null)?.provisioningProfile)),
    CreateProvisioningProfile: vi.fn(
      class {
        runAsync = vi.fn(async () => issueProfile())
      },
    ),
    assignBuildCredentialsAsync: vi.fn(
      async (
        _ctx: unknown,
        _app: unknown,
        _distribution: unknown,
        distributionCertificate: Credentials['distributionCertificate'],
        provisioningProfile: Credentials['provisioningProfile'],
      ) => (stored.credentials = { distributionCertificate, provisioningProfile }),
    ),
  }
  return { ctx, app, target, api, certificate, stored, issueProfile, remoteCapabilities }
}

test('assigns the iPhone certificate to the new Watch App Store profile', async () => {
  const { ctx, app, target, api, certificate, stored } = setup()
  await provisionTargetIos(ctx, app, target, api)
  expect(stored.credentials?.distributionCertificate).toBe(certificate)
})

test('preserves an existing valid Watch profile on a repeated run', async () => {
  const { ctx, app, target, api, certificate, stored, issueProfile } = setup()
  const existing = { distributionCertificate: certificate, provisioningProfile: issueProfile() }
  stored.credentials = existing
  await provisionTargetIos(ctx, app, target, api)
  expect(stored.credentials).toBe(existing)
})

test('enables App Attest on the App ID without disabling capabilities app.json does not list', async () => {
  const { ctx, app, target, api, remoteCapabilities } = setup()
  target.entitlements = { ...target.entitlements, [appAttest.entitlement]: 'production' }
  await provisionTargetIos(ctx, app, target, api)
  expect(new Set(remoteCapabilities)).toEqual(new Set(['APP_GROUPS', 'APPLE_ID_AUTH', 'PUSH_NOTIFICATIONS', 'APP_ATTEST']))
})

test('replaces a valid profile made before the App Attest entitlement was added', async () => {
  const { ctx, app, target, api, certificate, stored, issueProfile } = setup()
  stored.credentials = { distributionCertificate: certificate, provisioningProfile: issueProfile() }
  target.entitlements = { ...target.entitlements, [appAttest.entitlement]: 'production' }
  await provisionTargetIos(ctx, app, target, api)
  expect(grantedEntitlements(stored.credentials)).toHaveProperty([appAttest.entitlement], 'production')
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
  const { ctx, app, target, api, stored } = setup()
  target.entitlements = { ...target.entitlements, [appAttest.entitlement]: 'production' }
  const bundleId = await api.findBundleIdAsync()
  bundleId.updateBundleIdCapabilityAsync.mockRejectedValue(new Error('Forbidden'))
  await expect(provisionTargetIos(ctx, app, target, api)).rejects.toThrow(
    'Apple refused to enable App Attest for gg.praetorium.watch: Forbidden\nEnable it on the identifier in Certificates, Identifiers & Profiles',
  )
  expect(stored.credentials).toBeNull()
})
