import type { LegacyOptions } from '../core/legacyIds'
import type { RosterPick, VsPick } from '../core/roster'
import type { TextRosterUnit } from '../core/textRoster'
import type { Counts, VsDataDefinitions } from '../core/vsDataConstruction'
import { checkVsRoster, type VsRosterUnit } from '../core/vsDataRoster'
import { vsUnitProblems } from '../core/vsDataUnit'
import { wargearKey } from '../core/wargearNames'
import type { VsLoaded } from './vsLoaded'
import { type ImportVsMaps, vsModels, vsWarlordOf } from './importedVsPicks'
import { carrierGuess } from './carrierGuess'
import type { UnplacedChoice } from './importMismatch'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { same } from './vsDataModelNames'
import { isVsNative, vsArmyOf } from './vsDataPicks'
import { vsSwornIn } from './vsDataShell'
import {
  add,
  alikeFirst,
  type Bag,
  joined,
  KEPT,
  type Move,
  movesOf,
  partsOf,
  type Selections,
  sorted,
  vsBag,
  vsByKind,
} from './vsDataSolver'
import {
  ARTICLE,
  CARRIED,
  leaves,
  vsKeySpelling,
  vsModelCount,
  vsNumberSpelling,
  withoutBsdataExtras,
  withoutCarried,
} from './wargearSpellings'
import { inBook, isVsOnlyEntry, vsMfmUnit } from './vsDataPoints'

type List = { catalogueId: string; detachmentIds: readonly string[]; officialApp?: boolean }
/**
 * How far a print reads: `alone` where no catalogue tree reads the list instead, so a line reads by the rules a tree's
 * reading has and VS Data's names lack, and `leaveOut` where a line naming nothing of the unit's is left out, not refused.
 */
type Reading = { alone?: boolean; leaveOut?: boolean }

/** An Enhancement or upgrade line, as the official app prints it. */
const ENHANCEMENT_LINE = /^(?:Enhancements?|Upgrade):\s*(.+)$/i
/** An Enhancement's name without the marks lists print beside it; official-app data before v995 spells one "(Upgarde)". */
export const upgradeName = (name: string) => name.replace(/(?:\s+\((?:one per army|Upgrade|Upgarde)\))+$/i, '')

/** Every wargear ID a VS Data unit can carry, the parts of combined wargear included. */
function wargearIdsOf(definitions: VsDataDefinitions, unit: string) {
  const ids = new Set([
    ...definitions.modelsOf(unit).flatMap((model) => Object.keys(model.data.wargear)),
    ...Object.keys(definitions.get('unit', unit)?.data.wargear ?? {}),
    ...definitions.optionsOf(unit).flatMap((option) => [...option.data.choices, ...Object.keys(option.data.replaces ?? {})]),
  ])
  for (const id of ids) for (const part of Object.keys(definitions.get('wargear', id)?.data.includes ?? {})) ids.add(part)
  return ids
}

/** Each name a VS Data unit's wargear goes by, combined wargear's own included, as the items `leaves` gives it. */
function piecesOf(definitions: VsDataDefinitions, unit: string, alone: boolean) {
  const pieces = new Map<string, Bag | null>()
  for (const id of wargearIdsOf(definitions, unit)) {
    const name = definitions.get('wargear', id)?.name
    if (!name) continue
    const bag: Bag = new Map()
    leaves(definitions, id, 1, bag)
    // A list's line loses its article to `vsKeySpelling`, as the app's "The Axe Mortalis" does.
    const key = alone ? wargearKey(name).replace(ARTICLE, '') : wargearKey(name)
    const other = pieces.get(key)
    // Two pieces named alike that hold different items name neither.
    pieces.set(
      key,
      other === undefined || (other && other.size === bag.size && [...bag].every(([item, n]) => other.get(item) === n)) ? bag : null,
    )
  }
  // The official app names a datasheet's one plain melee weapon "Close combat weapon", as a Prosecutor's Gun Stock.
  if (alone && !pieces.has(GENERIC_MELEE)) {
    const melee = new Set(
      definitions
        .weaponProfilesOf(unit)
        .filter(({ data }) => data.range === 'melee' && data.wargear)
        .map(({ data }) => data.wargear!),
    )
    const started = new Set(
      definitions
        .modelsOf(unit)
        .flatMap((model) => Object.keys(model.data.wargear))
        .filter((id) => melee.has(id)),
    )
    const [only] = started
    if (started.size === 1 && only) {
      const bag: Bag = new Map()
      leaves(definitions, only, 1, bag)
      pieces.set(GENERIC_MELEE, bag)
    }
  }
  return pieces
}
const GENERIC_MELEE = wargearKey('Close combat weapon')

/**
 * Whether a printed line names a piece of wargear or a model of a VS Data datasheet, for reading lines a list joins or
 * cuts where no BSData book names them; undefined where VS Data holds no such datasheet.
 */
export function vsNamesOf(loaded: VsLoaded, catalogueId: string, entryId: string) {
  const definitions = vsDefinitionsOf(loaded)
  const id = definitions && vsUnitIdOf(loaded, catalogueId, entryId)
  if (!definitions || !id) return undefined
  const pieces = piecesOf(definitions, id, true)
  const keys = new Set(pieces.keys())
  const models = new Set(definitions.modelsOf(id).map((model) => same(model.name)))
  return (name: string) => !!pieces.get(lineKey(name, keys, id)) || models.has(same(name))
}

