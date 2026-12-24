import type { JoinRole, KindLine } from './battle'
import { groupBy } from './collections'
import { type CustomUnit, isCustomPick } from './customUnits'
import { matchedPlayName, nonMatchedPlayKind, type NonMatchedPlayKind } from './name'
import { countLabel } from './text'
import { textNickname } from './textRoster'
import type { UnitGroup } from './unitGroups'
import { wargearKey } from './wargearNames'

type Piece = { name: string; count: number }

/**
 * A unit's pieces as a readable list writes them: its sworn allegiance apart, which its wargear lists last; each line of
 * its models by kind with only the pieces the unit holds, under the names it holds them by; and what no line carries, as
 * a unit's Plasmacyte or wargear the carriers count apart from the catalogue's picks, left to the unit as a whole.
 */
export function readableWargear(
  wargear: readonly Piece[],
  allegiance: string | undefined,
  kindLines: readonly (Omit<KindLine, 'wargear'> & { wargear: readonly Piece[] })[] | undefined,
): { modelLines?: KindLine[]; wargear: Piece[] } {
  const held = [...wargear]
  const sworn = allegiance ? held.findLastIndex((piece) => piece.name === allegiance && piece.count === 1) : -1
  if (sworn >= 0) held.splice(sworn, 1)
  const heldNamed = new Map(held.map((piece) => [wargearKey(piece.name), piece.name]))
  const modelLines = kindLines?.map((line) => ({
    name: line.name,
    models: line.models,
    wargear: line.wargear.flatMap((piece) => {
      const name = heldNamed.get(wargearKey(piece.name))
      return name && piece.count > 0 ? [{ name, count: piece.count }] : []
    }),
  }))
  const carried = new Map<string, number>()
  for (const piece of modelLines?.flatMap((line) => line.wargear) ?? [])
    carried.set(piece.name, (carried.get(piece.name) ?? 0) + piece.count)
  const unitWide = held.flatMap((piece) => {
    const count = piece.count - (carried.get(piece.name) ?? 0)
    return count > 0 ? [{ name: piece.name, count }] : []
  })
  return { ...(modelLines ? { modelLines } : {}), wargear: unitWide }
}

export type ListTextUnit = {
  /** The datasheet's name; a Legends or Crucible mark on it is written as a tag instead. */
  name: string
  nickname?: string
  models: number
  points: number
  group: UnitGroup
  warlord: boolean
  /** The place in `units` of the unit this one joins. */
  attachedTo?: number
  joinRole?: JoinRole
  /** The place in `units` of the transport the unit starts the battle in. */
  embarkedIn?: number
  /** The book an allied unit is borrowed from, as players name it. */
  alliedFaction?: string
  nonMatchedPlay?: NonMatchedPlayKind
  enhancements: readonly string[]
  upgrades: readonly string[]
  /** What the player's customisation for narrative play changes, as `customTextParts` names it. */
  custom?: readonly string[]
  allegiance?: string
  /** Each kind of model with what each line carries in all; absent for a unit whose models can't be told apart. */
  modelLines?: readonly { name: string; models: number; wargear: readonly Piece[] }[]
  /** What no model line carries, as wargear the unit holds; every piece the unit holds where it has no model lines. */
  wargear: readonly Piece[]
}

export type ListTextRoster = {
  name: string
  faction: string
  /** The battle size's name, as Strike Force. */
  size: string
  limit: number
  pointsBudget?: number
  points: number
  detachments: readonly { name: string; points: number | null }[]
  /**
   * The Force Disposition the list chose, or none and the ones it keeps open; `borrowedFrom` names the Detachment a valid
   * King of the Colosseum borrow takes one from, whichever card the list chose. Null where the list offers none.
   */
  disposition: { chosen: string | null; offered: readonly string[]; borrowedFrom?: string } | null
  units: readonly ListTextUnit[]
}

type Section = 'character' | 'battleline' | 'transport' | 'other'
const SECTIONS: Record<Section, string> = {
  character: 'CHARACTERS',
  battleline: 'BATTLELINE',
  transport: 'DEDICATED TRANSPORTS',
  other: 'OTHER DATASHEETS',
}
const ALLIED_SECTION = 'ALLIED UNITS'
/** The section of a readable list a unit of this group is written under. */
export const sectionOf = (group: UnitGroup): Section =>
  group === 'epic-hero' || group === 'character' ? 'character' : group === 'battleline' || group === 'transport' ? group : 'other'

