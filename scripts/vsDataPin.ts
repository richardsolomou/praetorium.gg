// The VS Data summaries pins a change moves, and the approval that lets it move them (`.github/workflows/vs-data-pin.yml`).
// A pin is every field the materializer fetches and checks a release by, so a release replaced under the same tag moves
// it too, and an approval names the digest of the exact pins it approves, so a later push that moves them again needs
// a new one. CI runs it from the base branch only and reads a PR's `sources.json` as data, so a PR can't edit it to
// approve itself.
//
//   node scripts/vsDataPin.ts approval <sources.json>
//   node scripts/vsDataPin.ts approved <sources.json> <pull request number>
//   node scripts/vsDataPin.ts check <base sources.json> <head sources.json> <pull request number>
//
// `approved` and `check` read the pull request's reviews from `$GITHUB_REPOSITORY` with `$GH_TOKEN`.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { type ReleaseArchive, type ReleasePins, releasesOf } from '../src/server/releasePins.ts'
import { isEntryPoint } from './lib/entryPoint.ts'

/** Every release archive the summaries are materialized from, in the order the materializer fetches them. */
export const summaryPinsOf = (sources: { summaries?: ReleasePins }): ReleaseArchive[] =>
  sources.summaries ? releasesOf(sources.summaries) : []

export const pinDigest = (pins: readonly ReleaseArchive[]) => `sha256:${createHash('sha256').update(JSON.stringify(pins)).digest('hex')}`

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

/** Every review of a pull request, with whether its author can push to the repository now rather than when they posted it. */
async function reviewsOf(number: number) {
  const [owner, name] = (process.env.GITHUB_REPOSITORY ?? '').split('/')
  const token = process.env.GH_TOKEN
  if (!owner || !name || !token || !Number.isInteger(number)) throw new Error('needs GITHUB_REPOSITORY, GH_TOKEN and a pull request number')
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

// Read as data only: a malformed pin throws, which fails the check.
const pinsIn = (file: string) => summaryPinsOf(JSON.parse(fs.readFileSync(file, 'utf8')) as { summaries?: ReleasePins })
const describe = (pins: readonly ReleaseArchive[]) =>
  pins.map((pin) => `${pin.repository}@${pin.release} (${pin.asset}, ${pin.revision})`).join(', ') || 'none'

if (isEntryPoint(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2)
  if (command === 'approval' && args.length === 1) {
    console.log(approvalLine(pinDigest(pinsIn(args[0]!))))
  } else if (command === 'approved' && args.length === 2) {
    console.log(approves(await reviewsOf(Number(args[1])), pinDigest(pinsIn(args[0]!))))
  } else if (command === 'check' && args.length === 3) {
    const [baseFile, headFile, number] = args as [string, string, string]
    const base = pinsIn(baseFile)
    const head = pinsIn(headFile)
    const digest = pinDigest(head)
    if (digest === pinDigest(base)) {
      console.log('The summaries pins are unchanged')
    } else if (approves(await reviewsOf(Number(number)), digest)) {
      console.log(`A review approves moving the summaries pins: ${describe(base)} -> ${describe(head)}`)
    } else {
      console.log(
        `::error file=catalogue/sources.json::This PR moves the VS Data summaries pins (${describe(base)} -> ${describe(head)}). ` +
          `Once these exact releases pass the production-copy gate, approve them with a review whose body has the line: ${approvalLine(digest)}`,
      )
      process.exitCode = 1
    }
  } else {
    throw new Error(
      'usage: vsDataPin.ts approval <sources.json> | approved <sources.json> <pr> | check <base sources.json> <head sources.json> <pr>',
    )
  }
}