/**
 * A printed line's wargear key as the unit's VS Data spells it: by its reviewed spellings (`vsKeySpelling`), else, unless
 * `model` says the line names one of the unit's models, in the other number (`vsNumberSpelling`).
 */
function lineKey(name: string, keys: ReadonlySet<string>, unit: string, model = false) {
  const key = vsKeySpelling(wargearKey(name), keys, unit)
  return keys.has(key) || model ? key : (vsNumberSpelling(key, keys) ?? key)
}

/** Whether `name` names wargear VS Data files under any datasheet of the list's army, as a weapon another unit takes. */
export function vsArmyWargearNamed(loaded: VsLoaded, catalogueId: string, name: string) {
  const army = vsArmyOf(loaded, catalogueId)
  const key = wargearKey(name)
  return Boolean(
    army &&
    vsDefinitionsOf(loaded)
      ?.all('wargear')
      .some((wargear) => wargear.id.startsWith(`${army}.`) && wargearKey(wargear.name) === key),
  )
}

const isCharacter = (keywords: readonly string[] | undefined) => keywords?.some((keyword) => keyword.toUpperCase() === 'CHARACTER')

/**
 * The model a VS pick read from text holds its Warlord on, where its unit or one of its models is a Character, as VS
 * Data's checker reads it, or its `allegiance` makes it one, as a Houndpack Lance's War Dog; undefined where none is.
 */
export function vsCharacterOf(loaded: VsLoaded, catalogueId: string, entryId: string, allegiance?: string) {
  const definitions = vsDefinitionsOf(loaded)
  const id = vsUnitIdOf(loaded, catalogueId, entryId)
  const data = id ? definitions?.get('unit', id)?.data : undefined
  const character =
    id &&
    definitions &&
    (isCharacter(data?.keywords) ||
      definitions.modelsOf(id).some((model) => isCharacter(model.data.keywords)) ||
      (allegiance !== undefined &&
        data?.conditionalKeywords?.some(({ keywords, when }) => when.allegiance === allegiance && isCharacter(keywords))))
  return character ? vsWarlordOf(loaded, catalogueId, entryId) : undefined
}

/**
 * A word without its plural ending, so Guardsmen read as Guardsman and Scouts as Scout, nor a doubled letter, which lists
 * spell apart from VS Data, as a Heliarch is VS Data's Helliarch.
 */
const singular = (word: string) => word.replace(/men$/, 'man').replace(/ies$/, 'y').replace(/s$/, '').replace(/(.)\1/g, '$1')
const wordsOf = (name: string) =>
  new Set(
    name
      .normalize('NFKD')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .map(singular),
  )

/**
 * The one model a line names in other words than VS Data's, as a list names it by its kind in another number, with its
 * loadout or with or without its unit's words, as a "Kabalite Warrior with Dark Lance", "Bladeguard Veterans" or an
 * "Assault Terminator Sergeant": the model scoring best on the words they share less the words only its name holds, its
 * unit's own aside; with `whole`, only a model all of whose words the line holds. Undefined where none shares a word or
 * several score best.
 */
function modelCalled<T extends { name: string }>(kinds: readonly T[], unitWords: ReadonlySet<string>, name: string, whole: boolean) {
  const named = wordsOf(name)
  // A model VS Data names by its loadout, as a "Company Veteran with Heavy Bolter", is named by what comes before it.
  const own = (model: T) => wordsOf(model.name.split(/\s+with\s+/i)[0]!)
  const shared = (model: T) => [...own(model)].filter((word) => named.has(word)).length
  const score = (model: T) => shared(model) - [...own(model)].filter((word) => !named.has(word) && !unitWords.has(word)).length
  const sharing = kinds.filter((model) => shared(model) > 0 && (!whole || shared(model) === own(model).size))
  const best = Math.max(...sharing.map(score))
  const found = sharing.filter((model) => score(model) === best)
  return found.length === 1 ? found[0] : undefined
}

/** A model a list spelled in BSData's names prints by another name than VS Data's, reviewed one by one. */
const MODEL_SPELLINGS: Readonly<Record<string, string>> = { 'chaos-space-marines.chaos-bikers.chaos-biker': 'Biker' }

/** What a list spelled in BSData's names is read through: the frozen per-choice map and every entry's frozen names. */
export type BsDataNames = { maps: ImportVsMaps; entryNames: ReadonlyMap<string, readonly string[]> }

type Line = { name: string; count: number; model?: string }

/**
 * The selections the frozen per-choice map gives a unit's lines, each line read as the one choice of the datasheet its
 * frozen name and the model it is printed under name; null where the map leaves the unit unmatched or a line reads as
 * choices the map translates apart. A line no choice names, as fixed wargear, adds nothing.
 */
