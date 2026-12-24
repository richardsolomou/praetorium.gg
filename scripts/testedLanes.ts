/**
 * Which CI lanes a merge to main can skip, because the merged pull request's own run already passed them in full on the
 * same files. `ci-scope.yml` runs both commands on a push to main, and any failure or missing answer runs every lane.
 *
 * `node scripts/testedLanes.ts find` sets `id` to that run. GitHub, not the run, says what the run tested: it records the
 * merge commit a run took its workflow files from, and that commit has to hold HEAD's tree on HEAD's own parents. A pull
 * request that edits CI, or the code that decides here, finds none, since its edit could leave a lane out of both runs.
 *
 * `node scripts/testedLanes.ts lanes <run>` sets `lanes` to those it passed in full. A pull request narrows some lanes to
 * its change, so this asks each lane's own selection again, on the same two commits, and leaves out a narrowed lane.
 */
import { execFile } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { CI_FILES } from './ciScope.ts'
import { isEntryPoint } from './lib/entryPoint.ts'
import { changedFiles, git } from './lib/git.ts'
import { requiredEnv } from './lib/requiredEnv.ts'
import { stepOutput } from './lib/stepOutput.ts'

/** The lanes main may skip, as `ci.yml` names their jobs before `-lane`. */
export const LANES = ['static', 'unit', 'integration', 'build', 'e2e', 'points'] as const
export type Lane = (typeof LANES)[number]

type Run = {
  id: number
  path: string
  event: string
  conclusion: string | null
  head_sha: string
  head_repository: { full_name: string } | null
  actor: { login: string } | null
  referenced_workflows?: { path: string; sha: string; ref?: string }[]
}
type Job = { name: string; conclusion: string | null }

