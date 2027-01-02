import type { KindLine } from './battle'
import type { JoinRole } from './battleLimits'
import { groupBy } from './collections'
import { type CustomUnit, isCustomPick } from './customUnits'
import { matchedPlayName, nonMatchedPlayKind, type NonMatchedPlayKind } from './name'
import { countLabel } from './text'
import { plansRedeploy, RESERVE_START_NAMES, type ReserveStart } from './startingPlan'
import { textNickname } from './textRoster'
import type { UnitGroup } from './unitGroups'
import { wargearKey } from './wargearNames'

type Piece = { name: string; count: number }

/**
 * What no model line carries, as a Plasmacyte or wargear the carriers count apart from the catalogue's picks, is left to
 * the unit as a whole; its sworn allegiance is written apart.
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
  /** A Legends or Crucible mark is written as a tag instead. */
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
  startsIn?: ReserveStart
  redeploys?: true
  alliedFaction?: string
  nonMatchedPlay?: NonMatchedPlayKind
  enhancements: readonly string[]
  upgrades: readonly string[]
  /** In `customTextParts`'s words. */
  custom?: readonly string[]
  allegiance?: string
  /** Absent for a unit whose models can't be told apart. */
  modelLines?: readonly { name: string; models: number; wargear: readonly Piece[] }[]
  /** Every piece the unit holds where it has no model lines. */
  wargear: readonly Piece[]
}

export type ListTextRoster = {
  name: string
  faction: string
  size: string
  limit: number
  pointsBudget?: number
  points: number
  detachments: readonly { name: string; points: number | null }[]
  /**
   * `borrowedFrom` names the Detachment a valid King of the Colosseum borrow takes a disposition from; null where the list
   * offers none.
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
export const sectionOf = (group: UnitGroup): Section =>
  group === 'epic-hero' || group === 'character' ? 'character' : group === 'battleline' || group === 'transport' ? group : 'other'

/** `host` is set only where the official app has the host name its joiner. */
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
 * The layout the official app, BattleBase and New Recruit write; what they don't say goes on bullets of its own, a unit is
 * numbered among those written alike, and the footer names the release, though an import uses the current rules.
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
 * The reader takes every priced line as a Detachment but only one unpriced line, so where any has no price they share one
 * line.
 */
function detachmentLines(detachments: ListTextRoster['detachments']) {
  if (!detachments.length) return ['No detachment']
  if (detachments.some(({ points: dp }) => dp === null)) return [detachments.map(({ name }) => oneLine(name)).join(', ')]
  return detachments.map(({ name, points: dp }) => `${oneLine(name)} (${countLabel(dp!, 'Detachment Point')})`)
}

function dispositionLine(disposition: ListTextRoster['disposition']) {
  if (!disposition) return null
  if (disposition.chosen) return `Force Disposition: ${oneLine(disposition.chosen)}`
  const offered = [...new Set(disposition.offered.map(oneLine))]
  if (!offered.length) return null
  return offered.length === 1 ? `Force Disposition: ${offered[0]}` : `Force Dispositions: ${offered.join(', ')}`
}

/** Empty where the pick is no custom unit (`isCustomPick`). */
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
    ...(unit.startsIn ? [`${plansRedeploy(unit) ? 'Redeploys to' : 'Starts in'}: ${RESERVE_START_NAMES[unit.startsIn]}`] : []),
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
  // A reader would count two of a piece on one model as two models, so that unit, like one whose models can't be told
  // apart, says how many it fields.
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
