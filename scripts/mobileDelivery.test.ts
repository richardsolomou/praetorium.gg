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
  const missing = deliveryToolingPaths.filter(
    (input) => !workflow.on.pull_request.paths.includes(input.endsWith('/') ? `${input}**` : input),
  )
  expect(missing).toEqual([])
})
