import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import { parse } from 'yaml'
import { planMobileDelivery, verifyAndroidBundle, verifyIosArchive } from './mobileDeliveryPlan'

const repository = path.resolve(import.meta.dirname, '..')
let root: string
let base: string
/** The repository every test starts from, committed once and copied for each. */
let fixture: string
let fixtureBase: string

function commit(content: string) {
  writeFileSync(path.join(root, 'change'), content)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  git('add', 'change')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'fixture')
  return git('rev-parse', 'HEAD')
}

beforeAll(() => {
  root = fixture = mkdtempSync(path.join(os.tmpdir(), 'praetorium-mobile-plan-'))
  execFileSync('git', ['init', '--quiet'], { cwd: root })
  fixtureBase = commit('base')
  execFileSync('git', ['update-ref', 'refs/remotes/origin/main', fixtureBase], { cwd: root })
})
afterAll(() => rmSync(fixture, { recursive: true, force: true }))

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'praetorium-mobile-plan-'))
  cpSync(fixture, root, { recursive: true })
  base = fixtureBase
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

const payload = { runtimeVersion: 'runtime-a', appVersion: '1.0.0', inputFingerprint: 'inputs-a' }
const none = { binary: null, update: null }

test('builds when no native binary has been recorded', () => {
  expect(planMobileDelivery(root, base, payload, none, false)).toEqual({ build: true, update: true, metadata: false })
})

test('publishes an OTA update when JavaScript changed within the installed runtime', () => {
  const revision = commit('new JavaScript')
  const receipt = { sha: base, payload }
  expect(
    planMobileDelivery(root, revision, { ...payload, inputFingerprint: 'inputs-b' }, { binary: receipt, update: receipt }, false),
  ).toEqual({
    build: false,
    update: true,
    metadata: false,
  })
})

test('builds when the native runtime changes', () => {
  expect(
    planMobileDelivery(root, base, { ...payload, runtimeVersion: 'runtime-b' }, { binary: { sha: base, payload }, update: null }, false)
      .build,
  ).toBe(true)
})

test('builds when the public app version changes despite an unchanged native runtime', () => {
  expect(
    planMobileDelivery(root, base, { ...payload, appVersion: '1.1.0' }, { binary: { sha: base, payload }, update: null }, false).build,
  ).toBe(true)
})

test('skips an already delivered revision', () => {
  const receipt = { sha: base, payload }
  expect(planMobileDelivery(root, base, payload, { binary: receipt, update: receipt, metadata: receipt }, false)).toEqual({
    build: false,
    update: false,
    metadata: false,
  })
})

test('skips a later web-only revision with the same mobile inputs', () => {
  const receipt = { sha: base, payload }
  expect(
    planMobileDelivery(root, commit('web-only change'), payload, { binary: receipt, update: receipt, metadata: receipt }, false),
  ).toEqual({
    build: false,
    update: false,
    metadata: false,
  })
})

test('retries OTA publication without rebuilding an uploaded binary', () => {
  const revision = commit('new native code')
  const current = { ...payload, inputFingerprint: 'inputs-b' }
  expect(
    planMobileDelivery(root, revision, current, { binary: { sha: revision, payload: current }, update: { sha: base, payload } }, false),
  ).toEqual({
    build: false,
    update: true,
    metadata: false,
  })
})

test('syncs store metadata with every update on a channel that has it', () => {
  const revision = commit('new JavaScript')
  const receipt = { sha: base, payload }
  expect(
    planMobileDelivery(
      root,
      revision,
      { ...payload, inputFingerprint: 'inputs-b' },
      { binary: receipt, update: receipt, metadata: receipt },
      false,
    ),
  ).toEqual({ build: false, update: true, metadata: true })
})

test('a manual retry after a failed metadata sync syncs only the metadata', () => {
  const revision = commit('new JavaScript')
  const current = { ...payload, inputFingerprint: 'inputs-b' }
  const delivered = { sha: revision, payload: current }
  expect(
    planMobileDelivery(
      root,
      revision,
      current,
      { binary: { sha: base, payload }, update: delivered, metadata: { sha: base, payload } },
      false,
    ),
  ).toEqual({
    build: false,
    update: false,
    metadata: true,
  })
})

