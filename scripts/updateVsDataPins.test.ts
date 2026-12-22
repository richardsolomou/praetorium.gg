import { expect, it } from 'vitest'
import { heldMajor, nextRelease } from './updateVsDataPins'

const tag = (version: string) => `rules-mfm-1-7-v${version}`

it.each([
  ['1.2.3', ['1.2.4', '1.3.0', '2.0.0'], '1.3.0'],
  ['1.2.3', ['2.0.0'], null],
  ['0.1.37', ['0.1.38', '1.0.0'], '0.1.38'],
  ['0.1.37', ['0.1.38-rc.1', '0.2'], null],
  ['0.1', ['0.1.38'], null],
])('moves a pin at %s among %j only within its MAJOR', (pinned, published, expected) => {
  expect(nextRelease(tag(pinned), published.map(tag))).toBe(expected && tag(expected))
})

it('never moves a pin to another line', () => {
  expect(nextRelease(tag('0.1.37'), ['rules-legacy-rosters-v0.12.28', 'rules-mfm-1-6-v0.1.40'])).toBeNull()
})

it.each([
  ['0.1.37', ['0.1.38', '1.0.0', '1.0.1', '2.0.0-rc.1'], '1.0.1'],
  ['1.2.3', ['1.3.0', '0.9.0'], null],
  ['0.1', ['1.0.0'], null],
])('holds back the newest release above a pin at %s among %j', (pinned, published, expected) => {
  expect(heldMajor(tag(pinned), published.map(tag))).toBe(expected && tag(expected))
})

it('holds back no release of another line', () => {
  expect(heldMajor(tag('0.1.37'), ['rules-mfm-1-8-v1.0.0'])).toBeNull()
})
