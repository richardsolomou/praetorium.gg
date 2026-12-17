import type { VsDataDefinitions } from '../../src/core/vsDataConstruction'
import { modelBounds, modelCounts, type VsRosterUnit } from '../../src/core/vsDataRoster'
import { vsRegrouped, vsResized, vsUnitOptions, vsUnitProblems, type VsUnitOption, vsWithChoice } from '../../src/core/vsDataUnit'
import { datasheetCharacteristicKind, withInvulnerableColumn } from '../../src/core/datasheetStructure'
import { printedTransport } from '../../src/core/transport'

/**
 * A datasheet a catalogue lists: its catalogue, entry, the VS Data unit it is in that book, whether that unit is the
 * book's own, and whether the entry is that unit's own datasheet (`direct`) rather than another book's the catalogue
 * takes in, as the Astra Militarum catalogue takes in the Imperial Agents Ministorum Priest.
 */
export type ListedDatasheet = { catalogueId: string; entryId: string; unitId: string; own: boolean; direct: boolean }

/**
 * The datasheets to compare, as main compared them: each entry once, by the first catalogue listing it, or by its own
 * book's where one does, as an ally's Detachments are not the roster's. An entry several books print as their own (the
 * Ministorum Priests' one BSData entry) is compared once for each unit that owns it, leaving out the units for which it
 * is another book's datasheet taken in (not `direct`) where their own book prints an entry of theirs.
 */
export function parityListing(listed: Iterable<ListedDatasheet>) {
  const rows = [...listed]
  const hasOwnEntry = new Set(rows.flatMap((row) => (row.own && row.direct ? [row.unitId] : [])))
  const owned = new Set(rows.flatMap((row) => (row.own ? [row.entryId] : [])))
  const listing = new Map<string, { catalogueId: string; entryId: string; unitId: string }>()
  const listedEntries = new Set<string>()
  for (const { catalogueId, entryId, unitId, own, direct } of rows) {
    if (owned.has(entryId) ? !own || (!direct && hasOwnEntry.has(unitId)) : listedEntries.has(entryId)) continue
    listing.set(`${entryId}|${unitId}`, { catalogueId, entryId, unitId })
    listedEntries.add(entryId)
  }
  return listing
}

/**
 * Whether a VS build's sheet abilities agree with a catalogue option's: the same, apart from abilities the selected
 * wargear's own VS Data record brings (a Gun Drone's), which the catalogue's option prints as no ability of its own.
 */
export function abilitiesAgree(vs: readonly string[], catalogue: readonly string[], own: ReadonlySet<string>) {
  const kept = vs.filter((name) => !own.has(name) || catalogue.includes(name))
  return JSON.stringify(kept.toSorted()) === JSON.stringify(catalogue.toSorted())
}

/** A Unit line of a sheet: its name and characteristic values, its invulnerable save named InSv. */
export type UnitLine = { name: string; values: readonly { name: string; value: string }[] }

/**
 * The lines a VS build's sheet adds for a model bearing an invulnerable save its selected wargear brings (a storm
 * shield's), which the catalogue prints as no line of its own: named for one of the catalogue's lines and one of the
 * selected pieces ("Deathwatch Veteran (Storm Shield)"), and that line's values apart from the save.
 */
export function bearerSaveLines(vs: readonly UnitLine[], catalogue: readonly string[], pieces: readonly string[]) {
  const selected = new Set(pieces.map((piece) => piece.toLowerCase()))
  return new Set(
    vs.flatMap((line) => {
      const bearer = line.name.match(/^(.+) \((.+)\)$/)
      if (!bearer || !selected.has(bearer[2]!.toLowerCase()) || !line.values.some((value) => value.name === 'InSv')) return []
      const rest = `${bearer[1]}:${line.values.flatMap((value) => (value.name === 'InSv' ? [] : [value.value])).join('/')}`
      return catalogue.includes(rest) ? [`${line.name}:${line.values.map((value) => value.value).join('/')}`] : []
    }),
  )
}

/** A save only some of a model's kind gain from the wargear they bear (`Datasheet['bearerSaves']`). */
export type BearerSave = { model: string; bearers: number; value: string; source: string }

/**
 * What places a VS build's bearer saves: for each name a selected choice holds (its own, its pieces', the abilities they
 * bring), every name that choice holds, and how many of each model the build fields, all by `plainName`.
 */
export type Bearing = { granting: ReadonlyMap<string, readonly string[]>; fielded: ReadonlyMap<string, number> }

/** A name as lines, models and pieces are compared: lower case, with straight apostrophes. */
const plainName = (text: string) => text.replace(/[’‘]/g, "'").toLowerCase()

/** A VS build's `Bearing`: the names each selected choice holds, and its models' counts by name. */
export function bearingOf(choices: readonly (readonly string[])[], models: readonly { name: string; count: number }[]): Bearing {
  const granting = new Map<string, string[]>()
  for (const names of choices)
    for (const name of names)
      granting.set(plainName(name), [...new Set([...(granting.get(plainName(name)) ?? []), ...names.map(plainName)])])
  return { granting, fielded: new Map(models.map(({ name, count }) => [plainName(name), count])) }
}

/** A line named for what some of a model's kind bear: its model and that wargear ("Navis Armsman w/ heavy shotgun"). */
const qualifiedName = (name: string) => {
  const found = name.match(/^(.+?) (?:\((.+)\)|w\/ (.+))$/)
  return found ? { base: plainName(found[1]!), borne: plainName(found[2] ?? found[3]!) } : null
}
const saveOn = (line: UnitLine) => line.values.find((value) => value.name === 'InSv')?.value
/** Whether a line's wargear is what grants a save: the save's source, or a piece of the selected choice that brings it. */
const namesGrant = (borne: string, save: BearerSave, bearing: Bearing) =>
  borne === plainName(save.source) ||
  (bearing.granting.get(plainName(save.source)) ?? []).some((piece) => piece === borne || piece.endsWith(` ${borne}`))

/**
 * The build's models a line stands for: the longest model name the line's model is or starts ("Vanguard Veteran
 * Sergeant" for "Vanguard Veteran Sergeant (Combat Shield)", not the Veteran), else every model whose name starts with
 * the line's ("Deathwatch Veteran (Storm Shield)" for each Deathwatch Veteran with its weapons), else none.
 */
const modelsOfLine = (line: string, models: readonly string[]) => {
  const base = qualifiedName(line)?.base ?? plainName(line)
  const within = models.filter((model) => base === model || base.startsWith(`${model} `))
  if (within.length) return [within.reduce((longest, model) => (model.length > longest.length ? model : longest))]
  return models.filter((model) => model.startsWith(`${base} `))
}

