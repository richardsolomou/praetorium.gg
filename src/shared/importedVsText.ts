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
import { ARTICLE, CARRIED, leaves, vsKeySpelling, vsModelCount, withoutBsdataExtras, withoutCarried } from './wargearSpellings'
import { inBook, isVsOnlyEntry } from './vsDataPoints'

type List = { catalogueId: string; detachmentIds: readonly string[] }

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
function piecesOf(definitions: VsDataDefinitions, unit: string) {
  const pieces = new Map<string, Bag | null>()
  for (const id of wargearIdsOf(definitions, unit)) {
    const name = definitions.get('wargear', id)?.name
    if (!name) continue
    const bag: Bag = new Map()
    leaves(definitions, id, 1, bag)
    const key = wargearKey(name)
    const other = pieces.get(key)
    // Two pieces named alike that hold different items name neither.
    pieces.set(
      key,
      other === undefined || (other && other.size === bag.size && [...bag].every(([item, n]) => other.get(item) === n)) ? bag : null,
    )
  }
  return pieces
}

const isCharacter = (keywords: readonly string[] | undefined) => keywords?.some((keyword) => keyword.toUpperCase() === 'CHARACTER')

/**
 * The model a VS pick read from text holds its Warlord on, where its unit or one of its models is a Character, as VS
 * Data's checker reads it; undefined where none is.
 */
export function vsCharacterOf(loaded: VsLoaded, catalogueId: string, entryId: string) {
  const definitions = vsDefinitionsOf(loaded)
  const id = vsUnitIdOf(loaded, catalogueId, entryId)
  const character =
    id &&
    definitions &&
    (isCharacter(definitions.get('unit', id)?.data.keywords) || definitions.modelsOf(id).some((model) => isCharacter(model.data.keywords)))
  return character ? vsWarlordOf(loaded, catalogueId, entryId) : undefined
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
    if (kept.length < 2) return kept[0] && { selections: kept[0] }
    const alike = alikeFirst(definitions, read.unit, read.models, defaults, kept)
    if (alike) return { selections: alike }
    const each = kept.map((selections) => vsByKind(definitions, read.unit, read.models, joined(defaults, selections)))
    return carrierGuess(definitions, read.unit, read.models, kept, each, under)
  }
  return undefined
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
  const pieces = piecesOf(definitions, id)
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

  const named = new Map<string, number>()
  let mapListed = 0
  const lines: Line[] = []
  const target: Bag = new Map()
  const under = new Map<string, Bag>()
  const carried = new Set<string>()
  const enhancements: string[] = []
  let allegiance: string | undefined
  let warlord = unit.warlord
  for (const selection of unit.selections) {
    const [, special] = selection.name.match(ENHANCEMENT_LINE) ?? []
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
      lines.push(selection)
      continue
    }
    const key = vsKeySpelling(wargearKey(selection.name), keys, id)
    const piece = pieces.get(key)
    if (!piece && Object.hasOwn(CARRIED, key)) {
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
    if (!piece) return undefined
    lines.push(selection)
    const kind = selection.model ? modelNamed(selection.model) : undefined
    if (selection.model && !kind && !map) return undefined
    for (const [item, n] of piece) {
      add(target, item, n * selection.count)
      if (kind) add(under.get(same(kind.name)) ?? under.set(same(kind.name), new Map()).get(same(kind.name))!, item, n * selection.count)
    }
  }

  // A weapon VS Data files as a profile of its carrier reads only beside as many of its carrier.
  withoutCarried(target, keys)
  if ([...carried].some((weapon) => target.has(weapon))) return undefined

  // A list that names none of the unit's models fields the one size its datasheet has; a stated count of one counts an
  // entry of any size, not its models.
  const listed = [...named.values()].reduce((sum, n) => sum + n, mapListed)
  const sized = unit.models && unit.models > 1 ? unit.models : 0
  const fixed = kinds.every((model) => model.data.min === model.data.max && !model.data.bySize)
  if (listed && sized && listed !== sized) return undefined
  const total = listed || sized || (fixed ? kinds.reduce((sum, model) => sum + model.data.min, 0) : 0)
  const models = total ? (fielding ?? vsModels(definitions, id, named, total)) : null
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
export function vsTextPick(loaded: VsLoaded, list: List, entryId: string, unit: TextRosterUnit, bsData?: BsDataNames): VsPick | undefined {
  const id = vsUnitIdOf(loaded, list.catalogueId, entryId)
  // As the builder adds them (`vsFirstPickOf`): a catalogue datasheet VS Data fields natively, or a unit only VS Data
  // defines, which no catalogue tree can read instead. `vsPrintReading` still leaves an earlier rules version to the catalogue.
  if (!id || !(isVsNative(loaded, id) || isVsOnlyEntry(entryId))) return undefined
  const reading = vsPrintReading(loaded, list, entryId, unit, bsData)
  if (!reading || reading.enhancements.length > 1) return undefined
  const { definitions, map, bsDataNamed, models, lines, under, mapListed, defaults, delta, moves, warlord } = reading
  let { allegiance } = reading
  const vsDetachments = new Set(list.detachmentIds.flatMap((detachment) => loaded.vsRoster?.detachments[detachment] ?? []))
  // A list spelled in BSData's names names an Enhancement by the catalogue option VS Data files it under. VS Data names
  // an upgrade with the "(Upgrade)" the print's line loses to `upgradeName`, as its "Furious Assault (Upgrade)".
  const enhancementsNamed = (name: string) => [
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
  const [special] = reading.enhancements
  const found = special === undefined ? [] : enhancementsNamed(special)
  if (special !== undefined && found.length !== 1) return undefined
  const enhancement = found[0]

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
  const fewest = byMap ? undefined : fewestSelections(definitions, read, defaults, delta, moves, valid, under)
  const chosen = byMap?.selections ?? fewest?.selections
  if (!chosen) return undefined

  const options: VsPick['options'] = {}
  for (const [option, picked] of Object.entries(joined(defaults, chosen))) {
    const held = Object.entries(picked).filter(([, n]) => n !== 0)
    if (held.length) options[option] = Object.fromEntries(held)
  }
  allegiance ??= vsSwornIn(loaded.vsRoster, entryId)
  const warlordModel = warlord ? vsCharacterOf(loaded, list.catalogueId, entryId) : undefined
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
  if ([...said({ unit: id, ...vs })].some((message) => !bare.has(message))) return undefined
  return vs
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
): UnplacedChoice | undefined {
  if (!pick.vs) return undefined
  const reading = vsPrintReading(loaded, list, pick.entryId, unit, bsData, pick.vs.models)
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
