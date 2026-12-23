/**
 * `node scripts/releasedRevision.ts <release job>` waits for this workflow run's release job, by its name in the run, and
 * sets the `revision` output to what it leaves to deploy: the release commit it pushed on the run's revision, or that
 * revision when it released nothing. The deploy prepares beside the release instead of after it, so it can't be handed
 * the release's outputs, which reach only a job that needs it.
 */
import { execFile } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { isEntryPoint } from './lib/entryPoint.ts'
import { requiredEnv } from './lib/requiredEnv.ts'
import { stepOutput } from './lib/stepOutput.ts'

const execute = promisify(execFile)
type Job = { name: string; status: string; conclusion: string | null }

/** Returns once `name` succeeded, and throws when it ends any other way, so a failed release deploys and publishes nothing. */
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
      seen = error instanceof Error ? error.message : String(error)
    }
    await pause()
  }
  throw new Error(`Nothing to do without the release: ${seen}`)
}

/** This workflow run's jobs, as GitHub lists them now. */
export async function runJobs() {
  const url = `${requiredEnv('GITHUB_API_URL')}/repos/${requiredEnv('GITHUB_REPOSITORY')}/actions/runs/${requiredEnv('GITHUB_RUN_ID')}/jobs?per_page=100`
  const headers = { authorization: `Bearer ${requiredEnv('GH_TOKEN')}` }
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for the run's jobs`)
  return ((await response.json()) as { jobs: Job[] }).jobs
}

/**
 * The release commit on `merged` once its release job succeeded, or `merged` itself when that job released nothing. The
 * release pushes its commit and tag together, straight onto the revision it released, unless no changeset was pending
 * there or main had moved. Anything else means its push can't be seen yet, so this looks again and then throws, since
 * deploying `merged` would ship a release without its version.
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
