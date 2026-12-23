// The VS Data summaries pins a change moves, and the approval that lets it move them (`.github/workflows/vs-data-pin.yml`).
// A pin is every field the materializer fetches and checks a release by, so a release replaced under the same tag moves
// it too. Either of two things approves a move: a review that names the digest of the exact pins it approves, or a
// passed `verdicts` check run that a run of main's `.github/workflows/vs-data-verdicts.yml` recorded on the pull
// request's head commit. Both bind to what they approved, so a later push that moves the pins again needs a new review,
// and any later push needs a new verdict. CI runs it from the base branch only and reads a PR's `sources.json` as data, so a PR can't edit it to approve
// itself.
//
//   node scripts/vsDataPin.ts approval <sources.json>
//   node scripts/vsDataPin.ts verdict <head sha>
//   node scripts/vsDataPin.ts branch <blob sha of the moved sources.json>
//   HEAD_SHA=<head sha> node scripts/vsDataPin.ts check <base sources.json> <head sources.json> <pull request number>
//
// `verdict` prints the head's latest verdict: none, pending, success or failure. `branch` prints the branch VS Data live
// gives those pins on the checked-out commit's catalogue. `check` reads the pull request's reviews, and the head's check
// runs when `$HEAD_SHA` is set, from `$GITHUB_REPOSITORY` with `$GH_TOKEN`.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { type ReleaseArchive, type ReleasePins, releasesOf } from '../src/server/releasePins.ts'
import { isEntryPoint } from './lib/entryPoint.ts'

/** Every release archive the summaries are materialized from, in the order the materializer fetches them. */
export const summaryPinsOf = (sources: { summaries?: ReleasePins }): ReleaseArchive[] =>
  sources.summaries ? releasesOf(sources.summaries) : []

export const pinDigest = (pins: readonly ReleaseArchive[]) => `sha256:${createHash('sha256').update(JSON.stringify(pins)).digest('hex')}`

/**
 * The branch VS Data live opens a pin on, named by the Git objects of main's `catalogue/` tree, main's `catalogue.json`
 * and the moved `sources.json`: once main's catalogue or snapshot pin moves, the same pins get another branch, so a fresh
 * PR replaces one that now conflicts.
 */
export function pinBranch(catalogueTree: string, snapshotPin: string, sources: string) {
  const objects = [catalogueTree, snapshotPin, sources]
  // An ID that couldn't be read would name a branch no pin has, and pass for a stale one.
  for (const id of objects) if (!/^[0-9a-f]{40}$/.test(id)) throw new Error(`not a Git object ID: ${JSON.stringify(id)}`)
  return `chore/vs-data-${createHash('sha256').update(objects.join(' ')).digest('hex').slice(0, 8)}`
}

/** The line a review carries to approve the pins of this digest. */
export const approvalLine = (digest: string) => `vs-data-pin ${digest}`

/** A pull request review as GitHub's GraphQL API lists it. */
export type Review = { body: string; state: string; authorCanPushToRepository: boolean }

// A dismissed review stands for nothing, a pending one isn't posted yet, and one requesting changes approves nothing.
const STANDING = new Set(['APPROVED', 'COMMENTED'])

/** Whether a posted, undismissed review from someone who can push to the repository carries the approval line for this digest. */
export const approves = (reviews: readonly Review[], digest: string) =>
  reviews.some(
    (review) =>
      STANDING.has(review.state) &&
      review.authorCanPushToRepository &&
      review.body.split('\n').some((line) => line.trim() === approvalLine(digest)),
  )

/** An Actions workflow run as GitHub's REST API lists it. */
export type WorkflowRun = { path: string; event: string; head_branch: string | null; repository: { full_name: string } }

/** A check run as GitHub's REST API lists it, with the workflow run that recorded it, once read. */
export type CheckRun = {
  id: number
  name: string
  head_sha: string
  status: string
  conclusion: string | null
  app: { slug: string } | null
  details_url: string | null
  external_id: string | null
  recordedBy?: WorkflowRun | null
}