function mappedSelections(entry: LegacyOptions[string], entryNames: BsDataNames['entryNames'], lines: readonly Line[]) {
  if (entry.base === 'unmatched') return null
  const named = (id: string, name: string) => (entryNames.get(id) ?? []).some((own) => same(own) === same(name))
  const keys = Object.entries(entry.choices).map(([key, translation]) => {
    const [path = '', option = ''] = key.split('|')
    return { path: path.split('/'), option, translation }
  })
  const selections: Selections = joined(entry.base?.options ?? {})
  let allegiance: string | undefined
  for (const line of lines) {
    const found = keys.filter((key) => named(key.option, line.name) && (!line.model || key.path.some((id) => named(id, line.model!))))
    const read = new Set(found.map((key) => JSON.stringify(key.translation)))
    if (read.size > 1) return null
    const translation = found[0]?.translation
    if (!translation) continue
    if ('allegiance' in translation) allegiance = translation.allegiance
    else
      for (const [option, chosen] of Object.entries(translation.options))
        for (const [choice, n] of Object.entries(chosen))
          (selections[option] ??= {})[choice] = (selections[option]?.[choice] ?? 0) + n * line.count
  }
  return { selections, allegiance }
}

/**
 * The one fewest set of selections giving a unit `delta` from its defaults that VS Data's checker accepts, or where none
 * is accepted, the one set a size larger; a tie goes to the set placing each piece on the model the list prints it under
 * (`under`), and then to a reviewed unit's guessed carrier for an item printed under no model, with the guess. Undefined
 * where none is accepted, a tie stays or the search was cut short.
 */
function fewestSelections(
  definitions: VsDataDefinitions,
  read: Required<Pick<VsRosterUnit, 'unit' | 'models'>>,
  defaults: Selections,
  delta: Bag,
  moves: Move[],
  valid: (selections: Selections) => boolean,
  under: ReadonlyMap<string, Bag>,
  alone = false,
): { selections: Selections; guessed?: VsPick['carrierGuessed'] } | undefined {
  const parts = delta.size ? partsOf(moves, delta) : []
  if (parts.some((part) => !part?.levels.length)) return undefined
  const placed = (selections: Selections) => {
    const carried = vsByKind(definitions, read.unit, read.models, joined(defaults, selections))
    return [...under].every(([kind, bag]) => [...bag].every(([item, n]) => (carried.get(kind)?.get(item) ?? 0) >= n))
  }
  // The fewest selections in all; where none is valid, every way of taking one part a size larger, together.
  const tiers = [[parts.map(() => 0)], parts.map((_, at) => parts.map((__, other) => Number(other === at)))]
  for (const levels of tiers) {
    const accepted = new Map<string, Selections>()
    let cut = false
    for (const level of levels) {
      if (level.some((extra, at) => !parts[at]!.levels[extra])) continue
      cut ||= parts.some((part) => part!.cut)
      let combos: Selections[] = [{}]
      for (const [at, part] of parts.entries()) {
        combos = combos.flatMap((combo) => part!.levels[level[at]!]!.map((selections) => joined(combo, selections)))
        if (combos.length > KEPT * KEPT) return undefined
      }
      for (const combo of combos) if (valid(combo)) accepted.set(sorted(combo), combo)
    }
    if (!accepted.size) continue
    // A capped search may have left out an answer as good as the ones it kept.
    if (cut) return undefined
    const kept = accepted.size > 1 ? [...accepted.values()].filter(placed) : [...accepted.values()]
    // With no tree to read the list instead, answers that each place a piece off the model printing it give way to the
    // ones a size larger, as a Chosen Champion's plasma pistol printed apart from a Chosen's paired accursed weapons.
    if (!kept.length && alone) continue
    if (kept.length < 2) return kept[0] && { selections: kept[0] }
    const alike = alikeFirst(definitions, read.unit, read.models, defaults, kept)
    if (alike) return { selections: alike }
    const each = kept.map((selections) => vsByKind(definitions, read.unit, read.models, joined(defaults, selections)))
    const guess = carrierGuess(definitions, read.unit, read.models, kept, each, under)
    if (guess || !alone) return guess
    // With no tree to read the list instead, a tie goes to the answer changing the fewest kinds of model, as a squad's
    // upgrades printed apart from its models go on one model, as an Outrider Sergeant's plasma pistol and thunder hammer.
    const start = vsByKind(definitions, read.unit, read.models, defaults)
    const differs = (left: Bag | undefined, right: Bag | undefined) =>
      [...new Set([...(left?.keys() ?? []), ...(right?.keys() ?? [])])].some((item) => (left?.get(item) ?? 0) !== (right?.get(item) ?? 0))
    const changed = each.map(
      (kinds) => [...new Set([...kinds.keys(), ...start.keys()])].filter((kind) => differs(kinds.get(kind), start.get(kind))).length,
    )
    const fewest = Math.min(...changed)
    const least = kept.filter((_, at) => changed[at] === fewest)
    return least.length === 1 ? { selections: least[0]! } : undefined
  }
  return undefined
}

/**
 * A delta's gains with only the losses the one way of gaining each implies, as a missile launcher that only replaces a
 * boltgun gives up one; undefined where a gain has more than one way, or the delta already says no more.
 */
