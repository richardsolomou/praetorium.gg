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
export type KeyReading = { status: 'first' | 'match' | 'unread' } | { status: 'differs' | 'core-count'; vs: string; bsdata: string }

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

  const read = (entry: Entry, mapKey: string, key: string): KeyReading => {
    const entryId = datasheetOf(mapKey)
    const base = index.definitions.has(entryId) ? buildUnit(entryId, index) : null
    const choiceKey = key.slice(0, key.lastIndexOf('|'))
    const optionId = key.slice(key.lastIndexOf('|') + 1)
    if (!base || base.choices.some((choice) => choice.key === choiceKey)) return { status: 'first' }
    // The pick that opens the choice: the first fielding's option whose path the choice lies under.
    const opener = base.choices
      .flatMap((choice) => choice.options.map((option) => ({ choice, option })))
      .find(({ choice, option }) => choiceKey.startsWith(`${choice.key}/${option.id}/`))
    const choices: Record<string, string> = opener ? { [opener.choice.key]: opener.option.id } : {}
    const opened = opener ? buildUnit(entryId, index, undefined, choices) : null
    const choice = opened?.choices.find((candidate) => candidate.key === choiceKey)
    if (!opened || !choice) return { status: 'unread' }
    const spreads: Record<string, Record<string, number>> = {}
    if (choice.room === 1) choices[choiceKey] = optionId
    else {
      // One more of the option, in place of another the group holds when it is full; an option that already fills the
      // group is the unit as it opens.
      const counts = Object.fromEntries(choice.options.map(({ id, count }) => [id, count]))
      const held = Object.values(counts).reduce((total, n) => total + n, 0)
      const given = held >= choice.room ? choice.options.find(({ id, count }) => id !== optionId && count > 0) : undefined
      if (held < choice.room || given) {
        if (given) counts[given.id]!--
        counts[optionId] = (counts[optionId] ?? 0) + 1
      }
      spreads[choiceKey] = counts
    }
    const pick = buildUnit(entryId, index, undefined, choices, { spreads })
    const reading = legacyOptionSelections(
      entry,
      { choices, spreads },
      (group, option) => base.choices.find((held) => held.key === group)?.options.find((held) => held.id === option)?.count ?? 0,
    )
    // VS Data fields the unit at the pick's size, as the importer counts its models.
    const models = pick && vsModels(definitions, entry.unit, new Map(), pick.size.models)
    if (!pick || !reading || !models) return { status: 'unread' }
    const known = vsKnownWargear(definitions, entry.unit)
    const bsdata = written(bsdataBag(pick.selection, known))
    const vs = written(vsBag(entry.unit, models, reading.selections))
    if (bsdata === vs) return { status: 'match' }
    return { status: written(bsdataBag(perCarrier(pick.selection, index), known)) === vs ? 'core-count' : 'differs', vs, bsdata }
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

  return { read, unsure }
}
