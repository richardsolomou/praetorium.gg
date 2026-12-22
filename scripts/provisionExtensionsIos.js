import { existsSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export async function provisionTargetIos(ctx, app, target, api) {
  const distribution = api.IosDistributionType.AppStore
  const phone = await api.getBuildCredentialsAsync(ctx, { ...app, bundleIdentifier: target.parentBundleIdentifier }, distribution)
  if (!phone?.distributionCertificate) throw new Error('The iPhone App Store distribution certificate must already be configured in EAS.')
  const authCtx = await ctx.appStore.ensureAuthenticatedAsync()
  await ctx.appStore.ensureBundleIdExistsAsync(
    { accountName: app.account.name, bundleIdentifier: app.bundleIdentifier, projectName: app.projectName },
    { entitlements: target.entitlements, parentBundleIdentifier: target.parentBundleIdentifier },
  )
  const capabilities = api.CapabilityMapping.filter(
    ({ entitlement }) => target.entitlements[entitlement] !== undefined && target.entitlements[entitlement] !== false,
  )
  await enableCapabilitiesAsync(await api.findBundleIdAsync(authCtx, app.bundleIdentifier), capabilities, api)
  const existing = await api.getBuildCredentialsAsync(ctx, app, distribution)
  if (await isProfileCurrentAsync(ctx, target, app, existing, capabilities, api)) {
    console.log(`The ${target.targetName} App Store provisioning profile is already valid.`)
    return
  }
  const profile = await new api.CreateProvisioningProfile(app, target, phone.distributionCertificate).runAsync(ctx)
  const credentials = await api.assignBuildCredentialsAsync(ctx, app, distribution, phone.distributionCertificate, profile)
  if (!(await isProfileCurrentAsync(ctx, target, app, credentials, capabilities, api)))
    throw new Error(`The ${target.targetName} provisioning profile failed validation.`)
  console.log(`The ${target.targetName} App Store provisioning profile is configured and validated in EAS.`)
}

// Only enables: EAS's own capability sync (off via EXPO_NO_CAPABILITY_SYNC) would also disable
// capabilities such as Sign in with Apple that the App ID has but app.json doesn't list as entitlements.
async function enableCapabilitiesAsync(bundleId, capabilities, api) {
  const remote = await bundleId.getBundleIdCapabilitiesAsync()
  const missing = capabilities.filter(({ capability }) => !remote.some((existing) => existing.isType(capability)))
  if (!missing.length) return
  const names = missing.map(({ name }) => name).join(', ')
  try {
    await bundleId.updateBundleIdCapabilityAsync(
      missing.map(({ capability }) => ({ capabilityType: capability, option: api.CapabilityTypeOption.ON })),
    )
  } catch (error) {
    throw new Error(
      `Apple refused to enable ${names} for ${bundleId.attributes.identifier}: ${error.message}\nEnable it on the identifier in Certificates, Identifiers & Profiles, then rerun provisioning.`,
      { cause: error },
    )
  }
  console.log(`Enabled ${names} for ${bundleId.attributes.identifier}.`)
}

// EAS validates the certificate, bundle identifier, expiry and Apple status, but not entitlements,
// so a profile made before a capability was added still passes and fails the archive.
async function isProfileCurrentAsync(ctx, target, app, credentials, capabilities, api) {
  if (!(await api.validateProvisioningProfileAsync(ctx, target, app, credentials))) return false
  const granted = api.parseProvisioningProfile(credentials.provisioningProfile.provisioningProfile).Entitlements ?? {}
  return capabilities.every(({ entitlement }) => entitlement in granted)
}

async function main() {
  for (const name of [
    'EXPO_TOKEN',
    'EXPO_ASC_API_KEY_PATH',
    'EXPO_ASC_KEY_ID',
    'EXPO_ASC_ISSUER_ID',
    'EXPO_APPLE_TEAM_ID',
    'EXPO_APPLE_TEAM_TYPE',
  ]) {
    if (!process.env[name]) throw new Error(`Missing ${name}`)
  }
  const binary = process.env.PATH.split(delimiter)
    .map((directory) => join(directory, 'eas'))
    .find(existsSync)
  if (!binary) throw new Error('Run with pnpm --package=eas-cli@23.2.0 dlx -c to expose the pinned EAS CLI.')
  const requireEas = createRequire(createRequire(realpathSync(binary)).resolve('eas-cli/package.json'))
  if (requireEas('./package.json').version !== '23.2.0') throw new Error('iOS provisioning requires EAS CLI 23.2.0.')
  const load = (file) => requireEas(`./build/${file}`)
  const { expo } = createRequire(import.meta.url)('../mobile/app.json')
  const { createGraphqlClient } = load('commandUtils/context/contextUtils/createGraphqlClient')
  const { getOwnerAccountForProjectIdAsync } = load('project/projectUtils')
  const { CredentialsContext } = load('credentials/context')
  const { BundleId, CapabilityTypeOption } = requireEas('@expo/apple-utils')
  const { CapabilityMapping } = load('credentials/ios/appstore/capabilityList')
  const { getRequestContext } = load('credentials/ios/appstore/authenticate')
  const { parse } = load('credentials/ios/utils/provisioningProfile')
  const graphqlClient = createGraphqlClient({ accessToken: process.env.EXPO_TOKEN, sessionSecret: null })
  const account = await getOwnerAccountForProjectIdAsync(graphqlClient, expo.extra.eas.projectId)
  const ctx = new CredentialsContext({
    graphqlClient,
    nonInteractive: true,
    projectDir: fileURLToPath(new URL('../mobile', import.meta.url)),
  })
  // Changing a capability invalidates the iPhone profile as well as the extensions', so every target is checked.
  const targets = [
    { targetName: expo.name, bundleIdentifier: expo.ios.bundleIdentifier, entitlements: expo.ios.entitlements },
    ...expo.extra.eas.build.experimental.ios.appExtensions,
  ]
  for (const target of targets) {
    await provisionTargetIos(
      ctx,
      { account, projectName: expo.slug, bundleIdentifier: target.bundleIdentifier, parentBundleIdentifier: expo.ios.bundleIdentifier },
      {
        ...target,
        parentBundleIdentifier: expo.ios.bundleIdentifier,
        entitlements: target.entitlements ?? {},
        buildConfiguration: 'Release',
      },
      {
        ...load('credentials/ios/actions/BuildCredentialsUtils'),
        ...load('credentials/ios/actions/CreateProvisioningProfile'),
        ...load('credentials/ios/validators/validateProvisioningProfile'),
        ...load('graphql/generated'),
        CapabilityMapping,
        CapabilityTypeOption,
        findBundleIdAsync: (authCtx, identifier) => BundleId.findAsync(getRequestContext(authCtx), { identifier }),
        parseProvisioningProfile: parse,
      },
    )
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