function impliedDelta(delta: Bag, moves: readonly Move[]): Bag | undefined {
  const implied: Bag = new Map()
  // How many times each way is taken: one way can gain several items, as a storm shield with its thunder hammer.
  const taken = new Map<Move, number>()
  for (const [item, n] of delta) {
    if (n <= 0) continue
    add(implied, item, n)
    const ways = new Set(
      moves
        .filter(({ change }) => (change.get(item) ?? 0) > 0)
        .map(({ change }) => JSON.stringify([...change].filter(([, m]) => m < 0).toSorted(([left], [right]) => left.localeCompare(right)))),
    )
    const way = moves.find(({ change }) => (change.get(item) ?? 0) > 0)
    if (ways.size !== 1 || !way) return undefined
    taken.set(way, Math.max(taken.get(way) ?? 0, n / way.change.get(item)!))
  }
  for (const [way, times] of taken) for (const [lost, m] of way.change) if (m < 0) add(implied, lost, m * times)
  const changed = [...new Set([...delta.keys(), ...implied.keys()])].some((item) => (delta.get(item) ?? 0) !== (implied.get(item) ?? 0))
  return changed && [...implied].every(([item, n]) => n >= 0 || (delta.get(item) ?? 0) <= n) ? implied : undefined
}

/**
 * The VS Data Enhancements of the list's Detachments a printed name names. A list spelled in BSData's names names one by
 * the catalogue option VS Data files it under (`bsDataNamed`). VS Data names an upgrade with the "(Upgrade)" the print's
 * line loses to `upgradeName`, as its "Furious Assault (Upgrade)".
 */
function enhancementsNamed(
  loaded: VsLoaded,
  list: List,
  definitions: VsDataDefinitions,
  bsDataNamed: (bsDataId: string, name: string) => boolean,
  name: string,
) {
  const vsDetachments = new Set(list.detachmentIds.flatMap((detachment) => loaded.vsRoster?.detachments[detachment] ?? []))
  return [
    ...new Set(
      Object.entries(loaded.vsRoster?.enhancements ?? {}).flatMap(([key, enhancement]) =>
        vsDetachments.has(key.slice(0, key.indexOf('/'))) &&
        (same(upgradeName(definitions.get('enhancement', enhancement)?.name ?? '')) === same(name) ||
          bsDataNamed(key.slice(key.indexOf('/') + 1), name))
          ? [enhancement]
          : [],
      ),
    ),
  ]
}

/**
 * Models VS Data keeps apart under one name, as a Brôkhyr Iron-master's three E-COGs, spread over those kinds by each
 * one's bounds at the unit's size, where a list names them alike and `vsModels` gives them all to one.
 */
function alikeSpread(kinds: ReturnType<VsDataDefinitions['modelsOf']>, models: Counts, total: number): Counts {
  const spread: Record<string, number> = { ...models }
  for (const name of new Set(kinds.map((kind) => same(kind.name)))) {
    const alike = kinds.filter((kind) => same(kind.name) === name)
    if (alike.length < 2) continue
    const bounds = alike.map((kind) => ({ id: kind.id, ...(kind.data.bySize?.find((row) => row.size === total) ?? kind.data) }))
    let left = alike.reduce((sum, kind) => sum + (models[kind.id] ?? 0), 0)
    for (const { id, min } of bounds) {
      const least = Math.min(min, left)
      spread[id] = least
      left -= least
    }
    for (const { id, min, max } of bounds) {
      const more = Math.min(max - min, left)
      spread[id]! += more
      left -= more
    }
    if (left) return models
  }
  return spread
}

/**
 * The size of a unit whose lines name none of its models, which a datasheet of more than one size leaves open: the one
 * its points table charges what the list prints, else, as a catalogue tree reads one, its most numerous line, or one
 * where the official app prints it, since the app names the models of any unit of more than one.
 */
function sizeUnnamed(loaded: VsLoaded, list: List, entryId: string, unit: TextRosterUnit, sizes: readonly number[]) {
  const costs = vsMfmUnit(loaded.vsPoints, list.catalogueId, entryId, list.detachmentIds)?.pricing[0]?.costs ?? []
  const priced = [...new Set(costs.filter((cost) => cost.points === unit.points).map((cost) => cost.models))]
  if (priced.length === 1) return priced[0]!
  // A list printing no size fields the datasheet's own, its smallest.
  if (unit.defaultSize) return Math.min(...sizes)
  // As the tree's unit builder does, a size the list never states keeps within the datasheet's own.
  const guess = list.officialApp ? 1 : Math.max(1, ...unit.selections.map((selection) => selection.count))
  return Math.min(Math.max(guess, Math.min(...sizes)), Math.max(...sizes))
}

/**
 * What a text unit of a VS Data datasheet prints, in VS Data's terms: its models by their lines, its wargear by VS Data's
 * names and the reviewed spellings, and that wargear's distance from the datasheet's defaults. A pick's own models
 * (`fielding`) stand in for the ones the lines name where they number the same, since a list names alike models VS Data
 * keeps apart, as a Brôkhyr Iron-master's three E-COGs. Undefined in an earlier rules version, where a line names
 * nothing of the unit's, the print counts its models two ways, or `fielding` numbers others.
 */
