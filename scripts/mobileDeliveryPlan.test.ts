import { expect, test } from 'vitest'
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
