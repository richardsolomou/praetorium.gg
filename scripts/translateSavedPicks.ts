import fs from 'node:fs'
import path from 'node:path'
import { type CatalogueIndex, resolve } from '../src/core/catalogue'
import { modelProfileOf } from '../src/core/definitions'
import { battleSizeSelection, type Selection } from '../src/core/evaluate'
import { buildUnit, type RosterPick, type VsPick } from '../src/core/roster'
import { builtPickSelections } from '../src/core/rosterSelections'
import { legacyModelsSchema, legacyOptionSelections, legacyOptionsSchema } from '../src/core/legacyIds'
import { wargearOf } from '../src/core/wargear'
import { wargearKey } from '../src/core/wargearNames'
import { type Counts, vsDataConstructionSchema, vsDataDefinitions, type VsDataDefinitions } from '../src/core/vsDataConstruction'
import { type SavedPicks, savedPickKey } from '../src/core/savedPicks'
import { hasWarlordToggle } from '../src/core/unitChoices'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { checkVsRoster, checkVsUnit, type VsRosterUnit } from '../src/core/vsDataRoster'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'

type PricedUnit = NonNullable<ReturnType<typeof calculateRosterPrice>>['units'][number]
import { rosterDetachments } from '../src/shared/rosterDetachments'
import { inBook } from '../src/shared/vsDataPoints'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { copiedAtOf, savedLists, savedLoadouts } from './lib/vsDataRosterParity'
import { rulesVersionOf, SAVED_PICKS_RUN, savedPicksRunSchema } from './lib/savedPicksRun'
import { catalogueUnitErrors, combinedWargear, legacyIds, modelKinds, modelsByName, specialOf, withSingles } from './lib/vsDataRosters'
import { placeModelKinds, vsModels } from '../src/shared/importedVsPicks'
import { modelsNamed, same, words } from '../src/shared/vsDataModelNames'
import { leaves, vsModelCount, vsSpelling, withoutBsdataExtras, withoutCarried } from '../src/shared/wargearSpellings'
import {
  add,
  alikeFirst,
  type Bag,
  byId,
  joined,
  KEPT,
  movesOf,
  partsOf,
  type Selections,
  sorted,
  vsBag,
  vsByKind,
} from '../src/shared/vsDataSolver'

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
const definitionsByEdition = new Map<string, VsDataDefinitions | null>()
/** A rules version's VS Data definitions, or null where the snapshot holds no release for it. */
const definitionsOf = (edition: string) => {
  if (!definitionsByEdition.has(edition)) {
    const file = path.join(directory, 'summaries', `${edition}.construction.json`)
    definitionsByEdition.set(
      edition,
      fs.existsSync(file) ? vsDataDefinitions(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))) : null,
    )
  }
  return definitionsByEdition.get(edition)!
}
const { catalogue, rules } = loadSnapshot(directory)
const editions = catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
)
const ids = legacyIds()
const map = legacyOptionsSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../catalogue/legacy-ids/options.json'), 'utf8')),
).units
const modelMap = legacyModelsSchema.parse(
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../catalogue/legacy-ids/models.json'), 'utf8')),
).units

type Outcome = {
  outcome: 'translated' | 'ambiguous' | 'unmatched'
  reason: string
  selections?: Selections
  vs?: VsPick
  guess?: string
  /** What a pick left on BSData stumbled on, by name and ID only, for whoever fixes VS Data or the reviewed spellings. */
  detail?: Record<string, unknown>
}

/** The pick read through the per-choice map, as the reader rule gives it: null where a key or the base is unmatched. */
function guessOf(
  catalogueId: string,
  entryId: string,
  pick: { choices?: Record<string, string>; spreads?: Record<string, Counts>; floor?: boolean },
  built: NonNullable<ReturnType<typeof buildUnit>>,
) {
  const entry = inBook(map, catalogueId, entryId)
  const first = buildUnit(entryId, catalogue.index)
  const held = (key: string, option: string) =>
    first?.choices.find((choice) => choice.key === key)?.options.find(({ id }) => id === option)?.count ?? 0
  // A group saved fuller than the build fields is read as the build fields it.
  return (entry && legacyOptionSelections(entry, builtPickSelections(pick, built), held, built.choices)?.selections) ?? null
}