test('an explicit manual build rebuilds an already delivered revision', () => {
  const receipt = { sha: base, payload }
  expect(planMobileDelivery(root, base, payload, { binary: receipt, update: receipt }, true).build).toBe(true)
})

test('tries a listing the store could not take yet again with the next delivery, whatever that carries', () => {
  const receipt = { sha: base, payload }
  const pending = { sha: base, payload: { ...payload, pending: true as const } }
  expect(
    planMobileDelivery(root, commit('web-only change'), payload, { binary: receipt, update: receipt, metadata: pending }, false),
  ).toEqual({ build: false, update: false, metadata: true })
})

test.each(['binary', 'update', 'metadata'] as const)('does not roll back a newer %s from an older queued delivery', (kind) => {
  const newer = { sha: commit('newer release'), payload }
  expect(planMobileDelivery(root, base, payload, { ...none, metadata: null, [kind]: newer }, false)).toEqual({
    build: false,
    update: false,
    metadata: false,
  })
})

test('rejects history that does not contain the delivered revision', () => {
  const delivered = commit('delivered')
  execFileSync('git', ['checkout', '--quiet', '--detach', base], { cwd: root })
  const revision = commit('divergent release')
  expect(() => planMobileDelivery(root, revision, payload, { binary: { sha: delivered, payload }, update: null }, false)).toThrow(
    'does not contain',
  )
})

const mobileJobs = (
  parse(readFileSync(path.join(repository, '.github/workflows/mobile.yml'), 'utf8')) as {
    jobs: Record<string, { steps: { name?: string; uses?: string; run?: string }[] }>
  }
).jobs

/** Runs a job's revision check against a GitHub that answers every comparison with `status`. */
function requireMainRevision(job: string, revision: string, status: string) {
  const bin = path.join(root, 'compare-bin')
  mkdirSync(bin)
  writeFileSync(
    path.join(bin, 'gh'),
    '#!/bin/sh\ncase "$2" in */compare/"$REVISION"...main) printf "%s" "$STATUS" ;; *) exit 24 ;; esac\n',
    {
      mode: 0o755,
    },
  )
  return spawnSync('bash', ['-e', '-c', mobileJobs[job]!.steps[0]!.run ?? 'exit 25'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'test/app', REVISION: revision, STATUS: status },
  }).status
}

test.each([
  ['a commit main contains', 'a'.repeat(40), 'ahead', 0],
  ["main's newest commit", 'a'.repeat(40), 'identical', 0],
  ['an unmerged commit', 'a'.repeat(40), 'diverged', 1],
  ['a commit ahead of main', 'a'.repeat(40), 'behind', 1],
  ['a branch, which can move after the check', 'fix/feature', 'ahead', 1],
])('before checkout, both jobs holding store keys judge %s', (_, revision, status, expected) => {
  const run = (job: string) => {
    rmSync(path.join(root, 'compare-bin'), { recursive: true, force: true })
    return requireMainRevision(job, revision, status)
  }
  expect({ 'provision-ios': run('provision-ios'), deliver: run('deliver') }).toEqual({ 'provision-ios': expected, deliver: expected })
})

test('records an accepted OTA update before the store metadata sync that can still fail', () => {
  const workflow = parse(readFileSync(path.join(repository, '.github/workflows/mobile.yml'), 'utf8')) as {
    jobs: { deliver: { steps: { if?: string; run?: string; with?: { kind?: string } }[] } }
  }
  const steps = workflow.jobs.deliver.steps
  const step = (matches: (step: (typeof steps)[number]) => boolean) => steps.findIndex(matches)
  const published = step(({ run }) => /\bupdate --platform\b/.test(run ?? ''))
  const recorded = step((candidate) => candidate.with?.kind === 'update')
  const synced = step(({ run }) => /\bmetadata:push\b/.test(run ?? ''))
  expect(published).toBeGreaterThanOrEqual(0)
  expect([published < recorded, recorded < synced]).toEqual([true, true])
  // Recorded whenever the update was published, whatever the listing sync does.
  expect(steps[recorded]?.if).toBe(steps[published]?.if)
})