export const VERDICTS = 'verdicts'
export const VERDICTS_WORKFLOW = '.github/workflows/vs-data-verdicts.yml'
export type Verdict = 'none' | 'pending' | 'success' | 'failure'

/**
 * The id of the Actions run in `repository` that recorded a check run: the run, or the run of the job, its details URL
 * links to, else the run its external id names. GitHub drops the details URL a check run created with a workflow's token
 * asks for and links the check run's own page instead, so the verdicts workflow names its run in the external id too.
 * An Actions job's own check run carries a GUID there, which names no run.
 */
export function workflowRunIdOf(run: Pick<CheckRun, 'details_url' | 'external_id'>, repository: string) {
  const match = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)(?:\/job\/\d+)?$/.exec(run.details_url ?? '')
  if (match) return match[1] === repository ? Number(match[2]) : null
  return /^\d+$/.test(run.external_id ?? '') ? Number(run.external_id) : null
}

// Any Actions job named `verdicts`, a fork's pull request's included, records a check run of that name on its head, so
// only a run of main's verdicts workflow counts: a pull request can't dispatch one, and no other event runs it.
const fromVerdictsWorkflow = ({ recordedBy }: CheckRun, repository: string) =>
  recordedBy?.path === VERDICTS_WORKFLOW &&
  recordedBy.event === 'workflow_dispatch' &&
  recordedBy.head_branch === 'main' &&
  recordedBy.repository.full_name === repository

/**
 * The latest `verdicts` run that main's verdicts workflow recorded on this commit in `repository`. Only the latest, so a
 * verdict run again on the same head replaces an earlier one, whichever way it went.
 */
export function verdictOn(runs: readonly CheckRun[], headSha: string, repository: string): Verdict {
  const latest = runs
    .filter(
      (run) =>
        run.name === VERDICTS && run.app?.slug === 'github-actions' && run.head_sha === headSha && fromVerdictsWorkflow(run, repository),
    )
    .reduce<CheckRun | null>((newest, run) => (!newest || run.id > newest.id ? run : newest), null)
  if (!latest) return 'none'
  if (latest.status !== 'completed') return 'pending'
  return latest.conclusion === 'success' ? 'success' : 'failure'
}

/** What approves moving the pins of this digest: a review naming it, else a passed verdict on the head, else nothing. */
export const approvalOf = (reviews: readonly Review[], digest: string, verdict: Verdict) => {
  if (approves(reviews, digest)) return 'review'
  return verdict === 'success' ? 'verdict' : null
}

const REVIEWS = `query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviews(first: 100, after: $after) {
        nodes { body state authorCanPushToRepository }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`

type ReviewPage = {
  data?: { repository: { pullRequest: { reviews: { nodes: Review[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } } }
  errors?: { message: string }[]
}

function github() {
  const [owner, name] = (process.env.GITHUB_REPOSITORY ?? '').split('/')
  const token = process.env.GH_TOKEN
  if (!owner || !name || !token) throw new Error('needs GITHUB_REPOSITORY and GH_TOKEN')
  return { owner, name, token }
}

/** Every review of a pull request, with whether its author can push to the repository now rather than when they posted it. */
async function reviewsOf(number: number) {
  const { owner, name, token } = github()
  if (!Number.isInteger(number)) throw new Error('needs a pull request number')
  const reviews: Review[] = []
  let after: string | null = null
  do {
    const response = await fetch(process.env.GITHUB_GRAPHQL_URL ?? 'https://api.github.com/graphql', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: REVIEWS, variables: { owner, name, number, after } }),
    })
    const page = (await response.json()) as ReviewPage
    if (!response.ok || !page.data || page.errors?.length) {
      throw new Error(`reading the reviews of #${number} failed: ${response.status} ${JSON.stringify(page.errors ?? page)}`)
    }
    const { nodes, pageInfo } = page.data.repository.pullRequest.reviews
    reviews.push(...nodes)
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null
  } while (after)
  return reviews
}

