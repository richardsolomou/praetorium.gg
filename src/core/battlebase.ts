import { countBy } from './collections'
import {
  attachGroups,
  bodyguardLast,
  modelNesting,
  strayBullet,
  textNickname,
  WTC_SECTION,
  type TextRoster,
  type TextRosterUnit,
} from './textRoster'

/**
 * A points figure grouped in any locale's style, read as "(1 995 Punkte)", "(1'995 Punkte)" or "(2 Detachment Points)":
 * the name before it, the number, and its unit, whole because Spanish prices both in "puntos" and a detachment in
 * "puntos de destacamento". Text pasted through some apps loses the brackets and
 * the space before a unit's price, as in "Rhino70 points". A unit's "*", after its price bracketed or not, refers to a
 * footnote naming a keyword it gains.
 */
const pricePattern =
  /^(.*?)\s*(?:\((\d{1,3}(?:[\s.,'’]\d{3})+|\d+)\s+([^;)]*[^\s;)])[^)]*\)\*?|(?<=.)(\d{1,3}(?:[\s.,'’]\d{3})+|\d+)\s+(\S+?)\*?)$/
// The app lists each further piece of a model's wargear under the same bullet, on an unbulleted counted line.
// Some of its translations write the count without the "x", as the Spanish "1 Mass gauntlet".
const selection = /^(?=[•◦]|\d+x?\s)(?:[•◦]\s*)?(?:(\d+)x?\s+)?(.+?)$/
const labelled = /^([^:]+):\s*(.+)$/
const game = /^Warhammer 40,?000$/i
const appVersion = /\bv\d+(?:\.\d+)+\s+\(\d+\)/

/**
 * Whether a text is Praetorium's own export in the official app's layout, which an import reads with the current rules.
 * Earlier Praetorium copies end in the same footer: the official app's layout with four-space bullets, a compact layout
 * under "+" lines and Warmind's, none naming a rules version, then from October 2026 each with one after the footer.
 */
export function isPraetoriumFamilyText(text: string) {
  const lines = text.replaceAll('\r', '').split('\n')
  const footer = lines.findLastIndex((line) => /^Exported with Praetorium\.gg v\S+[ \t]*$/.test(line))
  const title = lines.find((line) => line.trim())?.trim() ?? ''
  return (
    footer >= 0 &&
    // A compact layout's title is its "+++" rule, which names no points.
    /^.* \(\d[\d,]* Points\)$/.test(title) &&
    !lines.slice(footer + 1).some((line) => /^(?:Ruleset|Codex):/.test(line)) &&
    // Warmind's layout titles a list by its bare name, which can itself end in points, so its rule, a line of "─" alone,
    // tells it apart; a list name that merely starts with one is still this layout's. The earlier copy numbered its units
    // on "Roster entry" and "Attached to entry" bullets, which this layout never writes; pasted with its bullets
    // de-indented, it still goes to the reader that keeps those numbers rather than renumbering units by their place.
    !lines.some(
      (line) =>
        /^ {4}•/.test(line) || /^─{3,}$/.test(line.trim()) || /^\s*(?:[•*]\s*)?(?:Roster entry|Attached to entry):\s*\d+\s*$/i.test(line),
    )
  )
}
/** The headings Praetorium writes its units under; the army's setup is everything above the first. */
const OWN_SECTION = /^(?:CHARACTERS|BATTLELINE|DEDICATED TRANSPORTS|OTHER DATASHEETS|ALLIED UNITS)$/

// The battle size Praetorium writes for a list with a custom budget, as "Strike Force (2,000 Points, budget 1,750)".
const budgeted = /^(\s*)(.+?) \((\d[\d,]*) Points, budget (\d[\d,]*)\)$/
const occurrence = /^(.+?) \((\d+)\)$/
const OWN_LABELS = /^(?:Leading|Supporting|Joining|Leader|Support|Embarked in|Allied from|Allegiance|Custom)$/i

function price(line: string) {
  const match = line.match(pricePattern)
  return match
    ? {
        name: match[1]!,
        points: Number((match[2] ?? match[4])!.replaceAll(/\D/g, '')),
        unit: (match[3] ?? match[5])!.toLowerCase().replace(/s$/, ''),
        bracketed: match[3] !== undefined,
      }
    : null
}

/**
 * The official app's layout, which BattleBase, New Recruit, Warmind and Praetorium also write.
 *
 * The app translates its labels, so the layout is read by structure: the commonest points word prices the title, the
 * battle size and each unit, the setup paragraph holding the detachments names the faction, a line ending in a number heads an
 * attached group whose last unit is the bodyguard, and any other line over a unit or alone in its paragraph is a section
 * heading. The labels of other tools, which write only English, are still read by name.
 */
export function fromBattleBaseText(input: string, { setupOptional = false } = {}): TextRoster | null {
  // Some apps a list is pasted through write the app's "•" as "*", as "* 6x Canoptek Wraith" with "◦" nested under it. Only
  // a counted "*" line is a bullet, even one cut off after its count: an uncounted one, as "* Warlord", can't be told from a
  // footnote or a heading the player marked, as "* Reserves", so it stays unread and is reported.
  const starred = /^(\s*)\*\s*(?=\d+x?(?:\s|$))/
  // The app can print a model's first piece of wargear on the model's own line, as "• 4x Prosecutors     • 4x Boltgun",
  // whose second bullet such an app writes as "*" too; a footnote's "*" carries no count. A line whose own bullet was a
  // "*" splits only before a counted piece, as the app counts every one: an uncounted piece split off would be read as
  // the Warlord. The piece goes under the model as a "◦", so it never carries the deeper pieces printed after it.
  const joinedAfterBullet = /^(\s*)(•\s*\d+x?\s.*?\S)\s{2,}(?:•|\*(?=\s*\d+x?\s+\S))\s*(.+)$/
  const joinedAfterStar = /^(\s*)(•\s*\d+x?\s.*?\S)\s{2,}[•*](?=\s*\d+x?\s+\S)\s*(.+)$/
  // Praetorium's own copy states what the app's layout can't: a custom budget beside the battle size, a borrowed Force
  // Disposition under the detachments, and a unit's joins, transport, book and allegiance on bullets of its own.
  const own = isPraetoriumFamilyText(input)
  let budget: number | undefined
  let borrowedDetachment: string | undefined
  const printedLines = input.replaceAll('\r', '').split('\n')
  const printedTitleAt = printedLines.findIndex((line) => line.trim())
  const printedUnitsAt = printedLines.findIndex((line) => OWN_SECTION.test(line.trim()))
  const raw = printedLines
    .flatMap((printed, at) => {
      // Only the army's setup, under the title, holds the borrowed detachment and the budget.
      if (!own || at <= printedTitleAt || (printedUnitsAt >= 0 && at >= printedUnitsAt)) return [printed]
      const borrowed = printed.match(/^\s*Borrowed detachment:\s*(.+?)\s*$/)
      if (borrowed && borrowedDetachment === undefined) {
        borrowedDetachment = borrowed[1]!
        return []
      }
      const sized = printed.match(budgeted)
      if (!sized || budget !== undefined) return [printed]
      budget = Number(sized[4]!.replaceAll(',', ''))
      return [`${sized[1]}${sized[2]} (${sized[3]} Points)`]
    })
    .flatMap((printed) => {
      const bulleted = strayBullet(printed)
      const line = bulleted.replace(starred, '$1• ')
      const joined = line.match(line === bulleted ? joinedAfterBullet : joinedAfterStar)
      return joined ? [`${joined[1]}${joined[2]}`, `${joined[1]}  ◦ ${joined[3]}`] : [line]
    })
  // The app lists what keeps the list from being legal under "ERRORS" above the units, as points over the battle size,
  // one bullet each, so a paste that lost its blank lines still keeps the units after them.
  const errorsAt = raw.findIndex((line) => line.trim() === 'ERRORS')
  if (errorsAt >= 0) {
    let end = errorsAt + 1
    while (end < raw.length && /^\s*•/.test(raw[end]!)) end++
    raw.splice(errorsAt, end - errorsAt)
  }
  // A long detachment name can wrap above the units, as the German "Eine Legende, / die der Skalden würdig ist und … (3 Kontingentspunkte)":
  // its second line opens in lower case under a line of its own that names no price.
  const firstBullet = raw.findIndex((line) => /^\s*[•◦]/.test(line))
  for (let at = (firstBullet < 0 ? raw.length : firstBullet) - 1; at > 0; at--) {
    const above = raw[at - 1]!.trim()
    if (/^\p{Ll}/u.test(raw[at]!.trim()) && price(raw[at]!.trim())?.bracketed && above && !price(above))
      raw.splice(at - 1, 2, `${above} ${raw[at]!.trim()}`)
  }
  const lines = raw.map((line) => line.trim())
  const prices = lines.map((line) => (selection.test(line) ? null : price(line)))
  // Units outnumber the title, the battle size and the detachments, so the commonest points word is the one they share.
  const tally = countBy(
    prices.flatMap((priced) => (priced ? [priced.unit] : [])),
    (unit) => unit,
  )
  // Praetorium writes "Points" alone, so in its own copy a list with no units, whose Detachments' "Detachment Points" can
  // outnumber the title and battle size, keeps its setup.
  const pointsWord = own ? 'point' : [...tally].reduce((best, next) => (next[1] > best[1] ? next : best), ['points', 0])[0]
  const inPoints = (at: number) => prices[at]?.unit === pointsWord
  // No app writes a unit on a "- " bullet or its bare price after a dash, as "- Immortals (10) – 140 pts": that is a list
  // typed by hand, which its own reader takes.
  const isUnit = (line: string) => {
    const priced = selection.test(line) || /^-\s/.test(line) ? null : price(line)
    return priced?.unit === pointsWord && (priced.bracketed || !/[–—-]$/.test(priced.name))
  }
  const nextAt = (from: number) => lines.findIndex((line, at) => at > from && line)
  const paragraphEnd = (at: number) => {
    while (at < lines.length && lines[at]) at++
    return at
  }
  const firstAt = lines.findIndex(Boolean)
  const firstUnitAt = prices.findIndex((_, at) => inPoints(at) && selection.test(lines[nextAt(at)] ?? ''))
  // Detachments are priced in brackets in their own points, so the last such line above the first unit anchors the setup
  // wherever the title and any note above it end. The faction is the line above the detachments and any battle size printed between
  // them, after a chapter's parent faction. Older layouts price no detachment and put the setup in the paragraph under the title.
  const detachmentAt = prices
    .slice(0, firstUnitAt < 0 ? lines.length : firstUnitAt)
    .findLastIndex((priced) => priced?.bracketed && priced.unit !== pointsWord)
  let factionAt = detachmentAt
  let setupStart: number
  if (detachmentAt >= 0) {
    while (factionAt >= 0 && prices[factionAt]) factionAt--
    setupStart = Math.max(0, factionAt)
    while (setupStart > 0 && lines[setupStart - 1]) setupStart--
  } else {
    setupStart = firstAt + 1
    while (setupStart < lines.length && (!lines[setupStart] || game.test(lines[setupStart]!))) setupStart++
    factionAt = setupStart
  }
  // The title is the last line priced in points above the faction, or the line above it when the title's points wrapped
  // onto a line of their own. Without one, the first line names the list.
  // No wargear comes above the setup, so a title can open with a number, as "1 - Imperialis Fleet (2000 points)".
  const titleAt = lines.slice(0, Math.max(0, factionAt)).findLastIndex((line) => price(line)?.unit === pointsWord)
  const titlePrice = titleAt >= 0 ? price(lines[titleAt]!) : null
  const title =
    titlePrice?.name ||
    lines.slice(0, Math.max(0, titleAt)).findLast(Boolean) ||
    (firstAt < setupStart ? lines[firstAt] : '') ||
    'Imported list'
  setupStart = Math.max(setupStart, titleAt + 1)
  let setupEnd = paragraphEnd(Math.max(setupStart, detachmentAt))
  const headingAt = lines.slice(factionAt + 1, setupEnd).findIndex((line) => WTC_SECTION.test(line))
  if (headingAt >= 0) setupEnd = factionAt + 1 + headingAt
  // A paste that lost its blank lines runs on into the units, so its setup ends at the battle size, or before the first
  // unit where the battle size comes first.
  const pricedInSetup = lines.slice(factionAt + 1, setupEnd).flatMap((_, at) => (inPoints(factionAt + 1 + at) ? [factionAt + 1 + at] : []))
  if (pricedInSetup.length > 1)
    setupEnd = pricedInSetup[0]! > detachmentAt ? pricedInSetup[0]! + 1 : (pricedInSetup.find((at) => at > detachmentAt) ?? setupEnd)
  const faction = lines[factionAt] ?? ''
  const armySetup = lines.slice(factionAt + 1, setupEnd).filter((line) => line && !game.test(line))
  let sizeLine = armySetup.find((line) => price(line)?.unit === pointsWord)
  // A battle size can sit alone in the paragraph after the detachments.
  const afterSetup = nextAt(setupEnd - 1)
  if (!sizeLine && detachmentAt >= 0 && afterSetup >= 0 && inPoints(afterSetup) && !lines[afterSetup + 1]) {
    sizeLine = lines[afterSetup]
    setupEnd = afterSetup + 1
  }
  const exportedBy = /Exported with (?:BattleBase|Praetorium\.gg)/i.test(input)
  // A player can cut or rewrite the setup above the units, and the importer then works the faction out from the units.
  const firstSection = lines.findIndex((line) => WTC_SECTION.test(line))
  const headless = setupOptional && !exportedBy && detachmentAt < 0 && (!titlePrice || !faction || !sizeLine) && firstSection >= 0
  if (headless) setupEnd = firstSection
  const body = lines.slice(setupEnd)
  if (!exportedBy && ((detachmentAt < 0 && (!titlePrice || !faction || !sizeLine) && !headless) || !body.some(isUnit))) return null
  const size = sizeLine && !headless ? price(sizeLine) : null
  // Detachments are priced in their own points; Warmind gives each one a line.
  const pricedDetachments = armySetup.filter((line) => line !== sizeLine && price(line))
  const statedDisposition = armySetup.find((line) => labelled.test(line))
  // New Recruit and the official app write the disposition alone on the line after a priced detachment.
  const unlabelled = armySetup.filter((line) => line !== sizeLine && line !== statedDisposition && !pricedDetachments.includes(line))
  const dispositionLine = statedDisposition ?? (pricedDetachments.length && unlabelled.length === 1 ? unlabelled[0] : undefined)
  const detachment = pricedDetachments.length
    ? pricedDetachments.map((line) => price(line)!.name).join(', ')
    : unlabelled.find((line) => line !== dispositionLine)

  const units: TextRosterUnit[] = []
  // Nothing above the units was read, so each line of it is reported rather than dropped.
  const unread = headless ? lines.slice(firstAt, firstSection).filter((line) => line && !/^[\p{P}\p{S}]+$/u.test(line)) : []
  const groups: TextRosterUnit[][] = []
  const labels = new Map<TextRosterUnit, { label: string; selection: TextRosterUnit['selections'][number] }[]>()
  const bare: { unit: TextRosterUnit; selection: TextRosterUnit['selections'][number] }[] = []
  // Praetorium's own relations, each naming the unit it points at, numbered where several share its name.
  const joins = new Map<TextRosterUnit, string>()
  const hosted = new Map<TextRosterUnit, string[]>()
  const embarks = new Map<TextRosterUnit, string>()
  let group: TextRosterUnit[] | null = null
  let current: TextRosterUnit | null = null
  const nesting = modelNesting(raw)
  const next = (from: number) => body.findIndex((line, at) => at > from && line)
  const isUnitAt = (at: number) => at >= 0 && isUnit(body[at]!)
  // French puts the number before a last word, as "Unité 1 Attachée". Under the "ATTACHED UNITS" heading, a player can name a group.
  let attachedSection = false
  const isGroupHeadingAt = (at: number) =>
    at >= 0 && !WTC_SECTION.test(body[at]!) && (attachedSection || /\s\d+(?:\s\S+)?$/.test(body[at]!)) && isUnitAt(next(at))

  for (const [at, line] of body.entries()) {
    if (!line) continue
    if (/^(?:Exported with |Codex:|Ruleset:|TOTAL ARMY POINTS:)/i.test(line) || appVersion.test(line)) {
      current = null
      continue
    }
    if (isUnit(line)) {
      // BattleBase prints a unit's size after its name, as "Intercessor Squad x5".
      const priced = price(line)!
      const [, name, models] = priced.name.match(/^(.*?)(?:\s+x(\d+))?$/)!
      current = {
        name: name!,
        selections: [],
        leading: null,
        warlord: false,
        ...(models ? { models: Number(models) } : {}),
        points: priced.points,
      }
      nesting.unit()
      units.push(current)
      group?.push(current)
      continue
    }
    const picked = line.match(selection)
    if (WTC_SECTION.test(line)) attachedSection = /^ATTACHED UNITS?$/i.test(line)
    if (!picked) {
      if (isGroupHeadingAt(at)) {
        group = []
        groups.push(group)
        current = null
      } else if (WTC_SECTION.test(line) || isUnitAt(next(at)) || isGroupHeadingAt(next(at)) || (!body[at - 1] && !body[at + 1])) {
        group = null
        current = null
      } else if (current) (current.unread ??= []).push(line)
      else unread.push(line)
      continue
    }
    if (!current) {
      unread.push(line)
      continue
    }
    const modelCount = line.match(/^[•◦]?\s*(\d+) models?$/i)
    if (modelCount) {
      current.models = Number(modelCount[1])
      continue
    }
    const name = picked[2]!
    const model = nesting.modelAt(setupEnd + at, name, Boolean(picked[1]))
    // A line cut off after its count, as "• 1x ", names nothing: it is reported, never read as the uncounted Warlord line.
    // Nesting places it by its indent like any line; without nesting a "•" one may be a cut model line, so the pieces
    // after it go on no model rather than the wrong one.
    if (/^[•◦]?\s*\d+x?$/.test(line)) {
      ;(current.unread ??= []).push(line)
      if (line.startsWith('•')) nesting.cut()
      continue
    }
    const numeric = name.match(/^(Models|Roster entry|Attached to entry):\s*(\d+)$/i)
    const written = picked[1] ? null : name.match(labelled)
    // Praetorium labels only enhancements and its own relations, so another colon is part of an upgrade's name.
    const label = own && written && !/^Enhancements?$/i.test(written[1]!) && !OWN_LABELS.test(written[1]!) ? null : written
    if (numeric) {
      const field = { models: 'models', 'roster entry': 'entry', 'attached to entry': 'attachedToEntry' } as const
      current[field[numeric[1]!.toLowerCase() as keyof typeof field]] = Number(numeric[2])
    } else if (/^(?:Custom name|Nickname):/i.test(name)) current.nickname = textNickname(name.replace(/^(?:Custom name|Nickname):\s*/i, ''))
    else if (own && label && OWN_LABELS.test(label[1]!)) {
      const value = label[2]!.trim()
      const field = label[1]!.toLowerCase()
      if (field === 'custom') {
        // A unit's customisation is the player's own; the line only says so, and the list it reads into holds none.
      } else if (field === 'embarked in') embarks.set(current, value)
      else if (field === 'allied from') current.alliedFaction = value
      else if (field === 'allegiance') current.allegiance = value
      else if (field === 'leader' || field === 'support') hosted.set(current, [...(hosted.get(current) ?? []), value])
      else joins.set(current, value)
    } else if (/^Warlord$/i.test(name)) current.warlord = true
    else if (/^(?:Leading|Supporting):/i.test(name)) current.leading = name.replace(/^(?:Leading|Supporting):\s*/i, '').trim()
    else if (/^(?:Leader|Support):/i.test(name)) current.leader = name.replace(/^(?:Leader|Support):\s*/i, '').trim()
    else {
      // Praetorium counts every piece and states the Warlord, so its uncounted, unlabelled lines are the unit's upgrades.
      const upgrade = own && !label && !picked[1]
      const chosen = {
        name: label ? label[2]! : upgrade ? `Upgrade: ${name}` : name,
        count: Number(picked[1] ?? 1),
        ...(model ? { model } : {}),
      }
      current.selections.push(chosen)
      if (label) labels.set(current, [...(labels.get(current) ?? []), { label: label[1]!, selection: chosen }])
      else if (!picked[1] && !upgrade) bare.push({ unit: current, selection: chosen })
    }
  }

  // The bodyguard's first label that every unit of its group carries says how each is attached; every other label names
  // an enhancement, even one listed above it.
  const attachmentLabels = new Set(
    groups.flatMap((members) => {
      const carried = members.map((member) => new Set(labels.get(member)?.map(({ label }) => label)))
      const first = labels.get(members.at(-1)!)?.find(({ label }) => carried.every((held) => held.has(label)))
      return first ? [first.label] : []
    }),
  )
  for (const [unit, stated] of labels)
    for (const { label, selection: chosen } of stated) {
      if (attachmentLabels.has(label)) unit.selections.splice(unit.selections.indexOf(chosen), 1)
      else chosen.name = `Enhancements: ${chosen.name}`
    }
  // The official app counts every piece of wargear, so its one uncounted, unlabelled line is the Warlord.
  const [warlord] = bare
  if (warlord && bare.length === 1 && !units.some((unit) => unit.warlord)) {
    warlord.unit.selections.splice(warlord.unit.selections.indexOf(warlord.selection), 1)
    warlord.unit.warlord = true
  }
  if (own) resolveOwnRelations(units, joins, hosted, embarks)
  attachGroups(units, groups.filter((members) => members.length > 1).map(bodyguardLast))

  // The footer names the app's data version last, in the export's language: "Data Version: v995", "versión de los datos v925".
  const dataVersion = Number(lines.find((line) => appVersion.test(line))?.match(/\bv(\d+)\s*$/)?.[1])
  return {
    name: title,
    ...(titlePrice ? { reportedPoints: titlePrice.points } : {}),
    ...(dataVersion ? { dataVersion } : {}),
    faction,
    detachment: detachment && detachment !== 'No detachment' ? detachment : null,
    disposition: dispositionLine?.match(labelled)?.[2] ?? dispositionLine ?? null,
    // A custom budget stands in for the battle size's points, which the import reads it against.
    limit: budget ?? size?.points ?? null,
    ...(size?.name ? { sizeName: size.name } : {}),
    // Its allied units name their book, so the rest are read from the army's own.
    ...(own ? { native: true } : {}),
    ...(borrowedDetachment ? { borrowedDetachment } : {}),
    units,
    ...(unread.length ? { unread } : {}),
    ...(headless ? { name: 'Imported list', faction: 'Unnamed faction', detachment: null, disposition: null } : {}),
  }
}

/**
 * Points each of Praetorium's relations at the unit it names: a name alone where only one unit has it, else the name
 * numbered by its place among them, as "Rhino (2)". A join that names no one unit is left for the import to pair by name
 * and report; a transport that names none is reported.
 */
function resolveOwnRelations(
  units: readonly TextRosterUnit[],
  joins: ReadonlyMap<TextRosterUnit, string>,
  hosted: ReadonlyMap<TextRosterUnit, readonly string[]>,
  embarks: ReadonlyMap<TextRosterUnit, string>,
) {
  for (const [at, unit] of units.entries()) unit.entry = at + 1
  const named = (written: string) => {
    const same = units.filter((unit) => unit.name === written)
    if (same.length === 1) return same[0]
    const numbered = written.match(occurrence)
    return numbered && !same.length ? units.filter((unit) => unit.name === numbered[1])[Number(numbered[2]) - 1] : undefined
  }
  for (const [unit, written] of joins) {
    const host = named(written)
    if (host && host !== unit) unit.attachedToEntry = host.entry
    else unit.leading = written
  }
  // A host names the units joining it too, which places a joiner whose own line is missing or names no one unit.
  for (const [host, joiners] of hosted)
    for (const written of joiners) {
      const joiner = named(written)
      if (joiner && joiner !== host) {
        if (joiner.attachedToEntry === undefined) {
          joiner.attachedToEntry = host.entry
          joiner.leading = null
        }
      } else host.leader ??= written
    }
  for (const [unit, written] of embarks) {
    const transport = named(written)
    if (transport && transport !== unit) unit.embarkTarget = transport.entry
    else (unit.unread ??= []).push(`Embarked in: ${written}`)
  }
}
