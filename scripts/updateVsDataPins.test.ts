import { expect, it } from 'vitest'
import { heldLines, heldMajor, nextRelease } from './updateVsDataPins'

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

it('names each pin a held release waits on, the current and an earlier one, as the `--held` file holds them', () => {
  const pin = (release: string) => ({ release, asset: '', revision: '' })
  const summaries = { ...pin(tag('0.1.37')), earlier: [pin('rules-mfm-1-6-v0.1.20'), pin('rules-legacy-rosters-v0.12.27')] }
  const published = [tag('0.1.38'), tag('1.0.0'), 'rules-mfm-1-6-v0.1.21', 'rules-mfm-1-6-v1.2.0', 'rules-legacy-rosters-v0.12.28']
  expect(heldLines(summaries, published)).toEqual([`${tag('0.1.37')} ${tag('1.0.0')}`, 'rules-mfm-1-6-v0.1.20 rules-mfm-1-6-v1.2.0'])
})
