import { type CatalogueIndex, type Definition, definitionAndTarget, resolve } from '../../src/core/catalogue'
import { childrenOf, requiredCount } from '../../src/core/definitions'
import type { Selection } from '../../src/core/evaluate'
import { legacyOptionSelections, type LegacyOptions } from '../../src/core/legacyIds'
import { buildUnit, type CatalogueUnit } from '../../src/core/roster'
import { wargearOf } from '../../src/core/wargear'
import type { VsDataDefinitions } from '../../src/core/vsDataConstruction'
import { vsModels } from '../../src/shared/importedVsPicks'
import { datasheetOf } from '../../src/shared/vsDataPoints'
import { vsKnownWargear, vsSpelling, vsWargear } from '../../src/shared/wargearSpellings'

type Bag = Map<string, number>
type Entry = LegacyOptions[string]
export type KeyReading =
  | { status: 'match' | 'fielded' | 'unread' }
  | { status: 'copies'; size: number }
  | { status: 'differs' | 'core-count'; size: number; vs: string; bsdata: string }
export type BaseReading =
  | { status: 'match' | 'unread' }
  | { status: 'differs' | 'core-count' | 'ruled'; size: number; vs: string; bsdata: string; detail: string; why?: string }
/** A difference a base may keep: the map key of its entry, a pattern for `BaseReading.detail`, and the card that shows it. */
export type Ruling = { entry: string; detail: RegExp; why: string }

const add = (bag: Bag, name: string, n: number) => {
  const total = (bag.get(name) ?? 0) + n
  if (total) bag.set(name, total)
  else bag.delete(name)
}
const written = (bag: Bag) =>
  [...bag]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([name, n]) => `${n}x ${name}`)
    .join(', ')

/**
 * A selection with each collective entry counted for every copy of the entries above its nearest entry, groups between
 * them read through, as BattleScribe stores it: a collective entry's count is the total across that entry's count alone
 * (three Wardens' three spears, eighteen Shock Troopers' eighteen lasguns), and what a collective entry holds counts as
 * one copy of it. `fieldedCount` reads every collective count as the unit's total instead, so two Sergeants' laspistols,
 * one in each Sergeant's bundle, read as one; this reading tells that core miscount from a map fault. `outer` multiplies
 * the counts of the entries above `nearest`, the count of the entry `selection` is or sits in.
 */
function perCarrier(selection: Selection, index: CatalogueIndex, outer = 1, nearest = selection.count ?? 1): Selection {
  return {
    ...selection,
    selections: selection.selections?.map((child) => {
      const definition = index.definitions.get(child.id)
      const held = definition ? definitionAndTarget(definition, index) : []
      const collective = held.some((part) => 'collective' in part && part.collective)
      const group = definition !== undefined && resolve(definition, index).type === undefined
      const read = group
        ? perCarrier(child, index, outer, nearest)
        : collective
          ? perCarrier(child, index, outer, 1)
          : perCarrier(child, index, outer * nearest, child.count ?? 1)
      return collective ? { ...read, count: (child.count ?? 1) * outer } : read
    }),
  }
}

/**
 * Reads mapped `options.json` keys for the loadout gate (`scripts/checkOptionLoadouts.ts`): a key whose choice is in its
 * datasheet's first fielding passes, as the reader counts its spreads from there; any other is read through the map for a
 * BSData pick that takes it, its choice opened by the option above it, and the VS Data wargear that gives is compared with
 * BSData's for the same pick as players see it (`wargearOf`), through the reviewed spellings. A key that differs only by
 * `fieldedCount`'s collective miscount is a `core-count` case, not a map fault. A pick the map leaves unread falls back to
 * the catalogue.
 */
