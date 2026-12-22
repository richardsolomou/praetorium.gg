import { expect, it } from 'vitest'
import { nextRelease } from './updateVsDataPins'

const tag = (version: string) => `rules-mfm-1-7-v${version}`

it.each([
  ['1.2.3', ['1.2.4', '1.3.0', '2.0.0'], '1.3.0'],
  ['1.2.3', ['2.0.0'], null],
  ['0.1.37', ['0.1.38', '1.0.0'], '0.1.38'],
])('moves a pin at %s among %j only within its MAJOR', (pinned, published, expected) => {
  expect(nextRelease(tag(pinned), published.map(tag))).toBe(expected && tag(expected))
})
