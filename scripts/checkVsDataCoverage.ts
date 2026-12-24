import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { keywordRecordKey } from '../src/core/datasheet'
import { unreadableKeyword } from '../src/shared/vsDataProfiles'
import { vsCurrentIn } from '../src/server/vsDataPoints'
import { readVsDataRelease, type VsDataSummaries, vsDataSummariesSteps } from '../src/server/vsDataSummaries'
import { completeSteps } from '../src/shared/steps'
import { baselineShortfall } from './lib/baselines'
import { catalogueDataDirectory } from './lib/catalogueFiles'

/**
 * How many of the cards, awards, actions and twists each summarized rules version's VS Data mission packs hold show a
 * VS Data summary, and how many of the weapon abilities VS Data's own weapon profiles print in the current rules version
 * a datasheet's tooltip shows one for. A ratchet: a count may not fall below `catalogue/vs-data-coverage.json`, so a pin or a change that loses a record's join
 * fails rather than silently dropping what it read. Add `--write` to raise it, `--details` to list misses.
 */
const baselineFile = path.resolve(import.meta.dirname, '..', 'catalogue', 'vs-data-coverage.json')
const counts = z.record(z.string(), z.record(z.string(), z.number().int()))
const baseline = counts.parse(JSON.parse(fs.readFileSync(baselineFile, 'utf8')))

const directory = catalogueDataDirectory()
const summaries = completeSteps(vsDataSummariesSteps(directory, []))

/**
 * Each weapon ability VS Data's weapon profiles print in the current rules version, by the record a tooltip reads it as
 * (`keywordRecordKey`), else by the keyword, and whether it shows a summary. A profile printing rules words among its
 * keywords shows none of them (`unreadableKeyword`).
 */
function weaponKeywords(read: VsDataSummaries) {
  const abilities = read.abilities()
  const shown = new Map<string, boolean>()
  for (const profile of vsCurrentIn(directory)?.definitions.all('weapon-profile') ?? []) {
    const keywords = profile.data.keywords ?? []
    if (keywords.some(unreadableKeyword)) continue
    for (const keyword of keywords) {
      const key = keywordRecordKey(keyword, (candidate) => Boolean(abilities[candidate]))
      shown.set(key ?? keyword.toUpperCase(), Boolean(key))
    }
  }
  return shown
}
const MISSION_KINDS = {
  'mission-card': 'mission card',
  'mission-award': 'mission award',
  'mission-action': 'mission action',
  'mission-twist': 'mission twist',
}

/** Each mission record a rules version's mission packs name, as the mission pages show them, and whether it has a summary. */
function missionJoins(edition: string) {
  const release = readVsDataRelease(directory, edition)
  if (!release) return []
  const summarized = new Set(release.records.map((record) => `${record.kind}:${record.id}`))
  const ids = {
    'mission-card': release.missionPacks.flatMap((pack) => [...pack.primaries, ...pack.secondaries].map((card) => card.id)),
    'mission-award': release.missionPacks.flatMap((pack) =>
      [...pack.primaries, ...pack.secondaries].flatMap((card) => card.awards.map((award) => award.id)),
    ),
    'mission-action': release.missionActions.map((action) => action.id),
    'mission-twist': release.missionPacks.flatMap((pack) => pack.twists.map((twist) => twist.id)),
  }
  return Object.entries(ids).flatMap(([kind, held]) =>
    [...new Set(held)].map((id) => ({
      kind: MISSION_KINDS[kind as keyof typeof MISSION_KINDS],
      key: `${kind}:${id}`,
      named: true,
      served: summarized.has(`${kind}:${id}`),
    })),
  )
}

if (!summaries) {
  baselineShortfall('the snapshot has no VS Data summaries for any of its rules versions')
} else {
  const served: Record<string, Record<string, number>> = {}
  for (const edition of summaries.editions) {
    const joins = missionJoins(edition)
    const ofEdition: Record<string, number> = (served[edition] = {})
    console.log(`VS Data summaries for ${edition}`)
    for (const kind of new Set(joins.map((join) => join.kind))) {
      const ofKind = joins.filter((join) => join.kind === kind)
      ofEdition[kind] = ofKind.filter((join) => join.served).length
      const named = ofKind.filter((join) => join.named).length
      console.log(`  ${kind}: ${ofEdition[kind]} of ${ofKind.length} served, ${named} named by VS Data`)
    }
    if (process.argv.includes('--details'))
      for (const join of joins.filter((candidate) => !candidate.served))
        console.log(`  ${join.named ? 'no summary' : 'unnamed   '} | ${join.key}`)
  }
  const keywords = weaponKeywords(summaries)
  const unshown = [...keywords].flatMap(([name, found]) => (found ? [] : [name]))
  served[summaries.editions[0]!]!['weapon keyword'] = keywords.size - unshown.length
  console.log(`weapon abilities VS Data's weapon profiles print: ${keywords.size - unshown.length} of ${keywords.size} show a summary`)
  for (const name of unshown) console.log(`  no summary | ${name}`)
  if (process.argv.includes('--write')) fs.writeFileSync(baselineFile, `${JSON.stringify(served, null, 2)}\n`)
  for (const [edition, kinds] of Object.entries(baseline))
    for (const [kind, count] of Object.entries(kinds)) {
      const now = served[edition]?.[kind] ?? 0
      if (now < count) baselineShortfall(`VS Data ${edition} ${kind} summaries fell from ${count} to ${now}`)
    }
}
