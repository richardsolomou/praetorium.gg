import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import { nativeRuntime } from './mobileDeliveryPlan'

const repository = path.resolve(import.meta.dirname, '..')
let root: string
/** The runtime of the unchanged checkout, which the first test shows every fresh copy shares. */
let baseline: ReturnType<typeof nativeRuntime>

beforeAll(() => {
  baseline = nativeRuntime(repository, 'ios')
})

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'praetorium-native-runtime-'))
  const files = execFileSync('git', ['ls-files', 'mobile'], { cwd: repository, encoding: 'utf8' }).trim().split('\n')
  for (const file of [...files, 'mobile/fingerprint.config.js', 'package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml']) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    copyFileSync(path.join(repository, file), path.join(root, file))
  }
  symlinkSync(path.join(repository, 'node_modules'), path.join(root, 'node_modules'), 'dir')
  symlinkSync(path.join(repository, 'mobile/node_modules'), path.join(root, 'mobile/node_modules'), 'dir')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function append(file: string) {
  const target = path.join(root, file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, '// fingerprint probe\n', { flag: 'a' })
}

// The copy holds no `src`, so `mobile-validation.yml` needn't start for a change there.
test('keeps the native runtime stable across checkout paths and without the web app', () => {
  expect(nativeRuntime(root, 'ios')).toEqual(baseline)
  expect(nativeRuntime(root, 'android')).toEqual(nativeRuntime(repository, 'android'))
})

test('keeps the installed native runtime for JavaScript, Watch test and Watch build edits', () => {
  for (const file of [
    'mobile/App.tsx',
    'mobile/src/navigation.ts',
    'mobile/watch/Tests/BattleSessionTests.swift',
    'mobile/watch/.build/probe.swift',
  ])
    append(file)
  expect(nativeRuntime(root, 'ios')).toEqual(baseline)
})

test.each(['mobile/watch/WatchStore.swift', 'mobile/modules/praetorium-web-swipe/ios/PraetoriumWebSwipeModule.swift'])(
  'changes the native runtime for %s edits',
  (file) => {
    append(file)
    expect(nativeRuntime(root, 'ios').runtimeVersion).not.toBe(baseline.runtimeVersion)
  },
)

test('changes the native runtime for native permission configuration', () => {
  const file = path.join(root, 'mobile/app.json')
  const config = JSON.parse(readFileSync(file, 'utf8'))
  config.expo.ios.infoPlist.NSCameraUsageDescription = 'Camera access'
  writeFileSync(file, JSON.stringify(config))
  expect(nativeRuntime(root, 'ios').runtimeVersion).not.toBe(baseline.runtimeVersion)
})

test('changes the native runtime for build profile changes', () => {
  const file = path.join(root, 'mobile/eas.json')
  const config = JSON.parse(readFileSync(file, 'utf8'))
  config.build.production.ios = { buildConfiguration: 'Debug' }
  writeFileSync(file, JSON.stringify(config))
  expect(nativeRuntime(root, 'ios').runtimeVersion).not.toBe(baseline.runtimeVersion)
})

test('preserves the native runtime while reporting a public version bump', () => {
  const file = path.join(root, 'mobile/app.json')
  const config = JSON.parse(readFileSync(file, 'utf8'))
  config.expo.version = '99.0.0'
  writeFileSync(file, JSON.stringify(config))
  expect(nativeRuntime(root, 'ios')).toEqual({ ...baseline, appVersion: '99.0.0' })
})