export function vsPrintReading(
  loaded: VsLoaded,
  list: List,
  entryId: string,
  unit: TextRosterUnit,
  bsData?: BsDataNames,
  fielding?: Counts,
  { alone = false, leaveOut = false }: Reading = {},
) {
  const definitions = vsDefinitionsOf(loaded)
  const id = vsUnitIdOf(loaded, list.catalogueId, entryId)
  // An earlier rules version keeps reading through the catalogue until BSData leaves.
  if ((loaded.edition && !loaded.edition.default) || !definitions || !id || unit.unread?.length) return undefined
  const datasheet = definitions.get('unit', id)!
  const entry = bsData && inBook(bsData.maps.options, list.catalogueId, entryId)
  const map = entry?.unit === id ? entry : undefined
  const bsDataNamed = (bsDataId: string, name: string) => (bsData?.entryNames.get(bsDataId) ?? []).some((own) => same(own) === same(name))
  const kinds = definitions.modelsOf(id)
  // A model without a reviewed spelling matches none: a name in another script reads as no letters at all.
  const modelNamed = (name: string) =>
    kinds.find((model) => {
      const spelling = bsData && MODEL_SPELLINGS[model.id]
      return same(model.name) === same(name) || (!!spelling && same(spelling) === same(name))
    })
  // A line holding lines of its own is a model however the list names it (`modelCalled`); with no model of that name, it
  // is one printed by its loadout, as New Recruit's Chaos Terminator "Heavy weapon", whose kind only the wargear it
  // holds can say.
  const holders = new Set(unit.selections.flatMap((selection) => (selection.model ? [selection.model] : [])))
  const unitWords = wordsOf(datasheet.name)
  const plural = (name: string) => {
    const key = [...wordsOf(name)].join(' ')
    const found = kinds.filter((model) => [...wordsOf(model.name)].join(' ') === key)
    return found.length === 1 ? found[0] : undefined
  }
  // A line holding none names a model only with every word of its name, as an "Assault Terminator Sergeant" does, since
  // a line of wargear can share a word with one.
  const kindOf = (name: string) =>
    modelNamed(name) ?? (alone ? (plural(name) ?? modelCalled(kinds, unitWords, name, !holders.has(name))) : undefined)
  const pieces = piecesOf(definitions, id, alone)
  const keys = new Set([...pieces.keys()])
  // A model a list spelled in BSData's names prints by its loadout, as a Terminator with Ancient's Banner, is one of the
  // datasheet's frozen model entries the per-choice map translates.
  const mapModels = new Set(
    Object.keys(map?.choices ?? {}).flatMap((key) => {
      const option = key.slice(key.indexOf('|') + 1)
      return bsData?.maps.models.has(option) ? [option] : []
    }),
  )
  const allegiances = (datasheet.data.allegiances ?? []).flatMap((offer) =>
    offer.choices.map((choice) => [same(definitions.get('allegiance', choice)?.name ?? choice), choice] as const),
  )
  // An allegiance line names the allegiance as VS Data does, or ends with it, as a Mark of Khorne does.
  const allegianceNamed = (name: string) => allegiances.find(([named]) => same(name) === named || same(name).endsWith(named))?.[1]

  // A line can name two pieces in one, as a Brutalis Dreadnought's "Bolt Rifles and Brutalis Fists" or a Telemon's
  // "Dual Caestus Fists and 2 Twin Neutronium Cascade Projectors", where VS Data has each apart. One piece alone can carry
  // its own count too, as a Jakhal's "1 mauler chainblade" BSData names together with "7 chainblades".
  const piecesJoined = (name: string) => {
    let counted = false
    const parts = name.split(/\s+(?:and|&)\s+|\s*,\s*/i).map((part) => {
      const [, count, rest = part] = part.match(/^(\d+)x?\s+(.+)$/i) ?? []
      counted ||= count !== undefined
      return [pieces.get(lineKey(rest, keys, id)), Number(count ?? 1)] as const
    })
    if ((parts.length < 2 && !counted) || !parts.every(([piece]) => piece)) return undefined
    const bag: Bag = new Map()
    for (const [piece, count] of parts) for (const [item, n] of piece!) add(bag, item, n * count)
    return bag
  }
  const named = new Map<string, number>()
  let mapListed = 0
  let loadoutListed = 0
  // Where a list prints each model's wargear beneath it, a model line holding none carries what its model starts with,
  // as a Black Templars list's "5x Initiate"; one printing wargear apart from its models states it all.
  const bare = (name: string) => alone && holders.size > 0 && !holders.has(name)
  const bareModels: [(typeof kinds)[number], number][] = []
  // An official app export prints a model's wargear as lines of their own beneath it, as a Dishonoured's "Paired
  // manglers": the model line those lines follow carries them, not what its model starts with.
  let lastBare: (typeof bareModels)[number] | undefined
  // With `leaveOut`, a line naming nothing of the unit's is left out of the reading, for the import to say so.
  const leftOut: string[] = []
  const loadoutLines = new Set<string>()
  const lines: Line[] = []
  const target: Bag = new Map()
  const under = new Map<string, Bag>()
  const carried = new Set<string>()
  const enhancements: string[] = []
  let allegiance: string | undefined
  let warlord = unit.warlord
  for (const selection of unit.selections) {
    const [, special] = selection.name.match(ENHANCEMENT_LINE) ?? []
    // A Detachment's keyword the app prints as an Enhancement, as a Houndpack Lance's "Character", is the allegiance VS
    // Data gives it as: by its whole name, since an Enhancement can end with a god's, as an Eye of Tzeentch does.
    const keyword = special && alone ? allegiances.find(([god]) => same(special) === god)?.[1] : undefined
    if (keyword) {
      if (allegiance && allegiance !== keyword) return undefined
      allegiance = keyword
      continue
    }
    if (special) {
      enhancements.push(upgradeName(special).trim())
      continue
    }
    if (same(selection.name) === 'warlord') {
      warlord = true
      continue
    }
    const model = selection.model ? undefined : modelNamed(selection.name)
    if (model) {
      named.set(same(model.name), (named.get(same(model.name)) ?? 0) + selection.count)
      lastBare = bare(selection.name) ? [model, selection.count] : undefined
      if (lastBare) bareModels.push(lastBare)
      lines.push(selection)
      continue
    }
    // A line in another number than VS Data's reads as its piece only where it names none of the unit's models.
    const key = lineKey(selection.name, keys, id, !selection.model && kindOf(selection.name) !== undefined)
    // A line holding lines of its own is a model, whatever pieces its name joins, as a "Chainfist and combi-bolter".
    const piece = pieces.get(key) ?? (alone && !holders.has(selection.name) ? piecesJoined(selection.name) : undefined)
    // With `leaveOut`, a carried weapon whose carrier the unit doesn't hold names nothing of the unit's, so is left out.
    if (!piece && Object.hasOwn(CARRIED, key) && (!leaveOut || keys.has(CARRIED[key]!))) {
      carried.add(key)
      add(target, key, selection.count)
      continue
    }
    const sworn = piece ? undefined : allegianceNamed(selection.name)
    if (sworn) {
      if (allegiance && allegiance !== sworn) return undefined
      allegiance = sworn
      continue
    }
    if (!piece && !selection.model && [...mapModels].some((option) => bsDataNamed(option, selection.name))) {
      mapListed += selection.count
      lines.push(selection)
      continue
    }
    const called = piece || selection.model ? undefined : kindOf(selection.name)
    if (called) {
      named.set(same(called.name), (named.get(same(called.name)) ?? 0) + selection.count)
      lastBare = bare(selection.name) ? [called, selection.count] : undefined
      if (lastBare) bareModels.push(lastBare)
      lines.push(selection)
      continue
    }
    if (alone && !piece && !selection.model && holders.has(selection.name)) {
      loadoutListed += selection.count
      loadoutLines.add(selection.name)
      lines.push(selection)
      continue
    }
    // New Recruit prints an Enhancement as a line of its own, as a Castellan's "Imperium's Sword", or under its bearer.
    if (alone && !piece && enhancementsNamed(loaded, list, definitions, bsDataNamed, selection.name).length) {
      enhancements.push(selection.name)
      continue
    }
    if (!piece && leaveOut) {
      leftOut.push(selection.name)
      continue
    }
    if (!piece) return undefined
    lines.push(selection)
    if (lastBare && !selection.model) bareModels.splice(bareModels.indexOf(lastBare), 1)
    if (!selection.model) lastBare = undefined
    const kind = selection.model ? kindOf(selection.model) : undefined
    // A line a parser hung beneath another piece, as a Twin Multi-melta beneath a Twin Icarus Ironhail Heavy Stubber, is
    // a line of its own.
    const heldByPiece = alone && !!selection.model && pieces.has(lineKey(selection.model, keys, id))
    if (selection.model && !kind && !map && !loadoutLines.has(selection.model) && !heldByPiece) return undefined
    for (const [item, n] of piece) {
      add(target, item, n * selection.count)
      if (kind) add(under.get(same(kind.name)) ?? under.set(same(kind.name), new Map()).get(same(kind.name))!, item, n * selection.count)
    }
  }

  for (const [model, n] of bareModels) {
    const kind = under.get(same(model.name)) ?? under.set(same(model.name), new Map()).get(same(model.name))!
    for (const [wargear, m] of Object.entries(model.data.wargear)) {
      const items: Bag = new Map()
      leaves(definitions, wargear, m * n, items)
      for (const [item, count] of items) {
        add(target, item, count)
        add(kind, item, count)
      }
    }
  }
  // A weapon VS Data files as a profile of its carrier reads only beside as many of its carrier.
  withoutCarried(target, keys)
  if ([...carried].some((weapon) => target.has(weapon))) return undefined

  // A list that names none of the unit's models fields the one size its datasheet has; a stated count of one counts an
  // entry of any size, not its models.
  const listed = [...named.values()].reduce((sum, n) => sum + n, mapListed + loadoutListed)
  const sized = unit.models && unit.models > 1 ? unit.models : 0
  const fixed = kinds.every((model) => model.data.min === model.data.max && !model.data.bySize)
  if (listed && sized && listed !== sized) return undefined
  const total =
    listed ||
    sized ||
    (fixed
      ? kinds.reduce((sum, model) => sum + model.data.min, 0)
      : alone
        ? sizeUnnamed(loaded, list, entryId, unit, datasheet.data.sizes)
        : 0)
  const counted = total ? (fielding ?? vsModels(definitions, id, named, total)) : null
  const models = counted && alone && !fielding ? alikeSpread(kinds, counted, total) : counted
  if (!models || (fielding && Object.values(fielding).reduce((sum, n) => sum + n, 0) !== total)) return undefined
  const fielded = vsModelCount(definitions, id, models)
  const extra = withoutBsdataExtras(target, id, fielded.total, fielded.count)
  if (extra) for (const model of extra.models) under.get(same(model))?.delete(extra.item)
  const defaults = (datasheet.data.defaults ?? {}) as Selections
  // A unit whose list prints no wargear for it takes its datasheet's default wargear.
  const delta = new Map(target)
  if (target.size) for (const [item, n] of vsBag(definitions, id, models, defaults)) add(delta, item, -n)
  const moves = movesOf(definitions, id, defaults)
  // What VS Data's unit carries that no option takes away stays, whether or not the list prints it.
  const removable = new Set(moves.flatMap(({ change }) => [...change].flatMap(([item, n]) => (n < 0 ? [item] : []))))
  for (const [item, n] of [...delta]) if (n < 0 && !removable.has(item)) delta.delete(item)
  const unchanged = vsBag(definitions, id, models, defaults)
  return {
    definitions,
    id,
    map,
    bsDataNamed,
    models,
    lines,
    under,
    mapListed,
    defaults,
    delta,
    moves,
    enhancements,
    warlord,
    allegiance,
    leftOut,
    printsWargear: target.size > 0,
    /** What the list prints beyond `bag`, as positive counts, and what `bag` holds beyond the print, as negative ones. */
    apart: (bag: ReadonlyMap<string, number>) => {
      const left = new Map(delta)
      for (const [item, n] of bag) add(left, item, -n)
      for (const [item, n] of unchanged) add(left, item, n)
      return left
    },
  }
}