/** How a joiner names the unit it joins, and how that unit names the joiner where the official app says so. */
const JOINS: Record<JoinRole, { joiner: string; host?: string }> = {
  leader: { joiner: 'Leading', host: 'Leader' },
  support: { joiner: 'Supporting', host: 'Support' },
  joins: { joiner: 'Joining' },
}

const points = (value: number) => value.toLocaleString('en-GB')
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim()
const bullet = (line: string) => `  • ${line}`
const nested = (line: string) => `     ◦ ${line}`
const counted = (piece: Piece) => `${piece.count}x ${oneLine(piece.name)}`

/**
 * A list as the official app, BattleBase and New Recruit write one: its title and points, the army with its Detachments,
 * Force Disposition and battle size, and its units under the app's section headings, each with a bullet per piece of
 * wargear under a line per kind of model. What those apps don't say is written in their style, on bullets of its own:
 * the Warlord, whom a unit joins and is joined by, the transport it starts in, the book an ally comes from, its
 * allegiance, Enhancements, upgrades and custom name. A unit names another by its datasheet, numbered by its place among
 * the units written under that name where several are. The footer names the release; an import uses the current rules.
 */
export function toListText(roster: ListTextRoster, version: string): string {
  const { units } = roster
  const budget = roster.pointsBudget !== undefined && roster.pointsBudget !== roster.limit ? `, budget ${points(roster.pointsBudget)}` : ''
  const lines = [`${oneLine(roster.name)} (${points(roster.points)} Points)`, '', oneLine(roster.faction)]
  lines.push(...detachmentLines(roster.detachments))
  const disposition = dispositionLine(roster.disposition)
  if (disposition) lines.push(disposition)
  if (roster.disposition?.borrowedFrom) lines.push(`Borrowed detachment: ${oneLine(roster.disposition.borrowedFrom)}`)
  lines.push(`${roster.size} (${points(roster.limit)} Points${budget})`)

  const headingOf = (unit: ListTextUnit) => (unit.alliedFaction ? ALLIED_SECTION : SECTIONS[sectionOf(unit.group)])
  const headings = [...Object.values(SECTIONS), ALLIED_SECTION]
  const order = headings.flatMap((heading) => units.flatMap((unit, at) => (headingOf(unit) === heading ? [at] : [])))

  // Each unit is named as written, numbered by its place in the text among those written alike where several are.
  const written = units.map((unit) => {
    const kind = unit.nonMatchedPlay ?? nonMatchedPlayKind(unit.name)
    return `${oneLine(matchedPlayName(unit.name))}${kind === 'legends' ? ' [Legends]' : kind === 'crucible' ? ' [Crucible]' : ''}`
  })
  const sameName = groupBy(order, (at) => written[at]!)
  const nameOf = (at: number) => {
    const same = sameName.get(written[at]!)!
    return same.length > 1 ? `${written[at]} (${same.indexOf(at) + 1})` : written[at]!
  }
  const joinersOf = groupBy(
    order.filter((at) => units[at]!.attachedTo !== undefined),
    (at) => units[at]!.attachedTo!,
  )

  let section: string | undefined
  for (const at of order) {
    const heading = headingOf(units[at]!)
    if (heading !== section) lines.push('', heading)
    section = heading
    lines.push('', ...unitLines(units[at]!, at, written[at]!, nameOf, joinersOf.get(at) ?? [], units))
  }

  lines.push('', `Exported with Praetorium.gg v${version}`)
  return `${lines.join('\n')}\n`
}

/**
 * Each Detachment on a line with its price, as the app writes them. The reader takes every priced line as a Detachment
 * but only one unpriced line, so where any has no price they share one line, as "Pantheon of Woe, Skyshroud Spearhead".
 */
function detachmentLines(detachments: ListTextRoster['detachments']) {
  if (!detachments.length) return ['No detachment']
  if (detachments.some(({ points: dp }) => dp === null)) return [detachments.map(({ name }) => oneLine(name)).join(', ')]
  return detachments.map(({ name, points: dp }) => `${oneLine(name)} (${countLabel(dp!, 'Detachment Point')})`)
}

