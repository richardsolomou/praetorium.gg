import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { keywordRecordKey } from '../src/core/datasheet'
import { unreadableKeyword } from '../src/shared/vsDataProfiles'
import { vsCurrentIn } from '../src/server/vsDataPoints'
import { readVsDataRelease, type VsDataSummaries, vsDataSummariesSteps } from '../src/server/vsDataSummaries'
import { absentDetachmentRule } from '../src/server/absentAbilities'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { definitionAndTarget } from '../src/core/catalogue'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import { routeSlug } from '../src/core/slug'
import { canonicalDetachmentName } from '../src/core/detachmentName'
import { weaponGrantsIn } from '../src/shared/textFacts'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { completeSteps } from '../src/shared/steps'
import { vsDataTextFacts } from '../src/server/vsDataEffects'
import { baselineShortfall } from './lib/baselines'
import { catalogueDataDirectory } from './lib/catalogueFiles'

/**
 * How many of the cards, awards, actions and twists each summarized rules version's VS Data mission packs hold show a
 * VS Data summary, and how many of the weapon abilities VS Data's own weapon profiles print in the current rules version
 * a datasheet's tooltip shows one for. While the snapshot still holds the BSData catalogue, also how many of its rules
 * texts join a VS Data record VS Data has read through the rules or profiles holding them (`holder join`), and whether a
 * Detachment rule VS Data marks absent grants weapon abilities through it; a VS-only snapshot has neither to count. A
 * ratchet: a count may not fall below `catalogue/vs-data-coverage.json`, so a pin or a change that loses a record's join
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

/**
 * The BSData catalogue and its rules while the snapshot holds BSData's tree, which the cut drops; null on a VS-only
 * snapshot. A tree that is there but fails to load still throws.
 */
const bsdataSnapshot = () => (fs.existsSync(path.join(directory, 'definitions')) ? sharedSnapshot(directory) : null)

/**
 * Each Detachment rule a rules version's release marks absent that grants weapon abilities through the catalogue's own
 * rules, which the absent filter does not reach: only the cards' rules are filtered.
 */
function absentWeaponGrants(editions: readonly string[]) {
  const marked = editions.flatMap((edition) => {
    const release = readVsDataRelease(directory, edition)
    return release?.absentDetachmentRules?.length ? [{ edition, absent: absentDetachmentRule(release) }] : []
  })
  const snapshot = marked.length ? bsdataSnapshot() : null
  if (!snapshot) return []
  const { catalogue, rules } = snapshot
  const versions = catalogueEditionLoaders(
    directory,
    () => catalogue,
    () => rules,
    null,
  )
  const base = editions[0]
  return versions.factions()!.factions.flatMap((faction) => {
    const of = marked.find(({ edition }) => edition === (catalogueEditionId(faction.id) ?? base))
    const loaded = of && versions.catalogueFor(faction.id)
    if (!of || !loaded) return []
    const factionSlug = routeSlug(faction.name.split(' - ').at(-1)!)
    return (loaded.detachments.get(faction.id)?.options ?? []).flatMap((option) => {
      const definition = loaded.index.definitions.get(option.id)
      const detachment = routeSlug(canonicalDetachmentName(option.name))
      return (definition ? definitionAndTarget(definition, loaded.index) : []).flatMap((source) =>
        [
          ...(source.infoLinks ?? []).filter((link) => link.type === 'rule').map((link) => loaded.index.rules.get(link.targetId)),
          ...(source.rules ?? []),
        ].flatMap((rule) =>
          rule?.name &&
          rule.description &&
          weaponGrantsIn(rule.description, loaded.index.textFacts).length &&
          of.absent(factionSlug, detachment, rule.name)
            ? [`${rule.name} under ${option.name} in ${of.edition}`]
            : [],
        ),
      )
    })
  })
}

/**
 * How many of the current catalogue's rules texts that a rule or profile holds join a record VS Data has read, as the
 * loader reads every rule's facts (`vsDataTextFacts`): by the ids of the rules or profiles holding them, never by words.
 */
function textsJoiningRecords() {
  const snapshot = bsdataSnapshot()
  if (!snapshot) return null
  const texts = snapshot.catalogue.definitions
  const effects = texts && vsDataTextFacts(directory, undefined, texts)
  if (!texts || !effects) return { held: 0, joined: 0 }
  const held = [...texts.keys()].filter((key) => texts.holders?.(key).length)
  return { held: held.length, joined: held.filter((key) => effects.get(key)).length }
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
  for (const grant of new Set(absentWeaponGrants(summaries.editions)))
    baselineShortfall(
      `VS Data marks the Detachment rule ${grant} absent, and it grants weapon abilities through the catalogue's own rules: the BSData weapon-grant path needs the absent filter`,
    )
  const keywords = weaponKeywords(summaries)
  const unshown = [...keywords].flatMap(([name, found]) => (found ? [] : [name]))
  served[summaries.editions[0]!]!['weapon keyword'] = keywords.size - unshown.length
  console.log(`weapon abilities VS Data's weapon profiles print: ${keywords.size - unshown.length} of ${keywords.size} show a summary`)
  for (const name of unshown) console.log(`  no summary | ${name}`)
  // Counted only while BSData's texts load: a VS-only snapshot neither checks the baseline's count nor drops it.
  const uncounted = new Set<string>()
  const holderJoins = textsJoiningRecords()
  if (holderJoins) {
    served[summaries.editions[0]!]!['holder join'] = holderJoins.joined
    console.log(`rules texts in the catalogue: ${holderJoins.joined} of ${holderJoins.held} join a VS Data record through their holders`)
  } else {
    uncounted.add('holder join')
    console.log('holder join: not counted, as the snapshot holds no BSData catalogue')
  }
  if (process.argv.includes('--write')) {
    for (const [edition, kinds] of Object.entries(baseline))
      for (const [kind, count] of Object.entries(kinds)) if (uncounted.has(kind)) (served[edition] ??= {})[kind] = count
    fs.writeFileSync(baselineFile, `${JSON.stringify(served, null, 2)}\n`)
  }
  for (const [edition, kinds] of Object.entries(baseline))
    for (const [kind, count] of Object.entries(kinds)) {
      if (uncounted.has(kind)) continue
      const now = served[edition]?.[kind] ?? 0
      if (now < count) baselineShortfall(`VS Data ${edition} ${kind} summaries fell from ${count} to ${now}`)
    }
}
