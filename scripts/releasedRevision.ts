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

/** Returns once `name` succeeded, and throws when it ends any other way, so a failed release deploys nothing. */
export async function waitForReleaseJob(
  name: string,
  jobs: () => Promise<Job[]>,
  {
    pause = () => delay(3_000),
    now = Date.now,
    timeoutMs = 15 * 60_000,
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
  throw new Error(`Nothing to deploy without the release: ${seen}`)
}

/**
 * The release commit on `merged`, or `merged` itself. The release pushes its commit straight onto the revision it released
 * and stands down once main has moved, so a commit by anyone else there means this run released nothing.
 */
export async function releasedRevision(merged: string, cwd = process.cwd()) {
  const git = async (...args: string[]) => (await execute('git', args, { cwd })).stdout.trim()
  await git('fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main')
  const [next] = (await git('rev-list', '--first-parent', '--reverse', `${merged}..origin/main`)).split('\n')
  if (!next) return merged
  const [parents, author, subject] = (await git('show', '--no-patch', '--format=%P%n%ae%n%s', next)).split('\n')
  const released =
    parents === merged &&
    author === '41898282+github-actions[bot]@users.noreply.github.com' &&
    /^chore: release \S+ \[skip ci\]$/.test(subject ?? '')
  return released ? next : merged
}

if (isEntryPoint(import.meta.url)) {
  const name = process.argv[2]
  if (!name) throw new Error('Usage: releasedRevision.ts <release job>')
  const url = `${requiredEnv('GITHUB_API_URL')}/repos/${requiredEnv('GITHUB_REPOSITORY')}/actions/runs/${requiredEnv('GITHUB_RUN_ID')}/jobs?per_page=100`
  const headers = { authorization: `Bearer ${requiredEnv('GH_TOKEN')}` }
  await waitForReleaseJob(name, async () => {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for the run's jobs`)
    return ((await response.json()) as { jobs: Job[] }).jobs
  })
  const revision = await releasedRevision(requiredEnv('GITHUB_SHA'))
  stepOutput({ revision })
  console.log(`Deploying ${revision}`)
}
