import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { z } from 'zod'
import { mobileDeliveryFingerprint, validationToolingChanged } from './mobileDelivery.ts'
import { isEntryPoint } from './lib/entryPoint.ts'
import { git, isAncestor } from './lib/git.ts'
import { stepOutput } from './lib/stepOutput.ts'

const runtimeSchema = z.object({ runtimeVersion: z.string().min(1), appVersion: z.string().min(1) })
const payloadSchema = runtimeSchema.extend({
  inputFingerprint: z.string().min(1),
  /** The store refused these inputs for now, so every later delivery tries again. */
  pending: z.literal(true).optional(),
})
const deploymentSchema = z.object({ sha: z.string().regex(/^[a-f0-9]{40}$/), payload: payloadSchema })
type Payload = z.infer<typeof payloadSchema>
type Deployment = z.infer<typeof deploymentSchema>
const platformSchema = z.enum(['ios', 'android'])
type Platform = z.infer<typeof platformSchema>
const fingerprintPolicy = z.object({ policy: z.literal('fingerprint') })
const receiptKinds = ['binary', 'update', 'metadata'] as const
type ReceiptKind = (typeof receiptKinds)[number]
/** The latest delivery of each kind on one platform and channel; a channel without store metadata leaves it out. */
type Receipts = { binary: Deployment | null; update: Deployment | null; metadata?: Deployment | null }

function expoConfig(root: string) {
  const mobile = path.join(root, 'mobile')
  const require = createRequire(path.join(mobile, 'package.json'))
  const { getConfig } = require('expo/config') as { getConfig: (projectRoot: string) => { exp: unknown } }
  return z
    .object({
      version: z.string().min(1),
      runtimeVersion: fingerprintPolicy,
      ios: z.object({ bundleIdentifier: z.string().min(1), version: z.string().optional(), runtimeVersion: fingerprintPolicy.optional() }),
      android: z.object({ package: z.string().min(1), version: z.string().optional(), runtimeVersion: fingerprintPolicy.optional() }),
    })
    .parse(getConfig(mobile).exp)
}

export function nativeRuntime(root: string, platform: Platform) {
  const mobile = path.join(root, 'mobile')
  const config = expoConfig(root)
  const resolved = JSON.parse(
    execFileSync(
      process.execPath,
      [
        path.join(mobile, 'node_modules/expo-updates/bin/cli.js'),
        'runtimeversion:resolve',
        '--platform',
        platform,
        '--workflow',
        'managed',
      ],
      {
        cwd: mobile,
        encoding: 'utf8',
        maxBuffer: 8_000_000,
      },
    ),
  ) as { runtimeVersion: unknown }
  return runtimeSchema.parse({ runtimeVersion: resolved.runtimeVersion, appVersion: config[platform].version ?? config.version })
}

export function planMobileDelivery(root: string, revision: string, current: Payload, receipts: Receipts, forceBuild: boolean) {
  for (const previous of Object.values(receipts)) {
    if (!previous || previous.sha === revision) continue
    if (isAncestor(root, revision, previous.sha)) return { build: false, update: false, metadata: false }
    if (!isAncestor(root, previous.sha, revision))
      throw new Error(`Mobile revision ${revision} does not contain delivered revision ${previous.sha}`)
  }
  const { binary, update: published, metadata: synced } = receipts
  const build = forceBuild || binary?.payload.runtimeVersion !== current.runtimeVersion || binary.payload.appVersion !== current.appVersion
  const update =
    build || published?.payload.runtimeVersion !== current.runtimeVersion || published.payload.inputFingerprint !== current.inputFingerprint
  // Metadata keeps its own receipt, so a sync that fails after its update was recorded runs again on retry.
  const metadata =
    synced !== undefined && (update || synced?.payload.pending === true || synced?.payload.inputFingerprint !== current.inputFingerprint)
  return { build, update, metadata }
}

const appStoreVersion = z.string().regex(/^\d+(\.\d+)*$/)

