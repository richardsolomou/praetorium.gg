import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { parse } from 'yaml'
import { releasedRevision, waitForReleaseJob } from './releasedRevision'

const directories: string[] = []
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

type Commit = { subject: string; tag?: string }
const RELEASE = { subject: 'chore: release v1.2.3 [skip ci]', tag: 'v1.2.3' }
const MERGE = { subject: 'Merge pull request #2' }

/** A checkout at the merge a run released, whose origin then took `commits`, as the release and later merges push them. */
function checkoutBehind(commits: Commit[]) {
  const directory = mkdtempSync(path.join(tmpdir(), 'praetorium-released-revision-'))
  directories.push(directory)
  const origin = path.join(directory, 'origin')
  const checkout = path.join(directory, 'checkout')
  // Without the machine's own settings, which may sign every commit and tag.
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' }
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
  const commit = (cwd: string, { subject, tag }: Commit) => {
    git(cwd, '-c', 'user.name=someone', '-c', 'user.email=someone@example.test', 'commit', '--quiet', '--allow-empty', '--message', subject)
    if (tag) git(cwd, 'tag', tag)
    return git(cwd, 'rev-parse', 'HEAD')
  }
  git(directory, 'init', '--quiet', '--initial-branch', 'main', origin)
  const merged = commit(origin, { subject: 'Merge pull request #1' })
  git(directory, 'clone', '--quiet', origin, checkout)
  return { checkout, merged, pushed: commits.map((entry) => commit(origin, entry)), offMain: () => commit(checkout, MERGE) }
}

it.each([RELEASE, { subject: 'chore: release mobile-v1.2.3 [skip ci]', tag: 'mobile-v1.2.3' }])(
  'deploys the commit tagged $tag on the merge, not what landed after it',
  async (release) => {
    const { checkout, merged, pushed } = checkoutBehind([release, MERGE])

    expect(await releasedRevision(merged, checkout)).toBe(pushed[0])
  },
)

it.each([
  { when: 'nothing was released', commits: [] },
  { when: 'something untagged was pushed', commits: [{ subject: RELEASE.subject }] },
  { when: 'main moved first and a later run released', commits: [MERGE, RELEASE] },
])('deploys the merge itself when $when', async ({ commits }) => {
  const { checkout, merged } = checkoutBehind(commits)

  expect(await releasedRevision(merged, checkout)).toBe(merged)
})

it("never takes a release made on another revision for this run's", async () => {
  const { checkout, offMain } = checkoutBehind([RELEASE])
  const merged = offMain()

  expect(await releasedRevision(merged, checkout)).toBe(merged)
})

/** Waits on a run whose release job answers `answers` in turn, then the last one again, three seconds apart. */
async function wait(answers: ({ status: string; conclusion: string | null } | Error)[]) {
  let calls = 0
  let elapsed = 0
  const outcome = await waitForReleaseJob(
    'release / release',
    async () => {
      const answer = answers[Math.min(calls++, answers.length - 1)]!
      if (answer instanceof Error) throw answer
      return [
        { name: 'pending', status: 'completed', conclusion: 'success' },
        { name: 'release / release', ...answer },
      ]
    },
    {
      now: () => elapsed,
      pause: async () => {
        elapsed += 3_000
      },
      timeoutMs: 30_000,
    },
  ).then(
    () => 'released',
    (error: Error) => error.message,
  )
  return { outcome, calls }
}

it('waits through a running release and a failed request until the release succeeds', async () => {
  const running = { status: 'in_progress', conclusion: null }
  expect(await wait([running, new Error('GitHub answered 502'), running, { status: 'completed', conclusion: 'success' }])).toEqual({
    outcome: 'released',
    calls: 4,
  })
})

it.each(['failure', 'cancelled', 'skipped'])('deploys nothing when the release ends as %s', async (conclusion) => {
  expect(await wait([{ status: 'completed', conclusion }])).toEqual({
    outcome: `Nothing to deploy without the release: release / release ended as ${conclusion}`,
    calls: 1,
  })
})

it('gives up on a release that never ends', async () => {
  expect(await wait([{ status: 'queued', conclusion: null }])).toEqual({
    outcome: 'Nothing to deploy without the release: release / release is queued',
    calls: 10,
  })
})

// GitHub names a called workflow's job `<calling job> / <called job>`. The second half is ras-stack's, which this can't check;
// a rename there fails the deploy with the names the run does list.
it("names release.yml's own release job to the deploy", () => {
  const { jobs } = parse(readFileSync('.github/workflows/release.yml', 'utf8'))
  expect(jobs['dokploy-production'].with['release-job']).toBe('release / release')
  expect(jobs.release.uses).toMatch(/\/release-changesets\.yml@/)
})
