import { remember } from '../core/collections'
import type { LegacyOptions } from '../core/legacyIds'
import type { RosterPick, VsPick } from '../core/roster'
import type { TextRosterUnit } from '../core/textRoster'
import type { Counts, VsDataDefinitions } from '../core/vsDataConstruction'
import { checkVsRoster, modelBounds, type VsRosterUnit } from '../core/vsDataRoster'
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
import { alikeFirst, type Bag, byId, joined, KEPT, type Move, movesOf, partsOf, type Selections, sorted, vsByKind } from './vsDataSolver'
import {
  add,
  ARTICLE,
  CARRIED,
  leaves,
  vsBag,
  vsKeySpelling,
  vsModelCount,
  vsNumberSpelling,
  withoutBsdataExtras,
  withoutCarried,
} from './wargearSpellings'
import { inBook, isVsOnlyEntry, vsMfmUnit } from './vsDataPoints'

type List = { catalogueId: string; detachmentIds: readonly string[]; officialApp?: boolean }
/**
 * `alone` where no catalogue tree reads the list instead, `leaveOut` where a line naming nothing of
 * the unit's is left out rather than refused, and `size` where no line names the unit's models.
 */
type Reading = { alone?: boolean; leaveOut?: boolean; size?: number }

const ENHANCEMENT_LINE = /^(?:Enhancements?|Upgrade):\s*(.+)$/i
/** Official-app data before v995 spells one mark "(Upgarde)". */
export const upgradeName = (name: string) => name.replace(/(?:\s+\((?:one per army|Upgrade|Upgarde)\))+$/i, '')

function wargearIdsOf(definitions: VsDataDefinitions, unit: string) {
  const ids = new Set([
    ...definitions.modelsOf(unit).flatMap((model) => Object.keys(model.data.wargear)),
    ...Object.keys(definitions.get('unit', unit)?.data.wargear ?? {}),
    ...definitions.optionsOf(unit).flatMap((option) => [...option.data.choices, ...Object.keys(option.data.replaces ?? {})]),
  ])
  for (const id of ids) for (const part of Object.keys(definitions.get('wargear', id)?.data.includes ?? {})) ids.add(part)
  return ids
}

function piecesOf(definitions: VsDataDefinitions, unit: string, alone: boolean) {
  const pieces = new Map<string, Bag | null>()
  for (const id of wargearIdsOf(definitions, unit)) {
    const name = definitions.get('wargear', id)?.name
    if (!name) continue
    const bag: Bag = new Map()
    leaves(definitions, id, 1, bag)
    // `vsKeySpelling` drops a line's article, as the app's "The Axe Mortalis".
    const key = alone ? wargearKey(name).replace(ARTICLE, '') : wargearKey(name)
    const other = pieces.get(key)
    // Two pieces named alike that hold different items name neither.
    pieces.set(
      key,
      other === undefined || (other && other.size === bag.size && [...bag].every(([item, n]) => other.get(item) === n)) ? bag : null,
    )
  }
  // The official app names a datasheet's one plain melee weapon "Close combat weapon", as a
  // Prosecutor's Gun Stock.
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
    // New Recruit prints a lone model's several melee weapons as one, as Lady Malys' blade and fan
    // are her "Melee Weapons".
    if (started.size > 1 && definitions.modelsOf(unit).length === 1) {
      const bag: Bag = new Map()
      for (const id of started) leaves(definitions, id, 1, bag)
      pieces.set(wargearKey('Melee weapons'), bag)
    }
  }
  return pieces
}
const GENERIC_MELEE = wargearKey('Close combat weapon')

/** For lines a list joins or cuts; undefined where VS Data holds no such datasheet. */
export function vsNamesOf(loaded: VsLoaded, catalogueId: string, entryId: string) {
  const definitions = vsDefinitionsOf(loaded)
  const id = definitions && vsUnitIdOf(loaded, catalogueId, entryId)
  if (!definitions || !id) return undefined
  const pieces = piecesOf(definitions, id, true)
  const keys = new Set(pieces.keys())
  const models = new Set(definitions.modelsOf(id).map((model) => same(model.name)))
  return (name: string) =>
    !!pieces.get(lineKey(name, keys, id)) || !!pieces.get(lineKey(name.match(COUNTED)?.[2] ?? name, keys, id)) || models.has(same(name))
}

/**
 * By its reviewed spelling (`vsKeySpelling`), else in the other number (`vsNumberSpelling`) unless
 * `model` says the line names a model.
 */
function lineKey(name: string, keys: ReadonlySet<string>, unit: string, model = false) {
  const spelled = vsKeySpelling(wargearKey(name), keys, unit)
  // A piece VS Data names with "and" can be printed with an ampersand, as a Raider's "Bladevanes &
  // chainsnares".
  const key = keys.has(spelled) || !name.includes('&') ? spelled : vsKeySpelling(wargearKey(name.replaceAll('&', ' and ')), keys, unit)
  return keys.has(key) || model ? key : (vsNumberSpelling(key, keys) ?? key)
}

/**
 * New Recruit prints a model by its loadout alone, as "Chainfist and combi-bolter", which is read
 * as the squad's trooper only where one line joins pieces and the lines make up the stated size.
 */
