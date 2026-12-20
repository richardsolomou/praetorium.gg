import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { groupBy } from '../src/core/collections'
import { NAMED_ROSTERS } from '../src/core/notifications'
import { type FrozenPickLine, frozenPickLineSchema } from './lib/frozenPickLines'

/**
 * Drafts the notice each owner would get for the picks `scripts/freezeSavedPicks.ts` kept as last built, from that run's
 * private pick file, without sending one, as `scripts/pointsNoticesDryRun.ts` counts the points notices: one notice per
 * owner, naming up to `NAMED_ROSTERS` of their lists as a points notice does. The drafts name players and their lists, so
 * they go to their own file in `data-dev`; it prints counts only. Sending them waits for the catalogue's removal, since
 * a kept pick reads as before until then.
 *
 *   pnpm exec tsx scripts/frozenPickNoticesDryRun.ts data-dev/saved-pick-freeze-picks-<time>.ndjson
 */
const { positionals } = parseArgs({ allowPositionals: true })
const [given] = positionals
if (!given || positionals.length !== 1) throw new Error('Usage: frozenPickNoticesDryRun.ts <pick file from freezeSavedPicks.ts>')
const RUN = new Date().toISOString().replaceAll(':', '-')
const NOTICES = `data-dev/frozen-pick-notices-${RUN}.ndjson`

const lines = fs
  .readFileSync(path.resolve(given), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => frozenPickLineSchema.parse(JSON.parse(line)))

/** What one owner is told: their lists holding a kept pick, most kept first, and where the notice leads. */
function noticeOf(picks: readonly FrozenPickLine[]) {
  const lists = [...groupBy(picks, (pick) => pick.rosterId).values()]
    .map((held) => ({ id: held[0]!.rosterId, name: held[0]!.rosterName || 'Unnamed roster', units: held.length }))
    .toSorted((a, b) => b.units - a.units || a.name.localeCompare(b.name))
  const named = lists.slice(0, NAMED_ROSTERS)
  const rest = lists.length - named.length
  const units = (count: number) => `${count} ${count === 1 ? 'unit' : 'units'}`
  const [only] = named
  return {
    title: 'Units to reselect',
    body:
      lists.length === 1
        ? `${only!.name} keeps ${units(only!.units)} as last built, at the same points. Reselect their options to edit them.`
        : `${lists.length} of your lists keep units as last built, at the same points: ${named
            .map((list) => `${list.name} (${units(list.units)})`)
            .join(', ')}${rest ? `, and ${rest} more` : ''}. Reselect their options to edit them.`,
    path: lists.length === 1 ? `/rosters/${encodeURIComponent(only!.id)}` : '/rosters',
  }
}

const owners = groupBy(lines, (line) => line.userId)
const drafts = [...owners].map(([userId, picks]) => ({ userId, ...noticeOf(picks) }))
fs.mkdirSync('data-dev', { recursive: true })
fs.writeFileSync(NOTICES, drafts.map((draft) => `${JSON.stringify(draft)}\n`).join(''), { mode: 0o600, flag: 'wx' })
console.log(`notice file: ${NOTICES}`)
console.log(
  `${owners.size} owners it would notify, ${new Set(lines.map((line) => line.rosterId)).size} lists, ${lines.length} kept picks, 0 notices sent`,
)
