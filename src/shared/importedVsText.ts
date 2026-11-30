import type { LegacyOptions } from '../core/legacyIds'
import type { VsPick } from '../core/roster'
import type { TextRosterUnit } from '../core/textRoster'
import type { Counts, VsDataDefinitions } from '../core/vsDataConstruction'
import { unitCostRows } from '../core/vsDataPoints'
import { checkVsRoster, priceVsRoster, type VsRosterUnit } from '../core/vsDataRoster'
import { vsUnitProblems } from '../core/vsDataUnit'
import { wargearKey } from '../core/wargearNames'
import type { VsLoaded } from './vsLoaded'
import { type ImportVsMaps, vsModels, vsWarlordOf } from './importedVsPicks'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { same } from './vsDataModelNames'
import { isVsNative } from './vsDataPicks'
import { vsSwornIn } from './vsDataShell'
import { add, type Bag, joined, KEPT, type Move, movesOf, partsOf, type Selections, sorted, vsBag } from './vsDataSolver'
import { leaves, vsKeySpelling } from './wargearSpellings'
import { inBook } from './vsDataPoints'

type List = { catalogueId: string; detachmentIds: readonly string[] }

/** An Enhancement or upgrade line, as the official app prints it. */
const ENHANCEMENT_LINE = /^(?:Enhancements?|Upgrade):\s*(.+)$/i
/** An Enhancement's name without the marks lists print beside it; official-app data before v995 spells one "(Upgarde)". */
export const upgradeName = (name: string) => name.replace(/(?:\s+\((?:one per army|Upgrade|Upgarde)\))+$/i, '')