/**
 * A text unit of a datasheet the builder adds by VS Data in the current rules version, or of a unit only VS Data defines,
 * read straight into a VS pick: the print as `vsPrintReading` reads it. A list spelled in BSData's names (`bsData`) takes
 * the selections the frozen per-choice map gives its lines where they give the unit exactly what the list states; any
 * other takes the fewest selections VS Data's checker accepts that do, ties going to the one placing each piece on the
 * model the list prints it under. Undefined where the print does not read or the wargear reads more than one way.
 */
export function vsTextPick(
  loaded: VsLoaded,
  list: List,
  entryId: string,
  unit: TextRosterUnit,
  bsData?: BsDataNames,
  alone = false,
): VsPick | undefined {
  return textPick(loaded, list, entryId, unit, bsData, { alone })?.vs
}

/**
 * A text unit read as `vsTextPick` reads it, with each line naming nothing of the unit's and an Enhancement none of the
 * list's Detachments offers left out (`leftOut`, by the names the list prints), for a list no catalogue tree can read
 * instead. Undefined where what is left still does not read.
 */
export function vsTextPickLeavingOut(loaded: VsLoaded, list: List, entryId: string, unit: TextRosterUnit, bsData?: BsDataNames) {
  return textPick(loaded, list, entryId, unit, bsData, { alone: true, leaveOut: true })
}

