import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { parse } from 'yaml'
import { checkIosAppVersion } from './mobileDeliveryPlan'

test.each([
  ['1.4.4', '1.4.4'],
  ['1.4.3', '1.4.4'],
  ['1.4', '1.4.1'],
  ['1.9.0', '1.10.0'],
])('refuses to build iOS %s once the App Store has released %s', (appVersion, released) => {
  expect(() => checkIosAppVersion(appVersion, released)).toThrow('@praetorium/mobile changeset')
})

test.each([
  ['1.4.5', '1.4.4'],
  ['1.10.0', '1.9.0'],
  ['2.0', '1.9.9'],
  ['1.0.0', undefined],
])('builds iOS %s when the App Store has released %s', (appVersion, released) => {
  expect(() => checkIosAppVersion(appVersion, released)).not.toThrow()
})

type Step = { name?: string; if?: string; run?: string }
const steps = (workflow: string, job: string) =>
  (parse(readFileSync(new URL(`../.github/workflows/${workflow}`, import.meta.url), 'utf8')) as { jobs: Record<string, { steps: Step[] }> })
    .jobs[job]!.steps

test('delivery checks the App Store version before it builds an iOS binary', () => {
  const delivery = steps('mobile.yml', 'deliver')
  const check = delivery.findIndex(({ run }) => run?.includes('mobileDeliveryPlan.ts check-ios-version'))
  expect(delivery[check]?.if).toBe("matrix.platform == 'ios' && steps.plan.outputs.build == 'true'")
  expect(check).toBeLessThan(delivery.findIndex(({ name }) => name === 'Build the application'))
})

test('PR validation, which never uploads, skips the App Store version check', () => {
  expect(steps('mobile-validation.yml', 'build').some(({ run }) => run?.includes('check-ios-version'))).toBe(false)
})