async function github<T>(path: string) {
  const url = `${requiredEnv('GITHUB_API_URL')}/repos/${requiredEnv('GITHUB_REPOSITORY')}/${path}`
  const headers = { accept: 'application/vnd.github+json', authorization: `Bearer ${requiredEnv('GH_TOKEN')}` }
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`)
  return (await response.json()) as T
}

/** The merge commit a pull request's run tested, or null when the run is no evidence for main. */
function testedCommit(run: Run, head: string, repository: string) {
  if (run.path !== '.github/workflows/ci.yml' || run.event !== 'pull_request' || run.conclusion !== 'success') return null
  if (run.head_sha !== head || run.head_repository?.full_name !== repository) return null
  // Dependabot's runs get no repository secrets, so they don't run quite what main does.
  if (run.actor?.login === 'dependabot[bot]') return null
  const own = (run.referenced_workflows ?? []).filter(({ path }) => path.startsWith(`${repository}/`))
  const [first] = own
  if (!first || own.some(({ sha, ref }) => sha !== first.sha || !/^refs\/pull\/\d+\/merge$/.test(ref ?? ''))) return null
  return first.sha
}

/**
 * This script, the selections it runs and what they import. What a selection reads, such as `e2e/selection.json`, gives
 * the pull request's run and this script the same answer, so it isn't listed.
 */
export const DECIDING_FILES = [
  'scripts/ciScope.ts',
  'scripts/integrationDurations.json',
  'scripts/laneScope.ts',
  'scripts/lib/chunkImportMapPlugin.ts',
  'scripts/lib/compilerSources.ts',
  'scripts/lib/entryPoint.ts',
  'scripts/lib/git.ts',
  'scripts/lib/integrationSequencer.ts',
  'scripts/lib/integrationShards.ts',
  'scripts/lib/moduleGraph.ts',
  'scripts/lib/requiredEnv.ts',
  'scripts/lib/stepOutput.ts',
  'scripts/testedLanes.ts',
  'vitest.integration.config.ts',
]

const editsCi = (file: string) => DECIDING_FILES.includes(file) || CI_FILES.test(file)

/** The passed run that tested `tree` as the merge of `parents`, or null. */
async function findRun(tree: string, parents: readonly string[]) {
  const repository = requiredEnv('GITHUB_REPOSITORY')
  const head = parents[1]
  if (!head || parents.length !== 2 || changedFiles('HEAD^1', 'HEAD').some(editsCi)) return null
  const { workflow_runs: runs } = await github<{ workflow_runs: Run[] }>(
    `actions/workflows/ci.yml/runs?event=pull_request&status=success&head_sha=${head}&per_page=20`,
  )
  for (const run of runs) {
    const sha = testedCommit(run, head, repository)
    if (!sha) continue
    const tested = await github<{ tree: { sha: string }; parents: { sha: string }[] }>(`git/commits/${sha}`)
    if (tested.tree.sha === tree && tested.parents.map((parent) => parent.sha).join() === parents.join()) return run.id
    console.log(`Run ${run.id} tested ${sha}, which merged the pull request into another commit of main.`)
  }
  return null
}

/** What the lanes' own selections answer for the change: whether each ran in full on the pull request. */
export type Selected = { runtime: boolean; points: boolean; e2e: string; integration: { changed: string[]; all: string[] } }

export function lanesPassedInFull(jobs: readonly Job[], { runtime, points, e2e, integration }: Selected): Lane[] {
  // Without runtime code every lane skips or shortens its jobs.
  if (!runtime) return []
  const changed = new Set(integration.changed)
  const narrowed: Partial<Record<Lane, boolean>> = {
    points: !points,
    e2e: e2e !== 'all',
    integration: integration.all.length === 0 || integration.all.some((suite) => !changed.has(suite)),
  }
  return LANES.filter((lane) => {
    const own = jobs.filter(({ name }) => name.startsWith(`${lane}-lane / `))
    return !narrowed[lane] && own.length > 0 && own.every(({ conclusion }) => conclusion === 'success')
  })
}

const execute = promisify(execFile)

/** Runs a lane's selection as the pull request's run did: as that event, comparing the merge with what it merged into. */
async function select(command: string, args: string[]) {
  const env = {
    ...process.env,
    GITHUB_EVENT_NAME: 'pull_request',
    BASE_SHA: git('.', 'rev-parse', 'HEAD^1').trim(),
    HEAD_SHA: git('.', 'rev-parse', 'HEAD').trim(),
    GITHUB_OUTPUT: '',
    // They read the repository alone.
    GH_TOKEN: '',
  }
  return (await execute(command, args, { env, maxBuffer: 64 * 1024 * 1024 })).stdout
}

const value = (output: string, key: string) => new RegExp(`^${key}=(.*)$`, 'm').exec(output)?.[1] ?? ''

/** The integration suites Vitest would run, as `<project> <file>`. */
async function suites(...args: string[]) {
  const list = ['exec', 'vitest', 'list', '--config', 'vitest.integration.config.ts', '--filesOnly', '--json', ...args]
  const listed = JSON.parse(await select('pnpm', list)) as { file: string; projectName: string }[]
  return listed.map(({ file, projectName }) => `${projectName} ${file}`)
}

async function selections(): Promise<Selected> {
  // Vitest counts an uncommitted file as changed too, and one under scripts/ would make a narrowed run look like a full one.
  const dirty = git('.', 'status', '--porcelain')
  if (dirty) throw new Error(`The checkout holds uncommitted files:\n${dirty}`)
  const [runtime, points, e2e, changed, all] = await Promise.all([
    select('node', ['scripts/ciScope.ts']),
    select('node', ['scripts/laneScope.ts', 'points']),
    select('node', ['scripts/laneScope.ts', 'e2e']),
    // As CHANGED in ci-integration.yml.
    suites('--changed', 'HEAD^1'),
    suites(),
  ])
  return {
    runtime: value(runtime, 'runtime') === 'true',
    points: value(points, 'needed') === 'true',
    e2e: value(e2e, 'specs'),
    integration: { changed, all },
  }
}

if (isEntryPoint(import.meta.url)) {
  const [command, run] = process.argv.slice(2)
  if (command === 'find') {
    const [tree, ...parents] = git('.', 'show', '--no-patch', '--format=%T %P', 'HEAD').trim().split(' ')
    const id = await findRun(tree!, parents)
    if (id === null) console.log('No pull request run vouches for exactly this merge, so every lane runs in full.')
    else stepOutput({ id: String(id) })
  } else if (command === 'lanes' && /^\d+$/.test(run ?? '')) {
    const [{ jobs, total_count: total }, selected] = await Promise.all([
      github<{ jobs: Job[]; total_count: number }>(`actions/runs/${run}/jobs?per_page=100`),
      selections(),
    ])
    if (jobs.length !== total) throw new Error(`GitHub listed ${jobs.length} of the run's ${total} jobs`)
    const lanes = lanesPassedInFull(jobs, selected)
    if (process.env.GITHUB_STEP_SUMMARY) {
      const link = `${requiredEnv('GITHUB_SERVER_URL')}/${requiredEnv('GITHUB_REPOSITORY')}/actions/runs/${run}`
      const names = lanes.join(', ') || 'none'
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Lanes [the pull request's run](${link}) passed in full on these files: ${names}\n`)
    }
    stepOutput({ lanes: lanes.join(' ') })
  } else {
    throw new Error('usage: testedLanes.ts find | lanes <run id>')
  }
}
