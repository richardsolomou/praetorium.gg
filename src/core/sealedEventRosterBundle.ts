import { joiningKind } from './attachmentRows'
import { type BuiltRoster, battleSizeTitle, builtDetachments, pointsSpent, type Roster, type SubmittedUnit } from './battle'
import { type PraetoriumTextRoster, type PraetoriumTextUnit, readableWargear, toPraetoriumText } from './praetoriumText'

export const SEALED_COPIES_NOTICE = 'Sealed copies as revealed; later edits to players’ saved rosters are not included.'

/** An entrant's sealed list, or why the file has none of theirs, so nobody drops out unnoticed. */
export type BundledRoster = { player: string } & ({ roster: Roster; faction: string } | { absent: string })

/**
 * An event's revealed lists in one readable text file, headed by the event, when it was captured and what it holds.
 *
 * Each list is written from its sealed cards and totals, never repriced against today's data.
 */
export function sealedEventRosterBundle({
  event,
  capturedAt,
  rosters,
  dispositionName,
  version,
}: {
  event: string
  capturedAt: Date
  rosters: readonly BundledRoster[]
  dispositionName: (id: string) => string | undefined
  version: string
}) {
  const sections = rosters.map((entry) =>
    [
      `===== ${entry.player} =====`,
      '',
      'absent' in entry ? entry.absent : sealedRosterText(entry.roster, entry.faction, dispositionName, version).trimEnd(),
    ].join('\n'),
  )
  return [[event, `Captured ${capturedAt.toISOString()}`, SEALED_COPIES_NOTICE].join('\n'), ...sections].join('\n\n') + '\n'
}

/**
 * One sealed list as Praetorium's readable text (`toPraetoriumText`), as the bundle writes each one but without its
 * headings, from its sealed cards and totals. A list sealed as text alone is copied as it was sealed.
 */
export function sealedRosterText(roster: Roster, faction: string, dispositionName: (id: string) => string | undefined, version: string) {
  const built = roster.built
  if (!built) return roster.text
  return toPraetoriumText(sealedTextRoster(roster.name, built, faction, dispositionName), {
    version,
    ruleset: built.catalogueId,
    ...(built.edition ? { edition: built.edition } : {}),
  })
}

function sealedTextRoster(
  name: string,
  built: BuiltRoster,
  faction: string,
  dispositionName: (id: string) => string | undefined,
): PraetoriumTextRoster {
  const relations = sealedRelations(built)
  // A card the reference data doesn't name yet, as before it loads, is written by its ID, as an export writes one.
  const offered = (built.disposition ? [built.disposition] : (built.dispositions ?? [])).map((id) => dispositionName(id) ?? id)
  return {
    name,
    faction,
    size: battleSizeTitle(built.limit),
    limit: built.limit,
    ...(built.pointsBudget ? { pointsBudget: built.pointsBudget } : {}),
    points: pointsSpent(built),
    detachments: builtDetachments(built),
    disposition: offered.length
      ? {
          chosen: built.disposition ? offered[0]! : null,
          offered,
          ...(built.borrowedDetachment ? { borrowedFrom: built.borrowedDetachment } : {}),
        }
      : null,
    units: built.units.map((unit, at) => sealedTextUnit(unit, relations[at]!)),
  }
}

type Relations = { attachedTo?: number; embarkedIn?: number }

/**
 * Which unit each sealed unit joined and starts embarked in, by place. A list sealed before its units named whom they
 * joined keeps it in its frozen picks; its words are no guide, as they were written by place and a skipped pick moves them.
 */
function sealedRelations(built: BuiltRoster): Relations[] {
  const { units } = built
  const keys = units.map((unit) => unit.key)
  const placeOf = (key: string | undefined) => {
    const at = key === undefined ? -1 : keys.indexOf(key)
    return at === -1 ? undefined : at
  }
  // Pricing keeps the picks' order and skips one it can't build, so each unit is the next pick of its datasheet.
  const picks = built.picks ?? []
  const pickOf: (number | undefined)[] = []
  let next = 0
  for (const unit of units) {
    const at = unit.entryId === undefined ? -1 : picks.findIndex((pick, index) => index >= next && pick.entryId === unit.entryId)
    pickOf.push(at === -1 ? undefined : at)
    if (at !== -1) next = at + 1
  }
  return units.map((unit, at) => {
    const pickAt = pickOf[at]
    const hostPick = unit.attachedTo === undefined && pickAt !== undefined ? picks[pickAt]?.attachedTo : undefined
    const host = hostPick === undefined ? -1 : pickOf.indexOf(hostPick)
    const attachedTo = unit.attachedTo !== undefined ? placeOf(unit.attachedTo) : host === -1 ? undefined : host
    // Starting embarks were frozen on the unit from the release that first recorded them.
    const embarkedIn = placeOf(unit.startsEmbarkedIn)
    return { ...(attachedTo === undefined ? {} : { attachedTo }), ...(embarkedIn === undefined ? {} : { embarkedIn }) }
  })
}

function sealedTextUnit(unit: SubmittedUnit, { attachedTo, embarkedIn }: Relations): PraetoriumTextUnit {
  // A list sealed before its join role was frozen says it only in words, which name no role for a unit joining outside both.
  const joinRole =
    unit.joinRole ??
    (attachedTo === undefined ? undefined : unit.joined?.map((row) => joiningKind(row.label)).find((kind) => kind !== undefined))
  const { modelLines, wargear } = readableWargear(unit.wargear ?? [], unit.allegiance, unit.kindLines)
  return {
    name: unit.name,
    ...(unit.nickname ? { nickname: unit.nickname } : {}),
    models: unit.models,
    points: unit.points,
    group: unit.group ?? 'other',
    warlord: unit.warlord ?? false,
    ...(attachedTo === undefined ? {} : { attachedTo }),
    ...(joinRole ? { joinRole } : {}),
    ...(embarkedIn === undefined ? {} : { embarkedIn }),
    ...(unit.alliedFaction ? { alliedFaction: unit.alliedFaction } : {}),
    ...(unit.nonMatchedPlay ? { nonMatchedPlay: unit.nonMatchedPlay } : {}),
    enhancements: unit.enhancements ?? [],
    upgrades: unit.upgrades ?? [],
    ...(unit.allegiance ? { allegiance: unit.allegiance } : {}),
    ...(modelLines ? { modelLines } : {}),
    wargear,
  }
}