/**
 * A VS build's Unit lines with each save only its bearers gain (`bearerSaves`) on the line the catalogue prints it on.
 * That is the one line of the bearer's model named for the wargear granting the save ("Deathwatch Veteran (Storm
 * Shield)", "Navis Armsman w/ heavy shotgun" for an Endurant Shield taken with the heavy shotgun); else, where every
 * model of its kind bears it, as a lone Sergeant's Combat Shield, the one line named for that model ("Vanguard Veteran
 * Sergeant with Jump Pack"). A line shared with models that lack it never takes it. A save no line takes, or several
 * could, is `unplaced`, for the comparison to show.
 */
export function withBearerSaves<Line extends UnitLine>(
  lines: readonly Line[],
  saves: readonly BearerSave[],
  bearing: Bearing,
): { lines: Line[]; unplaced: BearerSave[] } {
  const takes = new Map<Line, string>()
  const unplaced: BearerSave[] = []
  for (const save of saves) {
    const model = plainName(save.model)
    const free = (line: UnitLine) => saveOn(line) === undefined || saveOn(line) === save.value
    // Lines stand for models by the longest name they hold (`modelsOfLine`), so "Vanguard Veteran (Combat Shield)" is
    // no Sergeant's where the Sergeant has a line of its own.
    const models = [...new Set([...bearing.fielded.keys(), model])]
    const named = lines.filter((line) => {
      const bearer = qualifiedName(line.name)
      return bearer !== null && free(line) && modelsOfLine(line.name, models).includes(model) && namesGrant(bearer.borne, save, bearing)
    })
    // A line of the model's alone, not one it shares with models of other kinds.
    const whole =
      named.length || save.bearers !== bearing.fielded.get(model)
        ? []
        : lines.filter((line) => free(line) && modelsOfLine(line.name, models).join() === model)
    const line = named.length === 1 ? named[0] : !named.length && whole.length === 1 ? whole[0] : undefined
    if (!line || (takes.has(line) && takes.get(line) !== save.value)) unplaced.push(save)
    else if (saveOn(line) === undefined) takes.set(line, save.value)
  }
  return {
    lines: lines.map((line) => {
      const value = takes.get(line)
      return value ? { ...line, values: withInvulnerableColumn(line.values, { name: 'InSv', value }) } : line
    }),
    unplaced,
  }
}

/**
 * Whether a catalogue Unit line printing a save is the line of a VS build's bearer of it, which the VS build lists in
 * `bearerSaves` instead: the line is named for wargear granting that save, prints that save, and its other values are
 * those of the VS line standing for the bearer's model, one named for it or else the build's only line. Where the line
 * names one of the build's models, that is the bearer's, so a Sergeant's shield reaches no Veteran's line; or, where the
 * bearer shares the build's only line, the model that line is named for, as "Corsair Voidscarred (Mistshield)" is a
 * Felarch's beside the Voidscarred's one line.
 */
export function bearerLineReached(catalogue: UnitLine, vs: readonly UnitLine[], saves: readonly BearerSave[], bearing: Bearing) {
  const bearer = qualifiedName(catalogue.name)
  const printed = saveOn(catalogue)
  if (!bearer || printed === undefined) return false
  const apart = (line: UnitLine) =>
    line.values.flatMap((value) => (value.name === 'InSv' ? [] : [`${value.name}=${value.value}`])).join('/')
  const models = [...bearing.fielded.keys()]
  const standsFor = modelsOfLine(catalogue.name, models)
  return saves.some((save) => {
    if (save.value !== printed || !namesGrant(bearer.borne, save, bearing)) return false
    const model = plainName(save.model)
    // Both lines are read alike (`modelsOfLine`), so a Sergeant's VS line stands for no Veteran either.
    const named = vs.filter((line) => modelsOfLine(line.name, models).includes(model))
    const shared = !named.length && vs.length === 1
    return (shared ? vs : named).some(
      (line) =>
        apart(line) === apart(catalogue) &&
        (!standsFor.length ||
          standsFor.includes(model) ||
          (shared && modelsOfLine(line.name, models).some((other) => standsFor.includes(other)))),
    )
  })
}

/**
 * A Unit line with the id of the profile it prints: the catalogue's, or for a bearer's line, that id and what it holds.
 * A value a modifier changed keeps its sources (`modifiers`) and what it was before them (`baseValue`), as the sheet prints
 * them: empty where a modifier alone gives it, as a granted invulnerable save.
 */
export type ProfileLine = {
  id: string
  name: string
  values: readonly { name: string; value: string; baseValue?: string; modifiers?: readonly string[] }[]
}

/** A change a bearer effect makes to one characteristic of its bearers, by `datasheetCharacteristicKind`. */
export type BearerChange = { kind: string; set?: number; add?: number }
/** A typed bearer effect a build's held wargear brings: its name, and what it changes on its bearers. */
export type BearerEffect = { name: string; changes: readonly BearerChange[] }

/** A line's model and the equipment its name qualifies it by ("Tomb Blade (Shieldvanes)", "Navis Armsman w/ heavy shotgun"). */
const qualified = (name: string) => {
  const found = qualifiedName(name)
  return found ? { base: found.base, borne: found.borne as string | null } : { base: plainName(name), borne: null }
}
const valuesOf = (line: ProfileLine) => line.values.map((value) => `${value.name}=${value.value}`).join('/')
const lineKey = (line: ProfileLine) => `${plainName(line.name)}:${valuesOf(line)}`

/** A characteristic as `changes` leave it: the number in `printed` set or added to, else one written as its kind prints. */
function changed(printed: string, kind: string, changes: readonly BearerChange[]) {
  const found = printed.match(/\d+/)
  let value = found ? Number(found[0]) : 0
  for (const change of changes) value = change.set ?? value + (change.add ?? 0)
  if (found) return printed.replace(/\d+/, String(value))
  return kind === 'movement' ? `${value}"` : ['save', 'invulnerable-save', 'leadership'].includes(kind) ? `${value}+` : String(value)
}

/**
 * Whether a bearers' line prints what its `held` effects make of the line its models print without them: each
 * characteristic an effect changes as that change leaves it, and every other as the original prints it, or, for an
 * invulnerable save another piece's modifier changed, as it was before (`baseValue`), so an intrinsic 4+ a piece
 * improves to 3+ is never lost. A change the whole unit takes, as a Move made 12", stays on the bearers' line too. Only an invulnerable save a modifier alone gives the others, as the save of a Brute Shield
 * the bearers took their Slabshield in place of, may be left off.
 */
function bearersPrint(bearers: ProfileLine, original: ProfileLine, held: readonly BearerEffect[]) {
  const changesOf = (name: string) => {
    const kind = datasheetCharacteristicKind(name)
    return { kind, changes: held.flatMap((effect) => effect.changes.filter((change) => change.kind === kind)) }
  }
  const kept = original.values.every((value) => {
    const own = bearers.values.find((other) => other.name === value.name)
    if (changesOf(value.name).changes.length) return Boolean(own)
    if (!value.modifiers?.length) return own?.value === value.value
    const invulnerable = datasheetCharacteristicKind(value.name) === 'invulnerable-save'
    if (!own) return invulnerable && !value.baseValue
    return own.value === value.value || (invulnerable && Boolean(value.baseValue) && own.value === value.baseValue)
  })
  return (
    kept &&
    bearers.values.every((value) => {
      const { kind, changes } = changesOf(value.name)
      const before = original.values.find((other) => other.name === value.name)
      return changes.length ? value.value === changed(before?.value ?? '', kind, changes) : Boolean(before)
    })
  )
}

