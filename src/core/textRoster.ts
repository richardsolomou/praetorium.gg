import { UNIT_NICKNAME_MAX_LENGTH, UNIT_NOTE_MAX_LENGTH } from './unitNotes'

export type TextRoster = {
  name: string
  faction: string
  detachment: string | null
  disposition: string | null
  limit: number | null
  /** The battle size the text names beside its points, when it names one. */
  sizeName?: string
  reportedPoints?: number
  defaultLoadouts?: boolean
  /** The official app's data version the export was made from, as its footer's "Data Version: v995". */
  dataVersion?: number
  /**
   * Whose names the list spells its wargear in: the official app's, as a list dated by its data version or Praetorium's
   * does; BSData's, as NewRecruit's does; else unknown.
   */
  spelling?: 'app' | 'newrecruit'
  /** Praetorium wrote the list in its own readable text, whose allied units name the book each is read from. */
  native?: boolean
  /** The Detachment a King of the Colosseum list borrows its Force Disposition from. */
  borrowedDetachment?: string
  unread?: string[]
  units: TextRosterUnit[]
  /** The Combat Patrol the list takes whole, and the Enhancement it names, in place of units. */
  patrol?: { name: string; enhancement: string | null }
}

export type TextRosterUnit = {
  name: string
  /** `model` is the line a choice is nested under, where a layout lists each model's wargear beneath it. */
  selections: { name: string; count: number; model?: string }[]
  leading: string | null
  leader?: string | null
  models?: number | null
  /** The number a list typed by hand prints before the unit's name, its models or its copies, which its datasheet's sizes tell apart. */
  count?: number
  /** The points the list prints for the unit. */
  points?: number
  /** The list prints no size, which means the datasheet's own rather than one read from its wargear. */
  defaultSize?: boolean
  entry?: number
  attachedToEntry?: number
  /** Units sharing a number are listed together as an attached group without saying which is the bodyguard. */
  group?: number
  nickname?: string
  /** The player's own note on the unit, kept as its private note. */
  note?: string
  /** A lone free-text line read as wargear, which is the player's note instead if nothing in the catalogue answers to it. */
  noteOrWargear?: string
  /** The book an allied unit comes from, as the list names it. */
  alliedFaction?: string
  /** The god or other allegiance the unit swears, where the list states it apart from its wargear. */
  allegiance?: string
  /** The entry of the transport the unit starts the battle embarked in. */
  embarkTarget?: number
  unread?: string[]
  warlord: boolean
}

/** What to call a list that does not name itself: its army and, when the text gives them, its points. */
export function defaultListName(faction: string, points: number | null | undefined) {
  const army = faction.split(' - ').at(-1)?.trim() || 'Imported roster'
  return points === null || points === undefined ? `${army} roster` : `${army} ${points}pts`
}

export type AttachedGroup = { leaders: TextRosterUnit[]; bodyguard: TextRosterUnit }

/** A group listed with its bodyguard last. */
export const bodyguardLast = (members: readonly TextRosterUnit[]): AttachedGroup => ({
  leaders: members.slice(0, -1),
  bodyguard: members.at(-1)!,
})

/**
 * Points each leader of a listed group at its bodyguard by entry number.
 *
 * The numbers start after any the text gives itself, so they cannot collide with them.
 */
export function attachGroups(units: readonly TextRosterUnit[], groups: readonly AttachedGroup[]) {
  let entry = Math.max(0, ...units.map((unit) => unit.entry ?? 0))
  for (const { leaders, bodyguard } of groups) {
    if (!leaders.length) continue
    bodyguard.entry = ++entry
    for (const leader of leaders) leader.attachedToEntry = entry
  }
}

/** Records a unit listed as attached under `host`, keeping one group for each bodyguard. */
export function joinGroup(groups: AttachedGroup[], host: TextRosterUnit, unit: TextRosterUnit) {
  const group = groups.find((candidate) => candidate.bodyguard === host)
  if (group) group.leaders.push(unit)
  else groups.push({ leaders: [unit], bodyguard: host })
}