export function optionLoadouts(index: CatalogueIndex, definitions: VsDataDefinitions) {
  const bsdataBag = (selection: Selection, known: ReadonlySet<string>) => {
    const bag: Bag = new Map()
    for (const { name, count } of wargearOf(selection, index)) add(bag, vsSpelling(name, known), count)
    return bag
  }
  const vsBag = (unit: string, models: Record<string, number>, selections: Record<string, Record<string, number>>) => {
    const options: Record<string, Record<string, number>> = {}
    for (const part of [definitions.get('unit', unit)?.data.defaults ?? {}, selections])
      for (const [option, chosen] of Object.entries(part))
        for (const [wargear, n] of Object.entries(chosen)) (options[option] ??= {})[wargear] = (options[option]?.[wargear] ?? 0) + n
    const bag: Bag = new Map()
    for (const [name, n] of vsWargear(definitions, { unit, models, options })) add(bag, name, n)
    return bag
  }

  /** VS Data's models for the unit at a size, as the importer counts them; null at a size VS Data does not field. */
  const vsFielding = (unit: string, size: number) => {
    const models = vsModels(definitions, unit, new Map(), size)
    return models && Object.values(models).reduce((total, n) => total + n, 0) === size ? models : null
  }

  /**
   * A group's counts with one more of an option, in place of another it holds when full (at `room`, the group's own
   * unless the caller sets it); unchanged where the option fills it.
   */
  const oneMore = (choice: CatalogueUnit['choices'][number], optionId: string, room = choice.room) => {
    const counts = Object.fromEntries(choice.options.map(({ id, count }) => [id, count]))
    const held = Object.values(counts).reduce((total, n) => total + n, 0)
    const given = held >= room ? choice.options.find(({ id, count }) => id !== optionId && count > 0) : undefined
    if (held < room || given) {
      if (given) counts[given.id]!--
      counts[optionId] = (counts[optionId] ?? 0) + 1
    }
    return counts
  }

  /** The copies a unit holds of the entry nearest above a choice. */
  const copiesAbove = (unit: CatalogueUnit, choiceKey: string) => {
    const entryId = choiceKey
      .split('/')
      .slice(0, -1)
      .findLast((id) => {
        const definition = index.definitions.get(id)
        return definition !== undefined && resolve(definition, index).type !== undefined
      })
    let copies = 0
    const walk = (node: Selection) => {
      if (node.id === entryId) copies += node.count ?? 1
      for (const child of node.selections ?? []) walk(child)
    }
    walk(unit.selection)
    return copies || 1
  }

  /**
   * The BSData pick that takes a key on `at`, the datasheet's fielding at one size: the option its choice sits under is
   * taken first where `at` holds none of it (a choice another opens, or a model a squad fields none of, which a real
   * pick's squad spread fields), then the key's option, one more of it in a group of several. A group beneath a model the
   * pick fields that way is full at what she holds, as a group several such models share holds room for all of them
   * (the Dominions' special weapons), so her option takes the place of her fill. A single pick on an entry of several
   * copies is made for every copy, which one key cannot say, so it is not taken there and the reading says so.
   */
  const taking = (entryId: string, at: CatalogueUnit, key: string) => {
    const choiceKey = key.slice(0, key.lastIndexOf('|'))
    const optionId = key.slice(key.lastIndexOf('|') + 1)
    const parent = at.choices
      .flatMap((choice) => choice.options.map((option) => ({ choice, option })))
      .find(({ choice, option }) => choiceKey.startsWith(`${choice.key}/${option.id}/`))
    const choices: Record<string, string> = {}
    const spreads: Record<string, Record<string, number>> = {}
    const fielded = parent !== undefined && parent.choice.room > 1 && parent.option.count === 0
    if (parent && parent.choice.room === 1 && parent.choice.chosen !== parent.option.id) choices[parent.choice.key] = parent.option.id
    else if (fielded) spreads[parent.choice.key] = oneMore(parent.choice, parent.option.id)
    const opened = Object.keys(choices).length + Object.keys(spreads).length > 0
    // A choice opened by another unit composition is made at that composition's size.
    const offering = (size?: number) => {
      const unit = opened ? buildUnit(entryId, index, size, choices, { spreads }) : at
      return unit?.choices.some((candidate) => candidate.key === choiceKey) ? unit : null
    }
    const from = offering(at.size.models) ?? (opened ? offering() : null)
    const choice = from?.choices.find((candidate) => candidate.key === choiceKey)
    if (!from || !choice) return null
    if (choice.room === 1) {
      if (copiesAbove(from, choiceKey) > 1) return 'copies' as const
      choices[choiceKey] = optionId
    } else
      spreads[choiceKey] = oneMore(
        choice,
        optionId,
        fielded
          ? Math.max(
              1,
              choice.options.reduce((n, { count }) => n + count, 0),
            )
          : choice.room,
      )
    // Her group as the builder filled it is built from the spread that fields her, so the builder is not handed it again.
    const unchanged = fielded && choice.options.every(({ id, count }) => spreads[choiceKey]?.[id] === count)
    const built = unchanged ? Object.fromEntries(Object.entries(spreads).filter(([group]) => group !== choiceKey)) : spreads
    const pick = buildUnit(entryId, index, from.size.models, choices, { spreads: built })
    return pick && { pick, choices, spreads, unchanged }
  }

  /** VS Data's gear for a pick read through the map, less BSData's, item by item; null where it is unread. */
  const gap = (
    entry: Entry,
    first: CatalogueUnit,
    pick: { choices: Record<string, string>; spreads: Record<string, Record<string, number>> },
    built: CatalogueUnit,
  ) => {
    // An entry whose base stays unmatched is read without it: its keys change a pick by what they say all the same.
    const reading = legacyOptionSelections(
      entry.base === 'unmatched' ? { ...entry, base: undefined } : entry,
      pick,
      (group, option) => first.choices.find((held) => held.key === group)?.options.find((held) => held.id === option)?.count ?? 0,
      built.choices,
    )
    const models = vsFielding(entry.unit, built.size.models)
    if (!reading || !models) return null
    const known = vsKnownWargear(definitions, entry.unit)
    const vs = vsBag(entry.unit, models, reading.selections)
    const bsdata = bsdataBag(built.selection, known)
    const counted = bsdataBag(perCarrier(built.selection, index), known)
    const less = (from: Bag, by: Bag) => {
      const difference: Bag = new Map(from)
      for (const [name, n] of by) add(difference, name, -n)
      return written(difference)
    }
    return { vs: written(vs), bsdata: written(bsdata), gap: less(vs, bsdata), counted: less(vs, counted) }
  }

  /**
   * A key read at one size: the pick that takes it against the same fielding without it, so it differs where VS Data's
   * gear moves from BSData's by other than the fielding's own difference, the base's to answer for. `fielded` where the
   * pick changes nothing, as the key's option is the fielding's own; such a key must map to nothing, or a value the base
   * cancels would pass, so one that maps something differs, as does a key that is the default weapon of a model the pick
   * fields. `copies` where the key is a single pick on an entry of several copies: the app takes it for every copy while
   * the reader applies the key once, a reader miscount the gate shows rather than reads.
   */
  const keyAt = (entry: Entry, mapKey: string, key: string, first: CatalogueUnit, at: CatalogueUnit): KeyReading => {
    const taken = taking(datasheetOf(mapKey), at, key)
    if (taken === 'copies') return { status: 'copies', size: at.size.models }
    if (!taken) return { status: 'unread' }
    const translation = entry.choices[key]
    const mapsSomething = translation !== undefined && 'options' in translation && Object.keys(translation.options).length > 0
    const mapsIt = (bsdata: string): KeyReading => ({
      status: 'differs',
      size: at.size.models,
      vs: `maps ${JSON.stringify(translation && 'options' in translation ? translation.options : {})}`,
      bsdata,
    })
    // The same pick without the key: each choice and group it makes as the fielding holds them.
    const held = (group: string) => at.choices.find((choice) => choice.key === group)
    const without = {
      choices: Object.fromEntries(
        Object.keys(taken.choices).flatMap((group) => (held(group)?.chosen ? [[group, held(group)!.chosen]] : [])),
      ),
      spreads: Object.fromEntries(
        Object.keys(taken.spreads).map((group) => [
          group,
          Object.fromEntries((held(group)?.options ?? []).map(({ id, count }) => [id, count])),
        ]),
      ),
    }
    // The fielding's own option: the pick changes nothing, so the base check reads the key at the sizes it counts.
    if (JSON.stringify(without) === JSON.stringify({ choices: taken.choices, spreads: taken.spreads }))
      return mapsSomething ? mapsIt("the fielding's own option") : { status: 'fielded' }
    // A model the pick fields keeps her default weapon from the key that fields her: a saved pick holds only the group
    // a player touched, so a default-weapon key that adds it back would count it twice.
    if (taken.unchanged && mapsSomething) return mapsIt('the default weapon of the model the pick fields')
    const read = gap(entry, first, taken, taken.pick)
    const plain = gap(entry, first, without, at)
    if (!read || !plain) return { status: 'unread' }
    if (read.gap === plain.gap) return { status: 'match' }
    const size = at.size.models
    return { status: read.counted === plain.counted ? 'core-count' : 'differs', size, vs: read.vs, bsdata: read.bsdata }
  }

  const baseOf = (mapKey: string) => {
    const entryId = datasheetOf(mapKey)
    return index.definitions.has(entryId) ? buildUnit(entryId, index) : null
  }

  /**
   * A mapped `base` read for BSData's first fielding at every size the datasheet takes: its choices through the map, the
   * VS Data gear that gives against BSData's, through the reviewed spellings. The first size that differs is reported
   * with the difference, VS Data's count less BSData's for each item, which a ruling for the entry may excuse; one that
   * differs only by `fieldedCount`'s collective miscount is a `core-count` case.
   */
  const readBase = (entry: Entry, mapKey: string, rulings: readonly Ruling[]): BaseReading => {
    const entryId = datasheetOf(mapKey)
    const first = baseOf(mapKey)
    if (!first || entry.base === 'unmatched') return { status: 'unread' }
    const known = vsKnownWargear(definitions, entry.unit)
    const sizes = first.size.options ?? Array.from({ length: first.size.max - first.size.min + 1 }, (_, i) => first.size.min + i)
    let read = false
    for (const size of sizes) {
      const built = buildUnit(entryId, index, size)
      if (!built) continue
      const choices: Record<string, string> = {}
      const spreads: Record<string, Record<string, number>> = {}
      for (const choice of built.choices)
        if (choice.room > 1) spreads[choice.key] = Object.fromEntries(choice.options.map(({ id, count }) => [id, count]))
        else if (choice.chosen) choices[choice.key] = choice.chosen
      const reading = legacyOptionSelections(
        entry,
        { choices, spreads },
        (group, option) => first.choices.find((held) => held.key === group)?.options.find((held) => held.id === option)?.count ?? 0,
        built.choices,
      )
      const models = vsFielding(entry.unit, built.size.models)
      if (!reading || !models) continue
      read = true
      const bsdata = bsdataBag(built.selection, known)
      const vs = vsBag(entry.unit, models, reading.selections)
      const difference: Bag = new Map(vs)
      for (const [name, n] of bsdata) add(difference, name, -n)
      if (!difference.size) continue
      const detail = [...difference]
        .toSorted(([a], [b]) => a.localeCompare(b))
        .map(([name, n]) => `${n > 0 ? '+' : ''}${n}x ${name}`)
        .join(', ')
      const ruling = rulings.find((candidate) => candidate.entry === mapKey && candidate.detail.test(detail))
      const status = ruling
        ? 'ruled'
        : written(bsdataBag(perCarrier(built.selection, index), known)) === written(vs)
          ? 'core-count'
          : 'differs'
      return { status, size, vs: written(vs), bsdata: written(bsdata), detail, why: ruling?.why }
    }
    return { status: read ? 'match' : 'unread' }
  }

  /**
   * A key read at the datasheet's first size and at the largest other size VS Data fields: the first that differs, else
   * a core-count case, else a match where either size reads it, else `fielded` where it is the fielding's own option.
   */
  const read = (entry: Entry, mapKey: string, key: string): KeyReading => {
    const entryId = datasheetOf(mapKey)
    const first = baseOf(mapKey)
    if (!first) return { status: 'unread' }
    const larger = (
      first.size.options ?? Array.from({ length: first.size.max - first.size.min + 1 }, (_, i) => first.size.min + i)
    ).findLast((size) => size !== first.size.models && vsFielding(entry.unit, size))
    const second = larger === undefined ? null : buildUnit(entryId, index, larger)
    const readings = [first, ...(second ? [second] : [])].map((at) => keyAt(entry, mapKey, key, first, at))
    return (
      readings.find(({ status }) => status === 'differs') ??
      readings.find(({ status }) => status === 'core-count') ??
      readings.find(({ status }) => status === 'copies') ??
      readings.find(({ status }) => status === 'match') ??
      readings.find(({ status }) => status === 'fielded') ?? { status: 'unread' }
    )
  }

  /** A group a pick must make among several options that names no default, which the builder fills with the first. */
  const guessing = (definition: Definition) =>
    resolve(definition, index).type === undefined &&
    requiredCount(definition, index) >= 1 &&
    childrenOf(definition, index).length > 1 &&
    !definitionAndTarget(definition, index).some((held) => 'defaultSelectionEntryId' in held && held.defaultSelectionEntryId)
  const holdsGuess = (definition: Definition, depth = 0): boolean =>
    depth < 4 && childrenOf(definition, index).some(({ definition: child }) => guessing(child) || holdsGuess(child, depth + 1))
  /** Whether the key's option, or a group on its choice's path, is filled by such a guess. */
  const unsure = (key: string) => {
    const option = index.definitions.get(key.slice(key.lastIndexOf('|') + 1))
    const above = key
      .slice(0, key.lastIndexOf('|'))
      .split('/')
      .slice(0, -1)
      .flatMap((id) => index.definitions.get(id) ?? [])
    return (option !== undefined && holdsGuess(option)) || above.some(guessing)
  }

  /**
   * An unsure key's reading for the pick that takes it, wherever its choice sits, and what the builder filled each guessed
   * group with on the way: every such group on the choice's path or within the option, by its ID, as the options it holds
   * in the pick, sorted and joined by commas, and the copies of a group several models hold joined by semicolons.
   */
  const confirm = (entry: Entry, mapKey: string, key: string) => {
    const base = baseOf(mapKey)
    const taken = base && taking(datasheetOf(mapKey), base, key)
    if (!taken || taken === 'copies') return { reading: { status: 'unread' } as KeyReading, firstFills: {} }
    const optionId = key.slice(key.lastIndexOf('|') + 1)
    const path = new Set(key.slice(0, key.lastIndexOf('|')).split('/'))
    const copies: Record<string, string[]> = {}
    const walk = (node: Selection, within: boolean) => {
      const definition = index.definitions.get(node.id)
      if (definition && (within || path.has(node.id)) && guessing(definition))
        (copies[node.id] ??= []).push(
          (node.selections ?? [])
            .map((child) => child.id)
            .toSorted()
            .join(','),
        )
      for (const child of node.selections ?? []) walk(child, within || node.id === optionId)
    }
    walk(taken.pick.selection, false)
    const firstFills = Object.fromEntries(Object.entries(copies).map(([group, fills]) => [group, fills.toSorted().join(';')]))
    return { reading: read(entry, mapKey, key), firstFills }
  }

  return { read, unsure, confirm, readBase }
}

/**
 * Whether a key recorded in `catalogue/legacy-ids/options-confirmed.json` stays confirmed: its reading still matches
 * BSData's gear, and the builder still fills every guessed group it was confirmed with (`recorded`) as it did then.
 */
export function stillConfirmed(
  recorded: Readonly<Record<string, string>> | undefined,
  reading: KeyReading,
  found: Readonly<Record<string, string>>,
) {
  return (
    recorded !== undefined &&
    reading.status === 'match' &&
    Object.keys(recorded).length === Object.keys(found).length &&
    Object.entries(recorded).every(([group, filled]) => found[group] === filled)
  )
}