/**
 * Each item a BSData unit carries by the VS Data kind of model carrying it, by the carrier rule the per-choice map uses
 * (`modelsNamed`), `''` where no one kind is named and for what no model holds.
 */
function bsByKind(
  definitions: VsDataDefinitions,
  selection: Selection,
  index: CatalogueIndex,
  unit: string,
  item: (bag: Bag, name: string, count: number) => void,
) {
  const kinds = new Map<string, Bag>()
  const into = (kind: string) => kinds.get(kind) ?? kinds.set(kind, new Map()).get(kind)!
  const vsModelsOf = definitions.modelsOf(unit).map(({ id, name }) => ({ id, name }))
  const unitWords = words(definitions.get('unit', unit)?.name ?? unit)
  const held = (node: Selection, carriers: number, bag: Bag) => {
    for (const { name, count } of wargearOf(node, index, carriers)) item(bag, name, count)
  }
  const whole: Bag = new Map()
  held(selection, 1, whole)
  const placed: Bag = new Map()
  const walk = (node: Selection) => {
    for (const child of node.selections ?? []) {
      const definition = index.definitions.get(child.id)
      if (!definition || resolve(definition, index).type !== 'model') {
        walk(child)
        continue
      }
      const target = resolve(definition, index)
      const named = modelsNamed(vsModelsOf, unitWords, definition.name ?? target.name, modelProfileOf(definition, index))
      const carriers = new Set((named ?? []).map((id) => same(vsModelsOf.find((model) => model.id === id)!.name)))
      const bag: Bag = new Map()
      held(child, child.count ?? 1, bag)
      for (const [key, n] of bag) {
        add(into(carriers.size === 1 ? [...carriers][0]! : ''), key, n)
        add(placed, key, n)
      }
    }
  }
  const root = index.definitions.get(selection.id)
  if (root && resolve(root, index).type === 'model') walk({ id: '', selections: [selection] })
  else walk(selection)
  for (const [key, n] of whole) add(into(''), key, n - (placed.get(key) ?? 0))
  return kinds
}

/** Each model selection of the BSData unit (catalogue model ID and name), with how many models it holds and their wargear. */
function bsModels(selection: Selection, index: CatalogueIndex, item: (bag: Bag, name: string, count: number) => void) {
  const found: { id: string; name: string; count: number; bag: Bag }[] = []
  const walk = (node: Selection, carried: number) => {
    for (const child of node.selections ?? []) {
      const definition = index.definitions.get(child.id)
      const target = definition && resolve(definition, index)
      const count = (child.count ?? 1) * carried
      if (target?.type !== 'model') {
        walk(child, count)
        continue
      }
      const bag: Bag = new Map()
      for (const { name, count: n } of wargearOf(child, index, count)) item(bag, name, n)
      found.push({ id: child.id, name: definition?.name ?? target.name ?? '', count, bag })
    }
  }
  const root = index.definitions.get(selection.id)
  if (root && resolve(root, index).type === 'model') walk({ id: '', selections: [selection] }, 1)
  else walk(selection, 1)
  return found
}

// Units reviewed one by one whose combi-bolter the app prints and BSData's built unit leaves out.
const SWAPPED_DEFAULTS_KEPT = new Set(['world-eaters.chaos-rhino', 'death-guard.chaos-rhino'])

// Units reviewed one by one whose one unit-level item BSData records on no model, which the app lets more than one kind
// of model carry.
const CARRIER_GUESSED = new Set([
  'world-eaters.khorne-berzerkers',
  'space-marines.infiltrator-squad',
  'chaos-space-marines.legionaries',
  'chaos-space-marines.chosen',
  'chaos-space-marines.chaos-bikers',
])

/**
 * Of tied answers that differ only in which kind of model carries one item BSData's models hold none of, the one placing
 * it on the unit's main kind: the kind fielding the most models, never one fixed at one such as a Champion. Undefined
 * where the answers differ otherwise or no one answer does so.
 */
