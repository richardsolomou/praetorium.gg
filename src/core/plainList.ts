import { GAME_SIZES } from './battleFormat'
import { addCountedPieces, defaultListName, listedPieces, WTC_SECTION, type TextRoster, type TextRosterUnit } from './textRoster'

/** The official app's unit sections in French, with or without their accents. */
const FRENCH_SECTION =
  /^(?:UNIT[ÉE]S ATTACH[ÉE]ES?|PERSONNAGES?|H[ÉE]ROS [ÉE]PIQUES?|LIGNE|TRANSPORTS? ASSIGN[ÉE]S?|AUTRES UNIT[ÉE]S?|AUTRES FICHES TECHNIQUES?|UNIT[ÉE]S ALLI[ÉE]ES?)$/iu
const detachmentHeading = /^D[ÉE]TACHE?MENTS?(?: ?:)?$/iu
/** Each battle size by the names players write it under, in English and French. */
const SIZE_NAMES: readonly [RegExp, (typeof GAME_SIZES)[number]['name']][] = [
  [/^King of the Colosseum$/i, 'King of the Colosseum'],
  [/^Incursion$/i, 'Incursion'],
  [/^(?:Strike Force|Force de frappe)$/i, 'Strike Force'],
  [/^(?:Onslaught|Assaut|Offensive)$/i, 'Onslaught'],
]
// Lines are read with their spaces collapsed, so no pattern meets a run of them. A number can be grouped, as "2 000".
const pointsOnly = /^(\d[\d .,'’]*) ?(?:pts?|points?)$/i
const trailingPrice = / [–—-] ?(\d[\d .,'’]*) ?(?:pts?|points?)$|\((\d[\d .,'’]*) ?(?:pts?|points?)\)$/i
/** Spaced, so a hyphenated name, as "Arco-Flagellants", is never cut. */
const dash = / [–—-] /
const longDash = / [–—] /
const bullet = /^[-•] ?/
const bracketedPrice = / ?\((\d[\d .,'’]*) ?(?:pts?|points?)\)$/i
const warlordMark = /\((?:Warlord|Seigneur de guerre)\)/i
const modelCount = /\((\d+)\)/
const enhancement = /^(?:Am[ée]liorations?|Optimisations?|Enhancements?) ?: ?(.+)$/i
const enhancementCost = / ?(?:[–—-] ?\d[\d .,'’]* ?(?:pts?|points?)|\(\+?\d[\d .,'’]* ?(?:pts?|points?)\))$/i
const counted = /^\d+ ?x? /i
/**
 * No datasheet's name holds a colon, so a line labelled before any spaced dash, as "Proxy: spare model", never names a
 * unit. A label after one, as "Lokhust Lord – 80 pts – Enhancement: Demanding Leader", belongs to the unit.
 */
const labelled = /^[^:]+:\s/

const isSection = (line: string) => {
  const heading = line.replace(/ ?:$/, '')
  return WTC_SECTION.test(heading) || FRENCH_SECTION.test(heading)
}
const pointsIn = (text: string) => Number(text.replaceAll(/\D/g, ''))
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

function battleSize(text: string) {
  const name = SIZE_NAMES.find(([pattern]) => pattern.test(text))?.[1]
  const size = name && GAME_SIZES.find((candidate) => candidate.name === name)
  return size ? { sizeName: size.name, limit: size.limit } : null
}

/**
 * A list a player typed by hand, or had written for them, under the official app's unit sections in English or French,
 * as shared in a message: "CHARACTERS" over "- Lokhust Lord (Warlord) – 80 pts", with its enhancement and counted
 * wargear on deeper bullets or its wargear after a dash, as "Tomb Blades (5) – 4 Particle beamers". Above the units it
 * can name its faction and detachment, as "NECRONS – PANTHEON OF WOE" or a line each, a "DETACHMENT" heading over the
 * detachment, and its battle size with its points or force disposition, as "Force de frappe – Take and Hold". Names can be
 * French, which the importer matches through the catalogue's translations.
 *
 * A list with no section heading is read too, where a battle size stands above units that each print their points in
 * brackets, as "20 Termagants (120 points)". An unpriced line among those is the unit's above it, or is reported.
 */
export function fromPlainListText(input: string): TextRoster | null {
  const lines = input
    .replaceAll('\r', '')
    .split('\n')
    .map((raw) => ({ indent: raw.search(/\S/), text: raw.trim().replaceAll(/\s+/g, ' ') }))
  const firstSection = lines.findIndex(({ text }) => isSection(text))
  const headed = firstSection >= 0
  const sizeAt = headed ? -1 : lines.findIndex(({ text }) => battleSize(sizeParts(text)[0]))
  if (!headed && sizeAt < 0) return null
  const firstUnit = headed ? firstSection : lines.findIndex(({ text }, at) => at > sizeAt && bracketedPrice.test(text))
  if (firstUnit < 0) return null

  let name: string | undefined
  let reportedPoints: number | undefined
  let headedDetachment: string | undefined
  let disposition: string | null = null
  let size: { sizeName: string; limit: number } | null = null
  let detachmentNext = false
  const loose: string[] = []
  const unread: string[] = []
  for (const { text } of lines.slice(0, firstUnit)) {
    if (!text) continue
    if (detachmentHeading.test(text)) {
      detachmentNext = true
      continue
    }
    const [sizeName, stated] = sizeParts(text)
    const sized = battleSize(sizeName)
    if (sized) {
      size = sized
      if (stated && pointsOnly.test(stated)) size.limit = pointsIn(stated)
      else if (stated) disposition = stated
      continue
    }
    const [left, right] = splitAtDash(text)
    if (detachmentNext) {
      headedDetachment = text
      detachmentNext = false
      continue
    }
    if (right && pointsOnly.test(right)) {
      name = left
      reportedPoints = pointsIn(right)
    } else (size ? unread : loose).push(text)
  }
  // Lines of their own over the battle size name the faction, then the detachment.
  let faction = loose.shift() ?? ''
  let statedDetachment: string | undefined
  // A lone line can name both, as "NECRONS – PANTHEON OF WOE". A hyphen, which a faction's own name can hold, as
  // "Xenos - Necrons – Pantheon of Woe", splits only where no longer dash does or where it repeats the headed detachment.
  const [army, named] = splitAtDash(faction, longDash.test(faction) ? longDash : dash)
  if (!loose.length && named && (longDash.test(faction) || (headedDetachment !== undefined && sameName(named, headedDetachment)))) {
    faction = army
    statedDetachment = named
  }
  const detachment = headedDetachment ?? statedDetachment ?? loose.shift() ?? null
  unread.unshift(...loose)

  let sections = 0
  const units: TextRosterUnit[] = []
  let current: TextRosterUnit | null = null
  let unitIndent = 0
  for (const { indent, text } of lines.slice(firstUnit)) {
    if (!text) continue
    if (isSection(text)) {
      sections++
      current = null
      continue
    }
    const line = text.replace(bullet, '')
    // A line that lost its indent, as a flush-left "Proxy: spare model", still belongs to the unit above it.
    const unpriced = !headed && !bracketedPrice.test(line)
    if ((current && indent > unitIndent) || unpriced || labelled.test(splitAtDash(line)[0])) {
      if (current && underUnit(current, line)) continue
      // A unit with an unread line comes in unbuilt, so one that only might be the unit's, with no heading, is the list's.
      if (current && headed) (current.unread ??= []).push(line)
      else unread.push(text)
      continue
    }
    current = unitOf(line)
    unitIndent = indent
    if (current) units.push(current)
    else unread.push(text)
  }
  // Prose that happens to hold a heading is no list: one section needs a battle size or a detachment named above it.
  // With no heading at all, one priced line under a battle size is not enough either.
  if (!units.length || (!headed && units.length < 2) || (sections < 2 && !size && !headedDetachment && !statedDetachment)) return null

  return {
    name: name ?? (faction ? defaultListName(faction, reportedPoints) : 'Imported list'),
    ...(reportedPoints === undefined ? {} : { reportedPoints }),
    faction,
    detachment,
    disposition,
    limit: size?.limit ?? null,
    ...(size ? { sizeName: size.sizeName } : {}),
    units,
    ...(unread.length ? { unread } : {}),
  }
}

/** A battle size line split at its first spaced dash, its points read alike in brackets, as "Strike Force (2000 Points)". */
const sizeParts = (text: string) => splitAtDash(text.replace(bracketedPrice, ' – $1 pts'))

/** A line split at its first spaced dash, or whole. */
function splitAtDash(text: string, separator = dash): [string, string | undefined] {
  const at = text.search(separator)
  return at < 0 ? [text, undefined] : [text.slice(0, at), text.slice(at + 3)]
}

/**
 * "Immortals (10) – 140 pts", "Lokhust Lord (Warlord)", "Tomb Blades (5) – 4 Particle beamers, 1 Shield vanes" or both,
 * as "Tomb Blades (5) – 125 pts – 4 Particle beamers", or an enhancement after the price, as "Lokhust Lord – 80 pts –
 * Enhancement: Demanding Leader". A number before the name, as "20 Termagants" or "2 Exocrine", is left as `count`.
 */
function unitOf(line: string): TextRosterUnit | null {
  const priced = line.match(trailingPrice)
  let points = priced ? pointsIn(priced[1] ?? priced[2]!) : undefined
  let named = priced ? line.slice(0, priced.index).trim() : line
  const [left, rest] = splitAtDash(named)
  let wargear = rest
  if (wargear) {
    const [first, after] = splitAtDash(wargear)
    if (after && pointsOnly.test(first)) {
      points = pointsIn(first)
      wargear = after
    }
  }
  named = left
  const warlord = warlordMark.test(named)
  named = named.replace(warlordMark, ' ')
  const models = named.match(modelCount)?.[1]
  named = named.replace(modelCount, ' ').replaceAll(/\s+/g, ' ').trim()
  const count = Number(named.match(counted)?.[0].match(/^\d+/)?.[0] ?? 0)
  named = named.replace(counted, '')
  if (!named) return null
  const unit: TextRosterUnit = {
    name: named,
    selections: [],
    leading: null,
    warlord,
    ...(models ? { models: Number(models) } : {}),
    ...(count ? { count } : {}),
    ...(points === undefined ? {} : { points }),
  }
  if (wargear) {
    const enhanced = enhancementOf(wargear)
    if (enhanced) unit.selections.push(enhanced)
    else addCountedPieces(unit, pieces(wargear))
  }
  return unit
}

/** The enhancement a text names, as "Amélioration : Demanding Leader – 10 pts", without its cost. */
function enhancementOf(text: string) {
  const named = text.match(enhancement)?.[1]
  return named ? { name: `Enhancements: ${named.replace(enhancementCost, '').trim()}`, count: 1 } : null
}

/** Reads a line under a unit, its enhancement, its counted wargear or that it is the Warlord; false for anything else. */
function underUnit(unit: TextRosterUnit, line: string) {
  const enhanced = enhancementOf(line)
  if (enhanced) unit.selections.push(enhanced)
  else if (counted.test(line)) addCountedPieces(unit, pieces(line))
  else if (/^(?:Warlord|Seigneur de guerre)$/i.test(line)) unit.warlord = true
  else return false
  return true
}

/**
 * Listed wargear, each piece's count read with or without its "x", as "4x Multi-meltas and 1x Shield vanes". French joins a
 * counted piece with "et", as "4 multi-rayonneurs et 1 Ailettes de bouclier", which only a number after it splits.
 */
const pieces = (text: string) =>
  listedPieces(text)
    .flatMap((part) => part.split(/\s+et\s+(?=\d)/i))
    .map((piece) => piece.trim().replace(/^(\d+) ?x /i, '$1 '))
