/**
 * `node scripts/releasedRevision.ts <release job>` waits for this run's release job and sets `revision` to what to deploy. The
 * deploy prepares beside the release, so it can't be handed its outputs, which reach only a job that needs it.
 */
import { execFile } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { isEntryPoint } from './lib/entryPoint.ts'
import { errorText } from './lib/errorText.ts'
import { requiredEnv } from './lib/requiredEnv.ts'
import { stepOutput } from './lib/stepOutput.ts'

const execute = promisify(execFile)
type Job = { name: string; status: string; conclusion: string | null }

/** Throws when the job ends any other way, so a failed release deploys and publishes nothing. */
export async function waitForReleaseJob(
  name: string,
  jobs: () => Promise<Job[]>,
  {
    pause = () => delay(3_000),
    now = Date.now,
    timeoutMs = 60 * 60_000,
  }: { pause?: () => Promise<unknown>; now?: () => number; timeoutMs?: number } = {},
) {
  const deadline = now() + timeoutMs
  let seen = 'no answer'
  while (now() < deadline) {
    try {
      const listed = await jobs()
      const job = listed.find((candidate) => candidate.name === name)
      if (job?.status === 'completed') {
        if (job.conclusion === 'success') return
        seen = `${name} ended as ${job.conclusion}`
        break
      }
      seen = job ? `${name} is ${job.status}` : `the run lists ${listed.map((candidate) => candidate.name).join(', ')}`
    } catch (error) {
      seen = errorText(error)
    }
    await pause()
  }
  throw new Error(`Nothing to do without the release: ${seen}`)
}

export async function runJobs() {
  const url = `${requiredEnv('GITHUB_API_URL')}/repos/${requiredEnv('GITHUB_REPOSITORY')}/actions/runs/${requiredEnv('GITHUB_RUN_ID')}/jobs?per_page=100`
  const headers = { authorization: `Bearer ${requiredEnv('GH_TOKEN')}` }
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for the run's jobs`)
  return ((await response.json()) as { jobs: Job[] }).jobs
}

/**
 * The release pushes its commit straight onto `merged` unless no changeset was pending or main had moved. Anything else means
 * the push can't be seen yet, so it looks again and then throws, since deploying `merged` would ship a release without its
 * version.
 */
export async function releasedRevision(merged: string, cwd = process.cwd(), { pause = () => delay(3_000), attempts = 10 } = {}) {
  const git = async (...args: string[]) => (await execute('git', args, { cwd })).stdout.trim()
  // As ras-stack's release-changesets.yml counts them.
  const pendingChangesets = (revision: string) =>
    git('grep', '--files-with-matches', '-E', ': (patch|minor|major)$', revision, '--', ':(glob).changeset/*.md').then(
      () => true,
      (error: { code?: number }) => {
        if (error.code === 1) return false
        throw error
      },
    )
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (attempt > 1) await pause()
    await git('fetch', '--quiet', '--tags', 'origin', '+refs/heads/main:refs/remotes/origin/main')
    const [next] = (await git('rev-list', '--first-parent', '--reverse', `${merged}..origin/main`)).split('\n')
    if (next && (await git('show', '--no-patch', '--format=%P', next)) === merged) {
      // scripts/releaseTag.ts names them.
      const tags = (await git('tag', '--points-at', next)).split('\n')
      if (tags.some((tag) => /^(?:mobile-)?v\d/.test(tag))) return next
    }
    if (!(await pendingChangesets(merged))) return merged
    if (next && (await pendingChangesets(next))) return merged
  }
  throw new Error(`Nothing to deploy: ${merged} had changesets to release, but main shows no tagged release of them`)
}

if (isEntryPoint(import.meta.url)) {
  const name = process.argv[2]
  if (!name) throw new Error('Usage: releasedRevision.ts <release job>')
  await waitForReleaseJob(name, runJobs)
  const revision = await releasedRevision(requiredEnv('GITHUB_SHA'))
  stepOutput({ revision })
  console.log(`Deploying ${revision}`)
}