/** Each name a VS Data unit's wargear goes by, combined wargear's own included, as the items `leaves` gives it. */
function piecesOf(definitions: VsDataDefinitions, unit: string) {
  const ids = new Set([
    ...definitions.modelsOf(unit).flatMap((model) => Object.keys(model.data.wargear)),
    ...Object.keys(definitions.get('unit', unit)?.data.wargear ?? {}),
    ...definitions.optionsOf(unit).flatMap((option) => [...option.data.choices, ...Object.keys(option.data.replaces ?? {})]),
  ])
  for (const id of ids) for (const part of Object.keys(definitions.get('wargear', id)?.data.includes ?? {})) ids.add(part)
  const pieces = new Map<string, Bag | null>()
  for (const id of ids) {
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

/** Each item a VS Data unit carries by the kind of model carrying it, models named alike as one kind, `''` for the unit. */
function vsByKind(definitions: VsDataDefinitions, unit: string, models: Counts, selections: Selections) {
  const kinds = new Map<string, Bag>()
  const into = (kind: string) => kinds.get(kind) ?? kinds.set(kind, new Map()).get(kind)!
  const kindOf = (model: string | undefined) => (model ? same(definitions.get('model', model)?.name ?? model) : '')
  for (const model of definitions.modelsOf(unit))
    for (const [id, n] of Object.entries(model.data.wargear)) leaves(definitions, id, n * (models[model.id] ?? 0), into(kindOf(model.id)))
  for (const [id, n] of Object.entries(definitions.get('unit', unit)?.data.wargear ?? {})) leaves(definitions, id, n, into(''))
  for (const [optionId, chosen] of Object.entries(selections)) {
    const option = definitions.get('roster-option', optionId)
    const bag = into(kindOf(option?.data.carrier))
    for (const [choice, n] of Object.entries(chosen)) {
      leaves(definitions, choice, n, bag)
      for (const [id, m] of Object.entries(option?.data.replaces ?? {})) leaves(definitions, id, -m * n, bag)
    }
  }
  return kinds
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
 * (`under`). Undefined where none is accepted, a tie stays or the search was cut short.
 */
function fewestSelections(
  definitions: VsDataDefinitions,
  read: Required<Pick<VsRosterUnit, 'unit' | 'models'>>,
  defaults: Selections,
  delta: Bag,
  moves: Move[],
  valid: (selections: Selections) => boolean,
  under: ReadonlyMap<string, Bag>,
) {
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
    return kept.length === 1 ? kept[0] : undefined
  }
  return undefined
}

/**
 * A text unit of a datasheet the builder adds by VS Data in the current rules version, read straight into a VS pick: its
 * models by their lines, its wargear by VS Data's names and the reviewed spellings. A list spelled in BSData's names
 * (`bsData`) takes the selections the frozen per-choice map gives its lines where they give the unit exactly what the
 * list states; any other takes the fewest selections VS Data's checker accepts that do, ties going to the one placing
 * each piece on the model the list prints it under. Undefined where a line names nothing of the unit's or the wargear
 * reads more than one way. `copy` is the unit's place among the list's units of its datasheet, which prices it.
 */
export function vsTextPick(
  loaded: VsLoaded,
  list: List,
  entryId: string,
  unit: TextRosterUnit,
  bsData?: BsDataNames,
  copy = 1,
): VsPick | undefined {
  const definitions = vsDefinitionsOf(loaded)
  const id = vsUnitIdOf(loaded, list.catalogueId, entryId)
  // An earlier rules version keeps reading through the catalogue until BSData leaves.
  if ((loaded.edition && !loaded.edition.default) || !definitions || !id || !isVsNative(loaded, id) || unit.unread?.length) return undefined
  const datasheet = definitions.get('unit', id)!
  const entry = bsData && inBook(bsData.maps.options, list.catalogueId, entryId)
  const map = entry?.unit === id ? entry : undefined
  const bsDataNamed = (bsDataId: string, name: string) => (bsData?.entryNames.get(bsDataId) ?? []).some((own) => same(own) === same(name))
  const kinds = definitions.modelsOf(id)
  const modelNamed = (name: string) => kinds.find((model) => same(model.name) === same(name))
  const pieces = piecesOf(definitions, id)
  const keys = new Set([...pieces.keys()])
  const vsDetachments = new Set(list.detachmentIds.flatMap((detachment) => loaded.vsRoster?.detachments[detachment] ?? []))
  // A list spelled in BSData's names names an Enhancement by the catalogue option VS Data files it under.
  const enhancementsNamed = (name: string) => [
    ...new Set(
      Object.entries(loaded.vsRoster?.enhancements ?? {}).flatMap(([key, enhancement]) =>
        vsDetachments.has(key.slice(0, key.indexOf('/'))) &&
        (same(definitions.get('enhancement', enhancement)?.name ?? '') === same(name) || bsDataNamed(key.slice(key.indexOf('/') + 1), name))
          ? [enhancement]
          : [],
      ),
    ),
  ]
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
  let enhancement: string | undefined
  let allegiance: string | undefined
  let warlord = unit.warlord
  for (const selection of unit.selections) {
    const [, special] = selection.name.match(ENHANCEMENT_LINE) ?? []
    if (special) {
      const found = enhancementsNamed(upgradeName(special).trim())
      if (found.length !== 1 || enhancement) return undefined
      enhancement = found[0]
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
    const piece = pieces.get(vsKeySpelling(wargearKey(selection.name), keys))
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

  // A list that names none of the unit's models fields the one size its datasheet has; a stated count of one counts an
  // entry of any size, not its models.
  const listed = [...named.values()].reduce((sum, n) => sum + n, mapListed)
  const sized = unit.models && unit.models > 1 ? unit.models : 0
  const fixed = kinds.every((model) => model.data.min === model.data.max && !model.data.bySize)
  if (listed && sized && listed !== sized) return undefined
  const faction = loaded.vsRoster?.books[list.catalogueId.slice(list.catalogueId.indexOf('~') + 1)] ?? ''
  /** The unit read at `total` models: its wargear, Enhancement, allegiance and Warlord, as VS Data's checker accepts them. */
  const pickOf = (total: number): VsPick | undefined => {
    const models = vsModels(definitions, id, named, total)
    if (!models) return undefined
    const defaults = (datasheet.data.defaults ?? {}) as Selections
    // A unit whose list prints no wargear for it takes its datasheet's default wargear.
    const delta = new Map(target)
    if (target.size) for (const [item, n] of vsBag(definitions, id, models, defaults)) add(delta, item, -n)
    const moves = movesOf(definitions, id, defaults)
    // What VS Data's unit carries that no option takes away stays, whether or not the list prints it.
    const removable = new Set(moves.flatMap(({ change }) => [...change].flatMap(([item, n]) => (n < 0 ? [item] : []))))
    for (const [item, n] of [...delta]) if (n < 0 && !removable.has(item)) delta.delete(item)

    const read = { unit: id, models }
    const valid = (selections: Selections) => !vsUnitProblems(definitions, { ...read, options: joined(defaults, selections) }).length
    // A list spelled in BSData's names reads through the per-choice map first, where the map gives the unit exactly what
    // the list states; the fewest selections are found only where it does not.
    const mapped = map && bsData ? mappedSelections(map, bsData.entryNames, lines) : null
    const unchanged = vsBag(definitions, id, models, defaults)
    const gives = (selections: Selections) => {
      const left = new Map(delta)
      for (const [item, n] of vsBag(definitions, id, models, joined(defaults, selections))) add(left, item, -n)
      for (const [item, n] of unchanged) add(left, item, n)
      return !left.size
    }
    const byMap = mapped && gives(mapped.selections) && valid(mapped.selections) ? mapped : undefined
    // A model printed by its loadout states that wargear only through the map, so only the map reads it.
    if (mapListed && !byMap) return undefined
    let sworn = allegiance
    if (byMap) sworn ??= byMap.allegiance
    const chosen = byMap?.selections ?? fewestSelections(definitions, read, defaults, delta, moves, valid, under)
    if (!chosen) return undefined

    const options: VsPick['options'] = {}
    for (const [option, picked] of Object.entries(joined(defaults, chosen))) {
      const held = Object.entries(picked).filter(([, n]) => n !== 0)
      if (held.length) options[option] = Object.fromEntries(held)
    }
    sworn ??= vsSwornIn(loaded.vsRoster, entryId)
    const warlordModel = warlord ? vsCharacterOf(loaded, list.catalogueId, entryId) : undefined
    if (warlord && !warlordModel) return undefined
    const vs: VsPick = {
      models,
      options,
      ...(enhancement ? { enhancement } : {}),
      ...(sworn ? { allegiance: sworn } : {}),
      ...(warlordModel ? { warlord: warlordModel } : {}),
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

  const stated = listed || sized || (fixed ? kinds.reduce((sum, model) => sum + model.data.min, 0) : 0)
  if (stated) return pickOf(stated)
  // Otherwise the unit is the one size its printed points price at, Enhancement and priced wargear included, at its
  // place among the list's copies; failing that, the size its largest counted line states.
  const priced =
    unit.points === undefined
      ? []
      : [...new Set((unitCostRows(definitions.points, datasheet.data.faction, id, copy) ?? []).map((row) => row.models))].flatMap(
          (size) => {
            const pick = pickOf(size)
            if (!pick) return []
            const earlier: VsRosterUnit[] = Array.from({ length: copy - 1 }, () => ({ unit: id, models: pick.models }))
            const price = priceVsRoster(definitions, {
              faction,
              detachments: [...vsDetachments],
              units: [...earlier, { unit: id, ...pick }],
            })
            const own = price.units.at(-1)!
            return !own.unpriced.length && own.points === unit.points ? [pick] : []
          },
        )
  if (priced.length === 1) return priced[0]
  const largest = Math.max(0, ...lines.map((line) => line.count))
  return largest ? pickOf(largest) : undefined
}