const androidNamespace = 'http://schemas.android.com/apk/res/android'

/** One length-delimited protobuf field, the only wire type aapt2's XML messages need for names and values. */
function protoField(number: number, value: string | Buffer) {
  const bytes = typeof value === 'string' ? Buffer.from(value) : value
  const varint = (input: number) => {
    const out: number[] = []
    let rest = input
    while (rest > 127) {
      out.push((rest & 127) | 128)
      rest >>>= 7
    }
    return [...out, rest]
  }
  return Buffer.from([...varint(number * 8 + 2), ...varint(bytes.length), ...bytes])
}

/** An aapt2 `XmlElement`: name in field 3, attributes in field 4, child `XmlNode`s in field 5. */
function protoElement(name: string, attributes: Record<string, string>, children: Buffer[] = []) {
  return Buffer.concat([
    protoField(3, name),
    ...Object.entries(attributes).map(([key, value]) =>
      protoField(
        4,
        Buffer.concat([...(key === 'package' ? [] : [protoField(1, androidNamespace)]), protoField(2, key), protoField(3, value)]),
      ),
    ),
    ...children.map((child) => protoField(5, protoField(1, child))),
  ])
}

function archive(name: string, files: Record<string, string | Buffer>) {
  const directory = mkdtempSync(path.join(root, 'archive-'))
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(directory, file)), { recursive: true })
    writeFileSync(path.join(directory, file), content)
  }
  execFileSync('zip', ['-q', '-r', path.join(root, name), '.'], { cwd: directory })
  return path.join(root, name)
}

const bundlePlan = { runtimeVersion: 'runtime-a', appVersion: '1.0.0', applicationId: 'gg.example', channel: 'canary', targetSdk: 36 }

function androidBundle(built: Partial<typeof bundlePlan> = {}) {
  const value = { ...bundlePlan, ...built }
  const manifest = protoElement('manifest', { package: value.applicationId, versionName: value.appVersion }, [
    protoElement('uses-sdk', { minSdkVersion: '24', targetSdkVersion: String(value.targetSdk) }),
    protoElement('application', { name: '.MainApplication' }, [
      protoElement('meta-data', { name: 'expo.modules.updates.ENABLED', value: 'true' }),
      protoElement('meta-data', {
        name: 'expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY',
        value: JSON.stringify({ 'expo-channel-name': value.channel }),
      }),
    ]),
  ])
  return archive('app.aab', {
    'base/assets/fingerprint': value.runtimeVersion,
    'base/manifest/AndroidManifest.xml': protoField(1, manifest),
  })
}

test('accepts an Android bundle built for the plan', () => {
  expect(() => verifyAndroidBundle(androidBundle(), bundlePlan)).not.toThrow()
})

test.each([
  ['runtime', { runtimeVersion: 'runtime-b' }],
  ['app version', { appVersion: '1.1.0' }],
  ['package', { applicationId: 'gg.other' }],
  ['update channel', { channel: 'stable' }],
  ['target API', { targetSdk: 35 }],
])('rejects an Android bundle built with another %s', (label, built) => {
  expect(() => verifyAndroidBundle(androidBundle(built), bundlePlan)).toThrow(`Built Android ${label}`)
})

/** An XML property list of strings and nested dictionaries, as `plutil` reads it. */
function plist(values: Record<string, unknown>) {
  const value = (item: unknown): string =>
    typeof item === 'string'
      ? `<string>${item}</string>`
      : `<dict>${Object.entries(item as Record<string, unknown>)
          .map(([key, entry]) => `<key>${key}</key>${value(entry)}`)
          .join('')}</dict>`
  return `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">${value(values)}</plist>\n`
}

