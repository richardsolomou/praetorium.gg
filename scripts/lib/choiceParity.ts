import type { VsDataDefinitions } from '../../src/core/vsDataConstruction'
import { modelCounts, type VsRosterUnit } from '../../src/core/vsDataRoster'
import { vsRegrouped, vsResized, vsUnitProblems, vsWithChoice } from '../../src/core/vsDataUnit'
import { withInvulnerableColumn } from '../../src/core/datasheetStructure'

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
 * A VS build's Unit lines with each save only its bearers gain on the line the catalogue prints it on: the one line of
 * the bearer's model that names what it bears ("Deathwatch Veteran (Storm Shield)", "Navis Armsman w/ heavy shotgun")
 * and prints no save. The model's own line, which those without it keep, never takes it. The line names the bearer's
 * model or the start of its name, and the save's source or one of the build's `pieces`; a save with no such line, or
 * with several, stays off every line.
 */
export function withBearerSaves(lines: readonly UnitLine[], saves: readonly BearerSave[], pieces: readonly string[]): UnitLine[] {
  const lower = (text: string) => text.replace(/[’‘]/g, "'").toLowerCase()
  const named = pieces.map(lower)
  const takes = new Map<UnitLine, string>()
  for (const save of saves) {
    const model = lower(save.model)
    const bearing = lines.filter((line) => {
      const bearer = line.name.match(/^(.+?) (?:\((.+)\)|w\/ (.+))$/)
      if (!bearer || line.values.some((value) => value.name === 'InSv')) return false
      const base = lower(bearer[1]!)
      const borne = lower(bearer[2] ?? bearer[3]!)
      return (
        (model === base || model.startsWith(`${base} `)) &&
        (borne === lower(save.source) || named.some((piece) => piece === borne || piece.endsWith(` ${borne}`)))
      )
    })
    if (bearing.length === 1 && !takes.has(bearing[0]!)) takes.set(bearing[0]!, save.value)
  }
  return lines.map((line) => {
    const value = takes.get(line)
    return value ? { ...line, values: withInvulnerableColumn(line.values, { name: 'InSv', value }) } : line
  })
}

/**
 * The rulings a full comparison leaves unused: each no difference matched, by its reason, and each unit a ruling names
 * by ID that none of its matched differences came from, by its reason and the ID. `matched` holds, by a ruling's place,
 * the units whose differences it matched.
 */
export function deadRulings(
  rulings: readonly { units: RegExp | ReadonlySet<string>; why: string }[],
  matched: ReadonlyMap<number, ReadonlySet<string>>,
) {
  return rulings.flatMap(({ units, why }, at) => {
    const hit = matched.get(at)
    if (!hit?.size) return [why]
    return units instanceof RegExp ? [] : [...units].filter((unit) => !hit.has(unit)).map((unit) => `${why}: ${unit}`)
  })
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
): VsRosterUnit | null {
  for (const size of sizes.toSorted((a, b) => a - b)) {
    const fielded = vsResized(definitions, first, size)
    // Two choices of one option are taken together in it, as a Tankbusta squad's pulsa rokkit beside a busta rokkit launcha.
    const both =
      one.option === other.option
        ? vsWithChoice(definitions, fielded, one.option, { [one.choice]: 1, [other.choice]: 1 })
        : vsWithChoice(definitions, vsWithChoice(definitions, fielded, one.option, { [one.choice]: 1 }), other.option, {
            [other.choice]: 1,
          })
    if (!vsUnitProblems(definitions, both).length) return both
  }
  return null
}

/**
 * For each model the unit's first fielding leaves out, the smallest legal fielding of the unit's `sizes` that holds one,
 * in place of one model of another kind, as a ten-model Corsair Voidscarred squad's Soul Weaver: what that model alone
 * brings is reached by no other build.
 */
export function vsAlternateFieldings(definitions: VsDataDefinitions, first: VsRosterUnit, sizes: readonly number[]): VsRosterUnit[] {
  const models = definitions.modelsOf(first.unit)
  const fielded = modelCounts(definitions, first)
  return models.flatMap((model) => {
    if ((fielded.get(model.id) ?? 0) > 0) return []
    for (const size of sizes.toSorted((a, b) => a - b)) {
      const resized = vsResized(definitions, first, size)
      const counts = modelCounts(definitions, resized)
      for (const other of models) {
        const n = counts.get(other.id) ?? 0
        if (other.id === model.id || n < 1) continue
        const swapped = vsRegrouped(
          definitions,
          { ...resized, models: { ...Object.fromEntries(counts), [model.id]: 1, [other.id]: n - 1 } },
          size,
        )
        if ((modelCounts(definitions, swapped).get(model.id) ?? 0) > 0 && !vsUnitProblems(definitions, swapped).length) return [swapped]
      }
    }
    return []
  })
}