/** Wargear pieces, each taking the count it starts with, as "9 Pistolet bolter". */
export function addCountedPieces(unit: TextRosterUnit, pieces: readonly string[]) {
  for (const piece of pieces.filter(Boolean)) {
    const counted = piece.match(/^(\d+)\s+(.+)$/)
    unit.selections.push({ name: counted?.[2] ?? piece, count: Number(counted?.[1] ?? 1) })
  }
}

/** A section heading in the unit lists of WTC-style text. */
export const WTC_SECTION =
  /^(?:ATTACHED UNITS?|CHARACTERS?|EPIC HER(?:O|OES)|BATTLELINE|DEDICATED TRANSPORTS?|OTHER DATASHEETS|ALLIED UNITS)$/i

/**
 * A labelled line whose bullet is written as another mark, as the official app's "* Attached as: Leader (Character)" or
 * a hand edit's ". Attached as: Leader (Character)", as the bullet it stands for. Only labelled lines are read this way:
 * the app's footnotes, as "* This Datasheet also has the Battleline keyword", carry no label, and a marked counted line
 * can be a unit, as ". 10x Necron Warriors (110 pts)".
 */
export const strayBullet = (line: string) => line.replace(/^(\s*)(?:\*\s*|[.·]\s+)(?=[^:*]+:\s*\S)/, '$1• ')

/**
 * The model line each line of the official app's unit layout sits under, read in order over `raw`, the lines as printed.
 * A model's wargear sits under its line on "◦" or more deeply indented bullets, with further pieces on unbulleted lines;
 * without nesting, as in a paste that lost its indentation, a counted bullet over another heads a model.
 */
export function modelNesting(raw: readonly string[]) {
  const nesting = raw.some((line) => /^\s*◦|^\s+•/.test(line))
  const indentOf = (at: number) => raw[at]!.search(/\S/)
  const headsModel = (at: number) => {
    const after = raw.findIndex((line, index) => index > at && line.trim())
    const following = raw[after]?.trim() ?? ''
    if (following.startsWith('◦')) return true
    if (!following.startsWith('•')) return false
    return nesting ? indentOf(after) > indentOf(at) : /^•\s*\d+x?\s/.test(following)
  }
  let modelLine: { name: string; indent: number } | undefined
  let model: string | undefined
  return {
    /** A new unit starts. */
    unit: () => {
      modelLine = model = undefined
    },
    /** The model line `at` sits under, for a line naming `name`, after a count when `counted`. */
    modelAt: (at: number, name: string, counted: boolean) => {
      const line = raw[at]!.trim()
      if (line.startsWith('•')) {
        if (counted && headsModel(at)) {
          modelLine = { name, indent: indentOf(at) }
          model = undefined
        } else if (nesting && (!modelLine || indentOf(at) <= modelLine.indent)) modelLine = model = undefined
        else model = modelLine?.name
      } else if (line.startsWith('◦')) model = modelLine?.name
      return model
    },
    /** A "•" line cut off after its count: without nesting it may be a cut model line, so it ends the model above it. */
    cut: () => {
      if (!nesting) modelLine = model = undefined
    },
  }
}

/**
 * The pieces a model's wargear line lists, split at each comma and at each "and" that starts a new, capitalised piece,
 * since a piece's own name can hold a lower-case "and", as "Hybrid firearm and cult icon".
 */
export const listedPieces = (line: string) => line.split(/,\s+|\s+and\s+(?=[\p{Lu}\d])/u).filter(Boolean)

/** A nickname as one bounded line, whether it is being written into text or read back out. */
export const textNickname = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, UNIT_NICKNAME_MAX_LENGTH) || undefined

/** A unit note as one bounded block, with each line trimmed. */
export const textNote = (lines: readonly string[]) =>
  lines
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, UNIT_NOTE_MAX_LENGTH) || undefined