const iosPlan = { runtimeVersion: 'runtime-a', appVersion: '1.0.0', applicationId: 'gg.example', channel: 'canary' }

/** A renamed product with a nested Watch app whose own metadata never matches the plan. */
function iosArchive(built: Partial<typeof iosPlan> & { configuredRuntime?: string; fingerprint?: string } = {}) {
  const value = { ...iosPlan, ...built }
  return archive('app.ipa', {
    'Payload/Renamed.app/Info.plist': plist({ CFBundleShortVersionString: value.appVersion, CFBundleIdentifier: value.applicationId }),
    'Payload/Renamed.app/Expo.plist': plist({
      EXUpdatesRuntimeVersion: value.configuredRuntime ?? value.runtimeVersion,
      EXUpdatesRequestHeaders: { 'expo-channel-name': value.channel },
    }),
    ...(value.fingerprint ? { 'Payload/Renamed.app/EXUpdates.bundle/fingerprint': value.fingerprint } : {}),
    'Payload/Renamed.app/Watch/PraetoriumWatch.app/Info.plist': plist({
      CFBundleShortVersionString: '9.9.9',
      CFBundleIdentifier: 'gg.example.watch',
    }),
  })
}

// The iOS archive check reads property lists with plutil, which only macOS has; PR validation also runs it on a real build.
test.runIf(process.platform === 'darwin')('accepts an iOS archive built for the plan whatever its product is named', () => {
  expect(() => verifyIosArchive(iosArchive(), iosPlan)).not.toThrow()
})

test.runIf(process.platform === 'darwin').each([
  [{ fingerprint: 'runtime-a' }, null],
  [{ fingerprint: 'runtime-b' }, 'Built iOS runtime'],
  [{}, 'fingerprint'],
])('reads the runtime from the fingerprint file an archive configures (%j)', (built, error) => {
  const verify = () => verifyIosArchive(iosArchive({ configuredRuntime: 'file:fingerprint', ...built }), iosPlan)
  if (error) expect(verify).toThrow(error)
  else expect(verify).not.toThrow()
})

test.runIf(process.platform === 'darwin').each([
  ['runtime', { runtimeVersion: 'runtime-b' }],
  ['app version', { appVersion: '1.1.0' }],
  ['bundle identifier', { applicationId: 'gg.other' }],
  ['update channel', { channel: 'stable' }],
])('rejects an iOS archive built with another %s', (label, built) => {
  expect(() => verifyIosArchive(iosArchive(built), iosPlan)).toThrow(`Built iOS ${label}`)
})

test.each([[[]], [['One.app', 'Two.app']]])('rejects an iOS archive holding %j apps', (apps) => {
  const ipa = archive('app.ipa', {
    'Symbols/app.symbols': 'symbols',
    ...Object.fromEntries(apps.map((app) => [`Payload/${app}/Info.plist`, plist({})])),
  })
  expect(() => verifyIosArchive(ipa, iosPlan)).toThrow('exactly one app')
})

function delivery(channel: string, kind: string, main = true, failApi = false, platform = 'ios', pending = false) {
  const bin = path.join(root, 'test-bin')
  mkdirSync(bin)
  writeFileSync(
    path.join(bin, 'gh'),
    `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
const input = args.includes('--input') ? JSON.parse(fs.readFileSync(0, 'utf8')) : null
fs.appendFileSync(process.env.TEST_CALLS, JSON.stringify({ args, input }) + '\\n')
if (process.env.TEST_API_FAIL === 'true') process.exit(23)
process.stdout.write(JSON.stringify(input ? { id: 42 } : {}))
`,
    { mode: 0o755 },
  )
  const calls = path.join(root, 'api-calls')
  const result = spawnSync(
    process.execPath,
    [
      path.join(repository, 'node_modules/tsx/dist/cli.mjs'),
      path.join(repository, 'scripts/mobileDeliveryPlan.ts'),
      ...(kind === 'plan' ? ['plan', platform, channel] : ['record', platform, channel, kind]),
    ],
    {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        GITHUB_REF: main ? 'refs/heads/main' : 'refs/heads/feature',
        GITHUB_REPOSITORY: 'test/app',
        GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_RUN_ID: '123',
        MOBILE_RUNTIME_VERSION: payload.runtimeVersion,
        MOBILE_APP_VERSION: payload.appVersion,
        MOBILE_INPUT_FINGERPRINT: payload.inputFingerprint,
        MOBILE_PENDING: String(pending),
        TEST_CALLS: calls,
        TEST_API_FAIL: String(failApi),
      },
    },
  )
  return {
    status: result.status,
    error: result.stderr,
    calls: existsSync(calls)
      ? readFileSync(calls, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      : [],
  }
}