function textPick(loaded: VsLoaded, list: List, entryId: string, unit: TextRosterUnit, bsData: BsDataNames | undefined, how: Reading) {
  const { leaveOut } = how
  const id = vsUnitIdOf(loaded, list.catalogueId, entryId)
  // As the builder adds them (`vsFirstPickOf`): a catalogue datasheet VS Data fields natively, or a unit only VS Data
  // defines, which no catalogue tree can read instead. `vsPrintReading` still leaves an earlier rules version to the catalogue.
  if (!id || !(isVsNative(loaded, id) || isVsOnlyEntry(entryId))) return undefined
  const reading = vsPrintReading(loaded, list, entryId, unit, bsData, undefined, how)
  if (!reading || reading.enhancements.length > 1) return undefined
  const { definitions, map, bsDataNamed, models, lines, under, mapListed, defaults, delta, moves, warlord } = reading
  const leftOut = [...reading.leftOut]
  let { allegiance } = reading
  const vsDetachments = new Set(list.detachmentIds.flatMap((detachment) => loaded.vsRoster?.detachments[detachment] ?? []))
  const [printed] = reading.enhancements
  const found = printed === undefined ? [] : enhancementsNamed(loaded, list, definitions, bsDataNamed, printed)
  if (printed !== undefined && found.length !== 1 && leaveOut) leftOut.push(printed)
  else if (printed !== undefined && found.length !== 1) return undefined
  const enhancement = found.length === 1 ? found[0] : undefined

  const read = { unit: id, models }
  // The list's army closes the options it gates, so a choice only an option of another army offers reads one way.
  const faction = vsArmyOf(loaded, list.catalogueId) ?? ''
  const valid = (selections: Selections) => !vsUnitProblems(definitions, { ...read, options: joined(defaults, selections) }, faction).length
  // A list spelled in BSData's names reads through the per-choice map first, where the map gives the unit exactly what
  // the list states; the fewest selections are found only where it does not.
  const mapped = map && bsData ? mappedSelections(map, bsData.entryNames, lines) : null
  const gives = (selections: Selections) => !reading.apart(vsBag(definitions, id, models, joined(defaults, selections))).size
  const byMap = mapped && gives(mapped.selections) && valid(mapped.selections) ? mapped : undefined
  // A model printed by its loadout states that wargear only through the map, so only the map reads it.
  if (mapListed && !byMap) return undefined
  if (byMap) allegiance ??= byMap.allegiance
  const solved = byMap ? undefined : fewestSelections(definitions, read, defaults, delta, moves, valid, under, how.alone)
  // With no tree to read it instead, a list that reads no other way and prints only what a model changed, as a Scout's
  // missile launcher without the boltguns of the Scouts beside him, reads as giving up only what its pieces replace.
  const implied = !byMap && !solved && how.alone ? impliedDelta(delta, moves) : undefined
  const retried = solved ?? (implied && fewestSelections(definitions, read, defaults, implied, moves, valid, under, true))
  // With no tree to read it instead, a list printing a loadout VS Data's current rules refuse, as more power fists than
  // a squad may now take, comes in as printed for the list check to refuse, where one reading gives exactly that; so does
  // one whose readings the rules accept tie, as a Harlequin Troupe's, which the player places in the builder instead.
  const fewest =
    retried ?? (!byMap && how.alone ? fewestSelections(definitions, read, defaults, delta, moves, () => true, under, true) : undefined)
  const chosen = byMap?.selections ?? fewest?.selections
  if (!chosen) return undefined

  const options: VsPick['options'] = {}
  for (const [option, picked] of Object.entries(joined(defaults, chosen))) {
    const held = Object.entries(picked).filter(([, n]) => n !== 0)
    if (held.length) options[option] = Object.fromEntries(held)
  }
  allegiance ??= vsSwornIn(loaded.vsRoster, entryId)
  const warlordModel = warlord ? vsCharacterOf(loaded, list.catalogueId, entryId, how.alone ? allegiance : undefined) : undefined
  if (warlord && !warlordModel) return undefined
  const vs: VsPick = {
    models,
    options,
    ...(enhancement ? { enhancement } : {}),
    ...(allegiance ? { allegiance } : {}),
    ...(warlordModel ? { warlord: warlordModel } : {}),
    ...(fewest?.guessed ? { carrierGuessed: fewest.guessed } : {}),
  }
  // VS Data's checker must accept its Enhancement, allegiance and Warlord in the list's Detachments.
  const said = (candidate: VsRosterUnit) =>
    new Set(
      checkVsRoster(definitions, { faction, detachments: [...vsDetachments], units: [candidate] })
        .filter((problem) => problem.unit === 0)
        .map((problem) => problem.message),
    )
  const bare = said({ unit: id, models, options })
  const refused = (candidate: VsPick) => [...said({ unit: id, ...candidate })].some((message) => !bare.has(message))
  if (!refused(vs)) return { vs, leftOut }
  // An Enhancement the checker refuses the unit, as an earlier release's on a datasheet it now leaves out, is left out.
  const { enhancement: refusedEnhancement, ...without } = vs
  if (!leaveOut || !refusedEnhancement || refused(without)) return undefined
  return { vs: without, leftOut: [...leftOut, printed!] }
}

