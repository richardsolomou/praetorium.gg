import { attachedHost } from './attachedUnits'
import type { JoinRole } from './battle'
import { type CatalogueEdition, editionLabel } from './catalogueEdition'
import { groupBy } from './collections'
import { matchedPlayName, nonMatchedPlayKind, type NonMatchedPlayKind } from './name'
import { textNickname, type TextRoster, type TextRosterUnit } from './textRoster'
import type { UnitGroup } from './unitGroups'
import { wargearKey } from './wargearNames'

type Piece = { name: string; count: number }
type KindLine = { name: string; models: number; wargear: Piece[] }

/**
 * A unit's pieces as a readable list writes them: its sworn allegiance apart, which its wargear lists last; each line of
 * its models by kind with only the pieces the unit holds, under the names it holds them by; and what no line carries, as
 * a unit's Plasmacyte or wargear the carriers count apart from the catalogue's picks, left to the unit as a whole.
 */
export function readableWargear(
  wargear: readonly Piece[],
  allegiance: string | undefined,
  kindLines: readonly { name: string; models: number; wargear: readonly Piece[] }[] | undefined,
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

export type PraetoriumTextUnit = {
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
  allegiance?: string
  /** Each kind of model with what each line carries in all; absent for a unit whose models can't be told apart. */
  modelLines?: readonly { name: string; models: number; wargear: readonly Piece[] }[]
  /** What no model line carries, as wargear the unit holds; every piece the unit holds where it has no model lines. */
  wargear: readonly Piece[]
}

export type PraetoriumTextRoster = {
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
  units: readonly PraetoriumTextUnit[]
}

type Section = 'character' | 'battleline' | 'transport' | 'other'
const SECTIONS: Record<Section, string> = {
  character: 'CHARACTERS',
  battleline: 'BATTLELINE',
  transport: 'DEDICATED TRANSPORTS',
  other: 'OTHER DATASHEETS',
}
const ALLIED_SECTION = 'ALLIED UNITS · '
/** The section of a readable list a unit of this group is written under. */
export const sectionOf = (group: UnitGroup): Section =>
  group === 'epic-hero' || group === 'character' ? 'character' : group === 'battleline' || group === 'transport' ? group : 'other'

const ROLE_TAGS: Record<JoinRole, string> = { leader: 'Leader', support: 'Support', joins: 'Joins' }
const ROLES = new Set(Object.values(ROLE_TAGS))
const MARKS = new Set(['Warlord', 'Legends', 'Crucible'])
const ALLIED = 'Allied: '
/** A main-army unit joining an allied host, whose section would otherwise read it from the host's book. */
const OWN_BOOK = 'Own book'
const BORROWED = ' · Borrowed detachment: '
const MARK = 'Praetorium.gg · v'
const RULESET = /^(?:[a-z0-9-]{1,20}~)?[^\s~]{1,40}$/

const points = (value: number) => value.toLocaleString('en-GB')
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim()
/** A nickname between double quotes, its own quotes and backslashes escaped so it reads back as written. */
const quoted = (nickname: string | undefined) => {
  const named = nickname && textNickname(nickname.replace(/\p{Cc}/gu, ' '))
  return named ? ` "${named.replace(/["\\]/g, '\\$&')}"` : ''
}
const counted = (piece: Piece, each: number) => (piece.count === each ? piece.name : `${piece.count}× ${piece.name}`)
const pieces = (held: readonly Piece[], each: number) =>
  held
    .filter((piece) => piece.count > 0)
    .map((piece) => counted(piece, each))
    .join(', ')
const dp = (value: number | null) => (value === null ? '' : ` (${value} DP)`)

/** Whether a text is Praetorium's own readable export, by the footer only it writes. */
export const isPraetoriumText = (text: string) => /^Praetorium\.gg · v/m.test(text)

/**
 * A list as Praetorium's readable text: a header with its points, army, Detachments and Force Disposition; its units under
 * the app's section headings, each unit joining another written beneath it and each model line with what it carries; and
 * a footer naming the release and rules version an import reads it with.
 */
export function toPraetoriumText(
  roster: PraetoriumTextRoster,
  meta: { version: string; ruleset: string; edition?: Pick<CatalogueEdition, 'name' | 'status'> },
): string {
  const { units } = roster
  const budget =
    roster.pointsBudget !== undefined && roster.pointsBudget !== roster.limit ? ` (budget: ${points(roster.pointsBudget)} pts)` : ''
  const lines = [
    `${oneLine(roster.name)} — ${points(roster.points)} / ${points(roster.limit)} pts${budget}`,
    `${oneLine(roster.faction)} · ${roster.size}`,
    detachmentLine(roster.detachments),
  ]
  const disposition = dispositionLine(roster.disposition)
  if (disposition) lines.push(disposition)

  // A joiner is written under the unit it joins, whatever its own section; one whose host the list leaves out, or whose
  // chain loops back on itself, stands alone.
  const keyed = units.map((unit, at) => ({ key: at, attachedTo: unit.attachedTo }))
  const joiners = keyed.filter((unit) => attachedHost(keyed, unit) !== unit)
  const joinersOf = groupBy(joiners, (joiner) => joiner.attachedTo)
  const bySection = groupBy(
    keyed.flatMap((unit) => (joiners.includes(unit) ? [] : [unit.key])),
    (at) => (units[at]!.alliedFaction ? `${ALLIED_SECTION}${oneLine(units[at]!.alliedFaction)}` : SECTIONS[sectionOf(units[at]!.group)]),
  )
  const headings = [
    ...Object.values(SECTIONS).filter((heading) => bySection.has(heading)),
    ...[...bySection.keys()].filter((heading) => heading.startsWith(ALLIED_SECTION)),
  ]

  // Each unit standing alone, then the units joining it beneath, as far down as they chain.
  const rendered: { at: number; depth: number; heading: string; ally: string | undefined }[] = []
  const walk = (at: number, depth: number, heading: string, ally: string | undefined) => {
    rendered.push({ at, depth, heading, ally })
    for (const joiner of joinersOf.get(at) ?? []) walk(joiner.key, depth + 1, heading, ally)
  }
  for (const heading of headings) for (const at of bySection.get(heading)!) walk(at, 0, heading, units[at]!.alliedFaction)

  // Copies of a datasheet one of them carries others in are numbered once across the list, in the order written.
  const nameOf = (at: number) => oneLine(matchedPlayName(units[at]!.name))
  const targets = new Set(units.map((unit) => unit.embarkedIn))
  const numbers = new Map<number, number>()
  for (const same of groupBy(
    rendered.map(({ at }) => at),
    nameOf,
  ).values())
    if (same.length > 1 && same.some((at) => targets.has(at))) same.forEach((at, index) => numbers.set(at, index + 1))
  const labelOf = (at: number) => `${nameOf(at)}${numbers.has(at) ? ` #${numbers.get(at)}` : ''}`

  let written: string | undefined
  for (const { at, depth, heading, ally } of rendered) {
    if (depth === 0) {
      lines.push('')
      if (heading !== written) lines.push(heading)
      written = heading
    }
    lines.push(...unitLines(units[at]!, at, depth, labelOf, ally))
  }

  lines.push('', footer(meta))
  return `${lines.join('\n')}\n`
}

function detachmentLine(detachments: PraetoriumTextRoster['detachments']) {
  if (!detachments.length) return 'No detachment'
  if (detachments.length === 1) return `Detachment: ${oneLine(detachments[0]!.name)}${dp(detachments[0]!.points)}`
  const priced = detachments.filter((detachment) => detachment.points !== null)
  const total = priced.length ? ` (${priced.reduce((sum, detachment) => sum + detachment.points!, 0)} DP)` : ''
  return `Detachments${total}: ${detachments.map((detachment) => `${oneLine(detachment.name)}${dp(detachment.points)}`).join(' · ')}`
}

/** The card the list chose, its only one, or the ones it keeps open; a valid borrow is named apart from whichever it is. */
function dispositionLine(disposition: PraetoriumTextRoster['disposition']) {
  if (!disposition) return null
  const offered = [...new Set(disposition.offered.map(oneLine))]
  const stated = disposition.chosen
    ? oneLine(disposition.chosen)
    : offered.length > 1
      ? `Undecided (${offered.slice(0, -1).join(', ')} or ${offered.at(-1)})`
      : offered[0]
  if (!stated) return null
  return `Force Disposition: ${stated}${disposition.borrowedFrom ? `${BORROWED}${oneLine(disposition.borrowedFrom)}` : ''}`
}

const footer = (meta: { version: string; ruleset: string; edition?: Pick<CatalogueEdition, 'name' | 'status'> }) =>
  `${MARK}${meta.version}${meta.edition ? ` · ${editionLabel(meta.edition)}` : ''} · Ruleset: ${meta.ruleset}`

function unitLines(unit: PraetoriumTextUnit, at: number, depth: number, labelOf: (at: number) => string, sectionAlly: string | undefined) {
  const kind = unit.nonMatchedPlay ?? nonMatchedPlayKind(unit.name)
  const tags = [
    ...(depth > 0 && unit.joinRole ? [ROLE_TAGS[unit.joinRole]] : []),
    ...(unit.warlord ? ['Warlord'] : []),
    ...(kind === 'legends' ? ['Legends'] : kind === 'crucible' ? ['Crucible'] : []),
    ...(depth > 0 && unit.alliedFaction && unit.alliedFaction !== sectionAlly ? [`${ALLIED}${oneLine(unit.alliedFaction)}`] : []),
    ...(sectionAlly && !unit.alliedFaction ? [OWN_BOOK] : []),
  ]
  const meta = [
    ...unit.enhancements.map((name) => `Enhancement: ${oneLine(name)}`),
    ...unit.upgrades.map((name) => `Upgrade: ${oneLine(name)}`),
    ...(unit.allegiance ? [`Allegiance: ${oneLine(unit.allegiance)}`] : []),
  ]
  const head = [
    labelOf(at),
    quoted(unit.nickname),
    tags.length ? ` [${tags.join(', ')}]` : '',
    ` (${unit.models > 1 ? `${unit.models} models, ` : ''}${points(unit.points)} pts)`,
    ...meta.map((segment) => ` · ${segment}`),
  ].join('')
  const indent = '  '.repeat(depth + 1)
  const header = `${depth > 0 ? `${'  '.repeat(depth)}+ ` : ''}${head}`
  const embark = unit.embarkedIn !== undefined && unit.embarkedIn !== at ? ` — embarked in ${labelOf(unit.embarkedIn)}` : ''
  const unitWide = unit.wargear.filter((piece) => piece.count > 0)
  const unitLine = unitWide.length ? [`${indent}Unit: ${pieces(unitWide, 1)}`] : []
  const { modelLines } = unit

  if (!modelLines) return [header + embark, ...unitWide.map((piece) => `${indent}• ${piece.count}× ${piece.name}`)]
  if (unit.models === 1 && modelLines.length <= 1) {
    const gear = pieces(modelLines[0]?.wargear ?? [], 1)
    return [header + embark, ...(gear ? [`${indent}${gear}`] : []), ...unitLine]
  }
  const bullet = modelLines.length > 1 ? '• ' : ''
  return [
    header + embark,
    ...modelLines.map((line) => {
      const gear = pieces(line.wargear, line.models)
      return `${indent}${bullet}${line.models}× ${oneLine(line.name)}${gear ? ` — ${gear}` : ''}`
    }),
    ...unitLine,
  ]
}

const TITLE = /^(.+) — (\d[\d,]*) \/ (\d[\d,]*) pts(?: \(budget: (\d[\d,]*) pts\))?$/
// The rules version is optional, so a player can remove it to import a list onto the current rules. The edition label never
// holds a `Ruleset:` segment, so a damaged rules version refuses the footer instead of reading as part of the label.
const FOOTER = /^Praetorium\.gg · v(\S+?)(?: · (?!Ruleset:)((?:(?! · Ruleset:).)+))?(?: · Ruleset: (\S+))?$/
const UNIT =
  /^(?<name>.+?)(?: #(?<number>\d+))?(?: "(?<nickname>(?:[^"\\]|\\.)*)")?(?: \[(?<tags>[^\]]*)\])? \((?:(?<models>\d+) models, )?(?<points>\d[\d,]*) pts\)(?<rest>.*)$/
const COUNTED = /^(\d+)× (.+)$/
const SECTION_HEADINGS = new Set(Object.values(SECTIONS))
const number = (value: string) => Number(value.replaceAll(',', ''))
const DP = /\s\((\d+) DP\)$/

/** A written list split at each `, ` outside brackets, since a name can hold one, as "Pulsa Rokkit (Once per battle, per unit)". */
function splitList(line: string) {
  const parts: string[] = []
  let depth = 0
  let from = 0
  for (let at = 0; at < line.length; at++) {
    if (line[at] === '(') depth++
    else if (line[at] === ')') {
      if (depth > 0) depth--
    } else if (depth === 0 && line.startsWith(', ', at)) {
      parts.push(line.slice(from, at))
      from = at + 2
    }
  }
  return [...parts, line.slice(from)]
}

/** The pieces of a written list, each counted where it says so and otherwise taking `each`. */
const readPieces = (line: string, each: number) =>
  splitList(line)
    .map((piece) => piece.trim())
    .filter(Boolean)
    .map((piece) => {
      const count = piece.match(COUNTED)
      return count ? { name: count[2]!.trim(), count: Number(count[1]) } : { name: piece, count: each }
    })

/**
 * Praetorium's own readable text read back into army text. Null for any other text, and for one that carries Praetorium's
 * footer but whose header, footer, units or indentation don't read as Praetorium writes them, so an import never reads it
 * another way.
 */
export function fromPraetoriumText(text: string): TextRoster | null {
  if (!isPraetoriumText(text)) return null
  const lines = text
    .replaceAll('\r', '')
    .split('\n')
    .map((line) => line.trimEnd())
  const footerAt = lines.findLastIndex((line) => line.trim().startsWith(MARK))
  const closing = lines[footerAt]!.trim().match(FOOTER)
  if (!closing || (closing[3] !== undefined && !RULESET.test(closing[3]))) return null
  if (lines.slice(footerAt + 1).some((line) => line.trim())) return null

  const start = lines.findIndex((line) => line.trim())
  let end = start
  while (end < footerAt && lines[end]!.trim()) end++
  const header = lines.slice(start, end).map((line) => line.trim())
  if (header.length < 3 || header.length > 4) return null
  const title = header[0]!.match(TITLE)
  const army = header[1]!.match(/^(.+) · (.+)$/)
  const detachments = readDetachments(header[2]!)
  const disposition = header[3] === undefined ? { name: null } : readDisposition(header[3])
  if (!title || !army || !detachments || !disposition) return null
  const limit = number(title[3]!)
  const budget = title[4] === undefined ? undefined : number(title[4])

  const units: TextRosterUnit[] = []
  const numbers = new Map<TextRosterUnit, number>()
  const embarks: { unit: TextRosterUnit; name: string; number?: number }[] = []
  const unread: string[] = []
  let section = false
  let ally: string | undefined
  // The unit standing alone and each unit joining down to the one last written, which the lines beneath belong to.
  let chain: TextRosterUnit[] = []
  let bodyLines = 0
  for (const raw of lines.slice(end, footerAt)) {
    const line = raw.trim()
    if (!line) continue
    const indent = raw.search(/\S/)
    if (SECTION_HEADINGS.has(line) || line.startsWith(ALLIED_SECTION)) {
      if (indent !== 0) return null
      ally = line.startsWith(ALLIED_SECTION) ? line.slice(ALLIED_SECTION.length).trim() || undefined : undefined
      section = true
      chain = []
      continue
    }
    const joining = line.startsWith('+ ')
    const read = (joining ? line.slice(2) : line).match(UNIT)
    // A unit stands at the margin and a joiner two spaces deeper than the unit it joins, so text whose indentation was
    // lost or changed is no list, rather than one whose units join the wrong ones.
    const depth = indent / 2
    if (read) {
      if (!section || (joining ? !Number.isInteger(depth) || depth < 1 || depth > chain.length : indent !== 0)) return null
      const unit = readUnit(read.groups!, units.length + 1, joining ? chain[depth - 1] : undefined, ally)
      if (!unit) return null
      if (read.groups!.number) numbers.set(unit.unit, Number(read.groups!.number))
      if (unit.embark) embarks.push({ unit: unit.unit, ...unit.embark })
      units.push(unit.unit)
      chain = [...chain.slice(0, joining ? depth : 0), unit.unit]
      bodyLines = 0
      continue
    }
    // Any other line is the last unit's, one step deeper than its header.
    if (joining || !chain.length || indent !== 2 * chain.length || !readBody(chain.at(-1)!, line, bodyLines++ === 0)) return null
  }

  for (const embark of embarks) {
    const named = units.filter((unit) => matchedPlayName(unit.name) === embark.name)
    const target =
      embark.number === undefined ? (named.length === 1 ? named[0] : undefined) : named.find((unit) => numbers.get(unit) === embark.number)
    if (target && target !== embark.unit) embark.unit.embarkTarget = target.entry!
    else unread.push(`${embark.unit.name} — embarked in ${embark.name}${embark.number === undefined ? '' : ` #${embark.number}`}`)
  }

  return {
    name: title[1]!.trim(),
    faction: army[1]!.trim(),
    detachment: detachments.length ? detachments.join(', ') : null,
    disposition: disposition.name,
    limit: budget ?? limit,
    sizeName: army[2]!.trim(),
    reportedPoints: number(title[2]!),
    native: true,
    ...(closing[3] === undefined ? {} : { ruleset: closing[3] }),
    ...(disposition.borrowed ? { borrowedDetachment: disposition.borrowed } : {}),
    units,
    ...(unread.length ? { unread } : {}),
  }
}

function readDetachments(line: string): string[] | null {
  if (line === 'No detachment') return []
  const one = line.match(/^Detachment: (.+)$/)
  if (one) return [one[1]!.replace(DP, '').trim()]
  const several = line.match(/^Detachments(?: \(\d+ DP\))?: (.+)$/)
  return several ? several[1]!.split(' · ').map((name) => name.replace(DP, '').trim()) : null
}

function readDisposition(line: string): { name: string | null; borrowed?: string } | null {
  const read = line.match(/^Force Disposition: (.+?)(?: · Borrowed detachment: (.+))?$/)
  if (!read) return null
  return { name: /^Undecided \(.+\)$/.test(read[1]!) ? null : read[1]!.trim(), ...(read[2] ? { borrowed: read[2].trim() } : {}) }
}

function readUnit(
  groups: Record<string, string | undefined>,
  entry: number,
  host: TextRosterUnit | undefined,
  ally: string | undefined,
): { unit: TextRosterUnit; embark?: { name: string; number?: number } } | null {
  const tags = groups.tags === undefined ? [] : groups.tags.split(', ')
  // A joiner's tags can open with how it joins, which only its place under its host decides; no other tag is Praetorium's.
  if (host && ROLES.has(tags[0] ?? '')) tags.shift()
  if (tags.some((tag) => !MARKS.has(tag) && tag !== OWN_BOOK && !tag.startsWith(ALLIED))) return null
  const allied = tags.find((tag) => tag.startsWith(ALLIED))?.slice(ALLIED.length)
  // Only a joiner under an allied host says it is from the main army's book, and it can't say it is an ally too.
  const own = tags.includes(OWN_BOOK)
  if (own && (!host || !ally || allied !== undefined)) return null
  const name = groups.name!.trim()
  const nickname = groups.nickname === undefined ? undefined : textNickname(groups.nickname.replace(/\\(.)/g, '$1'))
  const alliedFaction = own ? undefined : (allied ?? ally)
  const unit: TextRosterUnit = {
    // The mark is the datasheet's own name for a Legends or Crucible unit, which an import matches first.
    name: tags.includes('Legends') ? `${name} [Legends]` : tags.includes('Crucible') ? `${name} [Crucible]` : name,
    selections: [],
    leading: null,
    models: groups.models ? Number(groups.models) : 1,
    points: number(groups.points!),
    entry,
    ...(host ? { attachedToEntry: host.entry! } : {}),
    ...(nickname ? { nickname } : {}),
    warlord: tags.includes('Warlord'),
    ...(alliedFaction ? { alliedFaction } : {}),
  }
  let rest = groups.rest ?? ''
  if (rest && !rest.startsWith(' · ') && !rest.startsWith(' — ')) return null
  const dash = rest.indexOf(' — ')
  const tail = dash < 0 ? '' : rest.slice(dash + 3)
  rest = dash < 0 ? rest : rest.slice(0, dash)
  for (const segment of rest.split(' · ').slice(1)) {
    const [label, ...value] = segment.split(': ')
    const stated = value.join(': ').trim()
    if (!stated) return null
    if (label === 'Enhancement') unit.selections.push({ name: `Enhancement: ${stated}`, count: 1 })
    else if (label === 'Upgrade') unit.selections.push({ name: `Upgrade: ${stated}`, count: 1 })
    else if (label === 'Allegiance') unit.allegiance = stated
    else return null
  }
  const embarked = tail.match(/^embarked in (.+?)(?: #(\d+))?$/)
  if (embarked) return { unit, embark: { name: embarked[1]!.trim(), ...(embarked[2] ? { number: Number(embarked[2]) } : {}) } }
  // The header's tail only ever says where the unit starts the battle.
  return tail ? null : { unit }
}

/**
 * A line under a unit's header as Praetorium writes one: a line of its models, bulleted where it has several, what the unit
 * holds as a whole, or its one model's wargear right beneath the header. False for any other line.
 */
function readBody(unit: TextRosterUnit, line: string, first: boolean) {
  const unitWide = line.match(/^Unit: (.+)$/)
  if (unitWide) {
    unit.selections.push(...readPieces(unitWide[1]!, 1))
    return true
  }
  const bulleted = line.startsWith('• ')
  // A single model's wargear can open with a count of its own, as "2× Lightning claw".
  if (unit.models === 1 && !bulleted) {
    if (first) unit.selections.push(...readPieces(line, 1))
    return first
  }
  const row = (bulleted ? line.slice(2) : line).match(COUNTED)
  if (!row) return false
  const models = Number(row[1])
  const [kind, gear] = row[2]!.split(' — ', 2) as [string, string | undefined]
  // A line with no wargear beside it is the official app's way of counting models, or a piece counted in all where
  // the unit's models can't be told apart: the import reads which it is.
  unit.selections.push({ name: kind.trim(), count: models })
  if (gear !== undefined) for (const piece of readPieces(gear, models)) unit.selections.push({ ...piece, model: kind.trim() })
  return true
}