test.each(['canary', 'stable'])('records the uploaded %s binary independently of OTA delivery', (channel) => {
  expect(delivery(channel, 'binary').calls[0]).toMatchObject({
    input: {
      ref: base,
      environment: `mobile-ios-${channel}-binary`,
      auto_merge: false,
      required_contexts: [],
      production_environment: channel === 'stable',
      payload,
    },
  })
})

test('records an OTA receipt without replacing the binary receipt', () => {
  expect(delivery('stable', 'update').calls[0].input.environment).toBe('mobile-ios-stable')
})

test('records a store metadata sync apart from the update it follows', () => {
  expect(delivery('stable', 'metadata').calls[0].input).toMatchObject({ ref: base, environment: 'mobile-ios-stable-metadata', payload })
})

test('records a listing the store could not take yet as pending, not as delivered', () => {
  const { calls } = delivery('stable', 'metadata', true, false, 'ios', true)
  expect(calls[0].input.payload).toEqual({ ...payload, pending: true })
  expect(calls[1].args).toContain('state=pending')
})

test('records Android deliveries apart from iOS ones', () => {
  expect(delivery('stable', 'binary', true, false, 'android').calls[0].input.environment).toBe('mobile-android-stable-binary')
})

test('marks a recorded delivery successful', () => {
  expect(delivery('stable', 'binary').calls[1].args).toContain('state=success')
})

test('finishes successfully after recording a delivery', () => {
  expect(delivery('stable', 'binary').status).toBe(0)
})

test('allows a delivery revision from earlier main history', () => {
  const latest = commit('later main release')
  execFileSync('git', ['update-ref', 'refs/remotes/origin/main', latest], { cwd: root })
  execFileSync('git', ['checkout', '--quiet', '--detach', base], { cwd: root })
  expect(delivery('stable', 'binary').status).toBe(0)
})

test('stops before recording delivery when main history is unavailable', () => {
  execFileSync('git', ['update-ref', '-d', 'refs/remotes/origin/main'], { cwd: root })
  expect(delivery('stable', 'binary')).toMatchObject({
    status: 1,
    calls: [],
    error: expect.stringContaining('Cannot compare revisions'),
  })
})

test('stops if GitHub rejects a delivery receipt', () => {
  expect(delivery('stable', 'binary', true, true).status).not.toBe(0)
})

test('does not record feature-branch builds in production history', () => {
  expect(delivery('canary', 'binary', false)).toMatchObject({ status: 1, calls: [] })
})

test.each(['canary', 'stable'])('rejects an unmerged revision before planning a main %s delivery', (channel) => {
  commit('unmerged feature')
  expect(delivery(channel, 'plan')).toMatchObject({
    status: 1,
    calls: [],
    error: expect.stringContaining('not in origin/main'),
  })
})

test.each([
  ['canary', 'binary'],
  ['canary', 'update'],
  ['stable', 'binary'],
  ['stable', 'update'],
])('rejects an unmerged revision before recording a main %s %s receipt', (channel, kind) => {
  commit('unmerged feature')
  expect(delivery(channel, kind)).toMatchObject({
    status: 1,
    calls: [],
    error: expect.stringContaining('not in origin/main'),
  })
})
