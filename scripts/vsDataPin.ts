// The VS Data summaries pins a change moves, and the approval that lets it move them (`.github/workflows/vs-data-pin.yml`).
// A pin is every field the materializer fetches and checks a release by, so a release replaced under the same tag moves
// it too, and an approval names the digest of the exact pins it approves, so a later push that moves them again needs
// a new one.
//
//   node scripts/vsDataPin.ts approval <sources.json>
//   node scripts/vsDataPin.ts check <base sources.json> <head sources.json> <reviews.json>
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

/** A pull request review as GitHub's REST API lists it. */
export type Review = { body: string | null; state: string; author_association: string }

// The associations of people GitHub gives write access to a repository; anyone else's review approves nothing.
const TRUSTED = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])

/** Whether a review from someone with write access, still standing, carries the approval line for this digest. */
export const approves = (reviews: readonly Review[], digest: string) =>
  reviews.some(
    (review) =>
      review.state !== 'DISMISSED' &&
      TRUSTED.has(review.author_association) &&
      (review.body ?? '').split('\n').some((line) => line.trim() === approvalLine(digest)),
  )

const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'))
const describe = (pins: readonly ReleaseArchive[]) =>
  pins.map((pin) => `${pin.repository}@${pin.release} (${pin.asset}, ${pin.revision})`).join(', ') || 'none'

if (isEntryPoint(import.meta.url)) {
  const [command, ...files] = process.argv.slice(2)
  if (command === 'approval' && files.length === 1) {
    console.log(approvalLine(pinDigest(summaryPinsOf(readJson(files[0]!) as { summaries?: ReleasePins }))))
  } else if (command === 'check' && files.length === 3) {
    const [baseFile, headFile, reviewsFile] = files as [string, string, string]
    const base = summaryPinsOf(readJson(baseFile) as { summaries?: ReleasePins })
    const head = summaryPinsOf(readJson(headFile) as { summaries?: ReleasePins })
    const digest = pinDigest(head)
    if (digest === pinDigest(base)) {
      console.log('The summaries pins are unchanged')
    } else if (approves((readJson(reviewsFile) as Review[] | null) ?? [], digest)) {
      console.log(`A review approves moving the summaries pins: ${describe(base)} -> ${describe(head)}`)
    } else {
      console.log(
        `::error file=catalogue/sources.json::This PR moves the VS Data summaries pins (${describe(base)} -> ${describe(head)}). ` +
          `Once these exact releases pass the production-copy gate, approve them with a review whose body has the line: ${approvalLine(digest)}`,
      )
      process.exitCode = 1
    }
  } else {
    throw new Error('usage: vsDataPin.ts approval <sources.json> | check <base sources.json> <head sources.json> <reviews.json>')
  }
}
