import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { parse } from 'yaml'
import { releasedRevision, waitForReleaseJob } from './releasedRevision'

const directories: string[] = []
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

type Commit = { subject: string; tag?: string; changesets?: 'added' | 'released' }
const RELEASE: Commit = { subject: 'chore: release v1.2.3 [skip ci]', tag: 'v1.2.3', changesets: 'released' }
const MERGE: Commit = { subject: 'Merge pull request #2' }
const RELEASABLE: Commit = { subject: 'Merge pull request #1', changesets: 'added' }

/** A checkout at the merge `first`, which a run released, whose origin then took `commits`, as releases and merges push them. */
function checkoutBehind(first: Commit, commits: Commit[]) {
  const directory = mkdtempSync(path.join(tmpdir(), 'praetorium-released-revision-'))
  directories.push(directory)
  const origin = path.join(directory, 'origin')
  const checkout = path.join(directory, 'checkout')
  // Without the machine's own settings, which may sign every commit and tag.
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' }
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
  const commit = (cwd: string, { subject, tag, changesets }: Commit) => {
    const changeset = path.join(cwd, '.changeset/quiet-dogs-run.md')
    if (changesets === 'added') writeFileSync(changeset, "---\n'praetorium.gg': patch\n---\n\n[app] A fix.\n")
    if (changesets === 'released') rmSync(changeset, { force: true })
    git(cwd, 'add', '--all')
    git(cwd, '-c', 'user.name=someone', '-c', 'user.email=someone@example.test', 'commit', '--quiet', '--allow-empty', '--message', subject)
    if (tag) git(cwd, 'tag', tag)
    return git(cwd, 'rev-parse', 'HEAD')
  }
  git(directory, 'init', '--quiet', '--initial-branch', 'main', origin)
  mkdirSync(path.join(origin, '.changeset'))
  const merged = commit(origin, first)
  git(directory, 'clone', '--quiet', origin, checkout)
  mkdirSync(path.join(checkout, '.changeset'), { recursive: true })
  const push = (entry: Commit) => commit(origin, entry)
  return { checkout, merged, pushed: commits.map(push), push, offMain: () => commit(checkout, MERGE) }
}

it.each([RELEASE, { ...RELEASE, subject: 'chore: release mobile-v1.2.3 [skip ci]', tag: 'mobile-v1.2.3' }])(
  'deploys the commit tagged $tag on the merge, not what landed after it',
  async (release) => {
    const { checkout, merged, pushed } = checkoutBehind(RELEASABLE, [release, MERGE])

    expect(await releasedRevision(merged, checkout)).toBe(pushed[0])
  },
)

it.each([
  { when: 'it had nothing to release', first: MERGE, commits: [] },
  { when: 'it had nothing to release and more landed', first: MERGE, commits: [RELEASABLE, RELEASE] },
  { when: 'main moved before the release, which a later run made', first: RELEASABLE, commits: [MERGE, RELEASE] },
])('deploys the merge itself when $when', async ({ first, commits }) => {
  const { checkout, merged } = checkoutBehind(first, commits)

  expect(await releasedRevision(merged, checkout, { attempts: 1 })).toBe(merged)
})

it("never takes a release made on another revision for this run's", async () => {
  const { checkout, offMain } = checkoutBehind(MERGE, [RELEASE])
  const merged = offMain()

  expect(await releasedRevision(merged, checkout, { attempts: 1 })).toBe(merged)
})

it('looks again for a release that main does not show yet', async () => {
  const { checkout, merged, push } = checkoutBehind(RELEASABLE, [])
  let release = ''
  const pause = async () => {
    release ||= push(RELEASE)
  }

  expect(await releasedRevision(merged, checkout, { pause })).toBe(release)
})

it.each([
  { when: 'never shows', commits: [] },
  { when: 'shows without its tag', commits: [{ ...RELEASE, tag: undefined }] },
])('deploys nothing when the release $when', async ({ commits }) => {
  const { checkout, merged } = checkoutBehind(RELEASABLE, commits)
  let pauses = 0
  const pause = async () => {
    pauses++
  }

  await expect(releasedRevision(merged, checkout, { pause, attempts: 3 })).rejects.toThrow('no tagged release')
  expect(pauses).toBe(2)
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
    outcome: `Nothing to do without the release: release / release ended as ${conclusion}`,
    calls: 1,
  })
})

it('gives up on a release that never ends', async () => {
  expect(await wait([{ status: 'queued', conclusion: null }])).toEqual({
    outcome: 'Nothing to do without the release: release / release is queued',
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

it('has the live catalogue wait for the same release job as the deploy', () => {
  const { jobs } = parse(readFileSync('.github/workflows/dokploy-web.yml', 'utf8'))
  const envOf = (job: string, id: string) => jobs[job].steps.find((step: { id?: string }) => step.id === id).env
  expect([envOf('catalogue', 'prepare').RELEASE_JOB, envOf('deploy', 'release').RELEASE_JOB]).toEqual([
    '${{ inputs.release-job }}',
    '${{ inputs.release-job }}',
  ])
})
