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
  const keys = built.units.map((unit) => unit.key)
  const placeOf = (key: string | undefined) => {
    const at = key === undefined ? -1 : keys.indexOf(key)
    return at === -1 ? undefined : at
  }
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
    units: built.units.map((unit) => sealedTextUnit(unit, placeOf)),
  }
}

function sealedTextUnit(unit: SubmittedUnit, placeOf: (key: string | undefined) => number | undefined): PraetoriumTextUnit {
  const attachedTo = placeOf(unit.attachedTo)
  // A list sealed before its join role was frozen says it only in words, which name no role for a unit joining outside both.
  const joinRole =
    unit.joinRole ??
    (attachedTo === undefined ? undefined : unit.joined?.map((row) => joiningKind(row.label)).find((kind) => kind !== undefined))
  const { modelLines, wargear } = readableWargear(unit.wargear ?? [], unit.allegiance, unit.kindLines)
  const embarkedIn = placeOf(unit.startsEmbarkedIn)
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
