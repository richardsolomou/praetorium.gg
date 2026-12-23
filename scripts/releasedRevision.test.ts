import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { parse } from 'yaml'
import { releasedRevision, waitForReleaseJob } from './releasedRevision'

const BOT = '41898282+github-actions[bot]@users.noreply.github.com'
const PERSON = 'player@example.test'
const directories: string[] = []
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

/** A checkout at the merge a run released, whose origin then took `commits`, as the release and later merges push them. */
function checkoutBehind(commits: { author: string; subject: string }[]) {
  const directory = mkdtempSync(path.join(tmpdir(), 'praetorium-released-revision-'))
  directories.push(directory)
  const origin = path.join(directory, 'origin')
  const checkout = path.join(directory, 'checkout')
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  const commit = ({ author, subject }: { author: string; subject: string }) => {
    git(origin, '-c', 'user.name=someone', '-c', `user.email=${author}`, 'commit', '--quiet', '--allow-empty', '--message', subject)
    return git(origin, 'rev-parse', 'HEAD')
  }
  git(directory, 'init', '--quiet', '--initial-branch', 'main', origin)
  const merged = commit({ author: PERSON, subject: 'Merge pull request #1' })
  git(directory, 'clone', '--quiet', origin, checkout)
  return { checkout, merged, pushed: commits.map(commit) }
}

it('deploys the release commit pushed on the merge, not what landed after it', async () => {
  const { checkout, merged, pushed } = checkoutBehind([
    { author: BOT, subject: 'chore: release v1.2.3 [skip ci]' },
    { author: PERSON, subject: 'Merge pull request #2' },
  ])

  expect(await releasedRevision(merged, checkout)).toBe(pushed[0])
})

it.each([
  { when: 'nothing was released', commits: [] },
  { when: 'the bot pushed something else', commits: [{ author: BOT, subject: "chore(catalogue): pin VS Data's newest releases" }] },
  { when: 'a person named a commit like a release', commits: [{ author: PERSON, subject: 'chore: release v1.2.3 [skip ci]' }] },
  {
    when: 'main moved first and a later run released',
    commits: [
      { author: PERSON, subject: 'Merge pull request #2' },
      { author: BOT, subject: 'chore: release v1.2.3 [skip ci]' },
    ],
  },
])('deploys the merge itself when $when', async ({ commits }) => {
  const { checkout, merged } = checkoutBehind(commits)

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

// GitHub names a called workflow's job after the calling job, and the deploy finds the release by that name.
it("names release.yml's own release job to the deploy", () => {
  const { jobs } = parse(readFileSync('.github/workflows/release.yml', 'utf8'))
  expect(jobs['dokploy-production'].with['release-job']).toBe('release / release')
  expect(jobs.release.uses).toMatch(/\/release-changesets\.yml@/)
})