/**
 * Where a VS pick parts from what a list spelled in the app's names prints, in VS Data's names: the printed pieces it
 * lacks, and what it holds of every piece the two differ on. A NewRecruit list, read in BSData's names (`bsData`), leaves
 * out wargear a model always carries, so of it only the printed pieces the pick lacks are said. Undefined where they
 * agree, the print does not read or prints no wargear, or the pick fields another number of models than the list prints.
 */
export function printedWargearNote(
  loaded: VsLoaded,
  list: List,
  unit: TextRosterUnit,
  pick: RosterPick,
  bsData?: BsDataNames,
  alone = false,
): UnplacedChoice | undefined {
  if (!pick.vs) return undefined
  const reading = vsPrintReading(loaded, list, pick.entryId, unit, bsData, pick.vs.models, { alone })
  if (!reading?.printsWargear) return undefined
  const { definitions, id, models } = reading
  const held = vsBag(definitions, id, models, pick.vs.options)
  const apart = reading.apart(held)
  if (!apart.size) return undefined
  const names = new Map<string, string>()
  for (const wargear of wargearIdsOf(definitions, id)) {
    const name = definitions.get('wargear', wargear)?.name
    if (name) names.set(wargearKey(name).replace(ARTICLE, ''), name)
  }
  const counted = (items: readonly string[], count: (item: string) => number) =>
    items
      .map((item) => [count(item), names.get(item) ?? item] as const)
      .toSorted(([, a], [, b]) => a.localeCompare(b))
      .map(([n, name]) => `${n}x ${name}`)
      .join(', ')
  const lacking = [...apart].flatMap(([item, n]) => (n > 0 ? [item] : []))
  if (bsData && !lacking.length) return undefined
  const holding = counted(
    (bsData ? lacking : [...apart.keys()]).filter((item) => held.has(item)),
    (item) => held.get(item)!,
  )
  if (!lacking.length) return { name: 'Wargear', reason: `it came in with ${holding}, which the list does not print` }
  return {
    name: counted(lacking, (item) => (held.get(item) ?? 0) + apart.get(item)!),
    reason: holding ? `it came in as ${holding}` : 'it came in without it',
  }
}
