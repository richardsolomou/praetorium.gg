import { type CatalogueEdition, editionLabel } from './catalogueEdition'
import { matchedPlayName, nonMatchedPlayKind, type NonMatchedPlayKind } from './name'
import { textNickname, type TextRoster, type TextRosterUnit } from './textRoster'
import type { UnitGroup } from './unitGroups'

type Piece = { name: string; count: number }
type JoinRole = NonNullable<TextRosterUnit['joinRole']>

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
   * King of the Colosseum borrow takes one from. Null where the list offers none.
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
const sectionOf = (group: UnitGroup): Section =>
  group === 'epic-hero' || group === 'character' ? 'character' : group === 'battleline' || group === 'transport' ? group : 'other'

const ROLE_TAGS: Record<JoinRole, string> = { leader: 'Leader', support: 'Support', joins: 'Joins' }
const MARK = 'Praetorium.gg · v'
const RULESET = /^(?:[a-z0-9-]{1,20}~)?[^\s~]{1,40}$/

const points = (value: number) => value.toLocaleString('en-GB')
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim()
/** A nickname written between double quotes, which it can then never hold itself. */
const quotable = (nickname: string | undefined) => (nickname ? textNickname(nickname.replace(/["“”]/g, "'")) : undefined)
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

  // A joiner is written under the unit it joins, whatever its own section; one whose host the list leaves out stands alone.
  const hostOf = (at: number) => {
    const host = units[at]!.attachedTo
    return host !== undefined && host !== at && units[host] ? host : undefined
  }
  const joinersOf = new Map<number, number[]>()
  units.forEach((_, at) => {
    const host = hostOf(at)
    if (host !== undefined) joinersOf.set(host, [...(joinersOf.get(host) ?? []), at])
  })
  // A chain that loops back on itself has no top, so each of its units stands alone.
  const reachesTop = (at: number) => {
    const seen = new Set<number>()
    for (let current: number | undefined = at; current !== undefined; current = hostOf(current)) {
      if (seen.has(current)) return false
      seen.add(current)
    }
    return true
  }
  const tops = units.flatMap((_, at) => (hostOf(at) === undefined || !reachesTop(at) ? [at] : []))
  const topSet = new Set(tops)
  const bySection = new Map<string, number[]>()
  for (const at of tops) {
    const unit = units[at]!
    const heading = unit.alliedFaction ? `${ALLIED_SECTION}${oneLine(unit.alliedFaction)}` : SECTIONS[sectionOf(unit.group)]
    bySection.set(heading, [...(bySection.get(heading) ?? []), at])
  }
  const headings = [
    ...Object.values(SECTIONS).filter((heading) => bySection.has(heading)),
    ...[...bySection.keys()].filter((heading) => heading.startsWith(ALLIED_SECTION)),
  ]

  // Each top unit, then its joiners beneath it in list order, as far down as they chain.
  const rendered: { at: number; depth: number; heading: string; ally: string | undefined }[] = []
  const walk = (at: number, depth: number, heading: string, ally: string | undefined) => {
    rendered.push({ at, depth, heading, ally })
    for (const joiner of joinersOf.get(at) ?? []) if (!topSet.has(joiner)) walk(joiner, depth + 1, heading, ally)
  }
  for (const heading of headings) for (const at of bySection.get(heading)!) walk(at, 0, heading, units[at]!.alliedFaction)

  // Copies of a datasheet one of them carries others in are numbered once across the list, in the order written.
  const displayName = (unit: PraetoriumTextUnit) => oneLine(matchedPlayName(unit.name))
  const targets = new Set(units.flatMap((unit) => (unit.embarkedIn !== undefined && units[unit.embarkedIn] ? [unit.embarkedIn] : [])))
  const numbers = new Map<number, number>()
  const copies = new Map<string, number[]>()
  for (const { at } of rendered) copies.set(displayName(units[at]!), [...(copies.get(displayName(units[at]!)) ?? []), at])
  for (const same of copies.values())
    if (same.length > 1 && same.some((at) => targets.has(at))) same.forEach((at, index) => numbers.set(at, index + 1))
  const labelOf = (at: number) => `${displayName(units[at]!)}${numbers.has(at) ? ` #${numbers.get(at)}` : ''}`

  let written: string | undefined
  for (const { at, depth, heading, ally } of rendered) {
    if (depth === 0) {
      lines.push('')
      if (heading !== written) lines.push(heading)
      written = heading
    }
    lines.push(...unitLines(units[at]!, depth, labelOf, at, numbers, ally))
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

function dispositionLine(disposition: PraetoriumTextRoster['disposition']) {
  if (!disposition) return null
  const borrowed = disposition.borrowedFrom ? oneLine(disposition.borrowedFrom) : undefined
  if (disposition.chosen) return `Force Disposition: ${oneLine(disposition.chosen)}${borrowed ? ` (borrowed from ${borrowed})` : ''}`
  const offered = [...new Set(disposition.offered.map(oneLine))]
  if (!offered.length) return null
  if (offered.length === 1) return `Force Disposition: ${offered[0]}${borrowed ? ` (borrowed from ${borrowed})` : ''}`
  const choices = `${offered.slice(0, -1).join(', ')} or ${offered.at(-1)}`
  return `Force Disposition: Undecided (${choices}${borrowed ? `; borrowed from ${borrowed}` : ''})`
}

const footer = (meta: { version: string; ruleset: string; edition?: Pick<CatalogueEdition, 'name' | 'status'> }) =>
  `${MARK}${meta.version}${meta.edition ? ` · ${editionLabel(meta.edition)}` : ''} · Ruleset: ${meta.ruleset}`

function unitLines(
  unit: PraetoriumTextUnit,
  depth: number,
  labelOf: (at: number) => string,
  at: number,
  numbers: ReadonlyMap<number, number>,
  sectionAlly: string | undefined,
) {
  const kind = unit.nonMatchedPlay ?? nonMatchedPlayKind(unit.name)
  const tags = [
    ...(depth > 0 ? [ROLE_TAGS[unit.joinRole ?? 'support']] : []),
    ...(unit.warlord ? ['Warlord'] : []),
    ...(kind === 'legends' ? ['Legends'] : kind === 'crucible' ? ['Crucible'] : []),
    ...(depth > 0 && unit.alliedFaction && unit.alliedFaction !== sectionAlly ? [`Allied: ${oneLine(unit.alliedFaction)}`] : []),
  ]
  const nickname = quotable(unit.nickname)
  const meta = [
    ...unit.enhancements.map((name) => `Enhancement: ${oneLine(name)}`),
    ...unit.upgrades.map((name) => `Upgrade: ${oneLine(name)}`),
    ...(unit.allegiance ? [`Allegiance: ${oneLine(unit.allegiance)}`] : []),
  ]
  const embarked = unit.embarkedIn !== undefined && unit.embarkedIn !== at ? unit.embarkedIn : undefined
  const head = [
    oneLine(matchedPlayName(unit.name)),
    numbers.has(at) ? ` #${numbers.get(at)}` : '',
    nickname ? ` "${nickname}"` : '',
    tags.length ? ` [${tags.join(', ')}]` : '',
    ` (${unit.models > 1 ? `${unit.models} models, ` : ''}${points(unit.points)} pts)`,
    ...meta.map((segment) => ` · ${segment}`),
  ].join('')
  const indent = '  '.repeat(depth + 1)
  const header = `${depth > 0 ? `${'  '.repeat(depth)}+ ` : ''}${head}`
  const embark = embarked !== undefined ? ` — embarked in ${labelOf(embarked)}` : ''
  const unitWide = unit.wargear.filter((piece) => piece.count > 0)
  const unitLine = unitWide.length ? [`${indent}Unit: ${pieces(unitWide, 1)}`] : []
  const { modelLines } = unit

  if (!modelLines) return [header + embark, ...unitWide.map((piece) => `${indent}• ${piece.count}× ${piece.name}`)]
  if (unit.models === 1 && modelLines.length <= 1) {
    const gear = pieces(modelLines[0]?.wargear ?? [], 1)
    // A joiner of one model shows its wargear on its own line, unless that line already says where it starts the battle.
    if (depth > 0 && !unitLine.length && !embark) return [gear ? `${header} — ${gear}` : header]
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
const FOOTER = /^Praetorium\.gg · v(\S+?)(?: · (.+?))? · Ruleset: (\S+)$/
const UNIT =
  /^(?<name>.+?)(?: #(?<number>\d+))?(?: "(?<nickname>[^"]*)")?(?: \[(?<tags>[^\]]*)\])? \((?:(?<models>\d+) models, )?(?<points>\d[\d,]*) pts\)(?<rest>.*)$/
const COUNTED = /^(\d+)[×x] (.+)$/
const SECTION_HEADINGS = new Map(Object.entries(SECTIONS).map(([section, heading]) => [heading, section]))
const number = (value: string) => Number(value.replaceAll(',', ''))
const DP = /\s\((\d+) DP\)$/

/** The pieces of a written list, each counted where it says so and otherwise taking `each`. */
const readPieces = (line: string, each: number) =>
  line
    .split(', ')
    .map((piece) => piece.trim())
    .filter(Boolean)
    .map((piece) => {
      const count = piece.match(COUNTED)
      return count ? { name: count[2]!.trim(), count: Number(count[1]) } : { name: piece, count: each }
    })

/**
 * Praetorium's own readable text read back into army text. Null for any other text, and for one that carries Praetorium's
 * footer but whose header, footer or units don't read as Praetorium writes them, so an import never reads it another way.
 */
export function fromPraetoriumText(text: string): TextRoster | null {
  if (!isPraetoriumText(text)) return null
  const lines = text
    .replaceAll('\r', '')
    .split('\n')
    .map((line) => line.trimEnd())
  const footerAt = lines.findLastIndex((line) => line.trim().startsWith(MARK))
  const closing = lines[footerAt]!.trim().match(FOOTER)
  if (!closing || !RULESET.test(closing[3]!)) return null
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
  let ally: string | undefined
  let chain: TextRosterUnit[] = []
  for (const raw of lines.slice(end, footerAt)) {
    const line = raw.trim()
    if (!line) continue
    if (SECTION_HEADINGS.has(line) || line.startsWith(ALLIED_SECTION)) {
      ally = line.startsWith(ALLIED_SECTION) ? line.slice(ALLIED_SECTION.length).trim() || undefined : undefined
      chain = []
      continue
    }
    const joining = line.startsWith('+ ')
    const read = (joining ? line.slice(2) : line).match(UNIT)
    if (joining && !read) return null
    if (read) {
      // A joiner's depth is its indent, which a paste can lose; it then joins the unit last written at the top.
      const depth = joining ? Math.min(Math.max(1, Math.floor(raw.search(/\S/) / 2)), chain.length) : 0
      if (joining && !chain.length) return null
      const host = joining ? chain[depth - 1]! : undefined
      const unit = readUnit(read.groups!, units.length + 1, host, ally ?? chain[0]?.alliedFaction, joining)
      if (!unit) return null
      if (read.groups!.number) numbers.set(unit.unit, Number(read.groups!.number))
      if (unit.embark) embarks.push({ unit: unit.unit, ...unit.embark })
      units.push(unit.unit)
      if (!joining) {
        unit.unit.alliedFaction = ally
        if (!ally) delete unit.unit.alliedFaction
      }
      chain = [...chain.slice(0, depth), unit.unit]
      continue
    }
    const unit = chain.at(-1)
    if (!unit) return null
    readBody(unit, line)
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
    ruleset: closing[3]!,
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
  const stated = line.match(/^Force Disposition: (.+)$/)?.[1]
  if (!stated) return null
  const undecided = stated.match(/^Undecided \((.+?)(?:; borrowed from (.+))?\)$/)
  if (undecided) return { name: null, ...(undecided[2] ? { borrowed: undecided[2].trim() } : {}) }
  const borrowed = stated.match(/^(.+?) \(borrowed from (.+)\)$/)
  return borrowed ? { name: borrowed[1]!.trim(), borrowed: borrowed[2]!.trim() } : { name: stated.trim() }
}

const roleOf = (tag: string): JoinRole | undefined =>
  (Object.entries(ROLE_TAGS) as [JoinRole, string][]).find(([, name]) => name === tag)?.[0]

function readUnit(
  groups: Record<string, string | undefined>,
  entry: number,
  host: TextRosterUnit | undefined,
  sectionAlly: string | undefined,
  joining: boolean,
): { unit: TextRosterUnit; embark?: { name: string; number?: number } } | null {
  const tags = groups.tags ? groups.tags.split(', ').map((tag) => tag.trim()) : []
  const allied = tags.find((tag) => tag.startsWith('Allied: '))?.slice('Allied: '.length)
  const legends = tags.includes('Legends')
  const crucible = tags.includes('Crucible')
  const role = joining ? tags.map(roleOf).find(Boolean) : undefined
  const name = groups.name!.trim()
  const models = groups.models ? Number(groups.models) : 1
  const nickname = groups.nickname === undefined ? undefined : textNickname(groups.nickname)
  const alliedFaction = allied ?? (joining ? sectionAlly : undefined)
  const unit: TextRosterUnit = {
    // The mark is the datasheet's own name for a Legends or Crucible unit, which an import matches first.
    name: legends ? `${name} [Legends]` : crucible ? `${name} [Crucible]` : name,
    selections: [],
    leading: null,
    models,
    points: number(groups.points!),
    entry,
    ...(host ? { attachedToEntry: host.entry! } : {}),
    ...(nickname ? { nickname } : {}),
    warlord: tags.includes('Warlord'),
    ...(alliedFaction ? { alliedFaction } : {}),
    ...(role ? { joinRole: role } : {}),
  }
  let rest = groups.rest ?? ''
  if (rest && !rest.startsWith(' · ') && !rest.startsWith(' — ')) return null
  const dash = rest.indexOf(' — ')
  const tail = dash < 0 ? '' : rest.slice(dash + 3)
  rest = dash < 0 ? rest : rest.slice(0, dash)
  for (const segment of rest.split(' · ').slice(1)) {
    const [label, ...value] = segment.split(': ')
    const stated = value.join(': ').trim()
    if (!stated) (unit.unread ??= []).push(segment)
    else if (label === 'Enhancement') unit.selections.push({ name: `Enhancement: ${stated}`, count: 1 })
    else if (label === 'Upgrade') unit.selections.push({ name: `Upgrade: ${stated}`, count: 1 })
    else if (label === 'Allegiance') unit.allegiance = stated
    else (unit.unread ??= []).push(segment)
  }
  const embarked = tail.match(/^embarked in (.+?)(?: #(\d+))?$/)
  if (embarked) return { unit, embark: { name: embarked[1]!.trim(), ...(embarked[2] ? { number: Number(embarked[2]) } : {}) } }
  if (tail) unit.selections.push(...readPieces(tail, 1))
  return { unit }
}

/** A line under a unit's header: its one model's wargear, a line of its models, or what the unit holds as a whole. */
function readBody(unit: TextRosterUnit, line: string) {
  const unitWide = line.match(/^Unit: (.+)$/)
  if (unitWide) {
    unit.selections.push(...readPieces(unitWide[1]!, 1))
    return
  }
  const bulleted = line.startsWith('• ')
  const body = bulleted ? line.slice(2) : line
  const modelLine = body.match(COUNTED)
  // A single model's wargear can open with a count of its own, as "2× Lightning claw".
  if (unit.models === 1 && !bulleted) {
    unit.selections.push(...readPieces(body, 1))
    return
  }
  if (!modelLine) {
    ;(unit.unread ??= []).push(line)
    return
  }
  const models = Number(modelLine[1])
  const [kind, gear] = modelLine[2]!.split(' — ', 2) as [string, string | undefined]
  // A line with no wargear beside it is the official app's way of counting models, or a piece counted in all where
  // the unit's models can't be told apart: the import reads which it is.
  unit.selections.push({ name: kind.trim(), count: models })
  if (gear === undefined) return
  for (const piece of readPieces(gear, models)) unit.selections.push({ ...piece, model: kind.trim() })
}
