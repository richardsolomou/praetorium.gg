import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { z } from 'zod'
import { mobileDeliveryFingerprint, validationToolingChanged } from './mobileDelivery.ts'
import { isEntryPoint } from './lib/entryPoint.ts'
import { git, isAncestor } from './lib/git.ts'
import { stepOutput } from './lib/stepOutput.ts'

const runtimeSchema = z.object({ runtimeVersion: z.string().min(1), appVersion: z.string().min(1) })
const payloadSchema = runtimeSchema.extend({ inputFingerprint: z.string().min(1) })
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

export function nativeRuntime(root: string, platform: Platform) {
  const mobile = path.join(root, 'mobile')
  const require = createRequire(path.join(mobile, 'package.json'))
  const { getConfig } = require('expo/config') as { getConfig: (projectRoot: string) => { exp: unknown } }
  const config = z
    .object({
      version: z.string().min(1),
      runtimeVersion: fingerprintPolicy,
      ios: z.object({ version: z.string().optional(), runtimeVersion: fingerprintPolicy.optional() }).optional(),
      android: z.object({ version: z.string().optional(), runtimeVersion: fingerprintPolicy.optional() }).optional(),
    })
    .parse(getConfig(mobile).exp)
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
  return runtimeSchema.parse({ runtimeVersion: resolved.runtimeVersion, appVersion: config[platform]?.version ?? config.version })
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
  const metadata = synced !== undefined && (update || synced?.payload.inputFingerprint !== current.inputFingerprint)
  return { build, update, metadata }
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

export function verifyIosArchive(archive: string, expected: z.infer<typeof runtimeSchema>) {
  const entry = (file: string) => execFileSync('unzip', ['-p', archive, `Payload/Praetorium.app/${file}`])
  const read = (file: string, key: string) =>
    execFileSync('plutil', ['-extract', key, 'raw', '-o', '-', '-'], {
      input: entry(file),
      encoding: 'utf8',
    }).trim()
  const configuredRuntime = read('Expo.plist', 'EXUpdatesRuntimeVersion')
  const runtimeVersion =
    configuredRuntime === 'file:fingerprint' ? entry('EXUpdates.bundle/fingerprint').toString().trim() : configuredRuntime
  if (runtimeVersion !== expected.runtimeVersion) throw new Error('Built iOS runtime does not match the delivery plan')
  if (read('Info.plist', 'CFBundleShortVersionString') !== expected.appVersion)
    throw new Error('Built iOS app version does not match the delivery plan')
}

export function verifyAndroidBundle(bundle: string, expected: z.infer<typeof runtimeSchema>) {
  const asset = (file: string) => execFileSync('unzip', ['-p', bundle, `base/assets/${file}`], { encoding: 'utf8' })
  if (asset('fingerprint').trim() !== expected.runtimeVersion) throw new Error('Built Android runtime does not match the delivery plan')
  const config = z
    .object({ version: z.string(), android: z.object({ version: z.string().optional() }).optional() })
    .parse(JSON.parse(asset('app.config')))
  if ((config.android?.version ?? config.version) !== expected.appVersion)
    throw new Error('Built Android app version does not match the delivery plan')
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
  } else if (command === 'verify') {
    const platform = platformSchema.parse(args[0])
    const expected = runtimeSchema.parse({ runtimeVersion: process.env.MOBILE_RUNTIME_VERSION, appVersion: process.env.MOBILE_APP_VERSION })
    if (!args[1]) throw new Error('Expected a built archive')
    if (platform === 'ios') verifyIosArchive(args[1], expected)
    else verifyAndroidBundle(args[1], expected)
  } else {
    const platform = platformSchema.parse(args[0])
    const channel = args[1]
    if (channel !== 'canary' && channel !== 'stable') throw new Error('Expected the canary or stable channel')
    const revision = git(root, 'rev-parse', 'HEAD').trim()
    const main = process.env.GITHUB_REF === 'refs/heads/main'
    if (main && !isAncestor(root, revision, 'refs/remotes/origin/main')) {
      throw new Error(`Mobile revision ${revision} is not in origin/main; select its branch for a canary build`)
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
        'state=success',
        '-f',
        'environment_url=https://praetorium.gg',
        '-f',
        `log_url=${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`,
      )
    } else {
      throw new Error(
        'Usage: mobileDeliveryPlan.ts plan|record <ios|android> <canary|stable> [binary|update|metadata], verify <ios|android> <archive>, or validation-builds <base-root>',
      )
    }
  }
}