/**
 * Whether a VS build's Unit lines agree with a catalogue pick's by profile family, where one of the build's bearer effects
 * splits a catalogue line in two. The sheet keeps a line's catalogue profile ID for its models without the effect and
 * prints its bearers on a line of their own (`vsBearerLineId`, the ID and the effect), as 1 of 2 Shas'ui taking a Shield
 * Drone shows 4 and 5 Wounds where the catalogue prints the one 5 Wounds line, and 1 Tomb Blade's Shieldvanes an 8" 3+
 * line beside the unmodified 12" 4+ one. `effects` holds, by the ID a bearer line adds, each typed bearer effect the
 * build's held wargear brings.
 *
 * Each catalogue line must be printed, every characteristic alike, by a line of its family: the original or a sibling.
 * Their names may differ only by an equipment qualifier naming the held effect of the line that prints it. A family's
 * other lines are allowed only where a sibling of a held effect splits it, and every sibling must print what its effects
 * make of the original (`bearersPrint`); every other family must match line for line.
 */
export function profileFamiliesAgree(
  vs: readonly ProfileLine[],
  catalogue: readonly ProfileLine[],
  effects: ReadonlyMap<string, BearerEffect>,
) {
  const rootOf = (id: string) => id.split('|')[0]!
  const heldOf = (line: ProfileLine) => line.id.split('|').slice(1)
  const families = new Set([...vs, ...catalogue].map((line) => rootOf(line.id)))
  return [...families].every((root) => {
    const vsLines = vs.filter((line) => rootOf(line.id) === root)
    const printed = catalogue.filter((line) => rootOf(line.id) === root)
    // A catalogue sheet prints no bearer lines of its own, so a split there is no family this reads.
    if (printed.some((line) => heldOf(line).length)) return false
    const split = vsLines.some((line) => heldOf(line).length > 0)
    const accounted = vsLines.every((line) => heldOf(line).every((held) => effects.has(held)))
    if (!split || !accounted || !printed.length)
      return JSON.stringify(vsLines.map(lineKey).toSorted()) === JSON.stringify(printed.map(lineKey).toSorted())
    const original = vsLines.find((line) => line.id === root)
    const siblingsHold =
      original !== undefined &&
      vsLines.every(
        (line) =>
          line === original ||
          bearersPrint(
            line,
            original,
            heldOf(line).map((held) => effects.get(held)!),
          ),
      )
    // Two names that differ name the same model, and each qualifier names an effect the printing line holds.
    const named = (line: ProfileLine, other: ProfileLine) => {
      if (plainName(line.name) === plainName(other.name)) return true
      const held = new Set(heldOf(line).map((id) => plainName(effects.get(id)!.name)))
      const holds = (borne: string | null) => borne === null || held.has(borne)
      const one = qualified(line.name)
      const two = qualified(other.name)
      return one.base === two.base && holds(one.borne) && holds(two.borne)
    }
    return siblingsHold && printed.every((line) => vsLines.some((other) => valuesOf(other) === valuesOf(line) && named(other, line)))
  })
}

/**
 * What differs between a VS build's sheet and a catalogue one, each item one characteristic, line or ability, for a
 * ruling to name the difference it settles: "Huron Blackheart OC: BSData 1, VS Data 2", "only VS Data has ability X",
 * "only BSData has line Y", and each bearer save the VS sheet places on no line. Lines pair by name, in order.
 */
export function sheetDelta(
  vs: { lines: readonly UnitLine[]; abilities: readonly string[]; unplaced?: readonly BearerSave[] },
  catalogue: { lines: readonly UnitLine[]; abilities: readonly string[] },
) {
  const delta: string[] = []
  const left = [...catalogue.lines]
  for (const line of vs.lines) {
    const at = left.findIndex((other) => other.name === line.name)
    if (at < 0) {
      delta.push(`only VS Data has line ${line.name}`)
      continue
    }
    const [other] = left.splice(at, 1)
    const names = [...new Set([...other!.values, ...line.values].map((value) => value.name))]
    for (const name of names) {
      const bs = other!.values.find((value) => value.name === name)?.value
      const own = line.values.find((value) => value.name === name)?.value
      if (bs !== own) delta.push(`${line.name} ${name}: BSData ${bs ?? 'none'}, VS Data ${own ?? 'none'}`)
    }
  }
  for (const line of left) delta.push(`only BSData has line ${line.name}`)
  for (const name of vs.abilities) if (!catalogue.abilities.includes(name)) delta.push(`only VS Data has ability ${name}`)
  for (const name of catalogue.abilities) if (!vs.abilities.includes(name)) delta.push(`only BSData has ability ${name}`)
  for (const save of vs.unplaced ?? []) delta.push(`${save.model}'s ${save.source} ${save.value} is on no line`)
  return delta
}

/**
 * The classes of difference the conductor ruled to leave a VS sheet agreeing with a catalogue one (richardsolomou-hedge#155),
 * as VS Data prints the same datasheet in its own form:
 * - `label`: a characteristic's label in another case, as Ld for LD.
 * - `spelling`: a line or ability spelled with other apostrophes, hyphens, case, asterisks or plural, or with a trailing
 *   note in brackets, as "Mind-breaking Mutations (Aura)" or "Teleport Homer (Once per battle, per unit)".
 * - `base`: a base printed with its shape, as "120x92mm Oval Base", or as a flying base's name, or printed where BSData has none.
 * - `model line`: a model's line under another name, as one line for a squad where BSData prints one per model, its
 *   characteristics those of a line the other sheet prints.
 * - `damaged`: a Damaged ability by its wounds alone ("Damaged 4") or by its bracket ("Damaged: 1-4 Wounds Remaining").
 * - `transport`: a transport's capacity as a Transport ability where BSData prints a Transport profile.
 * - `invulnerable save`: the same invulnerable saves, as an InSv value, an ability naming the save, or a save VS Data
 *   types against some attacks or under a condition, which a sheet shows with its scope rather than as InSv.
 * - `army rule`: a Faction ability one sheet lists and the other doesn't, as VS Data's linked army rules stand: its kind
 *   alone decides it, as every army rule BSData prints among a datasheet's abilities is typed Faction.
 * - `granted`: an ability BSData prints that VS Data grants inside another of the unit's abilities, as a Feel No Pain
 *   that holds only under its source ability's condition.
 * - `option wargear`: an ability BSData prints for wargear VS Data offers the unit only as an option the build leaves out.
 * - `support`: BSData's Leader where VS Data types the unit's role as Support.
 * - `VS-only ability`: an ability only VS Data's sheet shows.
 *
 * Model lines only one sheet prints are `model line` too. The classes come from the conductor's rulings on #155: VS
 * Data's form stands wherever the printed datasheet doesn't decide otherwise, which the rulings name unit by unit.
 */
