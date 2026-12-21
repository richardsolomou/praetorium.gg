import fs from 'node:fs'
import path from 'node:path'
import { battleSizeSelection } from '../src/core/evaluate'
import type { RosterPick, VsPick } from '../src/core/roster'
import { type SavedPicks, savedPickKey } from '../src/core/savedPicks'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { rosterDetachments } from '../src/shared/rosterDetachments'
import { byId } from '../src/shared/vsDataSolver'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { ids, listErrorsOf, translate, vsDefinitionsIn } from './lib/savedPickTranslation'
import { rulesVersionOf, SAVED_PICKS_RUN, savedPicksRunSchema } from './lib/savedPicksRun'
import { copiedAtOf, savedLists, savedLoadouts } from './lib/vsDataRosterParity'

/**
 * Every saved pick in a local production copy (`scripts/fetchProductionCopy.ts`) of a backup that records when it captured
 * the database,
 * translated whole into VS Data in its own rules version: saved rosters, lists fielded into a battle or a sealed event,
 * and saved unit loadouts. The unit Praetorium builds today is matched by the fewest VS Data option selections, in a
 * fixed tie order, whose unit has the same models and the same wargear (through the reviewed spellings) and that VS
 * Data's checker accepts at the pick's size. Each pick is `translated`, `ambiguous` (equally few valid selections
 * disagree) or `unmatched`, with a reason. For the current rules version the per-choice map
 * (`catalogue/legacy-ids/options.json`) is a guess to compare against.
 *
 * Writes `data-dev/saved-pick-translations.ndjson`, which names lists by ID; `data-dev/saved-pick-gaps.json`, the picks left
 * on BSData for what VS Data or the reviewed spellings lack, counted by datasheet, option paths and cause, with no list
 * named; and `data-dev/saved-picks.json` (`savedPicksRunSchema`), written once it reads whole: the copy's capture time,
 * the key of every catalogue pick its live records hold, and the frozen translations, every translated pick by `savedPickKey`
 * less any key another pick reads differently or not at all. All are derived from players' lists, so they stay in
 * `data-dev`. Prints counts by kind and rules version.
 *
 *   pnpm exec tsx scripts/translateSavedPicks.ts [catalogue directory] [list copy]
 */
const directory = path.resolve(process.argv[2] ?? 'catalogue-data')
const listFile = path.resolve(process.argv[3] ?? 'data-dev/production-lists.ndjson.gz')
// Read first, so a copy that cannot date its records stops the run before any translation.
const copiedAt = await copiedAtOf(listFile)
const base = readCatalogueComposition(directory)?.editions.find((entry) => entry.base)
if (!base) throw new Error(`${directory} has no base rules version`)
const definitionsOf = vsDefinitionsIn(directory)
const { catalogue, rules } = loadSnapshot(directory)
const editions = catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
)

