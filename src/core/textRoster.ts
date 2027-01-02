import type { ReserveStart } from './startingPlan'
import { UNIT_NICKNAME_MAX_LENGTH, UNIT_NOTE_MAX_LENGTH } from './unitNotes'

export type TextRoster = {
  name: string
  faction: string
  detachment: string | null
  disposition: string | null
  limit: number | null
  /** As printed beside its points. */
  sizeName?: string
  reportedPoints?: number
  defaultLoadouts?: boolean
  /** From its footer, as "Data Version: v995". */
  dataVersion?: number
  /** `app` for a list dated by the app's or Praetorium's data version, `newrecruit` for BSData's names; absent when unknown. */
  spelling?: 'app' | 'newrecruit'
  /** Written in Praetorium's own readable text, whose allied units name the book each is read from. */
  native?: boolean
  /** Set where a King of the Colosseum list borrows its Force Disposition. */
  borrowedDetachment?: string
  unread?: string[]
  units: TextRosterUnit[]
  /** Taken whole, in place of units. */
  patrol?: { name: string; enhancement: string | null }
}

export type TextRosterUnit = {
  name: string
  /** `model` is the line a choice is nested under, where a layout lists each model's wargear beneath it. */
  selections: { name: string; count: number; model?: string }[]
  leading: string | null
  leader?: string | null
  models?: number | null
  /** A number before the unit's name in a hand-typed list, its models or its copies, which its datasheet's sizes tell apart. */
  count?: number
  points?: number
  /** The list prints no size, which means the datasheet's own rather than one read from its wargear. */
  defaultSize?: boolean
  entry?: number
  attachedToEntry?: number
  /** Units sharing a number are an attached group whose bodyguard the list doesn't name. */
  group?: number
  nickname?: string
  /** Kept as the unit's private note. */
  note?: string
  /** The player's note instead if nothing in the catalogue answers to it as wargear. */
  noteOrWargear?: string
  alliedFaction?: string
  /** Set where the list states it apart from the unit's wargear. */
  allegiance?: string
  embarkTarget?: number
  startsIn?: ReserveStart
  redeploys?: true
  unread?: string[]
  warlord: boolean
}

export const trimmedLines = (input: string) =>
  input
    .replaceAll('\r', '')
    .split('\n')
    .map((line) => line.trim())

export function defaultListName(faction: string, points: number | null | undefined) {
  const army = faction.split(' - ').at(-1)?.trim() || 'Imported roster'
  return points === null || points === undefined ? `${army} roster` : `${army} ${points}pts`
}

export type AttachedGroup = { leaders: TextRosterUnit[]; bodyguard: TextRosterUnit }

export const bodyguardLast = (members: readonly TextRosterUnit[]): AttachedGroup => ({
  leaders: members.slice(0, -1),
  bodyguard: members.at(-1)!,
})

/** By entry number, starting after any the text gives itself so they cannot collide. */
export function attachGroups(units: readonly TextRosterUnit[], groups: readonly AttachedGroup[]) {
  let entry = Math.max(0, ...units.map((unit) => unit.entry ?? 0))
  for (const { leaders, bodyguard } of groups) {
    if (!leaders.length) continue
    bodyguard.entry = ++entry
    for (const leader of leaders) leader.attachedToEntry = entry
  }
}

/** Keeps one group for each bodyguard. */
export function joinGroup(groups: AttachedGroup[], host: TextRosterUnit, unit: TextRosterUnit) {
  const group = groups.find((candidate) => candidate.bodyguard === host)
  if (group) group.leaders.push(unit)
  else groups.push({ leaders: [unit], bodyguard: host })
}

/** Each piece starts with its count, as "9 Pistolet bolter". */
export function addCountedPieces(unit: TextRosterUnit, pieces: readonly string[]) {
  for (const piece of pieces.filter(Boolean)) {
    const counted = piece.match(/^(\d+)\s+(.+)$/)
    unit.selections.push({ name: counted?.[2] ?? piece, count: Number(counted?.[1] ?? 1) })
  }
}

export const WTC_SECTION =
  /^(?:ATTACHED UNITS?|CHARACTERS?|EPIC HER(?:O|OES)|BATTLELINE|DEDICATED TRANSPORTS?|OTHER DATASHEETS|ALLIED UNITS)$/i

/**
 * Reads another mark as a bullet only on labelled lines, as "* Attached as: Leader (Character)", since the app's footnotes
 * carry no label and a marked counted line can be a unit.
 */
export const strayBullet = (line: string) => line.replace(/^(\s*)(?:\*\s*|[.·]\s+)(?=[^:*]+:\s*\S)/, '$1• ')

/**
 * Nesting is by "◦" or deeper bullets, with further pieces on unbulleted lines; without any, as in a paste that lost its
 * indentation, a counted bullet over another heads a model.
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
    unit: () => {
      modelLine = model = undefined
    },
    /** `counted` when the line gives a count before `name`. */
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
    /** Without nesting, a "•" line cut off after its count may be a cut model line, so it ends the model above it. */
    cut: () => {
      if (!nesting) modelLine = model = undefined
    },
  }
}

/**
 * Splits at commas and at each "and" before a capital, since a piece's own name can hold a lower-case "and", as "Hybrid
 * firearm and cult icon".
 */
export const listedPieces = (line: string) => line.split(/,\s+|\s+and\s+(?=[\p{Lu}\d])/u).filter(Boolean)

/** Applied both when written into text and when read back out. */
export const textNickname = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, UNIT_NICKNAME_MAX_LENGTH) || undefined

export const textNote = (lines: readonly string[]) =>
  lines
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, UNIT_NOTE_MAX_LENGTH) || undefined