export function withLoadoutModels(loaded: VsLoaded, catalogueId: string, entryId: string, unit: TextRosterUnit): TextRosterUnit {
  const definitions = vsDefinitionsOf(loaded)
  const id = definitions && vsUnitIdOf(loaded, catalogueId, entryId)
  if (!definitions || !id || !unit.models || unit.models < 2 || unit.selections.some((selection) => selection.model)) return unit
  const kinds = definitions.modelsOf(id)
  const [trooper, ...others] = kinds.filter((model) => model.data.min !== model.data.max)
  if (!trooper || others.length) return unit
  const pieces = piecesOf(definitions, id, true)
  const keys = new Set(pieces.keys())
  const names = new Set(kinds.map((model) => same(model.name)))
  const isPiece = (name: string) => !!pieces.get(lineKey(name, keys, id))
  const joins = (name: string) => name.split(/\s+(?:and|&)\s+/i).length > 1 && name.split(/\s+(?:and|&)\s+/i).every(isPiece)
  const loadouts = unit.selections.filter(
    ({ name }) => !names.has(same(name)) && !isPiece(name) && !ENHANCEMENT_LINE.test(name) && same(name) !== 'warlord',
  )
  const models = [...unit.selections.filter(({ name }) => names.has(same(name))), ...loadouts]
  if (!loadouts.some(({ name }) => joins(name)) || models.reduce((sum, { count }) => sum + count, 0) !== unit.models) return unit
  return {
    ...unit,
    selections: unit.selections.map((selection) =>
      loadouts.includes(selection) ? { ...selection, name: `${trooper.name} with ${selection.name}` } : selection,
    ),
  }
}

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

/** As a Defiler's "Two excruciator cannons". */
export const COUNTED = /^(\d+|two|three|four)x?\s+(.+)$/i
const COUNT_WORDS: Readonly<Record<string, number>> = { two: 2, three: 3, four: 4 }
export const countOf = (count: string) => COUNT_WORDS[count.toLowerCase()] ?? Number(count)

const isCharacter = (keywords: readonly string[] | undefined) => keywords?.some((keyword) => keyword.toUpperCase() === 'CHARACTER')

/**
 * Its unit or model is a Character, or its `allegiance` makes it one, as a Houndpack Lance's War
 * Dog.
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

/** Drops a doubled letter too, which lists spell apart from VS Data, as Heliarch for Helliarch. */
const singular = (word: string) => word.replace(/men$/, 'man').replace(/ies$/, 'y').replace(/[sz]$/, '').replace(/(.)\1/g, '$1')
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
 * Scores each model by the words shared less the words only its name holds, its unit's own aside,
 * as for "Kabalite Warrior with Dark Lance"; `whole` needs every word of the model's, and a tie
 * names none.
 */
function modelCalled<T extends { name: string }>(kinds: readonly T[], unitWords: ReadonlySet<string>, name: string, whole: boolean) {
  const named = wordsOf(name)
  // A model VS Data names by its loadout, as a "Company Veteran with Heavy Bolter", is named by
  // what comes before it.
  const own = (model: T) => wordsOf(model.name.split(/\s+with\s+/i)[0]!)
  const shared = (model: T) => [...own(model)].filter((word) => named.has(word)).length
  const score = (model: T) => shared(model) - [...own(model)].filter((word) => !named.has(word) && !unitWords.has(word)).length
  const sharing = kinds.filter((model) => shared(model) > 0 && (!whole || shared(model) === own(model).size))
  const best = Math.max(...sharing.map(score))
  const found = sharing.filter((model) => score(model) === best)
  return found.length === 1 ? found[0] : undefined
}

