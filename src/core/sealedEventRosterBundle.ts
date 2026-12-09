import { joiningKind } from './attachmentRows'
import { type BuiltRoster, battleSizeTitle, builtDetachments, pointsSpent, type Roster, type SubmittedUnit } from './battle'
import { matchedPlayName } from './name'
import { type PraetoriumTextRoster, type PraetoriumTextUnit, readableWargear, toPraetoriumText } from './praetoriumText'
import { nicknamedUnit } from './unitNotes'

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
 * Which unit each sealed unit joined and starts embarked in, by place. A list sealed before its units named either keeps
 * them in its frozen picks, or, before those too, says only whom a character leads or supports, which names its host when
 * no other unit shares that name.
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
  const unitOfPick = (pick: number | undefined) => {
    const at = pick === undefined ? -1 : pickOf.indexOf(pick)
    return at === -1 ? undefined : at
  }
  const namedOnce = (name: string, self: number) => {
    const named = units.flatMap((unit, at) =>
      at !== self && [nicknamedUnit(unit.name, unit.nickname), unit.name, matchedPlayName(unit.name)].includes(name) ? [at] : [],
    )
    return named.length === 1 ? named[0] : undefined
  }
  return units.map((unit, at) => {
    const pickAt = pickOf[at]
    const pick = pickAt === undefined ? undefined : picks[pickAt]
    const joining = unit.joined?.find((row) => joiningKind(row.label) !== undefined)
    const attachedTo =
      unit.attachedTo !== undefined
        ? placeOf(unit.attachedTo)
        : pick?.attachedTo !== undefined
          ? unitOfPick(pick.attachedTo)
          : joining && namedOnce(joining.name, at)
    // A joined character rides with the unit it joined, as the snapshot freezes it (`frozenUnits`).
    const embarkedIn =
      unit.startsEmbarkedIn !== undefined
        ? placeOf(unit.startsEmbarkedIn)
        : pick?.attachedTo === undefined
          ? unitOfPick(pick?.embarkedIn)
          : undefined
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