function carrierGuess(
  definitions: VsDataDefinitions,
  unit: string,
  models: Counts,
  kept: readonly Selections[],
  each: readonly Map<string, Bag>[],
  bs: ReadonlyMap<string, Bag>,
) {
  const count = (kinds: ReadonlyMap<string, Bag>, kind: string, item: string) => kinds.get(kind)?.get(item) ?? 0
  const disputed = new Set(
    each.flatMap((kinds) =>
      [...kinds].flatMap(([kind, bag]) =>
        [...bag.keys()].filter((item) => new Set(each.map((other) => count(other, kind, item))).size > 1),
      ),
    ),
  )
  const [item] = disputed
  if (disputed.size !== 1 || [...bs].some(([kind, bag]) => kind && bag.has(item!))) return undefined
  if (!each.every((kinds) => [...kinds.values()].reduce((sum, bag) => sum + (bag.get(item!) ?? 0), 0) === 1)) return undefined
  const total = Object.values(models).reduce((sum, n) => sum + n, 0)
  const main = definitions
    .modelsOf(unit)
    .filter((model) => (model.data.bySize?.find((row) => row.size === total) ?? model.data).max !== 1)
    .toSorted((a, b) => (models[b.id] ?? 0) - (models[a.id] ?? 0))
  if (!main[0] || (main[1] && (models[main[1].id] ?? 0) === (models[main[0].id] ?? 0))) return undefined
  const named = same(main[0].name)
  const on = kept.flatMap((selections, at) => (count(each[at]!, named, item!) === 1 ? [selections] : []))
  if (on.length !== 1) return undefined
  const choice = Object.entries(on[0]!).flatMap(([option, chosen]) =>
    definitions.get('roster-option', option)?.data.carrier === main[0]!.id
      ? Object.keys(chosen).filter((id) => {
          const into: Bag = new Map()
          leaves(definitions, id, 1, into)
          return into.has(item!)
        })
      : [],
  )
  return choice.length === 1 ? { selections: on[0]!, guessed: { item: choice[0]!, kind: main[0].id } } : undefined
}

const problemsOf = (definitions: VsDataDefinitions, read: VsRosterUnit) => {
  const found: string[] = []
  checkVsUnit(definitions, read, (code, message) => found.push(`${code}: ${message}`))
  return found
}

type Unit = {
  definitions: VsDataDefinitions
  loaded: LoadedCatalogue
  /** The book the unit stands in, its rules version, the battle size and Detachments it is built under, if a list's. */
  catalogueId: string
  edition: string
  roster: Selection[]
  /** The list's VS Data faction, Detachments and battle size, which its Enhancement, allegiance and Warlord are checked in. */
  faction: string
  detachments: string[]
  battleSize: string | undefined
  pick: RosterPick
  priced: PricedUnit
  loadout: boolean
}