/** Read without a pattern that a line of brackets could make backtrack. */
export const bracketed = (name: string) => (name.includes('(') && name.endsWith(')') ? name.slice(name.indexOf('(') + 1, -1) : undefined)
/** As "Player" of a "Player with Fusion Pistol" or "Player (Fusion Pistol)". */
const headOf = (name: string) => name.split(/\s(?:with\s|w\/)|\(/i)[0]!.trimEnd()
const calledAlike = (one: string, other: string) => same(headOf(one)) === same(headOf(other))
/** As the "Fusion Pistol" of a "Player with Fusion Pistol". */
const loadoutOf = (name: string) => name.match(/\s(?:with\s|w\/)(.+)$/i)?.[1]?.trim() ?? bracketed(name)

/**
 * Tries the one model holding every word of the line's ("Justicar") or every word its datasheet
 * lacks ("Chaos Terminator"), then several alike whose fixed numbers `count` covers ("Company
 * Veterans"), then a sole kind by its datasheet's name ("Aquilon Terminator").
 */
function modelsShortNamed<T extends { name: string; data: { min: number; max: number } }>(
  kinds: readonly T[],
  unitWords: ReadonlySet<string>,
  taken: ReadonlyMap<T, string>,
  name: string,
  count: number,
) {
  const head = [...wordsOf(headOf(name))]
  if (!head.length) return []
  const free = kinds
    .filter((model) => calledAlike(taken.get(model) ?? name, name))
    .map((model) => ({ model, own: wordsOf(headOf(model.name)) }))
  const holding = free.filter(({ own }) => head.every((word) => own.has(word))).map(({ model }) => model)
  if (holding.length === 1) return holding
  if (!holding.length) {
    if (kinds.length === 1 && head.every((word) => unitWords.has(word))) return kinds
    const sharing = free.filter(
      ({ own }) => head.some((word) => own.has(word)) && head.every((word) => own.has(word) || unitWords.has(word)),
    )
    return sharing.length === 1 ? [sharing[0]!.model] : []
  }
  const alike = new Set(holding.map((model) => same(headOf(model.name)))).size === 1
  const fixed = holding.every((model) => model.data.min === model.data.max)
  return alike && fixed && holding.reduce((sum, model) => sum + model.data.min, 0) === count ? holding : []
}

/**
 * A model printed beneath another's line stands on its own, as a Command Squad's "Tempestor Prime";
 * a line heading only model lines, as ListForge's "1 mauler chainblade, 7 chainblades", names none.
 */
function unnested(selections: TextRosterUnit['selections'], isModel: (name: string) => boolean) {
  const lines: TextRosterUnit['selections'] = []
  let beneath: { holder: string; model: string } | undefined
  for (const [at, selection] of selections.entries()) {
    if (selection.model === undefined) {
      beneath = undefined
      const next = selections[at + 1]
      const heads = next?.model === selection.name && next.name !== selection.name && isModel(next.name) && !isModel(selection.name)
      if (!heads) lines.push(selection)
    } else if (selection.name !== selection.model && isModel(selection.name)) {
      beneath = { holder: selection.model, model: selection.name }
      lines.push({ name: selection.name, count: selection.count })
    } else lines.push(beneath?.holder === selection.model ? { ...selection, model: beneath.model } : selection)
  }
  return lines
}

/**
 * Moves always-fielded models a list names by another's name, as ten "Possessed" that are nine and
 * their Champion, from the one kind printed past its most by exactly as many.
 */
function withFixedModels(kinds: ReturnType<VsDataDefinitions['modelsOf']>, models: Counts, total: number): Counts {
  const bounds = kinds.map((kind) => ({ id: kind.id, ...modelBounds(kind.data, total) }))
  const missing = bounds.filter(({ id, min, max }) => min === max && min > 0 && !models[id])
  const over = bounds.filter(({ id, max }) => (models[id] ?? 0) > max)
  const short = missing.reduce((sum, { min }) => sum + min, 0)
  const [from] = over
  if (!short || over.length !== 1 || !from || models[from.id]! - from.max !== short) return models
  return { ...models, [from.id]: from.max, ...Object.fromEntries(missing.map(({ id, min }) => [id, min])) }
}

/**
 * A kind that starts with wargear no other carries is counted by it, as a Victrix Honour Guard's
 * Blades of Honour say its Chapter Champion, and the one kind left takes the rest.
 */
function modelsByWargear(
  kinds: ReturnType<VsDataDefinitions['modelsOf']>,
  total: number,
  printed: (kind: (typeof kinds)[number]) => readonly number[],
): Counts | null {
  const bounds = kinds.map((kind) => ({
    id: kind.id,
    told: printed(kind),
    ...modelBounds(kind.data, total),
  }))
  const untold = bounds.filter(({ told, min, max }) => !told.length && min !== max)
  const [rest] = untold
  if (!rest || untold.length > 1) return null
  const counts = bounds.map((row) => [row.id, row === rest ? 0 : row.told.length ? Math.min(...row.told) : row.min] as const)
  const left = total - counts.reduce((sum, [, n]) => sum + n, 0)
  const models: Counts = { ...Object.fromEntries(counts), [rest.id]: left }
  return bounds.every(({ id, min, max }) => models[id]! >= min && models[id]! <= max) ? models : null
}

/** Reviewed one by one. */
const MODEL_SPELLINGS: Readonly<Record<string, string>> = { 'chaos-space-marines.chaos-bikers.chaos-biker': 'Biker' }

export type BsDataNames = { maps: ImportVsMaps; entryNames: ReadonlyMap<string, readonly string[]> }

type Line = { name: string; count: number; model?: string }

/**
 * Null where the map leaves the unit unmatched or a line reads as choices the map translates apart;
 * a line no choice names, as fixed wargear, adds nothing.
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
 * Answers differing only in which model carries a piece the print names no model for field the same
 * wargear and points, so take the first and ask the player to check the guess.
 */
function unsaidCarrier(
  definitions: VsDataDefinitions,
  read: Required<Pick<VsRosterUnit, 'unit' | 'models'>>,
  tied: readonly { selections: Selections; kinds: ReadonlyMap<string, Bag> }[],
): { selections: Selections; guessed?: VsPick['carrierGuessed'] } | undefined {
  const [first, ...others] = tied.toSorted((a, b) => byId(sorted(a.selections), sorted(b.selections)))
  if (!first) return undefined
  for (const [option, chosen] of Object.entries(first.selections)) {
    const carrier = definitions.get('roster-option', option)?.data.carrier
    if (!carrier || !read.models[carrier]) continue
    const kind = same(definitions.get('model', carrier)?.name ?? carrier)
    for (const [choice, n] of Object.entries(chosen)) {
      const items: Bag = new Map()
      leaves(definitions, choice, 1, items)
      const parted = [...items.keys()].some((item) =>
        others.some(({ kinds }) => (kinds.get(kind)?.get(item) ?? 0) !== (first.kinds.get(kind)?.get(item) ?? 0)),
      )
      if (n > 0 && parted) return { selections: first.selections, guessed: { item: choice, kind: carrier } }
    }
  }
  return { selections: first.selections }
}

/**
 * A tie goes to the set placing each piece on the model the list prints it under (`under`), then to
 * a reviewed unit's guessed carrier; undefined where a tie stays or the search was cut short.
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
  after: ReadonlyMap<string, Bag> = new Map(),
): { selections: Selections; guessed?: VsPick['carrierGuessed'] } | undefined {
  const parts = delta.size ? partsOf(moves, delta) : []
  if (parts.some((part) => !part?.levels.length)) return undefined
  const placed = (selections: Selections) => {
    const carried = vsByKind(definitions, read.unit, read.models, joined(defaults, selections))
    return [...under].every(([kind, bag]) => [...bag].every(([item, n]) => (carried.get(kind)?.get(item) ?? 0) >= n))
  }
  // Where none is valid, every way of taking one part a size larger is tried together.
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
    // Answers that each place a piece off the model printing it give way to the ones a size larger,
    // as a Chosen Champion's plasma pistol printed apart from a Chosen's paired accursed weapons.
    if (!kept.length && alone) continue
    if (kept.length < 2) return kept[0] && { selections: kept[0] }
    const alike = alikeFirst(definitions, read.unit, read.models, defaults, kept)
    if (alike) return { selections: alike }
    const each = kept.map((selections) => vsByKind(definitions, read.unit, read.models, joined(defaults, selections)))
    const guess = carrierGuess(definitions, read.unit, read.models, kept, each, under)
    if (guess || !alone) return guess
    // A tie goes to the answer changing the fewest kinds of model, as an Outrider Sergeant's plasma
    // pistol and thunder hammer go on one model.
    const start = vsByKind(definitions, read.unit, read.models, defaults)
    const differs = (left: Bag | undefined, right: Bag | undefined) =>
      [...new Set([...(left?.keys() ?? []), ...(right?.keys() ?? [])])].some((item) => (left?.get(item) ?? 0) !== (right?.get(item) ?? 0))
    const changed = each.map(
      (kinds) => [...new Set([...kinds.keys(), ...start.keys()])].filter((kind) => differs(kinds.get(kind), start.get(kind))).length,
    )
    const fewest = Math.min(...changed)
    const least = kept.flatMap((selections, at) => (changed[at] === fewest ? [{ selections, kinds: each[at]! }] : []))
    // Then to the one giving most pieces to the model whose line they follow, as a Reaver squad's
    // grav talon after its Arena Champion.
    const following = ({ kinds }: (typeof least)[number]) =>
      [...after].reduce(
        (sum, [kind, bag]) =>
          sum +
          [...bag].reduce(
            (own, [item, n]) => own + Math.min(n, Math.max(0, (kinds.get(kind)?.get(item) ?? 0) - (start.get(kind)?.get(item) ?? 0))),
            0,
          ),
        0,
      )
    const most = Math.max(...least.map(following))
    const nearest = least.filter((answer) => following(answer) === most)
    const settled = alikeFirst(
      definitions,
      read.unit,
      read.models,
      defaults,
      nearest.map(({ selections }) => selections),
    )
    if (settled) return { selections: settled }
    return unsaidCarrier(definitions, read, nearest)
  }
  return undefined
}

/**
 * Solved one kind at a time, which reads a squad too varied to solve whole, as ten Chosen in six
 * loadouts; every answer arms each kind alike, so the first the checker accepts stands for them
 * all.
 */
function selectionsByKind(
  definitions: VsDataDefinitions,
  read: Required<Pick<VsRosterUnit, 'unit' | 'models'>>,
  defaults: Selections,
  under: ReadonlyMap<string, Bag>,
  moves: readonly Move[],
  valid: (selections: Selections) => boolean,
): { selections: Selections; guessed?: VsPick['carrierGuessed'] } | undefined {
  const kindOf = (model: string | undefined) => (model ? same(definitions.get('model', model)?.name ?? model) : '')
  let combos: Selections[] = [{}]
  for (const [kind, start] of vsByKind(definitions, read.unit, read.models, defaults)) {
    // A kind the list prints nothing beneath, as a leader it leaves out, keeps what it starts with.
    const printed = under.get(kind)
    if (!printed) continue
    const own = moves.filter((move) => kindOf(definitions.get('roster-option', move.option)?.data.carrier) === kind)
    const delta = new Map(printed)
    for (const [item, n] of start) add(delta, item, -n)
    // No option takes these from a model, whether or not the list prints them.
    for (const [item, n] of [...delta]) if (n < 0 && !own.some(({ change }) => (change.get(item) ?? 0) < 0)) delta.delete(item)
    for (const part of delta.size ? partsOf(own, delta) : []) {
      const [fewest] = part?.levels ?? []
      if (!fewest) return undefined
      combos = combos.flatMap((combo) => fewest.map((selections) => joined(combo, selections)))
      if (combos.length > KEPT * KEPT) return undefined
    }
  }
  const selections = combos.toSorted((a, b) => byId(sorted(a), sorted(b))).find(valid)
  return selections && { selections }
}

/**
 * A missile launcher that only replaces a boltgun gives up one; undefined where a gain has more
 * than one way, or the delta already says no more.
 */
function impliedDelta(delta: Bag, moves: readonly Move[]): Bag | undefined {
  const implied: Bag = new Map()
  // One way can gain several items, as a storm shield with its thunder hammer.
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
 * A list in BSData's names names one by its catalogue option (`bsDataNamed`); VS Data's names keep
 * the "(Upgrade)" that `upgradeName` drops from the line.
 */
function enhancementsNamed(
  loaded: VsLoaded,
  list: List,
  definitions: VsDataDefinitions,
  bsDataNamed: (bsDataId: string, name: string) => boolean,
  name: string,
) {
  const vsDetachments = new Set(list.detachmentIds.flatMap((detachment) => loaded.vsRoster?.detachments[detachment] ?? []))
  const called = definitions
    .all('enhancement')
    .filter((enhancement) => vsDetachments.has(enhancement.data.detachment) && same(upgradeName(enhancement.name)) === same(name))
    .map((enhancement) => enhancement.id)
  const filed = Object.entries(loaded.vsRoster?.enhancements ?? {}).flatMap(([key, enhancement]) =>
    vsDetachments.has(key.slice(0, key.indexOf('/'))) && bsDataNamed(key.slice(key.indexOf('/') + 1), name) ? [enhancement] : [],
  )
  return [...new Set([...called, ...filed])]
}

/**
 * Models VS Data keeps apart under one name, as a Brôkhyr Iron-master's three E-COGs, are spread by
 * each kind's bounds where `vsModels` gives them all to one.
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
 * The size whose points the list prints, else its most numerous line, or one where the official app
 * prints it, since the app names the models of any unit of more than one.
 */
function sizeUnnamed(loaded: VsLoaded, list: List, entryId: string, unit: TextRosterUnit, sizes: readonly number[]) {
  const costs = vsMfmUnit(loaded.vsPoints, list.catalogueId, entryId, list.detachmentIds)?.pricing[0]?.costs ?? []
  const priced = [...new Set(costs.filter((cost) => cost.points === unit.points).map((cost) => cost.models))]
  if (priced.length === 1) return priced[0]!
  if (unit.defaultSize) return Math.min(...sizes)
  // A size the list never states keeps within the datasheet's own.
  const guess = list.officialApp ? 1 : Math.max(1, ...unit.selections.map((selection) => selection.count))
  return Math.min(Math.max(guess, Math.min(...sizes)), Math.max(...sizes))
}

/**
 * `fielding` stands in for the models the lines name, which a list can name alike where VS Data
 * keeps them apart; undefined where a line names nothing of the unit's or the model counts
 * disagree.
 */
export function vsPrintReading(
  loaded: VsLoaded,
  list: List,
  entryId: string,
  unit: TextRosterUnit,
  bsData?: BsDataNames,
  fielding?: Counts,
  { alone = false, leaveOut = false, size }: Reading = {},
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
  // A name in another script reads as no letters at all, so a model without a reviewed spelling
  // matches none.
  const modelNamed = (name: string) =>
    kinds.find((model) => {
      const spelling = bsData && MODEL_SPELLINGS[model.id]
      return same(model.name) === same(name) || (!!spelling && same(spelling) === same(name))
    })
  // A line holding lines of its own is a model however it is named, and one matching no name is
  // printed by its loadout, as New Recruit's "Heavy weapon".
  const selections = alone
    ? unnested(unit.selections, (name) => modelNamed(loadoutOf(name) === undefined ? name : headOf(name)) !== undefined)
    : unit.selections
  const holders = new Set(selections.flatMap((selection) => (selection.model ? [selection.model] : [])))
  const unitWords = wordsOf(datasheet.name)
  const unitNamed = wordsOf(headOf(datasheet.name))
  const plural = (name: string) => {
    const key = [...wordsOf(name)].join(' ')
    const found = kinds.filter((model) => [...wordsOf(model.name)].join(' ') === key)
    return found.length === 1 ? found[0] : undefined
  }
  // Models lines name in full are taken first, and a line holding none needs every word of a
  // model's name, since a line of wargear can share a word with one.
  const taken = new Map<(typeof kinds)[number], string>()
  const topLines = selections.filter((selection) => !selection.model)
  for (const { name } of topLines) {
    const model = modelNamed(name)
    if (model) taken.set(model, name)
  }
  if (alone)
    for (const { name, count } of topLines) {
      if ([...taken.values()].some((other) => calledAlike(other, name))) continue
      const [only, ...rest] = modelsShortNamed(kinds, unitNamed, taken, name, count)
      if (only && !rest.length && wordsOf(name).size > 1) taken.set(only, name)
    }
  const calledKind = (name: string) => {
    const whole = !holders.has(name)
    const found =
      plural(name) ??
      modelCalled(kinds, unitWords, name, whole) ??
      modelCalled(
        kinds.filter((kind) => calledAlike(taken.get(kind) ?? name, name)),
        unitWords,
        name,
        whole,
      )
    // A model named by wargear only another kind can carry is that kind, as a Terminator with
    // Ancient's Banner is the Ancient.
    const loadout = loadoutRead(name)
    if (!loadout || (found && carries(found, loadout))) return found
    const able = kinds.filter((kind) => carries(kind, loadout))
    const shares = [...wordsOf(headOf(name))].some((word) => unitWords.has(word))
    return able.length === 1 && (found || shares) ? able[0] : found
  }
  const kindOf = (name: string) => modelNamed(name) ?? (alone ? calledKind(name) : undefined)
  const pieces = piecesOf(definitions, id, alone)
  const keys = new Set([...pieces.keys()])
  // A model printed by its loadout in BSData's names is one of the frozen model entries the
  // per-choice map translates.
  const mapModels = new Set(
    Object.keys(map?.choices ?? {}).flatMap((key) => {
      const option = key.slice(key.indexOf('|') + 1)
      return bsData?.maps.models.has(option) ? [option] : []
    }),
  )
  const allegiances = (datasheet.data.allegiances ?? []).flatMap((offer) =>
    offer.choices.map((choice) => [same(definitions.get('allegiance', choice)?.name ?? choice), choice] as const),
  )
  // A line can also end with the allegiance's name, as a Mark of Khorne does.
  const allegianceNamed = (name: string) => allegiances.find(([named]) => same(name) === named || same(name).endsWith(named))?.[1]

  // A line can name two pieces VS Data has apart, as "Dual Caestus Fists and 2 Twin Neutronium
  // Cascade Projectors", or one with its own count, as a Jakhal's "1 mauler chainblade".
  const piecesJoined = (name: string) => {
    let counted = false
    const parts = name.split(/\s+(?:and|&)\s+|\s*,\s*/i).map((part) => {
      const [, count, rest = part] = part.match(COUNTED) ?? []
      counted ||= count !== undefined
      return [pieces.get(lineKey(rest, keys, id)), counted && count ? countOf(count) : 1] as const
    })
    if ((parts.length < 2 && !counted) || !parts.every(([piece]) => piece)) return undefined
    const bag: Bag = new Map()
    for (const [piece, count] of parts) for (const [item, n] of piece!) add(bag, item, n * count)
    return bag
  }
  /** Only where VS Data's names read all of it. */
  const loadoutRead = (name: string) => {
    const loadout = loadoutOf(name)
    return loadout === undefined ? undefined : (pieces.get(lineKey(loadout, keys, id)) ?? piecesJoined(loadout))
  }
  const carries = (kind: (typeof kinds)[number], bag: Bag) => {
    const held: Bag = new Map()
    for (const wargear of Object.keys(kind.data.wargear)) leaves(definitions, wargear, 1, held)
    for (const option of definitions.optionsOf(id))
      if (option.data.carrier === kind.id) for (const choice of option.data.choices) leaves(definitions, choice, 1, held)
    return [...bag.keys()].every((item) => held.has(item))
  }
  /** As a Shade Runner's paired Hekatarii blades. */
  const distinctOf = (kind: (typeof kinds)[number]) => {
    const own: Bag = new Map()
    for (const wargear of Object.keys(kind.data.wargear)) leaves(definitions, wargear, 1, own)
    return [...own.keys()].filter((item) => !kinds.some((other) => other !== kind && carries(other, new Map([[item, 1]]))))
  }
  const named = new Map<string, number>()
  let mapListed = 0
  let loadoutListed = 0
  // Where a list prints each model's wargear beneath it, a model line holding none carries what its
  // model starts with; one printing wargear apart from its models states it all.
  const bare = (name: string) => alone && holders.size > 0 && !holders.has(name)
  const bareModels: [(typeof kinds)[number], number][] = []
  // An official app export prints a model's wargear as lines after it, as a Dishonoured's "Paired
  // manglers", so that model carries them, not what it starts with.
  let lastBare: (typeof bareModels)[number] | undefined
  // The import says which lines were left out.
  const leftOut: string[] = []
  const loadoutLines = new Set<string>()
  // Model lines read by less than VS Data's whole name can say wargear no line prints.
  const loadoutNames: Line[] = []
  // The lines after a model printing no wargear beneath it are its wargear.
  let beneath: (typeof kinds)[number] | undefined
  const lines: Line[] = []
  const target: Bag = new Map()
  const under = new Map<string, Bag>()
  // Loose pieces by the model line they follow, for a list that doesn't say whose they are.
  const after = new Map<string, Bag>()
  let follows: string | undefined
  const carried = new Set<string>()
  const enhancements: string[] = []
  let allegiance: string | undefined
  let warlord = unit.warlord
  for (const selection of selections) {
    const [, special] = selection.name.match(ENHANCEMENT_LINE) ?? []
    // A Detachment's keyword the app prints as an Enhancement, as a Houndpack Lance's "Character",
    // is an allegiance only by its whole name, since an Enhancement can end with a god's, as Eye of
    // Tzeentch.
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
      beneath = lastBare?.[0]
      follows = same(model.name)
      lines.push(selection)
      continue
    }
    // A line in another number than VS Data's reads as its piece only where it names none of the
    // unit's models.
    const key = lineKey(selection.name, keys, id, !selection.model && kindOf(selection.name) !== undefined)
    // A line holding lines of its own is a model, whatever pieces its name joins, as a "Chainfist
    // and combi-bolter".
    const piece = pieces.get(key) ?? (alone && !holders.has(selection.name) ? piecesJoined(selection.name) : undefined)
    // A carried weapon whose carrier the unit doesn't hold names nothing of the unit's.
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
    // A piece every model is named for, as the storm shield of "Wulfen with Storm Shields", is no
    // choice of theirs.
    if (alone && !piece && same(selection.name) && kinds.every((kind) => same(loadoutOf(kind.name) ?? '') === same(selection.name)))
      continue
    const called = piece || selection.model ? undefined : kindOf(selection.name)
    const short =
      alone && !piece && !selection.model && !called ? modelsShortNamed(kinds, unitNamed, taken, selection.name, selection.count) : []
    const kindsNamed = called ? [called] : short
    if (alone && kindsNamed.length) {
      for (const kind of kindsNamed)
        named.set(same(kind.name), (named.get(same(kind.name)) ?? 0) + (kindsNamed.length > 1 ? kind.data.min : selection.count))
      const [only] = kindsNamed
      lastBare = only && kindsNamed.length === 1 && bare(selection.name) ? [only, selection.count] : undefined
      if (lastBare) bareModels.push(lastBare)
      beneath = lastBare?.[0]
      follows = only && same(only.name)
      loadoutNames.push(selection)
      lines.push(selection)
      continue
    }
    if (!piece && !selection.model && [...mapModels].some((option) => bsDataNamed(option, selection.name))) {
      mapListed += selection.count
      loadoutNames.push(selection)
      lines.push(selection)
      continue
    }
    if (alone && !piece && !selection.model && holders.has(selection.name)) {
      loadoutListed += selection.count
      loadoutLines.add(selection.name)
      loadoutNames.push(selection)
      lines.push(selection)
      continue
    }
    // New Recruit prints an Enhancement as a line of its own, as a Castellan's "Imperium's Sword",
    // or under its bearer.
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
    if (selection.model) beneath = undefined
    const kind = selection.model ? kindOf(selection.model) : beneath
    // A parser can hang a line beneath another piece, as a Twin Multi-melta beneath a Twin Icarus
    // Ironhail Heavy Stubber.
    const heldByPiece = alone && !!selection.model && pieces.has(lineKey(selection.model, keys, id))
    if (selection.model && !kind && !map && !loadoutLines.has(selection.model) && !heldByPiece) return undefined
    for (const [item, n] of piece) {
      if (!selection.model && follows !== undefined)
        add(
          remember(after, follows, () => new Map()),
          item,
          n * selection.count,
        )
      add(target, item, n * selection.count)
      if (kind)
        add(
          remember(under, same(kind.name), () => new Map()),
          item,
          n * selection.count,
        )
    }
  }

  // Wargear only a model's name says, as a "Sicarian Infiltrator (Taser goad & flechette blaster)".
  const said: Bag = new Map()
  let vague = false
  for (const { name, count } of loadoutNames) {
    const loadout = loadoutRead(name)
    if (loadout) for (const [item, n] of loadout) add(said, item, n * count)
    else vague ||= loadoutOf(name) !== undefined
  }
  if (alone && !holders.size) for (const [item, n] of said) if (n > (target.get(item) ?? 0)) target.set(item, n)
  for (const [model, n] of bareModels) {
    const kind = remember(under, same(model.name), () => new Map())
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

  // A stated count of one counts an entry of any size, not its models.
  const listed = [...named.values()].reduce((sum, n) => sum + n, mapListed + loadoutListed)
  const sized = unit.models && unit.models > 1 ? unit.models : 0
  const fixed = kinds.every((model) => model.data.min === model.data.max && !model.data.bySize)
  // New Recruit leaves out a model that changed nothing, as a Terminator squad's Justicar, so it is
  // fielded where the size, the points or the datasheet's sizes say one more.
  const absent = kinds.filter((model) => !named.has(same(model.name)) && model.data.min === model.data.max && model.data.min > 0)
  const whole = listed + absent.reduce((sum, model) => sum + model.data.min, 0)
  const sizes = datasheet.data.sizes
  const costs = vsMfmUnit(loaded.vsPoints, list.catalogueId, entryId, list.detachmentIds)?.pricing[0]?.costs ?? []
  const pricedAt = (models: number) => costs.some((cost) => cost.models === models && cost.points === unit.points)
  const omits =
    alone &&
    listed > 0 &&
    whole > listed &&
    (sized ? whole === sized : sizes.includes(whole) && (!sizes.includes(listed) || (!pricedAt(listed) && pricedAt(whole))))
  if (omits) for (const model of absent) named.set(same(model.name), model.data.min)
  // ListForge's short text can name every kind but one, as a Jakhals', which fields the rest of the
  // size its points price, else the smallest its most numerous wargear leaves room for.
  const unnamed = kinds.filter((model) => !named.has(same(model.name)))
  const [rest] = unnamed
  const priced = sizes.filter(pricedAt)
  const full = priced.length === 1 ? priced[0]! : sizes.find((most) => most >= listed + Math.max(0, ...target.values()))
  const fills = alone && !omits && listed > 0 && !sized && unnamed.length === 1 && !sizes.includes(listed) && full !== undefined
  if (fills && full - listed > rest!.data.max) return undefined
  if (fills) named.set(same(rest!.name), full - listed)
  const counting = omits ? whole : fills ? full : listed
  if (counting && sized && counting !== sized) return undefined
  const total =
    counting ||
    sized ||
    (fixed ? kinds.reduce((sum, model) => sum + model.data.min, 0) : alone ? (size ?? sizeUnnamed(loaded, list, entryId, unit, sizes)) : 0)
  const sizeUnsaid = !listed && !sized && !fixed
  const counted = total
    ? (fielding ??
      vsModels(definitions, id, named, total) ??
      (alone && !listed ? modelsByWargear(kinds, total, (kind) => distinctOf(kind).map((item) => target.get(item) ?? 0)) : null))
    : null
  const spread = counted && alone && !fielding ? alikeSpread(kinds, counted, total) : counted
  const models = spread && alone && !fielding ? withFixedModels(kinds, spread, total) : spread
  // What is printed beneath a kind whose models are another's stays unsaid between the two.
  if (models !== spread) for (const kind of kinds) if (spread![kind.id] !== models![kind.id]) under.delete(same(kind.name))
  if (!models || (fielding && Object.values(fielding).reduce((sum, n) => sum + n, 0) !== total)) return undefined
  const fielded = vsModelCount(definitions, id, models)
  const extra = withoutBsdataExtras(target, id, fielded.total, fielded.count)
  if (extra) for (const model of extra.models) under.get(same(model))?.delete(extra.item)
  const defaults = (datasheet.data.defaults ?? {}) as Selections
  // A unit whose list prints no wargear for it takes its datasheet's defaults.
  const delta = new Map(target)
  if (target.size) for (const [item, n] of vsBag(definitions, id, models, defaults)) add(delta, item, -n)
  const moves = movesOf(definitions, id, defaults)
  // No option takes these away, whether or not the list prints them.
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
    after,
    mapListed,
    defaults,
    delta,
    moves,
    enhancements,
    warlord,
    allegiance,
    leftOut,
    printsWargear: target.size > 0,
    /**
     * The datasheet's sizes, where neither the list's lines nor its points say which one it fields.
     */
    sizes: sizeUnsaid && !unit.defaultSize && priced.length !== 1 ? sizes : [],
    /**
     * A model named by a loadout VS Data's names don't read, which only the wargear lines can then
     * say.
     */
    vague,
    placed: [...target].every(([item, n]) => [...under.values()].reduce((sum, bag) => sum + (bag.get(item) ?? 0), 0) === n),
    /**
     * Positive counts are what the list prints beyond `bag`, negative ones what `bag` holds beyond
     * the print.
     */
    apart: (bag: ReadonlyMap<string, number>) => {
      const left = new Map(delta)
      for (const [item, n] of bag) add(left, item, -n)
      for (const [item, n] of unchanged) add(left, item, n)
      return left
    },
  }
}

/**
 * A list in BSData's names takes the per-choice map's selections where they give exactly what it
 * states; any other the fewest the checker accepts, ties going to the model each piece is printed
 * under.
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
 * For a list no catalogue tree can read instead: lines naming nothing of the unit's and an
 * Enhancement no Detachment of the list offers are left out (`leftOut`).
 */
export function vsTextPickLeavingOut(loaded: VsLoaded, list: List, entryId: string, unit: TextRosterUnit, bsData?: BsDataNames) {
  return textPick(loaded, list, entryId, unit, bsData, { alone: true, leaveOut: true })
}

function textPick(
  loaded: VsLoaded,
  list: List,
  entryId: string,
  unit: TextRosterUnit,
  bsData: BsDataNames | undefined,
  how: Reading,
): { vs: VsPick; leftOut: string[] } | undefined {
  const { leaveOut } = how
  const id = vsUnitIdOf(loaded, list.catalogueId, entryId)
  // Only units the builder adds by VS Data (`vsFirstPickOf`), which no catalogue tree can read
  // instead.
  if (!id || !(isVsNative(loaded, id) || isVsOnlyEntry(entryId))) return undefined
  const reading = vsPrintReading(loaded, list, entryId, unit, bsData, undefined, how)
  if (!reading || reading.enhancements.length > 1) return undefined
  const { definitions, map, bsDataNamed, models, lines, under, after, mapListed, defaults, delta, moves, warlord, vague } = reading
  const leftOut = [...reading.leftOut]
  let { allegiance } = reading
  const vsDetachments = new Set(list.detachmentIds.flatMap((detachment) => loaded.vsRoster?.detachments[detachment] ?? []))
  const [printed] = reading.enhancements
  const found = printed === undefined ? [] : enhancementsNamed(loaded, list, definitions, bsDataNamed, printed)
  if (printed !== undefined && found.length !== 1 && leaveOut) leftOut.push(printed)
  else if (printed !== undefined && found.length !== 1) return undefined
  const enhancement = found.length === 1 ? found[0] : undefined

  const read = { unit: id, models }
  // The list's army closes the options it gates, so a choice only an option of another army offers
  // reads one way.
  const faction = vsArmyOf(loaded, list.catalogueId) ?? ''
  const valid = (selections: Selections) => !vsUnitProblems(definitions, { ...read, options: joined(defaults, selections) }, faction).length
  // The fewest selections are found only where the map does not give exactly what the list states.
  const mapped = map && bsData ? mappedSelections(map, bsData.entryNames, lines) : null
  const gives = (selections: Selections) => !reading.apart(vsBag(definitions, id, models, joined(defaults, selections))).size
  const byMap = mapped && gives(mapped.selections) && valid(mapped.selections) ? mapped : undefined
  // A model printed by its loadout states that wargear only through the map, unless no tree reads
  // the list: then the wargear lines beside it do.
  if (mapListed && !byMap && !how.alone) return undefined
  if (vague && !reading.printsWargear) return undefined
  if (byMap) allegiance ??= byMap.allegiance
  const solved = byMap
    ? undefined
    : ((how.alone && reading.placed ? selectionsByKind(definitions, read, defaults, under, moves, valid) : undefined) ??
      fewestSelections(definitions, read, defaults, delta, moves, valid, under, how.alone, after))
  // A list printing only what a model changed, as a Scout's missile launcher without the others'
  // boltguns, reads as giving up only what its pieces replace.
  const implied = !byMap && !solved && !vague && how.alone ? impliedDelta(delta, moves) : undefined
  // New Recruit leaves out the plain close combat weapon every model has, which says nothing of one
  // an upgrade gives or takes.
  const unsaid =
    !byMap && !solved && how.alone && !lines.some((line) => wargearKey(line.name) === GENERIC_MELEE)
      ? fewestSelections(
          definitions,
          read,
          defaults,
          new Map([...delta].filter(([item]) => item !== GENERIC_MELEE)),
          moves.map((move) => ({ ...move, change: new Map([...move.change].filter(([item]) => item !== GENERIC_MELEE)) })),
          valid,
          under,
          true,
          after,
        )
      : undefined
  const retried = solved ?? unsaid ?? (implied && fewestSelections(definitions, read, defaults, implied, moves, valid, under, true, after))
  // A list printing neither its models nor a size fields the smallest size whose wargear is all it
  // prints.
  if (!byMap && !retried && how.alone && how.size === undefined)
    for (const size of reading.sizes) {
      const sized = textPick(loaded, list, entryId, unit, bsData, { ...how, size })
      if (sized) return sized
    }
  if (!byMap && !retried && how.size !== undefined) return undefined
  // A loadout VS Data's rules refuse comes in as printed for the list check to refuse, where one
  // reading gives exactly that, as does one whose accepted readings tie, as a Harlequin Troupe's.
  const asPrinted = () => true
  const refused = !byMap && !retried && how.alone
  const fewest =
    retried ??
    (refused && reading.placed ? selectionsByKind(definitions, read, defaults, under, moves, asPrinted) : undefined) ??
    (refused ? fewestSelections(definitions, read, defaults, delta, moves, asPrinted, under, true) : undefined)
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
  // VS Data's checker must accept its Enhancement, allegiance and Warlord in the list's
  // Detachments.
  const said = (candidate: VsRosterUnit) =>
    new Set(
      checkVsRoster(definitions, { faction, detachments: [...vsDetachments], units: [candidate] })
        .filter((problem) => problem.unit === 0)
        .map((problem) => problem.message),
    )
  const bare = said({ unit: id, models, options })
  const turnsDown = (candidate: VsPick) => [...said({ unit: id, ...candidate })].some((message) => !bare.has(message))
  if (!turnsDown(vs)) return { vs, leftOut }
  // An Enhancement the checker refuses the unit, as an earlier release's on a datasheet it now
  // leaves out, is left out.
  const { enhancement: refusedEnhancement, ...without } = vs
  if (!leaveOut || !refusedEnhancement || turnsDown(without)) return undefined
  return { vs: without, leftOut: [...leftOut, printed!] }
}

/**
 * A list in BSData's names leaves out wargear a model always carries, so only the printed pieces
 * its pick lacks are said; undefined where they agree, the print does not read, or the model counts
 * differ.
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