export type SheetClass =
  | 'label'
  | 'spelling'
  | 'base'
  | 'model line'
  | 'ability line'
  | 'damaged'
  | 'transport'
  | 'invulnerable save'
  | 'army rule'
  | 'granted'
  | 'option wargear'
  | 'support'
  | 'VS-only ability'

/** A sheet as the classes read it: its non-weapon lines, each a Unit line or not, and its abilities with their kinds. */
export type ClassedSheet = {
  lines: readonly (UnitLine & { unit?: boolean })[]
  abilities: readonly { name: string; kind?: string | null }[]
  unplaced?: readonly BearerSave[]
  /** VS Data's typed invulnerable saves, which a sheet shows apart from its InSv column when one holds only against some attacks or under a condition. */
  typedSaves?: readonly { roll: number; against?: string; conditional?: boolean }[]
  /** VS Data's typed main transport capacity, which its sheet shows in a Transport ability rather than on a line. */
  transportCapacity?: number
  /** The abilities, as written, that the unit's VS Data records grant inside another of its abilities. */
  granted?: readonly string[]
  /** The abilities the wargear VS Data offers the unit brings, where the build carries none of it. */
  offered?: readonly string[]
}

/** A name as `spelling` folds it: Unicode forms, apostrophes, hyphens, asterisks, case, spacing and a trailing bracket. */
export const foldedName = (name: string) =>
  name
    .normalize('NFKC')
    .replaceAll(/[’‘ʼ`]/g, "'")
    .replaceAll(/[-‐‑‒–—]/g, ' ')
    .replaceAll('*', '')
    .replace(/\s*\([^()]*\)\s*$/, '')
    .replaceAll(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/** A folded name with each word's plural taken off, so "Battle Sisters" and "Battle Sister" meet. */
const singular = (name: string) =>
  foldedName(name)
    .split(' ')
    .map((word) => (word.length > 3 ? word.replace(/ies$/, 'y').replace(/s$/, '') : word))
    .join(' ')

/** A base as `base` folds it: "120x92mm Oval Base" and "Large Flying Base (Ø60mm)" as BSData's "120x92mm" and "60mm Flying". */
export const foldedBase = (value: string) => {
  const flying = value.match(/flying base \(ø?\s*([\d.]+mm)\)/i)
  // BSData's "~" before a size it estimates, and VS Data's "base" after a flying one, say nothing more.
  return (flying ? `${flying[1]} flying` : value.replace(/\s*oval base$/i, ''))
    .toLowerCase()
    .replace(/^~\s*/, '')
    .replace(/ flying base$/, ' flying')
    .trim()
}

const DAMAGED = /^damaged:? (?:1 )?(\d+)(?: wounds? remaining)?$/
const INVULNERABLE = /invulnerable save/i
/** A Transport profile's characteristic, as BSData labels it. */
export const TRANSPORT = /^(capacity|transport)$/i
/** The invulnerable saves a name or value states, keeping the asterisk BSData marks a save against only some attacks with ("5+*"). */
export const savesNamed = (name: string) => [...name.matchAll(/(\d)\+(\*?)/g)].map((match) => `${match[1]}+${match[2]}`)
/**
 * The main capacity a transport's text states ("a transport capacity of 12 …"), as BSData's Transport profile prints it,
 * read as the battle checks read it. A text that states one in a sentence the checks can't read fails the run, so a new
 * phrasing never turns the capacity comparison off without a word.
 */
export const capacityIn = (text: string) => {
  const capacity = printedTransport(text)?.main.capacity
  if (capacity === undefined && /capacity of \d+/i.test(text))
    throw new Error(`printedTransport can't read this transport text, so its capacity goes unchecked: ${text}`)
  return capacity
}

/**
 * An ability's name apart from the value it prints ("Feel No Pain 5+", "Scouts 6\"", "Damaged: 1-7 Wounds Remaining"),
 * folded and singular, so two sheets giving one ability other values, or one giving none, still meet.
 */
export const abilityBase = (name: string) => singular(foldedName(name).replace(/:? (?:1 )?d?\d+\+?"?(?: wounds? remaining)?$/, ''))

/** An ability's name as the ruled classes pair it: folded and singular, a Damaged ability by its wounds alone. */
export const classedAbilityName = (name: string) => {
  const wounds = foldedName(name).match(DAMAGED)?.[1]
  return wounds ? `damaged ${wounds}` : singular(name)
}

/**
 * What differs between a VS build's sheet and a catalogue one, as `sheetDelta` lists it, apart from the differences a
 * ruled class (`SheetClass`) settles, and the classes that settled any. A sheet agrees when nothing is left.
 */
export function classDelta(vs: ClassedSheet, catalogue: ClassedSheet) {
  const classes = new Set<SheetClass>()
  const left: string[] = []
  // A transport's capacity: BSData's Transport profile, a line of values that aren't a Unit's, and VS Data's Transport ability.
  const isTransportLine = (line: ClassedSheet['lines'][number]) =>
    line.unit === false && line.values.some((value) => TRANSPORT.test(value.name))
  const isTransportAbility = (ability: ClassedSheet['abilities'][number]) => foldedName(ability.name) === 'transport'
  const catalogueTransport = catalogue.lines.some(isTransportLine) || catalogue.abilities.some(isTransportAbility)
  const vsTransport = vs.abilities.some(isTransportAbility) || vs.lines.some(isTransportLine)
  // Its main capacity where each sheet states one: VS Data's typed limit, else a Transport line's text, as BSData's is.
  const capacityOf = (sheet: ClassedSheet) =>
    sheet.transportCapacity ??
    sheet.lines.filter(isTransportLine).flatMap((line) => line.values.flatMap((value) => capacityIn(value.value) ?? []))[0]
  const [vsCapacity, catalogueCapacity] = [capacityOf(vs), capacityOf(catalogue)]
  if (catalogueTransport && vsTransport && vsCapacity !== undefined && catalogueCapacity !== undefined && vsCapacity !== catalogueCapacity)
    left.push(`transport capacity: BSData ${catalogueCapacity}, VS Data ${vsCapacity}`)
  else if (catalogueTransport && vsTransport) classes.add('transport')
  else if (catalogueTransport || vsTransport) left.push(`only ${vsTransport ? 'VS Data' : 'BSData'} has a transport capacity`)
  // Each sheet's invulnerable saves, from its lines' InSv and the abilities naming one, each with the asterisk BSData marks
  // a save against only some attacks with ("5+*"), so it never meets a save against every attack.
  const saves = (sheet: ClassedSheet) =>
    [
      ...new Set([
        ...sheet.lines.flatMap((line) => line.values.flatMap((value) => (value.name === 'InSv' ? savesNamed(value.value) : []))),
        ...sheet.abilities.flatMap((ability) => (INVULNERABLE.test(ability.name) ? savesNamed(ability.name) : [])),
      ]),
    ].toSorted()
  const vsSaves = saves(vs).join(', ')
  const catalogueSaves = saves(catalogue).join(', ')
  // A save VS Data types against some attacks or under a condition is shown with its scope, never in the InSv column,
  // where BSData prints it marked ("5+*"); such saves settle the difference when they hold the rolls BSData marks.
  const scoped = (vs.typedSaves ?? []).flatMap((save) => (save.against || save.conditional ? [`${save.roll}+*`] : []))
  const shown = [...new Set([...saves(vs), ...scoped])].toSorted().join(', ')
  if (vsSaves !== catalogueSaves && scoped.length && shown === catalogueSaves) classes.add('invulnerable save')
  else if (vsSaves !== catalogueSaves) left.push(`invulnerable save: BSData ${catalogueSaves || 'none'}, VS Data ${vsSaves || 'none'}`)
  // A line's characteristics as the classes compare them: labels in one case, bases folded. Its invulnerable save is
  // compared where both sheets print saves on their lines, so a save on another model's line is a difference; where one
  // sheet states its saves by an ability alone, the sheets' saves are compared as a whole above.
  const printsSaves = (sheet: ClassedSheet) => sheet.lines.some((line) => line.values.some((value) => value.name === 'InSv'))
  const linesSaves = printsSaves(vs) && printsSaves(catalogue)
  const characteristics = (line: UnitLine) =>
    new Map(
      line.values.flatMap((value) =>
        value.name === 'InSv'
          ? []
          : [[value.name.toUpperCase(), value.name.toUpperCase() === 'BASE' ? foldedBase(value.value) : value.value] as const],
      ),
    )
  const lineSave = (line: UnitLine) => savesNamed(line.values.find((value) => value.name === 'InSv')?.value ?? '').join(', ') || 'none'
  const tuple = (line: UnitLine) =>
    JSON.stringify(
      [...characteristics(line)]
        .filter(([name]) => name !== 'BASE')
        .map((pair) => pair.join('='))
        .toSorted((one, other) => one.localeCompare(other)),
    )
  const vsLines = vs.lines.filter((line) => !isTransportLine(line))
  const catalogueLines = catalogue.lines.filter((line) => !isTransportLine(line))
  const labels = (lines: readonly UnitLine[]) => new Set(lines.flatMap((line) => line.values.map((value) => value.name)))
  const vsLabels = labels(vsLines)
  if (
    [...labels(catalogueLines)].some(
      (label) => !vsLabels.has(label) && [...vsLabels].some((own) => own.toUpperCase() === label.toUpperCase()),
    )
  )
    classes.add('label')
  const unpaired = [...catalogueLines]
  const vsUnpaired: ClassedSheet['lines'][number][] = []
  for (const line of vsLines) {
    const at = unpaired.findIndex((other) => singular(other.name) === singular(line.name))
    if (at < 0) {
      vsUnpaired.push(line)
      continue
    }
    const [other] = unpaired.splice(at, 1)
    if (other!.name !== line.name) classes.add('spelling')
    compared(line, other!)
  }
  // A line one sheet names and the other doesn't, whose characteristics a line the other sheet prints has.
  const tuples = (lines: readonly UnitLine[]) => new Set(lines.map(tuple))
  const vsTuples = tuples(vsLines)
  const catalogueTuples = tuples(catalogueLines)
  // An ability BSData prints as a profile of its own, as a psychic power, which VS Data prints among the unit's abilities.
  const asAbility = new Set<string>()
  const abilityNamed = (line: ClassedSheet['lines'][number]) =>
    line.unit === false && vs.abilities.find((ability) => !asAbility.has(ability.name) && singular(ability.name) === singular(line.name))
  const unitLine = (line: ClassedSheet['lines'][number]) => line.unit !== false
  // The one Unit line each sheet leaves unpaired is one model's line under two names, compared value by value.
  const renamed = vsUnpaired.filter(unitLine).length === 1 && unpaired.filter(unitLine).length === 1
  if (renamed) {
    const line = vsUnpaired.find(unitLine)!
    const other = unpaired.find(unitLine)!
    vsUnpaired.splice(vsUnpaired.indexOf(line), 1)
    unpaired.splice(unpaired.indexOf(other), 1)
    const before = left.length
    compared(line, other)
    if (left.length === before) classes.add('model line')
  }
  // A model's line only one sheet prints, as one line for a squad where BSData prints one per model, settles only where
  // the other sheet prints a line of its characteristics.
  // Any other Unit line only one sheet prints stands as that sheet's form of the unit's models.
  for (const line of vsUnpaired)
    if (catalogueTuples.has(tuple(line)) || unitLine(line)) classes.add('model line')
    else left.push(`only VS Data has line ${line.name}`)
  for (const line of unpaired) {
    const ability = abilityNamed(line)
    if (ability) {
      asAbility.add(ability.name)
      classes.add('ability line')
    } else if (vsTuples.has(tuple(line)) || unitLine(line)) classes.add('model line')
    else left.push(`only BSData has line ${line.name}`)
  }
  function compared(line: UnitLine, other: UnitLine) {
    const own = characteristics(line)
    const theirs = characteristics(other)
    if (linesSaves && lineSave(line) !== lineSave(other))
      left.push(`${line.name} InSv: BSData ${lineSave(other)}, VS Data ${lineSave(line)}`)
    for (const name of new Set([...theirs.keys(), ...own.keys()])) {
      const bs = theirs.get(name)
      const value = own.get(name)
      if (bs === value) continue
      // A base VS Data prints where BSData prints none, as for a unit only VS Data sizes.
      // One VS Data lists among the bases its models or options stand on, as a Warboss's 40mm, 50mm.
      if (name === 'BASE' && (bs === undefined || bs === '-' || (value?.split(/,\s*/).includes(bs) ?? false))) {
        classes.add('base')
        continue
      }
      left.push(`${line.name} ${name}: BSData ${bs ?? 'none'}, VS Data ${value ?? 'none'}`)
    }
    if (own.get('BASE') !== undefined && own.get('BASE') === theirs.get('BASE')) {
      const raw = (each: UnitLine) => each.values.find((value) => value.name.toUpperCase() === 'BASE')?.value
      if (raw(line) !== raw(other)) classes.add('base')
    }
  }
  // Abilities, apart from the transport's and the invulnerable saves', paired by their folded names. A name a sheet prints
  // twice reads as one: BSData prints a Leader's core rule and, under the same name, the profile listing whom it leads,
  // which a VS sheet shows among its leaders instead. Of the two, one that isn't an army rule stands, so it is not ruled away.
  const kept = (sheet: ClassedSheet) => {
    const byName = new Map<string, ClassedSheet['abilities'][number]>()
    for (const ability of sheet.abilities) {
      if (isTransportAbility(ability) || INVULNERABLE.test(ability.name)) continue
      const known = byName.get(ability.name)
      if (!known || (known.kind === 'faction' && ability.kind !== 'faction')) byName.set(ability.name, ability)
    }
    return [...byName.values()]
  }
  const vsAbilities = kept(vs).filter((ability) => !asAbility.has(ability.name))
  const theirs = [...kept(catalogue)]
  if (
    vs.abilities.some((ability) => INVULNERABLE.test(ability.name)) !==
      catalogue.abilities.some((ability) => INVULNERABLE.test(ability.name)) &&
    vsSaves === catalogueSaves
  )
    classes.add('invulnerable save')
  const damaged = (name: string) => foldedName(name).match(DAMAGED)?.[1]
  const vsLeft: typeof vsAbilities = []
  for (const ability of vsAbilities) {
    const pair = (match: (other: string) => boolean, kind?: SheetClass) => {
      const at = theirs.findIndex((other) => match(other.name))
      if (at < 0) return false
      const [other] = theirs.splice(at, 1)
      if (kind && other!.name !== ability.name) classes.add(kind)
      return true
    }
    if (pair((other) => other === ability.name)) continue
    if (pair((other) => singular(other) === singular(ability.name), 'spelling')) continue
    const wounds = damaged(ability.name)
    if (wounds && pair((other) => damaged(other) === wounds, 'damaged')) continue
    vsLeft.push(ability)
  }
  // One ability the two sheets print with other values, or one with none, is one difference, for the printed sheet to decide.
  for (const ability of [...vsLeft]) {
    const at = theirs.findIndex((other) => other.kind !== 'faction' && abilityBase(other.name) === abilityBase(ability.name))
    if (ability.kind === 'faction' || at < 0) continue
    const [other] = theirs.splice(at, 1)
    vsLeft.splice(vsLeft.indexOf(ability), 1)
    left.push(`ability: BSData ${other!.name}, VS Data ${ability.name}`)
  }
  const among = (names: readonly string[] | undefined, name: string) =>
    (names ?? []).some((other) => abilityBase(other) === abilityBase(name))
  const supports = vs.abilities.some((ability) => abilityBase(ability.name) === 'support')
  for (const ability of theirs)
    if (ability.kind === 'faction') classes.add('army rule')
    else if (among(vs.granted, ability.name)) classes.add('granted')
    else if (among(vs.offered, ability.name)) classes.add('option wargear')
    else if (supports && abilityBase(ability.name) === 'leader') classes.add('support')
    else left.push(`only BSData has ability ${ability.name}`)
  for (const ability of vsLeft) classes.add(ability.kind === 'faction' ? 'army rule' : 'VS-only ability')
  for (const save of vs.unplaced ?? []) left.push(`${save.model}'s ${save.source} ${save.value} is on no line`)
  return { left, classes }
}

/**
 * Files a reason a datasheet differs by that has no items of its own, as a choice that loses an ability, as one item of
 * its difference too: a ruling settles a difference item by item, so a reason that isn't an item would pass unread once
 * rulings settle every other item.
 */
export function changeAlone(reasons: string[], items: string[], reason: string) {
  reasons.push(reason)
  items.push(reason)
}

/** A difference rulings settled: its datasheet's VS Data unit ID, and the place of each ruling it matched. */
export type SettledDifference = { unit: string; rulings: readonly number[] }

/**
 * The rulings a full comparison leaves unused, by reason: each that settles no difference no other ruling also settles,
 * as removing it leaves every difference ruled, and each compared unit a ruling names none of whose differences it alone
 * settles, by its reason, name and VS Data unit ID, or an entry naming no compared unit by itself. A name stands for each
 * compared unit of that name, so one book's Chaos Spawn that stops differing shows while another book's still differs.
 * `compared` holds the name of each unit the comparison compared, by VS Data unit ID.
 */
export function deadRulings(
  rulings: readonly { units: 'any' | ReadonlySet<string>; why: string }[],
  settled: Iterable<SettledDifference>,
  compared: ReadonlyMap<string, string>,
) {
  const alone = new Map<number, Set<string>>()
  const sharedWith = new Map<number, Set<number>>()
  for (const { unit, rulings: matched } of settled)
    for (const at of matched)
      if (matched.length === 1) alone.set(at, (alone.get(at) ?? new Set()).add(unit))
      else sharedWith.set(at, new Set([...(sharedWith.get(at) ?? []), ...matched.filter((other) => other !== at)]))
  return rulings.flatMap(({ units, why }, at) => {
    const own = alone.get(at)
    if (!own?.size) {
      const others = [...(sharedWith.get(at) ?? [])].map((other) => rulings[other]!.why)
      return [others.length ? `${why}, whose every difference is also settled by: ${others.join('; ')}` : why]
    }
    if (units === 'any') return []
    return [...units].flatMap((entry) => {
      const named = compared.has(entry) ? [entry] : [...compared.keys()].filter((unit) => compared.get(unit) === entry)
      if (!named.length) return [`${why}: ${entry}`]
      return named.flatMap((unit) => (own.has(unit) ? [] : [`${why}: ${compared.get(unit)} (${unit})`]))
    })
  })
}

/**
 * The simulator overrides a comparison leaves unused, by VS Data unit ID: each it never reached, and each it reached whose
 * build the roster fields from BSData or VS Data's checker refuses, as one naming a retired option, where both sides would
 * simulate the catalogue's build and agree. `faults` holds, by unit, what kept each reached override from its VS build.
 */
export function deadOverrides(units: Iterable<string>, faults: ReadonlyMap<string, readonly string[]>) {
  return [...units].flatMap((unit) => {
    const found = faults.get(unit)
    if (!found) return [`simulated as another build: ${unit}`]
    return found.length ? [`simulated as another build: ${unit}, which VS Data doesn't field: ${[...new Set(found)].join('; ')}`] : []
  })
}

/**
 * Whether a keywords difference ("BSData a,b, VS Data a,b,c") is VS Data adding exactly `added` to BSData's keywords and
 * nothing else, so a ruling for one keyword the app prints settles no difference where either side also lacks another.
 */
export function onlyKeywordsAdded(detail: string, added: readonly string[]) {
  const [, bsdata, vs] = /^BSData (\S*), VS Data (\S*)$/.exec(detail) ?? []
  if (bsdata === undefined || vs === undefined) return false
  const bs = new Set(bsdata.split(',').filter(Boolean))
  const own = new Set(vs.split(',').filter(Boolean))
  return (
    [...bs].every((keyword) => own.has(keyword)) &&
    own.size === bs.size + added.length &&
    added.every((keyword) => own.has(keyword) && !bs.has(keyword))
  )
}

/**
 * Whether VS Data grants the keywords a catalogue option gives, given the VS Data choices the options map files the
 * option under (`mapped`), those of its name (`named`), and whether one choice's build has the option's keywords. The
 * map's choices stand for the option whenever it names any, so a same-named choice cannot hide a mapped one that lacks
 * the keywords; each standing choice must agree, and with none standing nothing grants them.
 */
export function optionGrantsAgree<T>(mapped: readonly T[], named: readonly T[], agrees: (choice: T) => boolean) {
  const standing = mapped.length ? mapped : named
  return standing.length > 0 && standing.every(agrees)
}

type VsTake = { option: string; choice: string }

/**
 * Two choices taken together at the smallest of the unit's `sizes` VS Data accepts them at, as two Achilles Ridgerunners
 * take the Spotter and the Survey Augur where one cannot; `null` where no size fits both.
 */
export function vsPairFielding(
  definitions: VsDataDefinitions,
  first: VsRosterUnit,
  sizes: readonly number[],
  one: VsTake,
  other: VsTake,
  army?: string,
): VsRosterUnit | null {
  for (const size of sizes.toSorted((a, b) => a - b)) {
    const fielded = vsResized(definitions, first, size, army)
    // Two choices of one option are taken together in it, as a Tankbusta squad's pulsa rokkit beside a busta rokkit launcha.
    const both =
      one.option === other.option
        ? vsWithChoice(definitions, fielded, one.option, { [one.choice]: 1, [other.choice]: 1 }, army)
        : vsWithChoice(
            definitions,
            vsWithChoice(definitions, fielded, one.option, { [one.choice]: 1 }, army),
            other.option,
            { [other.choice]: 1 },
            army,
          )
    if (!vsUnitProblems(definitions, both, army).length) return both
  }
  return null
}

/**
 * The build that shows a VS Data choice taken: once, as a choice that splits across carriers is taken one at a time, or
 * where the checker refuses that as a uniform option taken on only some of its carriers (`option-uniform`), on all of
 * them, as 5 Lychguard take dispersion shields together or not at all, which is that build only where the checker
 * accepts it. Otherwise the build taking it once stands, for the comparison to show what it differs by.
 */
export function vsChoiceWitness(
  definitions: VsDataDefinitions,
  picked: VsRosterUnit,
  option: Pick<VsUnitOption, 'id' | 'uniform' | 'bounds'>,
  choice: string,
  army?: string,
): VsRosterUnit {
  const once = vsWithChoice(definitions, picked, option.id, { [choice]: 1 }, army)
  if (!option.uniform || !vsUnitProblems(definitions, once, army).some((problem) => problem.code === 'option-uniform')) return once
  const whole = vsWithChoice(definitions, picked, option.id, { [choice]: option.bounds.max }, army)
  return vsUnitProblems(definitions, whole, army).length ? once : whole
}

/** A group of models a unit may add beside the models its size counts: its bounds, and the path to grow it by. */
export type ModelGroup = { min: number; max: number; adjust: readonly string[] }

/**
 * The groups of models a unit may add that its size leaves out (`sizeOf`): optional and bounded, and off `sizePath`, as
 * Wolf Guard Headtakers' 0 to 6 Hunting Wolves beside the 3 to 6 Headtakers the catalogue sizes.
 */
export const optionalModelGroups = <Group extends ModelGroup>(groups: readonly Group[], sizePath: readonly string[], unbounded: number) =>
  groups.filter((group) => group.min === 0 && group.max > 0 && group.max < unbounded && group.adjust.join('/') !== sizePath.join('/'))

/**
 * The sizes a unit fields with its optional model groups: `sizes`, and each of `bodies` with 1 to each group's maximum of
 * its models, one group at a time, wherever `fields` says the catalogue builds that total exactly within its model-count
 * constraints, as 3 Headtakers with 3 Hunting Wolves field 6 and 6 with 6 field 12.
 */
export function sizesWithOptionalModels<Group extends ModelGroup>(
  sizes: readonly number[],
  bodies: readonly number[],
  groups: readonly Group[],
  fields: (body: number, group: Group, count: number) => boolean,
) {
  const found = new Set(sizes)
  for (const group of groups)
    for (const body of bodies) for (let count = 1; count <= group.max; count++) if (fields(body, group, count)) found.add(body + count)
  return [...found].toSorted((left, right) => left - right)
}

/** A value as JSON with its objects' keys sorted, so two builds holding the same choices read alike in any order. */
export const canonical = (value: unknown) =>
  JSON.stringify(value, (_, held: unknown) =>
    held && typeof held === 'object' && !Array.isArray(held)
      ? Object.fromEntries(Object.entries(held).toSorted(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)))
      : held,
  )

/**
 * The most of one piece of wargear a side's legal fieldings hold, as the player could build them: from each of `starts`,
 * the build takes the one of its `steps` that holds the most more of the piece (`held`), again and again until none holds
 * more. The most, not the first, as a Kratos's 4 lascannons come in one swap a cap shares with the swap of 2, which taken
 * first would leave no room for it. Where several steps tie, the first is always followed and up to `ties` more in all,
 * as one of them can block what the others allow together; a build reached twice (`id`) is followed once.
 * `steps` yields only builds the side's own checker accepts, so a cap several choices share, as a Ynnari Reaver squad's
 * two cluster caltrops across its Reavers and its Champion, holds where each choice's own room would allow more; and
 * pieces are counted as the build holds them, so two Battle Sisters each bearing a meltagun count two, and one
 * composition choice holding two mauler chainblades counts both.
 */
export function legalMost<Build>(
  starts: Iterable<Build>,
  held: (build: Build) => number,
  steps: (build: Build) => Iterable<Build>,
  id: (build: Build) => string = canonical,
  ties = 4,
) {
  let most = 0
  let spare = ties
  const seen = new Set<string>()
  const climb = (build: Build, holds: number) => {
    most = Math.max(most, holds)
    let best = holds
    let tied: Build[] = []
    for (const step of steps(build)) {
      const n = held(step)
      if (n > best) {
        best = n
        tied = [step]
      } else if (n === best && n > holds) tied.push(step)
    }
    tied.forEach((step, at) => {
      const key = id(step)
      if (seen.has(key) || (at > 0 && spare-- <= 0)) return
      seen.add(key)
      climb(step, best)
    })
  }
  for (const start of starts) climb(start, held(start))
  return most
}

/**
 * Legal fieldings near `fieldings`: each one `vsUnitProblems` accepts as it is, and for one that only lacks choices
 * several options must take together, as a Daemonic Charioteer's melee weapons, the fewest steps that fill them, up to
 * `depth`, each step leaving no other problem.
 */
export function vsLegalFieldings(definitions: VsDataDefinitions, fieldings: readonly VsRosterUnit[], depth = 3, army?: string) {
  const short = (picked: VsRosterUnit) =>
    vsUnitProblems(definitions, picked, army).every((problem) => problem.code === 'option-group-count')
  return fieldings.flatMap((fielding) => {
    let frontier = [fielding]
    for (let step = 0; step <= depth && frontier.length; step++) {
      const legal = frontier.filter((picked) => !vsUnitProblems(definitions, picked, army).length)
      if (legal.length) return legal
      const seen = new Set<string>()
      frontier = frontier
        .flatMap((picked) => [...vsLegalSteps(definitions, picked, () => true, short, army)])
        .filter((picked) => {
          const key = canonical(picked)
          return !seen.has(key) && Boolean(seen.add(key))
        })
        .slice(0, 64)
    }
    return []
  })
}

/**
 * The VS Data unit's legal steps toward one more of a piece, where `carries` says which wargear choices hold it: each a
 * build `vsUnitProblems` accepts. A choice is taken once more beside its option's others or in place of one of them, as
 * a Stormraven's 2 hurricane bolters replace its 1, the swap a BSData choice of one makes; a uniform option's choice on
 * all its carriers at once, as 3 Allarus Custodians take castellan axes together or not at all; and a closed option's
 * choice with the choice of another that opens it, taken beside that option's others or in place of one, as a Front-line
 * Commander's Noble Steed opens its frag lance, which adds none of the piece and so is never a step alone.
 */
export function* vsLegalSteps(
  definitions: VsDataDefinitions,
  picked: VsRosterUnit,
  carries: (choice: string) => boolean,
  accepts?: (next: VsRosterUnit) => boolean,
  army?: string,
): Generator<VsRosterUnit> {
  const legal = accepts ?? ((next: VsRosterUnit) => !vsUnitProblems(definitions, next, army).length)
  // A choice once more, beside the option's others or in place of one of them, as a required one-of-two option holding
  // the choice that leaves the piece closed trades it for the one that opens it.
  const another = (held: Record<string, number>, choice: string) => {
    const more = { ...held, [choice]: (held[choice] ?? 0) + 1 }
    const traded = Object.entries(held).flatMap(([id, n]) =>
      id !== choice && n > 0 ? [Object.fromEntries(Object.entries({ ...more, [id]: n - 1 }).filter(([, m]) => m > 0))] : [],
    )
    return { more, traded }
  }
  function* takes(from: VsRosterUnit, option: VsUnitOption) {
    const held = from.options?.[option.id] ?? {}
    for (const choice of option.choices) {
      if (!carries(choice.id)) continue
      const { more, traded } = another(held, choice.id)
      const whole = option.uniform && option.bounds.max > choice.count ? [{ [choice.id]: option.bounds.max }] : []
      for (const chosen of [...(choice.count < choice.most ? [more] : []), ...traded, ...whole]) {
        const next = vsWithChoice(definitions, from, option.id, chosen, army)
        if (legal(next)) yield next
      }
    }
  }
  const options = vsUnitOptions(definitions, picked, army)
  for (const option of options) {
    if (!option.choices.some((choice) => carries(choice.id))) continue
    if (option.open) {
      yield* takes(picked, option)
      continue
    }
    for (const other of options) {
      if (other === option || !other.open) continue
      for (const choice of other.choices) {
        const { more, traded } = another(picked.options?.[other.id] ?? {}, choice.id)
        for (const chosen of [...(choice.count < choice.most ? [more] : []), ...traded]) {
          const first = vsWithChoice(definitions, picked, other.id, chosen, army)
          const opens = vsUnitOptions(definitions, first, army).find((candidate) => candidate.id === option.id)
          if (opens?.open) yield* takes(first, opens)
        }
      }
    }
  }
}

/**
 * For each model the unit's first fielding leaves out, the first legal fielding that holds one, at the smallest of the
 * unit's `sizes` that has any: the first fielding resized, then each composition the unit declares with room for the
 * model, then the first fielding with one, two or more of the model in place of others. What that model alone brings,
 * as a Corsair Voidscarred Soul Weaver's Channeller Stones, is reached by no other build.
 */
export function vsAlternateFieldings(
  definitions: VsDataDefinitions,
  first: VsRosterUnit,
  sizes: readonly number[],
  army?: string,
): VsRosterUnit[] {
  const models = definitions.modelsOf(first.unit)
  const fielded = modelCounts(definitions, first)
  const compositions = definitions.get('unit', first.unit)?.data.compositions ?? []
  // Others give way largest first, as the first fielding holds them.
  const order = models.toSorted((one, other) => (fielded.get(other.id) ?? 0) - (fielded.get(one.id) ?? 0))
  function* candidates(model: (typeof models)[number], size: number) {
    const resized = vsResized(definitions, first, size, army)
    yield resized
    const counts = modelCounts(definitions, resized)
    const regrouped = (next: Map<string, number>) => vsRegrouped(definitions, { ...resized, models: Object.fromEntries(next) }, size, army)
    const total = (next: ReadonlyMap<string, number>) => [...next.values()].reduce((sum, n) => sum + n, 0)
    for (const composition of compositions) {
      // Each model within both the composition's bounds and its own at this size, so no refit moves a model past its
      // own maximum onto one the composition leaves out.
      const bounds = new Map(
        models.map((other) => {
          const own = modelBounds(other.data, size)
          return [
            other.id,
            { min: Math.max(own.min, composition[other.id]?.min ?? 0), max: Math.min(own.max, composition[other.id]?.max ?? 0) },
          ]
        }),
      )
      const room = bounds.get(model.id)!
      if (room.max < 1 || [...bounds.values()].some((bound) => bound.min > bound.max)) continue
      const next = new Map(models.map((other) => [other.id, bounds.get(other.id)!.min]))
      next.set(model.id, Math.max(1, room.min))
      // The rest of the size goes to the others the composition has room for, then to the model.
      for (const other of [...order.filter((candidate) => candidate.id !== model.id), model]) {
        const left = size - total(next)
        if (left <= 0) break
        next.set(other.id, next.get(other.id)! + Math.min(left, Math.max(0, bounds.get(other.id)!.max - next.get(other.id)!)))
      }
      if (total(next) === size) yield regrouped(next)
    }
    // n of the model in place of others: taken from the others largest first, else all from any one of them, so where a
    // group holds only one of two models, the model can stand in for the other rather than for a model of a third kind.
    for (let n = 1; n <= modelBounds(model.data, size).max; n++) {
      const needed = n - (counts.get(model.id) ?? 0)
      const others = order.filter((other) => other.id !== model.id)
      const givers = [others, ...others.flatMap((other) => ((counts.get(other.id) ?? 0) >= needed ? [[other]] : []))]
      for (const giving of givers) {
        const next = new Map(counts)
        next.set(model.id, n)
        let over = needed
        for (const other of giving) {
          if (over <= 0) break
          const given = Math.min(over, next.get(other.id) ?? 0)
          next.set(other.id, (next.get(other.id) ?? 0) - given)
          over -= given
        }
        if (over <= 0) yield regrouped(next)
      }
    }
  }
  return models.flatMap((model) => {
    if ((fielded.get(model.id) ?? 0) > 0) return []
    for (const size of sizes.toSorted((a, b) => a - b))
      for (const fielding of candidates(model, size))
        if ((modelCounts(definitions, fielding).get(model.id) ?? 0) > 0 && !vsUnitProblems(definitions, fielding, army).length)
          return [fielding]
    return []
  })
}
