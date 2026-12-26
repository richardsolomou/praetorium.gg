import type { TextRosterUnit } from '../core/textRoster'
import { englishNames, type CatalogueTranslations } from './catalogueTranslations'
import { normalized } from './importMismatch'
import { bracketed, COUNTED, countOf, upgradeName } from './importedVsText'

// Folds spellings of one piece: BSData's prefixes ("Astartes Chainsword"), hyphens, "&" and "w/",
// the app's "Transdimensional isolator" and "Boss Nob", and "Contemptor Fist", printed by app data
// before v981.
const spellingKey = (name: string) =>
  name
    .replace(/^contemptor combat weapon$/, 'contemptor fist')
    .replace(/^(?:astartes|\S+'s) /, '')
    .replace(/^transdimensional /, 'dimensional ')
    .replace(/^boss nob\b/, 'nob')
    .replaceAll('&', 'and')
    .replaceAll(/\s+with\s+/g, 'w/')
    .replaceAll(/[\s-]/g, '')
// The official app names a datasheet's plain melee profile "Close combat weapon" where the
// catalogue names what it is, as a Prosecutor's "Gun Stock".
const GENERIC_MELEE = spellingKey('close combat weapon')

/**
 * A line is translated only where the datasheet doesn't know it and knows exactly one translation.
 */
export function inEnglish(
  unit: TextRosterUnit,
  named: (name: string) => boolean,
  upgrades: ReadonlySet<string>,
  translations: CatalogueTranslations,
): TextRosterUnit {
  const english = (name: string) => {
    if (named(name)) return name
    const [, label = '', printed = name] = name.match(/^((?:Enhancements?|Upgrade):\s*)(.+)$/i) ?? []
    // The app marks an upgrade in the list's own language, as "(Talento)" or "(Aufwertung)".
    const bare = bracketed(printed) === undefined ? printed : printed.slice(0, printed.indexOf('(')).trimEnd()
    const isUpgrade = (candidate: string) => upgrades.has(normalized(upgradeName(candidate)))
    if (isUpgrade(printed)) return name
    const found = [printed, bare]
      .flatMap((spelling) => englishNames(spelling, translations))
      .find((candidate) => (!label && named(candidate)) || isUpgrade(candidate))
    return found === undefined ? name : `${label}${found}`
  }
  return {
    ...unit,
    selections: unit.selections.map((selection) => ({
      ...selection,
      name: english(selection.name),
      ...(selection.model ? { model: english(selection.model) } : {}),
    })),
  }
}

/** As "2 Hades autocannons" or "Chainfist and combi-bolter". */
const joinedPieces = (name: string) =>
  // Spaces are read as one each first, so a line of them can't make the split backtrack.
  name
    .replace(/\s+/g, ' ')
    .split(/, | (?:and|&) /i)
    .map((piece) => {
      const [, count, rest = piece] = piece.match(COUNTED) ?? []
      return { name: rest, count: count === undefined ? undefined : countOf(count) }
    })

/**
 * ListForge prints a Forgefiend's "2 Hades autocannons" over its "2x Hades autocannon", so the
 * heading line must not count again.
 */
function headsPieces(selections: TextRosterUnit['selections'], at: number) {
  const line = selections[at]!
  const pieces = joinedPieces(line.name)
  if (pieces.length < 2 && pieces[0]!.count === undefined) return false
  const key = (name: string) => normalized(name).replace(/s$/, '')
  const after = selections
    .slice(at + 1, at + 1 + pieces.length)
    .filter((other) => other.model === line.model)
    .map(({ name, count }) => ({ name: key(name), count }))
  // Each line below stands for one piece, matched in full before by its last words.
  const printedBelow = (piece: (typeof pieces)[number], whole: boolean) => {
    const found = after.findIndex(
      ({ name, count }) =>
        count === line.count * (piece.count ?? 1) && (whole ? name === key(piece.name) : name.endsWith(` ${key(piece.name)}`)),
    )
    if (found >= 0) after.splice(found, 1)
    return found >= 0
  }
  return pieces.filter((piece) => !printedBelow(piece, true)).every((piece) => printedBelow(piece, false))
}

/**
 * "And" and commas also fall inside names, as "Lacerator and daemonic claw" and a Jakhals' "1
 * mauler chainblade, 7 chainblades", so a line splits only where every piece is known, and
 * neighbouring lines rejoin where that makes a known name.
 */
export function joinedSplit(unit: TextRosterUnit, vsNamed: ((name: string) => boolean) | undefined): TextRosterUnit {
  const known = (name: string) => spellingKey(normalized(name)) === GENERIC_MELEE || !!vsNamed?.(name)
  // A name in another script leaves no letters to match on, so it would join any known piece and
  // vanish into it.
  const spelled = (name: string) => /[a-z0-9]/.test(name.normalize('NFKD').toLowerCase())
  // A line holding lines of its own is a model printed by its loadout, as a Chaos Terminator's
  // "Chainfist and combi-bolter".
  const holders = new Set(vsNamed ? unit.selections.flatMap((selection) => (selection.model ? [selection.model] : [])) : [])
  const printed = vsNamed ? unit.selections.filter((_, at) => !headsPieces(unit.selections, at)) : unit.selections
  const selections = printed.flatMap((selection) => {
    // A piece can carry its own count ("Dual Caestus Fists and 2x Twin Neutronium Cascade
    // Projectors"), and a loadout can bracket what it is after what it starts as ("Kustom Choppa
    // and Kombi-skorcha (Kustom Shoota, Power Klaw)").
    const inside = vsNamed && / and /i.test(selection.name) && !holders.has(selection.name) && !known(selection.name)
    const instead = inside ? (bracketed(selection.name)?.split(/,\s*/) ?? []) : []
    if (instead.length > 1 && instead.every((piece) => known(piece))) return instead.map((name) => ({ ...selection, name }))
    const pieces = selection.name.split(/,\s+|\s+and\s+/i).map((piece) => piece.match(/^(?:(\d+)x\s+)?(.+)$/)!)
    return pieces.length > 1 && !holders.has(selection.name) && !known(selection.name) && pieces.every((piece) => known(piece[2]!))
      ? pieces.map((piece) => ({ ...selection, name: piece[2]!, count: selection.count * Number(piece[1] ?? 1) }))
      : [selection]
  })
  const joined: typeof selections = []
  for (const selection of selections) {
    const before = joined.at(-1)
    const qualified = before && selection.model === before.name && `${before.name} (${selection.name})`
    const listed = before && selection.model === before.model && `${before.name}, ${selection.name}`
    // ListForge's short text cuts a model's bracketed wargear at its ampersands, which can be one
    // option's name.
    const paired = before?.model && selection.model === before.model && `${before.name} & ${selection.name}`
    // The official app prints a piece VS Data keeps whole, as a Techmarine's "Omnissian Power Axe
    // and Servo-arm", a line a weapon.
    const anded = vsNamed && before && selection.model === before.model && `${before.name} and ${selection.name}`
    // Only a line the datasheet does not know is a cut piece: a Terminator's "Power fist" stays
    // apart from the "Combi-bolter" before it although it offers a "Combi-bolter, Power fist".
    const name =
      before?.count === selection.count && spelled(selection.name) && !known(selection.name)
        ? [qualified, listed, paired, anded].find((candidate) => candidate && known(candidate))
        : undefined
    if (before && name) before.name = name
    else joined.push({ ...selection })
  }
  return { ...unit, selections: joined }
}
