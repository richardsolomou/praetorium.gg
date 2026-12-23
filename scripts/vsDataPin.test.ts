import { afterEach, expect, it, vi } from 'vitest'
import {
  type CheckRun,
  type WorkflowRun,
  approvalLine,
  approvalOf,
  approves,
  pinDigest,
  summaryPinsOf,
  verdictOn,
  verdictRunsOf,
  workflowRunIdOf,
} from './vsDataPin'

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
const REPOSITORY = 'owner/praetorium'
const dispatchedOnMain = {
  path: '.github/workflows/vs-data-verdicts.yml',
  event: 'workflow_dispatch',
  head_branch: 'main',
  repository: { full_name: REPOSITORY },
}
const verdict = (run: Partial<CheckRun> = {}): CheckRun => ({
  id: 1,
  name: 'verdicts',
  head_sha: HEAD,
  status: 'completed',
  conclusion: 'success',
  app: { slug: 'github-actions' },
  details_url: `https://github.com/${REPOSITORY}/actions/runs/7`,
  external_id: null,
  recordedBy: dispatchedOnMain,
  ...run,
})

const ownPage = `https://github.com/${REPOSITORY}/runs/158`
it.each([
  ['linking to a run', `https://github.com/${REPOSITORY}/actions/runs/7`, null, 7],
  ['linking to one of its jobs', `https://github.com/${REPOSITORY}/actions/runs/7/job/9`, null, 7],
  ['linking to a run in another repository', 'https://github.com/fork/praetorium/actions/runs/7', '8', null],
  ['linking to its own page and naming a run', ownPage, '7', 7],
  ["linking to its own page, as an Actions job's own check run does", ownPage, '6f1e2d3c-0000-4000-8000-000000000000', null],
  ['linking to its own page alone', ownPage, null, null],
  ['with neither', null, null, null],
] satisfies [string, string | null, string | null, number | null][])(
  'finds the workflow run of a check run %s',
  (_, details_url, external_id, expected) => {
    expect(workflowRunIdOf({ details_url, external_id }, REPOSITORY)).toBe(expected)
  },
)

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

// GitHub links a check run that a workflow's token creates to the check run's own page, whatever details URL it asked for.
it.each([
  ['a verdicts dispatch on main', dispatchedOnMain, 'success'],
  ['another workflow', { ...dispatchedOnMain, path: '.github/workflows/ci.yml' }, 'none'],
  ['the verdicts workflow run by a pull request', { ...dispatchedOnMain, event: 'pull_request' }, 'none'],
] satisfies [string, WorkflowRun, string][])(
  'reads a verdict recorded on its own page by the run its external id names: %s',
  async (_, named, expected) => {
    vi.stubEnv('GITHUB_REPOSITORY', REPOSITORY)
    vi.stubEnv('GH_TOKEN', 'token')
    vi.stubEnv('GITHUB_API_URL', 'https://api.github.test')
    const recorded = { ...verdict({ details_url: ownPage, external_id: '7' }), recordedBy: undefined }
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes(`/commits/${HEAD}/check-runs?`)) return Response.json({ check_runs: [recorded] })
      if (url.endsWith(`/repos/${REPOSITORY}/actions/runs/7`)) return Response.json(named)
      return new Response(null, { status: 404 })
    })
    expect(verdictOn(await verdictRunsOf(HEAD), HEAD, REPOSITORY)).toBe(expected)
  },
)

it.each([
  ['none recorded', [], 'none'],
  ['recorded by another app', [verdict({ app: { slug: 'some-app' } })], 'none'],
  ['under another name', [verdict({ name: 'verdicts-preview' })], 'none'],
  ['on another commit, as before a push', [verdict({ head_sha: 'd'.repeat(40) })], 'none'],
  ['from a job of another workflow', [verdict({ recordedBy: { ...dispatchedOnMain, path: '.github/workflows/ci.yml' } })], 'none'],
  ['from the verdicts workflow run by a pull request', [verdict({ recordedBy: { ...dispatchedOnMain, event: 'pull_request' } })], 'none'],
  [
    'from the verdicts workflow on another branch',
    [verdict({ recordedBy: { ...dispatchedOnMain, head_branch: 'chore/vs-data-0' } })],
    'none',
  ],
  ['from another repository', [verdict({ recordedBy: { ...dispatchedOnMain, repository: { full_name: 'fork/praetorium' } } })], 'none'],
  ['linking to no workflow run', [verdict({ recordedBy: null })], 'none'],
  ['still running', [verdict({ status: 'in_progress', conclusion: null })], 'pending'],
  ['failed', [verdict({ conclusion: 'failure' })], 'failure'],
  ['cancelled', [verdict({ conclusion: 'cancelled' })], 'failure'],
  ['neutral', [verdict({ conclusion: 'neutral' })], 'failure'],
  ['passed', [verdict()], 'success'],
  ['failed after an earlier pass', [verdict(), verdict({ id: 2, conclusion: 'failure' })], 'failure'],
  ['passed after an earlier failure', [verdict({ id: 2 }), verdict({ conclusion: 'failure' })], 'success'],
  [
    'failed, with a later pass from a job of another workflow',
    [verdict({ conclusion: 'failure' }), verdict({ id: 2, recordedBy: { ...dispatchedOnMain, event: 'pull_request' } })],
    'failure',
  ],
] satisfies [string, CheckRun[], string][])('reads the head verdict %s', (_, runs, expected) => {
  expect(verdictOn(runs, HEAD, REPOSITORY)).toBe(expected)
})

it('approves a pin move by a review naming its digest, or by a passed verdict on its head commit alone', () => {
  const digest = digestOf(sources())
  const review = { body: approvalLine(digest), state: 'COMMENTED', authorCanPushToRepository: true }
  expect(approvalOf([review], digest, 'none')).toBe('review')
  expect(approvalOf([], digest, verdictOn([verdict()], HEAD, REPOSITORY))).toBe('verdict')
  expect(approvalOf([], digest, verdictOn([verdict({ head_sha: 'd'.repeat(40) })], HEAD, REPOSITORY))).toBeNull()
  expect(approvalOf([], digest, verdictOn([verdict({ conclusion: 'failure' })], HEAD, REPOSITORY))).toBeNull()
  expect(approvalOf([], digest, 'none')).toBeNull()
})
