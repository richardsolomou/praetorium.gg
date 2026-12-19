import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { parse } from 'yaml'
import { deliveryToolingPaths, mobileInput } from './mobileDelivery'

test.each([
  'src/client/offline/localStorage.ts',
  'src/routes/index.tsx',
  'src/core/battle.ts',
  'catalogue/snapshot.json',
  'mobile/CHANGELOG.md',
  'mobile/src/localStateStorage.test.ts',
  'mobile/watch/Tests/BattleSessionTests.swift',
  '.github/workflows/mobile-validation.yml',
  'scripts/mobileDelivery.test.ts',
])('does not treat %s as a mobile delivery input', (file) => {
  expect(mobileInput(file)).toBe(false)
})

test.each([
  'mobile/src/localStateStorage.ts',
  'mobile/src/offlineReferenceStorage.ts',
  'mobile/src/appSnapshotStorage.ts',
  'mobile/App.tsx',
  'mobile/assets/icon.png',
  'mobile/modules/praetorium-watch/ios/PraetoriumWatchModule.swift',
  'mobile/watch/WatchStore.swift',
  'mobile/app.json',
  'mobile/package.json',
  'fastlane/Fastfile',
  '.github/workflows/mobile.yml',
  'pnpm-workspace.yaml',
  'scripts/mobileDeliveryPlan.ts',
  '.github/actions/record-mobile-delivery/action.yml',
  '.github/actions/app-store-connect-key/action.yml',
  'scripts/checkExpoPrecompiledLinks.sh',
])('treats %s as a mobile delivery input', (file) => {
  expect(mobileInput(file)).toBe(true)
})

test('PR validation starts for every delivery tooling change', () => {
  const workflow = parse(readFileSync(new URL('../.github/workflows/mobile-validation.yml', import.meta.url), 'utf8')) as {
    on: { pull_request: { paths: string[] } }
  }
  const covered = (input: string) =>
    workflow.on.pull_request.paths.some((filter) => (filter.endsWith('/**') ? input.startsWith(filter.slice(0, -2)) : filter === input))
  const missing = deliveryToolingPaths.filter((input) => !covered(input))
  expect(missing).toEqual([])
})

test('every toolchain pin follows the mobile version policy', () => {
  const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  type Workflow = { env?: Record<string, string>; jobs: Record<string, { 'runs-on': string }> }
  const policy = JSON.parse(read('mobile/toolchain.json')) as Record<string, string | number>
  const delivery = parse(read('.github/workflows/mobile.yml')) as Workflow
  const validation = parse(read('.github/workflows/mobile-validation.yml')) as Workflow
  const expo = (JSON.parse(read('mobile/package.json')) as { dependencies: Record<string, string> }).dependencies.expo
  const easPins = [
    ...`${read('docs/development/mobile-release.md')}${read('scripts/provisionExtensionsIos.js')}`.matchAll(/eas-cli@([\d.]+)/g),
  ]
  expect({
    easCli: delivery.env?.EAS_CLI,
    documentedEasCli: [...new Set(easPins.map((match) => match[1]))],
    fastlane: /^gem 'fastlane', '([^']+)'$/m.exec(read('Gemfile'))?.[1],
    expoSdk: Number(/(\d+)\./.exec(expo ?? '')?.[1]),
    runners: ['provision-ios', 'deliver'].map((job) => delivery.jobs[job]?.['runs-on']),
    validationRunners: ['build', 'android-build'].map((job) => validation.jobs[job]?.['runs-on']),
  }).toEqual({
    easCli: `eas-cli@${policy.easCli}`,
    documentedEasCli: [policy.easCli],
    fastlane: policy.fastlane,
    expoSdk: policy.expoSdk,
    runners: [policy.iosRunner, `\${{ matrix.platform == 'ios' && '${policy.iosRunner}' || '${policy.androidRunner}' }}`],
    validationRunners: [policy.iosRunner, policy.androidRunner],
  })
})