/** One saved pick translated whole, with the `VsPick` it stands for where it is translated. */
function translate({
  definitions,
  loaded,
  catalogueId,
  edition,
  roster,
  faction,
  detachments,
  battleSize,
  pick,
  priced,
  loadout,
}: Unit): Outcome {
  const retained = catalogueId.includes('~')
  const key = (keys: Record<string, string>, id: string) => (retained ? keys[`${edition}~${id}`] : undefined) ?? keys[id]
  const book = catalogueId.slice(catalogueId.indexOf('~') + 1)
  const unit = key(ids.units, `${book}/${pick.entryId}`) ?? key(ids.units, pick.entryId)
  if (!unit || !definitions.get('unit', unit)) return { outcome: 'unmatched', reason: 'no-unit' }
  // A unit the pick's book cannot field, through its faction, parent or allies, is a datasheet ID the map reads as another
  // faction's (a shared library entry), so its translation would stand for the wrong unit.
  const bookFaction = pick.catalogueId ? key(ids.books, pick.catalogueId.slice(pick.catalogueId.indexOf('~') + 1)) : faction
  const own = definitions.get('faction', bookFaction ?? '')
  const unitFaction = definitions.get('unit', unit)!.data.faction
  if (
    !own ||
    (unitFaction !== own.id && unitFaction !== own.data.parent && !(own.data.allies ?? []).some((ally) => ally.units.includes(unit)))
  )
    return { outcome: 'unmatched', reason: 'not-in-book', detail: { book: bookFaction, unitFaction } }
  const special = specialOf(priced, detachments, ids, key)
  // A unit takes one Enhancement, an upgrade counting as one; a pick holding more is refused today as well.
  if (special.enhancements.length + special.missing.length > 1) return { outcome: 'unmatched', reason: 'several-enhancements' }
  // The frozen maps can name an Enhancement or upgrade VS Data's release does not define yet.
  if (special.missing.length || (special.enhancement && !definitions.get('enhancement', special.enhancement)))
    return { outcome: 'unmatched', reason: 'enhancement-vs-data-lacks' }
  const built = buildUnit(pick.entryId, loaded.index, pick.models, pick.choices, {
    primaryCatalogueId: catalogueId,
    mustering: true,
    roster,
    spreads: pick.spreads,
    toggles: pick.toggles,
    floor: pick.floor,
  })
  if (!built) return { outcome: 'unmatched', reason: 'no-build' }
  // A unit today's checks refuse keeps that verdict on BSData: VS Data accepting its translation would change what was saved.
  const refused = catalogueUnitErrors(loaded.index, roster, catalogueId, built.selection)
  if (refused.length) return { outcome: 'unmatched', reason: 'refused-today', detail: { catalogue: refused } }
  // The marks and Enhancements a unit holds are its allegiance and Enhancement, never wargear.
  const allegiances = new Map(
    (definitions.get('unit', unit)!.data.allegiances ?? []).flatMap((offer) =>
      offer.choices.map((id) => [same(definitions.get('allegiance', id)?.name ?? id), id] as const),
    ),
  )
  // An option names its allegiance as VS Data does, or ends with it (Mark of Khorne), as `vsDataErrors` reads it.
  const allegianceOf = (name: string) => [...allegiances].find(([named]) => same(name) === named || same(name).endsWith(named))?.[1]
  const taken = priced.choices.flatMap((choice) => choice.options.filter((option) => option.count > 0 && allegianceOf(option.name)))
  const specials = new Set([...special.names, ...taken.map((option) => wargearKey(option.name))])
  const known = new Set(vsBag(definitions, unit, Object.fromEntries(definitions.modelsOf(unit).map((model) => [model.id, 1])), {}).keys())
  for (const option of definitions.optionsOf(unit))
    for (const choice of option.data.choices) {
      const into: Bag = new Map()
      leaves(definitions, choice, 1, into)
      for (const name of into.keys()) known.add(name)
    }
  const combined = combinedWargear(definitions, unit)
  const carry = (bag: Bag, name: string, count: number) => {
    const named = wargearKey(name)
    if (specials.has(named)) return
    const id = combined.get(named)
    if (id) leaves(definitions, id, count, bag)
    else add(bag, vsSpelling(name, known), count)
  }
  // The frozen model map, like the per-choice map, reads the current rules version only.
  const frozen = retained ? undefined : inBook(modelMap, catalogueId, pick.entryId)
  const kindsRead = placeModelKinds(modelKinds(built.selection, loaded.index), frozen?.unit === unit ? frozen.models : {})
  const counted = vsModels(definitions, unit, kindsRead.named, priced.size.models, kindsRead.placed)
  if (!counted)
    return {
      outcome: 'unmatched',
      reason: 'models-unread',
      detail: {
        bsData: Object.fromEntries(modelsByName(built.selection, loaded.index)),
        vsData: definitions.modelsOf(unit).map((model) => model.id),
      },
    }
  const defaults = (definitions.get('unit', unit)!.data.defaults ?? {}) as Selections
  const modelProblems = (counts: Counts) =>
    problemsOf(definitions, { unit, models: counts, options: defaults }).filter((code) => !code.startsWith('option'))
  const refusals = modelProblems(counted)
  // A model VS Data fixes at one that BSData folds into a larger kind (a Possessed Champion among Possessed) is taken
  // from that kind's surplus, where VS Data's checker then accepts the counts.
  const kindOf = (model: { id: string; name: string }) =>
    (frozen?.unit === unit ? frozen.models[model.id] : undefined) ??
    definitions.modelsOf(unit).findLast((kind) => same(kind.name) === same(model.name))?.id
  const singles = refusals.length
    ? withSingles(
        definitions,
        unit,
        counted,
        priced.size.models,
        bsModels(built.selection, loaded.index, carry).map((model) => ({ ...model, kind: kindOf(model) })),
      )
    : null
  if (refusals.length && (!singles || modelProblems(singles.counts).length))
    return { outcome: 'unmatched', reason: 'models-refused', detail: { models: counted, problems: refusals } }
  const models = singles?.counts ?? counted
  const read: VsRosterUnit = { unit, models }
  if (taken.length > 1) return { outcome: 'ambiguous', reason: 'allegiances' }
  // A loadout keeps a unit's models and wargear by VS Data IDs, never its allegiance.
  if (loadout && taken.length) return { outcome: 'unmatched', reason: 'loadout-allegiance' }
  // A datasheet that stands for one of the unit's allegiances (one Soul Grinder datasheet per god) takes it.
  const allegiance = (taken[0] && allegianceOf(taken[0].name)) || key(ids.unitAllegiances, pick.entryId)
  // An allegiance the unit needs that BSData left as an unmade choice stays unmade, so the builder asks for one.
  const unset =
    !allegiance &&
    definitions
      .get('unit', unit)!
      .data.allegiances?.some((offer) => offer.required && (!offer.detachment || detachments.includes(offer.detachment)))
  let warlord: string | undefined
  if (hasWarlordToggle(priced.toggles)) {
    // The Warlord is the unit's Character model, else its one model of a kind, as `vsDataErrors` reads it.
    const kinds = definitions.modelsOf(unit)
    warlord = (
      kinds.find((model) => model.data.keywords?.some((keyword) => keyword.toUpperCase() === 'CHARACTER')) ??
      kinds.find((model) => model.data.max === 1) ??
      kinds[0]
    )?.id
  }
  const target: Bag = new Map()
  for (const { name, count } of wargearOf(built.selection, loaded.index)) carry(target, name, count)
  withoutCarried(target, known)
  const fielded = vsModelCount(definitions, unit, models)
  const bsdataExtra = withoutBsdataExtras(target, unit, fielded.total, fielded.count)
  const moves = movesOf(definitions, unit, defaults)
  // Equipment VS Data's unit carries that no option of it takes away is what the app prints, where BSData's built unit
  // leaves it out (Azrael's Lion Helm), so the unit keeps it. With `swapped`, so is equipment its options only swap for
  // other wargear, never remove outright, on the units in SWAPPED_DEFAULTS_KEPT.
  const without = (swapped: boolean) => {
    const removable = new Set(
      moves.flatMap(({ change }) =>
        swapped && [...change.values()].some((n) => n > 0) ? [] : [...change].flatMap(([item, n]) => (n < 0 ? [item] : [])),
      ),
    )
    const delta = new Map(target)
    for (const [item, n] of vsBag(definitions, unit, models, defaults)) add(delta, item, -n)
    const kept = [...delta].flatMap(([item, n]) => (n < 0 && !removable.has(item) ? [item] : []))
    for (const item of kept) delta.delete(item)
    return { delta, kept }
  }
  let { delta, kept: keptDefaults } = without(false)
  const valid = (selections: Selections) => !problemsOf(definitions, { ...read, options: joined(defaults, selections) }).length
  // How the per-choice map reads a pick of the current rules version, to compare against: equal and valid, or not.
  const guessed = edition === base!.edition.id && !loadout ? guessOf(catalogueId, pick.entryId, pick, built) : null
  const gives = (selections: Selections) => {
    const bag = vsBag(definitions, unit, models, joined(defaults, selections))
    return bag.size === target.size && [...bag].every(([item, n]) => target.get(item) === n)
  }
  const guess =
    edition !== base!.edition.id || loadout
      ? undefined
      : !guessed
        ? 'map-unmatched'
        : !gives(guessed)
          ? 'map-differs'
          : !valid(guessed)
            ? 'map-refused'
            : 'map-equal'
  // Each item the pick's wargear changes from VS Data's defaults, with every option choice of the unit that changes it.
  const involved = () =>
    Object.fromEntries(
      [...delta].map(([item, n]) => [
        `${item} ${n > 0 ? '+' : ''}${n}`,
        definitions.optionsOf(unit).flatMap((option) =>
          option.data.choices.flatMap((choice) => {
            const into: Bag = new Map()
            leaves(definitions, choice, 1, into)
            for (const [replaced, m] of Object.entries(option.data.replaces ?? {})) leaves(definitions, replaced, -m, into)
            return into.has(item) ? [`${option.id}: ${choice}`] : []
          }),
        ),
      ]),
    )
  // Wargear no VS Data selection of the unit adds, before any search.
  const missing = [...delta].flatMap(([item, n]) => (n > 0 && !known.has(item) ? [item] : []))
  if (missing.length) return { outcome: 'unmatched', reason: 'wargear-vs-data-lacks', guess, detail: { missing, changes: involved() } }
  let parts = delta.size ? partsOf(moves, delta) : []
  // A default the options only swap stays only where no selections give the pick's wargear without it.
  if (SWAPPED_DEFAULTS_KEPT.has(unit) && parts.some((part) => part && !part.levels.length)) {
    const swapped = without(true)
    const others = swapped.delta.size ? partsOf(moves, swapped.delta) : []
    if (swapped.kept.length > keptDefaults.length && others.every((part) => part?.levels.length)) {
      ;({ delta, kept: keptDefaults } = swapped)
      parts = others
    }
  }
  if (parts.some((part) => part === null)) return { outcome: 'unmatched', reason: 'search-limit', guess, detail: { changes: involved() } }
  if (parts.some((part) => !part!.levels.length))
    return { outcome: 'unmatched', reason: 'no-equal-wargear', guess, detail: { changes: involved() } }
  // What VS Data's checker says of the first of the fewest selections it refuses, should it refuse them all.
  let firstRefusal: { selections: string; problems: string[] } | undefined
  // The fewest selections in all; where none is valid, every way of taking one part a size larger, together.
  const tiers = [[parts.map(() => 0)], parts.map((_, at) => parts.map((__, other) => Number(other === at)))]
  for (const [tier, levels] of tiers.entries()) {
    const accepted = new Map<string, Selections>()
    let cut = false
    for (const level of levels) {
      if (level.some((extra, at) => !parts[at]!.levels[extra])) continue
      cut ||= parts.some((part) => part!.cut)
      let combos: Selections[] = [{}]
      for (const [at, part] of parts.entries()) {
        combos = combos.flatMap((combo) => part!.levels[level[at]!]!.map((selections) => joined(combo, selections)))
        if (combos.length > KEPT * KEPT) {
          combos = combos.slice(0, KEPT * KEPT)
          cut = true
        }
      }
      for (const combo of combos)
        if (valid(combo)) accepted.set(sorted(combo), combo)
        else
          firstRefusal ??= { selections: sorted(combo), problems: problemsOf(definitions, { ...read, options: joined(defaults, combo) }) }
    }
    if (!accepted.size) continue
    // A capped search may have left out an answer as good as the ones it kept.
    if (cut) return { outcome: 'ambiguous', reason: 'search-cap', guess }
    let reason = tier ? 'longer-valid' : 'fewest'
    let kept = [...accepted.values()]
    // Each kind of model must hold at least the copies of an item BSData's models of that kind carry; copies no one
    // kind holds may go anywhere.
    const bs = bsByKind(definitions, built.selection, loaded.index, unit, carry)
    for (const bag of bs.values()) withoutCarried(bag, known)
    // The models BSData alone arms with the item hold none where the unit's bag drops it.
    if (bsdataExtra) for (const model of bsdataExtra.models) bs.get(same(model))?.delete(bsdataExtra.item)
    // A model taken from a larger kind's surplus carries its wargear to its own kind.
    const nameOf = (id: string) => same(definitions.get('model', id)?.name ?? id)
    for (const { from, to, bag } of singles?.moved ?? [])
      for (const [item, n] of bag) {
        add(bs.get(nameOf(from)) ?? bs.set(nameOf(from), new Map()).get(nameOf(from))!, item, -n)
        add(bs.get(nameOf(to)) ?? bs.set(nameOf(to), new Map()).get(nameOf(to))!, item, n)
      }
    const count = (kinds: Map<string, Bag>, kind: string, item: string) => kinds.get(kind)?.get(item) ?? 0
    const placed = (kinds: Map<string, Bag>, entries: readonly [string, string][]) =>
      entries.every(([kind, item]) => count(kinds, kind, item) >= count(bs, kind, item))
    const each = kept.map((selections) => vsByKind(definitions, unit, models, joined(defaults, selections)))
    // Ties go to the selections that put each item they disagree on where the BSData unit's models carry it.
    if (kept.length > 1) {
      const entries = new Set(
        each.flatMap((kinds) => [...kinds].flatMap(([kind, bag]) => [...bag.keys()].map((item) => `${kind}\u0000${item}`))),
      )
      const disputed = [...entries]
        .map((entry) => entry.split('\u0000') as [string, string])
        .filter(([kind, item]) => kind && new Set(each.map((kinds) => count(kinds, kind, item))).size > 1)
      kept = kept.filter((_, at) => placed(each[at]!, disputed))
      reason = kept.length === 1 ? 'tie-placed' : kept.length ? 'tie-placed-alike' : 'tie-placed-elsewhere'
      const alike = kept.length > 1 ? alikeFirst(definitions, unit, models, defaults, kept) : undefined
      if (alike) {
        kept = [alike]
        reason = 'tie-alike'
      }
    }
    const carrier = kept.length > 1 && CARRIER_GUESSED.has(unit) ? carrierGuess(definitions, unit, models, kept, each, bs) : undefined
    if (carrier) {
      kept = [carrier.selections]
      reason = 'tie-carrier-guessed'
    }
    const [only] = kept
    if (kept.length !== 1) return { outcome: 'ambiguous', reason, guess }
    const agrees = guessed && sorted(guessed) === sorted(only!) ? ', agrees' : ''
    // Whether it also puts every item where BSData's models carry it, which the final freeze should look at where not.
    const everywhere = [...bs].flatMap(([kind, bag]) => (kind ? [...bag.keys()].map((item) => [kind, item] as [string, string]) : []))
    const where = placed(vsByKind(definitions, unit, models, joined(defaults, only!)), everywhere) ? '' : ', placed elsewhere'
    const options = Object.fromEntries(
      Object.entries(joined(defaults, only!)).flatMap(([option, chosen]) => {
        const held = Object.entries(chosen).filter(([, n]) => n !== 0)
        return held.length ? [[option, Object.fromEntries(held)]] : []
      }),
    )
    const vs: VsPick = {
      models,
      options,
      ...(special.enhancement ? { enhancement: special.enhancement } : {}),
      ...(allegiance ? { allegiance } : {}),
      ...(warlord ? { warlord } : {}),
      ...(carrier ? { carrierGuessed: carrier.guessed } : {}),
    }
    // VS Data's checker must accept its Enhancement, allegiance and Warlord in the list's Detachments and battle size.
    const said = (candidate: VsRosterUnit) =>
      new Set(
        checkVsRoster(definitions, { faction, detachments, ...(battleSize ? { battleSize } : {}), units: [candidate] })
          .filter((problem) => problem.unit === 0)
          .map((problem) => problem.message),
      )
    const bare = said({ unit, models, options })
    if ([...said({ unit, ...vs })].some((message) => !bare.has(message))) return { outcome: 'unmatched', reason: 'specials-refused', guess }
    return {
      outcome: 'translated',
      reason: reason + where + (keptDefaults.length ? ', defaults kept' : '') + (unset ? ', allegiance unset' : ''),
      selections: only!,
      vs,
      ...(guess ? { guess: guess + agrees } : {}),
    }
  }
  return { outcome: 'unmatched', reason: 'refused-by-checker', guess, detail: { changes: involved(), ...firstRefusal } }
}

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
  for (const priced of price.units) {
    const pick = list.picks[priced.key]!
    if (pick.vs) {
      count('native')
      note('native')
      results.push({ kind, list: id, pick: priced.key, edition, entryId: pick.entryId, models: priced.size.models, outcome: 'native' })
      continue
    }
    const result = translate({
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
const run = savedPicksRunSchema.parse({ copiedAt, live: [...live].toSorted(byId), disputed: [...disputed].toSorted(byId), translations })
fs.writeFileSync(SAVED_PICKS_RUN, `${JSON.stringify(run)}\n`, { mode: 0o600 })
console.log(Object.fromEntries(Object.entries(tally).toSorted(([a], [b]) => byId(a, b))))
console.log(Object.fromEntries(Object.entries(byKind).toSorted(([a], [b]) => byId(a, b))))
console.log({ frozen: frozen.size, keysLeftOnBsData: disputed.size })
console.log({ listsAskedForAllegiance: Object.fromEntries([...askedForAllegiance].map(([kind, lists]) => [kind, lists.size])) })