const results: object[] = []
const live = new Set<string>()
const tally: Record<string, number> = {}
const note = (key: string) => (tally[key] = (tally[key] ?? 0) + 1)
const byKind: Record<string, Record<string, number>> = {}
const frozen = new Map<string, VsPick>()
/** Picks left on BSData for what VS Data or the reviewed spellings lack, alike ones counted together. */
const GAPS = new Set([
  'not-in-book',
  'wargear-vs-data-lacks',
  'no-equal-wargear',
  'refused-by-checker',
  'models-refused',
  'models-unread',
  'refused-today',
])
const gaps = new Map<string, number>()
/** Lists, by kind, holding a translated unit that needs an allegiance it never chose. */
const askedForAllegiance = new Map<string, Set<string>>()
const disputed = new Set<string>()
/** Every pick of one list or loadout, translated and counted, and frozen by key where it is translated. */
function translateAll(
  kind: string,
  id: string,
  list: { catalogueId: string; detachmentIds: string[]; picks: RosterPick[] },
  limit: number,
  loadout: boolean,
) {
  const loaded = editions.catalogueFor(list.catalogueId)
  const edition = rulesVersionOf(list.catalogueId, loaded, base!.edition.id)
  // Every catalogue pick's key, translated or not: a publication may not drop one a live record still holds. A pick saved
  // as VS Data never reads a translation, so its key, which it shares with its datasheet's catalogue pick, holds nothing.
  for (const pick of list.picks)
    if (!pick.vs) live.add(savedPickKey({ rulesVersion: edition, catalogueId: list.catalogueId, detachmentIds: list.detachmentIds }, pick))
  const counts = (byKind[`${kind} ${edition}`] ??= {})
  const count = (outcome: string, n = 1) => (counts[outcome] = (counts[outcome] ?? 0) + n)
  const definitions = loaded && definitionsOf(edition)
  if (!loaded || !definitions) return count('no VS Data release', list.picks.length)
  const input = { ...savedRosterPriceInput({ ...list, disposition: null, limit }), includeUnitLimits: false }
  const price = calculateRosterPrice(input, loaded, editions.rulesFor(list.catalogueId))
  if (!price) return count('does not price', list.picks.length)
  count('not priced', list.picks.length - price.units.length)
  const roster = loadout
    ? []
    : [
        ...[battleSizeSelection(loaded.index, limit)].flatMap((selection) => (selection ? [selection] : [])),
        ...rosterDetachments(loaded, list.catalogueId, list.detachmentIds).selections,
      ]
  const retained = list.catalogueId.includes('~')
  const detachments = list.detachmentIds.flatMap((detachment) => {
    const found = (retained ? ids.detachments[`${edition}~${detachment}`] : undefined) ?? ids.detachments[detachment]
    return found ? [found] : []
  })
  const book = list.catalogueId.slice(list.catalogueId.indexOf('~') + 1)
  const faction = (retained ? ids.books[`${edition}~${book}`] : undefined) ?? ids.books[book] ?? ''
  const battleSize = loadout ? undefined : definitions.all('battle-size').find((size) => size.data.points === limit)?.id
  const listErrors = listErrorsOf(price.errors)
  for (const priced of price.units) {
    const pick = list.picks[priced.key]!
    if (pick.vs) {
      count('native')
      note('native')
      results.push({ kind, list: id, pick: priced.key, edition, entryId: pick.entryId, models: priced.size.models, outcome: 'native' })
      continue
    }
    const result = translate({
      base: { edition: base!.edition.id, index: catalogue.index },
      definitions,
      loaded,
      catalogueId: list.catalogueId,
      edition,
      roster,
      faction,
      detachments,
      battleSize,
      pick,
      priced,
      loadout,
      listErrors,
    })
    count(result.outcome)
    note(`${result.outcome}: ${result.reason}`)
    if (result.reason.endsWith('allegiance unset'))
      (askedForAllegiance.get(kind) ?? askedForAllegiance.set(kind, new Set()).get(kind)!).add(id)
    if (result.guess) note(`guess ${result.guess}: ${result.outcome}`)
    const key = savedPickKey({ rulesVersion: edition, catalogueId: list.catalogueId, detachmentIds: list.detachmentIds }, pick)
    // The key leaves out the battle size and whether the pick is a loadout's, so a key read any other way anywhere is not frozen.
    // It leaves out `vs` too, which is why a pick the builder saved as VS Data is skipped above rather than disputing it.
    if (!result.vs) disputed.add(key)
    else {
      const before = frozen.get(key)
      if (before && JSON.stringify(sortedJson(before)) !== JSON.stringify(sortedJson(result.vs))) disputed.add(key)
      frozen.set(key, result.vs)
    }
    if (GAPS.has(result.reason)) {
      // Option paths as the pick saves them (`<choice key>|<option ID>`, a divided group's with its count), never names it was given.
      const paths = [
        ...Object.entries(pick.choices ?? {}).map(([choice, option]) => `${choice}|${option}`),
        ...Object.entries(pick.spreads ?? {}).flatMap(([choice, held]) =>
          Object.entries(held).map(([option, n]) => `${choice}|${option} x${n}`),
        ),
      ].toSorted(byId)
      const frozenUnit = (held: string) => (retained ? ids.units[`${edition}~${held}`] : undefined) ?? ids.units[held]
      const unit = frozenUnit(`${book}/${pick.entryId}`) ?? frozenUnit(pick.entryId)
      const gap = JSON.stringify({
        rulesVersion: edition,
        datasheet: priced.name,
        entryId: pick.entryId,
        unit,
        reason: result.reason,
        models: priced.size.models,
        paths,
        ...result.detail,
      })
      gaps.set(gap, (gaps.get(gap) ?? 0) + 1)
    }
    const { vs: _vs, detail: _detail, ...reported } = result
    results.push({ kind, list: id, pick: priced.key, edition, key, entryId: pick.entryId, models: priced.size.models, ...reported })
  }
}
const sortedJson = (value: unknown): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value)
          .toSorted(([a], [b]) => byId(a, b))
          .map(([key, inner]) => [key, sortedJson(inner)]),
      )
    : value

for (const saved of await savedLists(listFile)) translateAll(saved.kind, saved.id, saved, saved.limit, false)
// A loadout is no list: it is priced at Strike Force with no Detachment, as the builder offers it.
for (const loadout of await savedLoadouts(listFile)) translateAll('loadout', loadout.id, { ...loadout, detachmentIds: [] }, 2000, true)

for (const key of disputed) frozen.delete(key)
const translations: SavedPicks = {
  format: 'praetorium.saved-picks.v1',
  picks: Object.fromEntries([...frozen].toSorted(([a], [b]) => byId(a, b))),
}
fs.mkdirSync('data-dev', { recursive: true })
fs.writeFileSync('data-dev/saved-pick-translations.ndjson', results.map((result) => JSON.stringify(result)).join('\n'), { mode: 0o600 })
fs.writeFileSync(
  'data-dev/saved-pick-gaps.json',
  `${JSON.stringify(
    [...gaps].toSorted(([a, m], [b, n]) => n - m || byId(a, b)).map(([gap, count]) => ({ count, ...JSON.parse(gap) })),
    null,
    2,
  )}\n`,
  { mode: 0o600 },
)
// One output, written only once it reads whole, so the translations are always dated by the copy they came from.
const run = savedPicksRunSchema.parse({
  copiedAt,
  rulesVersion: base.edition.id,
  live: [...live].toSorted(byId),
  disputed: [...disputed].toSorted(byId),
  translations,
})
fs.writeFileSync(SAVED_PICKS_RUN, `${JSON.stringify(run)}\n`, { mode: 0o600 })
console.log(Object.fromEntries(Object.entries(tally).toSorted(([a], [b]) => byId(a, b))))
console.log(Object.fromEntries(Object.entries(byKind).toSorted(([a], [b]) => byId(a, b))))
console.log({ frozen: frozen.size, keysLeftOnBsData: disputed.size })
console.log({ listsAskedForAllegiance: Object.fromEntries([...askedForAllegiance].map(([kind, lists]) => [kind, lists.size])) })
