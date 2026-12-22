import { expect, it } from 'vitest'
import { type CheckRun, approvalLine, approvalOf, approves, pinDigest, summaryPinsOf, verdictOn } from './vsDataPin'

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

const HEAD = 'c'.repeat(40)
const verdict = (run: Partial<CheckRun> = {}): CheckRun => ({
  id: 1,
  name: 'verdicts',
  head_sha: HEAD,
  status: 'completed',
  conclusion: 'success',
  app: { slug: 'github-actions' },
  ...run,
})

it('approves a pin move by a review naming its digest, or by a passed verdict on the head commit alone', () => {
  const digest = digestOf(sources())
  const review = { body: approvalLine(digest), state: 'COMMENTED', authorCanPushToRepository: true }
  expect(approvalOf([review], [], digest, HEAD)).toBe('review')
  expect(approvalOf([review], [], digest, undefined)).toBe('review')
  expect(approvalOf([], [verdict()], digest, HEAD)).toBe('verdict')
  expect(approvalOf([], [verdict({ head_sha: 'd'.repeat(40) })], digest, HEAD)).toBeNull()
  expect(approvalOf([], [verdict()], digest, undefined)).toBeNull()
  expect(approvalOf([], [], digest, HEAD)).toBeNull()
})

it.each([
  ['none recorded', [], 'none'],
  ['recorded by another app', [verdict({ app: { slug: 'some-app' } })], 'none'],
  ['under another name', [verdict({ name: 'verdicts-preview' })], 'none'],
  ['still running', [verdict({ status: 'in_progress', conclusion: null })], 'pending'],
  ['failed', [verdict({ conclusion: 'failure' })], 'failure'],
  ['cancelled', [verdict({ conclusion: 'cancelled' })], 'failure'],
  ['neutral', [verdict({ conclusion: 'neutral' })], 'failure'],
  ['failed after an earlier pass', [verdict(), verdict({ id: 2, conclusion: 'failure' })], 'failure'],
  ['passed after an earlier failure', [verdict({ id: 2 }), verdict({ conclusion: 'failure' })], 'success'],
] satisfies [string, CheckRun[], string][])('reads the head verdict %s', (_, runs, expected) => {
  expect(verdictOn(runs, HEAD)).toBe(expected)
})