/** The card the list chose, its only one, or the ones it keeps open for each battle to choose from. */
function dispositionLine(disposition: ListTextRoster['disposition']) {
  if (!disposition) return null
  if (disposition.chosen) return `Force Disposition: ${oneLine(disposition.chosen)}`
  const offered = [...new Set(disposition.offered.map(oneLine))]
  if (!offered.length) return null
  return offered.length === 1 ? `Force Disposition: ${offered[0]}` : `Force Dispositions: ${offered.join(', ')}`
}

/**
 * What a customisation for narrative play changes, for a text list's "Custom:" line: its points, the abilities the player
 * wrote, the printed ones it takes away, and whether it changes printed stats. None where the pick is no custom unit (`isCustomPick`).
 */
export function customTextParts(pick: { custom?: CustomUnit } | undefined): string[] {
  const custom = pick?.custom
  if (!custom || !isCustomPick(pick)) return []
  const changed = custom.points ? [`${custom.points > 0 ? '+' : '-'}${Math.abs(custom.points)} points`] : []
  const abilities = (custom.abilities ?? []).map((ability) => ability.name.trim()).filter(Boolean)
  const stats = isCustomPick({ custom: { units: custom.units, weapons: custom.weapons } }) ? ['changed stats'] : []
  const removed = (custom.removed ?? []).map((ability) => `without ${ability.name}`)
  return [...changed, ...abilities, ...removed, ...stats]
}

function unitLines(
  unit: ListTextUnit,
  at: number,
  name: string,
  nameOf: (at: number) => string,
  joiners: readonly number[],
  units: readonly ListTextUnit[],
) {
  const nickname = unit.nickname && textNickname(unit.nickname.replace(/\p{Cc}/gu, ' '))
  const joins = unit.attachedTo !== undefined && unit.attachedTo !== at && units[unit.attachedTo] ? unit.attachedTo : undefined
  const embarked = unit.embarkedIn !== undefined && unit.embarkedIn !== at && units[unit.embarkedIn] ? unit.embarkedIn : undefined
  const facts = [
    ...(nickname ? [`Custom name: ${nickname}`] : []),
    ...(unit.warlord ? ['Warlord'] : []),
    ...(joins === undefined ? [] : [`${JOINS[unit.joinRole ?? 'leader'].joiner}: ${nameOf(joins)}`]),
    ...(embarked === undefined ? [] : [`Embarked in: ${nameOf(embarked)}`]),
    ...joiners.flatMap((joiner) => {
      const host = JOINS[units[joiner]!.joinRole ?? 'leader'].host
      return host && joiner !== at ? [`${host}: ${nameOf(joiner)}`] : []
    }),
    ...(unit.alliedFaction ? [`Allied from: ${oneLine(unit.alliedFaction)}`] : []),
    ...(unit.allegiance ? [`Allegiance: ${oneLine(unit.allegiance)}`] : []),
    ...unit.enhancements.map((enhancement) => `Enhancement: ${oneLine(enhancement)}`),
    ...unit.upgrades.map(oneLine),
    ...(unit.custom?.length ? [`Custom: ${unit.custom.map(oneLine).join(', ')}`] : []),
  ]
  const unitWide = unit.wargear.filter((piece) => piece.count > 0)
  const modelLines = unit.modelLines ?? []
  // One model's wargear is the unit's own, unless it carries two of a piece, which a reader would count as two models; a
  // unit whose models can't be told apart says how many it fields.
  const single =
    unit.models === 1 && modelLines.length <= 1 && [...(modelLines[0]?.wargear ?? []), ...unit.wargear].every((piece) => piece.count <= 1)
  const gear = single
    ? [...(modelLines[0]?.wargear ?? []), ...unitWide].filter((piece) => piece.count > 0).map((piece) => bullet(counted(piece)))
    : [
        ...(modelLines.length ? [] : [bullet(countLabel(unit.models, 'model'))]),
        ...unitWide.map((piece) => bullet(counted(piece))),
        ...modelLines.flatMap((line) => [
          bullet(`${line.models}x ${oneLine(line.name)}`),
          ...line.wargear.filter((piece) => piece.count > 0).map((piece) => nested(counted(piece))),
        ]),
      ]
  return [`${name} (${points(unit.points)} Points)`, ...facts.map(bullet), ...gear]
}