/** Apple refuses every build whose version is not above the one the App Store released, so stop before a long build. */
export function checkIosAppVersion(appVersion: string, released: string | undefined) {
  if (!released) return
  const parts = (version: string) => appStoreVersion.parse(version).split('.').map(Number)
  const planned = parts(appVersion)
  const live = parts(released)
  for (let index = 0; index < Math.max(planned.length, live.length); index++) {
    const difference = (planned[index] ?? 0) - (live[index] ?? 0)
    if (difference > 0) return
    if (difference < 0) break
  }
  throw new Error(
    `The App Store already released iOS ${released}, so Apple refuses a build of ${appVersion}. ` +
      'Add a @praetorium/mobile changeset so the next release raises the app version.',
  )
}

/** The version the App Store serves; a failed lookup leaves the upload as the only check. */
async function releasedIosVersion(bundleIdentifier: string) {
  try {
    const response = await fetch(`https://itunes.apple.com/lookup?bundleId=${encodeURIComponent(bundleIdentifier)}`, {
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return z
      .object({ results: z.array(z.object({ version: appStoreVersion })) })
      .parse(await response.json())
      .results.at(0)?.version
  } catch (error) {
    console.log(`::warning::Could not read the App Store's released iOS version: ${String(error)}`)
    return undefined
  }
}

function github(...args: string[]) {
  return execFileSync('gh', ['api', ...args], { encoding: 'utf8' }).trim()
}

function environment(platform: Platform, channel: string, kind: ReceiptKind) {
  return `mobile-${platform}-${channel}${kind === 'update' ? '' : `-${kind}`}`
}

function delivered(platform: Platform, channel: string, kind: ReceiptKind) {
  const records = z
    .array(z.unknown())
    .parse(
      JSON.parse(
        github(`repos/${process.env.GITHUB_REPOSITORY}/deployments?environment=${environment(platform, channel, kind)}&per_page=1`),
      ),
    )
  if (!records.length) return null
  // The old stable receipt predates per-channel runtime and upload records.
  if (kind === 'update' && channel === 'stable' && z.object({ payload: z.object({}).strict() }).safeParse(records[0]).success) return null
  return deploymentSchema.parse(records[0])
}

/** What a built archive must carry for the plan that built it. */
type ArchivePlan = z.infer<typeof runtimeSchema> & { applicationId: string; channel: string }

function checkArchive(platform: string, built: Record<string, string | undefined>, planned: Record<string, string>) {
  for (const [label, value] of Object.entries(planned))
    if (built[label] !== value)
      throw new Error(`Built ${platform} ${label} is ${built[label] ?? 'missing'}; the delivery plan expects ${value}`)
}

/** The one app at the top of an iOS archive's Payload, whatever its product name. */
function iosProduct(archive: string) {
  const apps = execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8', maxBuffer: 64_000_000 })
    .split('\n')
    .flatMap((entry) => /^(Payload\/[^/]+\.app\/)Info\.plist$/.exec(entry)?.[1] ?? [])
  if (apps.length !== 1) throw new Error(`Expected exactly one app in the iOS archive, found ${apps.length}`)
  return apps[0]!
}

export function verifyIosArchive(archive: string, expected: ArchivePlan) {
  const product = iosProduct(archive)
  const entry = (file: string) => execFileSync('unzip', ['-p', archive, `${product}${file}`])
  const read = (file: string, key: string) =>
    execFileSync('plutil', ['-extract', key, 'raw', '-o', '-', '-'], {
      input: entry(file),
      encoding: 'utf8',
    }).trim()
  const configuredRuntime = read('Expo.plist', 'EXUpdatesRuntimeVersion')
  checkArchive(
    'iOS',
    {
      runtime: configuredRuntime === 'file:fingerprint' ? entry('EXUpdates.bundle/fingerprint').toString().trim() : configuredRuntime,
      'app version': read('Info.plist', 'CFBundleShortVersionString'),
      'bundle identifier': read('Info.plist', 'CFBundleIdentifier'),
      'update channel': read('Expo.plist', 'EXUpdatesRequestHeaders.expo-channel-name'),
    },
    {
      runtime: expected.runtimeVersion,
      'app version': expected.appVersion,
      'bundle identifier': expected.applicationId,
      'update channel': expected.channel,
    },
  )
}

type XmlElement = { name: string; attributes: Map<string, string>; children: XmlElement[] }

/** Reads the protobuf XML (aapt2's `Resources.proto` `XmlNode`) that app bundles store their manifests in. */
function readProtoXml(bytes: Uint8Array) {
  const fields = (buffer: Uint8Array) => {
    const result: [number, Uint8Array][] = []
    let offset = 0
    const varint = () => {
      let value = 0
      for (let shift = 0; ; shift += 7) {
        const byte = buffer[offset++]
        if (byte === undefined) throw new Error('Truncated bundle manifest')
        value += (byte & 0x7f) * 2 ** shift
        if (byte < 0x80) return value
      }
    }
    while (offset < buffer.length) {
      const key = varint()
      const wireType = key % 8
      if (wireType === 0) varint()
      else if (wireType === 1) offset += 8
      else if (wireType === 5) offset += 4
      else if (wireType === 2) {
        const length = varint()
        result.push([Math.floor(key / 8), buffer.subarray(offset, offset + length)])
        offset += length
      } else throw new Error(`Unsupported protobuf wire type ${wireType} in the bundle manifest`)
    }
    return result
  }
  const text = (value: Uint8Array) => Buffer.from(value).toString('utf8')
  const element = (buffer: Uint8Array): XmlElement => {
    const node: XmlElement = { name: '', attributes: new Map(), children: [] }
    for (const [field, value] of fields(buffer)) {
      if (field === 3) node.name = text(value)
      else if (field === 4) {
        const attribute = new Map(fields(value))
        node.attributes.set(text(attribute.get(2) ?? new Uint8Array()), text(attribute.get(3) ?? new Uint8Array()))
      } else if (field === 5) {
        const child = new Map(fields(value)).get(1)
        if (child) node.children.push(element(child))
      }
    }
    return node
  }
  const root = new Map(fields(bytes)).get(1)
  if (!root) throw new Error('The bundle manifest has no root element')
  return element(root)
}

export function verifyAndroidBundle(bundle: string, expected: ArchivePlan & { targetSdk: number }) {
  const entry = (file: string) => execFileSync('unzip', ['-p', bundle, `base/${file}`], { maxBuffer: 64_000_000 })
  const manifest = readProtoXml(entry('manifest/AndroidManifest.xml'))
  const child = (parent: XmlElement | undefined, name: string) => parent?.children.filter((candidate) => candidate.name === name) ?? []
  const requestHeaders = child(child(manifest, 'application')[0], 'meta-data')
    .find((data) => data.attributes.get('name') === 'expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY')
    ?.attributes.get('value')
  checkArchive(
    'Android',
    {
      runtime: entry('assets/fingerprint').toString().trim(),
      'app version': manifest.attributes.get('versionName'),
      package: manifest.attributes.get('package'),
      'update channel':
        requestHeaders && z.object({ 'expo-channel-name': z.string() }).parse(JSON.parse(requestHeaders))['expo-channel-name'],
      'target API': child(manifest, 'uses-sdk')[0]?.attributes.get('targetSdkVersion'),
    },
    {
      runtime: expected.runtimeVersion,
      'app version': expected.appVersion,
      package: expected.applicationId,
      'update channel': expected.channel,
      'target API': String(expected.targetSdk),
    },
  )
}

if (isEntryPoint(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2)
  const root = process.cwd()
  if (command === 'validation-builds' && args[0]) {
    const base = path.resolve(args[0])
    const tooling = validationToolingChanged(root, git(base, 'rev-parse', 'HEAD').trim(), 'HEAD')
    stepOutput(
      Object.fromEntries(
        platformSchema.options.map((platform) => [
          platform,
          tooling || JSON.stringify(nativeRuntime(root, platform)) !== JSON.stringify(nativeRuntime(base, platform)),
        ]),
      ),
    )
  } else if (command === 'check-ios-version') {
    const appVersion = z.string().min(1).parse(process.env.MOBILE_APP_VERSION)
    checkIosAppVersion(appVersion, await releasedIosVersion(expoConfig(root).ios.bundleIdentifier))
  } else if (command === 'verify') {
    const platform = platformSchema.parse(args[0])
    if (!args[1]) throw new Error('Expected a built archive')
    const config = expoConfig(root)
    const expected = {
      ...runtimeSchema.parse({ runtimeVersion: process.env.MOBILE_RUNTIME_VERSION, appVersion: process.env.MOBILE_APP_VERSION }),
      channel: z.string().min(1).parse(process.env.MOBILE_UPDATE_CHANNEL),
    }
    if (platform === 'ios') verifyIosArchive(args[1], { ...expected, applicationId: config.ios.bundleIdentifier })
    else {
      const { androidTargetSdk } = z
        .object({ androidTargetSdk: z.number().int() })
        .parse(JSON.parse(readFileSync(path.join(root, 'mobile/toolchain.json'), 'utf8')))
      verifyAndroidBundle(args[1], { ...expected, applicationId: config.android.package, targetSdk: androidTargetSdk })
    }
  } else {
    const platform = platformSchema.parse(args[0])
    const channel = args[1]
    if (channel !== 'canary' && channel !== 'stable') throw new Error('Expected the canary or stable channel')
    const revision = git(root, 'rev-parse', 'HEAD').trim()
    const main = process.env.GITHUB_REF === 'refs/heads/main'
    if (main && !isAncestor(root, revision, 'refs/remotes/origin/main')) {
      throw new Error(`Mobile revision ${revision} is not in origin/main`)
    }
    if (command === 'plan') {
      const payload = { ...nativeRuntime(root, platform), inputFingerprint: mobileDeliveryFingerprint(root, revision) }
      const plan = main
        ? planMobileDelivery(
            root,
            revision,
            payload,
            {
              binary: delivered(platform, channel, 'binary'),
              update: delivered(platform, channel, 'update'),
              // Only the App Store listing syncs from this repository.
              ...(platform === 'ios' && channel === 'stable' ? { metadata: delivered(platform, channel, 'metadata') } : {}),
            },
            process.env.FORCE_MOBILE_BUILD === 'true',
          )
        : { build: true, update: false, metadata: false }
      stepOutput({ ...payload, ...plan })
    } else if (command === 'record') {
      const kind = z.enum(receiptKinds, { error: 'Expected a binary, update or metadata receipt' }).parse(args[2])
      if (!main) throw new Error('Only main deliveries can be recorded')
      const payload = payloadSchema.parse({
        runtimeVersion: process.env.MOBILE_RUNTIME_VERSION,
        appVersion: process.env.MOBILE_APP_VERSION,
        inputFingerprint: process.env.MOBILE_INPUT_FINGERPRINT,
        ...(process.env.MOBILE_PENDING === 'true' ? { pending: true } : {}),
      })
      const record = z.object({ id: z.number() }).parse(
        JSON.parse(
          execFileSync('gh', ['api', `repos/${process.env.GITHUB_REPOSITORY}/deployments`, '--method', 'POST', '--input', '-'], {
            encoding: 'utf8',
            input: JSON.stringify({
              ref: revision,
              environment: environment(platform, channel, kind),
              auto_merge: false,
              required_contexts: [],
              production_environment: channel === 'stable',
              payload,
            }),
          }),
        ),
      )
      github(
        `repos/${process.env.GITHUB_REPOSITORY}/deployments/${record.id}/statuses`,
        '--method',
        'POST',
        '-f',
        `state=${payload.pending ? 'pending' : 'success'}`,
        '-f',
        'environment_url=https://praetorium.gg',
        '-f',
        `log_url=${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`,
      )
    } else {
      throw new Error(
        'Usage: mobileDeliveryPlan.ts plan|record <ios|android> <canary|stable> [binary|update|metadata], verify <ios|android> <archive>, check-ios-version, or validation-builds <base-root>',
      )
    }
  }
}