async function rest<T>(path: string) {
  const { token } = github()
  const response = await fetch(`${process.env.GITHUB_API_URL ?? 'https://api.github.com'}${path}`, {
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}` },
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`GET ${path} failed: ${response.status} ${await response.text()}`)
  return (await response.json()) as T
}

/** Every `verdicts` check run on a commit, with the workflow run that recorded each. */
export async function verdictRunsOf(sha: string) {
  const { owner, name } = github()
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`not a commit sha: ${sha}`)
  const runs: CheckRun[] = []
  for (let page = 1; ; page++) {
    const batch = (await rest<{ check_runs: CheckRun[] }>(
      `/repos/${owner}/${name}/commits/${sha}/check-runs?check_name=${VERDICTS}&filter=all&per_page=100&page=${page}`,
    )) ?? { check_runs: [] }
    runs.push(...batch.check_runs)
    if (batch.check_runs.length < 100) break
  }
  for (const run of runs) {
    const id = workflowRunIdOf(run, `${owner}/${name}`)
    run.recordedBy = id === null ? null : await rest<WorkflowRun>(`/repos/${owner}/${name}/actions/runs/${id}`)
  }
  return runs
}

// Read as data only: a malformed pin throws, which fails the check.
const pinsIn = (file: string) => summaryPinsOf(JSON.parse(fs.readFileSync(file, 'utf8')) as { summaries?: ReleasePins })
const describe = (pins: readonly ReleaseArchive[]) =>
  pins.map((pin) => `${pin.repository}@${pin.release} (${pin.asset}, ${pin.revision})`).join(', ') || 'none'

if (isEntryPoint(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2)
  if (command === 'approval' && args.length === 1) {
    console.log(approvalLine(pinDigest(pinsIn(args[0]!))))
  } else if (command === 'verdict' && args.length === 1) {
    console.log(verdictOn(await verdictRunsOf(args[0]!), args[0]!, process.env.GITHUB_REPOSITORY!))
  } else if (command === 'branch' && args.length === 1) {
    const objectAtHead = (path: string) => execFileSync('git', ['rev-parse', `HEAD:${path}`], { encoding: 'utf8' }).trim()
    console.log(pinBranch(objectAtHead('catalogue'), objectAtHead('catalogue.json'), args[0]!))
  } else if (command === 'check' && args.length === 3) {
    const [baseFile, headFile, number] = args as [string, string, string]
    const base = pinsIn(baseFile)
    const head = pinsIn(headFile)
    const digest = pinDigest(head)
    // The event's head commit, which a verdict must be recorded on; without it only a review approves.
    const headSha = process.env.HEAD_SHA || undefined
    if (digest === pinDigest(base)) {
      console.log('The summaries pins are unchanged')
    } else {
      const reviews = await reviewsOf(Number(number))
      // Check runs are read only when no review approves, so a reviewed pin never waits on them.
      const verdict =
        headSha && !approves(reviews, digest) ? verdictOn(await verdictRunsOf(headSha), headSha, process.env.GITHUB_REPOSITORY!) : 'none'
      const approval = approvalOf(reviews, digest, verdict)
      if (approval) {
        const by = approval === 'review' ? 'A review' : `A passed ${VERDICTS} run on ${headSha}`
        console.log(`${by} approves moving the summaries pins: ${describe(base)} -> ${describe(head)}`)
      } else {
        console.log(
          `::error file=catalogue/sources.json::This PR moves the VS Data summaries pins (${describe(base)} -> ${describe(head)}) ` +
            `and no ${VERDICTS} run passed on its head. Once these exact releases pass the production-copy gate, approve them with a review whose body has the line: ${approvalLine(digest)}`,
        )
        process.exitCode = 1
      }
    }
  } else {
    throw new Error(
      'usage: vsDataPin.ts approval <sources.json> | verdict <head sha> | branch <sources.json blob> | check <base sources.json> <head sources.json> <pr>',
    )
  }
}
