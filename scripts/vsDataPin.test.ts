import { expect, it } from 'vitest'
import { approvalLine, approves, pinDigest, summaryPinsOf } from './vsDataPin'

const pin = (version: string, revision = 'a'.repeat(64)) => ({
  release: `rules-mfm-1-6-v${version}`,
  asset: `vs-data-mfm-1-6-rule-summaries-v${version}.tar`,
  revision,
})
const sources = (current = pin('1.0.0'), earlier = [pin('0.9.0')], repository = 'owner/vs-data') => ({
  summaries: { repository, license: 'MIT', ...current, earlier },
})
const digestOf = (value: ReturnType<typeof sources>) => pinDigest(summaryPinsOf(value))

it.each([
  ['the current archive replaced under its tag', sources(pin('1.0.0', 'b'.repeat(64)))],
  ['the current asset renamed under its tag', sources({ ...pin('1.0.0'), asset: 'other.tar' })],
  ['an earlier archive replaced under its tag', sources(pin('1.0.0'), [pin('0.9.0', 'b'.repeat(64))])],
  ['the project every pin is fetched from', sources(pin('1.0.0'), [pin('0.9.0')], 'fork/vs-data')],
])('moves the pins for %s', (_, moved) => {
  expect(digestOf(moved)).not.toBe(digestOf(sources()))
})

it('takes only a standing review from someone who can push, naming these exact pins', () => {
  const digest = digestOf(sources())
  const review = {
    body: `The release passes the production-copy gate.\n\n${approvalLine(digest)}\n`,
    state: 'COMMENTED',
    authorCanPushToRepository: true,
  }
  expect(approves([review], digest)).toBe(true)
  expect(approves([{ ...review, state: 'APPROVED' }], digest)).toBe(true)
  expect(approves([{ ...review, authorCanPushToRepository: false }], digest)).toBe(false)
  expect(approves([{ ...review, state: 'DISMISSED' }], digest)).toBe(false)
  expect(approves([{ ...review, state: 'PENDING' }], digest)).toBe(false)
  expect(approves([review], digestOf(sources(pin('1.0.1'))))).toBe(false)
})
