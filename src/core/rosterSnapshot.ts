import type { ScoutsTransport } from './scoutsTransport'
import type { Attachment } from './attach'
import type { PrintedTransport } from './transport'
import { attachmentRows } from './attachmentRows'
import {
  customPointsBudget,
  type EmbarksAs,
  type FormatRuleId,
  type GrantPick,
  type HeldWargear,
  type JoinRole,
  type KindLine,
  type ModelLine,
  type OwnUnitEmbarking,
  pointsBudgetOf,
  type Roster,
  strategicReserveLimit,
  type SubmittedUnit,
} from './battle'
import type { RosterPick } from './roster'
import type { RosterReminder } from './reminders'
import type { PlannedStart } from './startingPlan'
import { nicknamedUnit } from './unitNotes'
import { isCustomPick } from './customUnits'
import { splitsThisUnit } from './unitSplit'
import type { UnitGroup } from './unitGroups'
import type { NonMatchedPlayKind } from './name'
import { type CatalogueEdition, editionLabel } from './catalogueEdition'
import { hasWarlordToggle, isWarlordToggle, type UnitToggle } from './unitChoices'
import type { SplitsUnit } from './unitSplit'

type SavedRoster = {
  id: string
  name: string
  catalogueId: string
  detachmentIds: readonly string[]
  disposition: string | null
  limit: number
  pointsBudget?: number | null
  picks: readonly RosterPick[]
  waivedRules: readonly FormatRuleId[]
  reminders?: readonly RosterReminder[]
  remindersEnabled?: boolean
}

type PricedRoster = {
  points: number
  edition?: Pick<CatalogueEdition, 'id' | 'name' | 'status'>
  revision: string
  strategicReserveFactsComplete?: boolean
  /** Frozen here: a battle keeps the name it was fielded under. */
  label: string
  detachment: string | null
  detachments: readonly { name: string; points: number | null; id?: string }[]
  detachmentPointBudget: number | null
  disposition: string | null | undefined
  dispositions: readonly string[]
  units: readonly {
    /** A pick position, since a pick that cannot be built has no unit. */
    key: number
    entryId: string
    name: string
    points: number
    group: UnitGroup
    keywords: readonly string[]
    toggles: readonly Pick<UnitToggle, 'kind' | 'name' | 'selected'>[]
    size: { models: number; resizable: boolean }
    /** Null for a matched-play unit. */
    nonMatchedPlay?: NonMatchedPlayKind | null
    modelLines?: readonly ModelLine[]
    /** Null where each model line names its own, absent where its printed lines decide. */
    wounds?: number | null
    attachment: Attachment | null
    wargear: readonly { name: string; count: number }[]
    /** VS Data records in the same order as the priced wargear rows. */
    wargearRecords?: readonly (HeldWargear['records'] | null)[]
    enhancements: readonly string[]
    upgrades: readonly string[]
    formationOptions: readonly ('battlefield' | 'strategic-reserves' | 'deep-strike' | 'embarked')[]
    prebattleRules: readonly ('infiltrators' | 'scouts')[]
    grantPicks?: readonly GrantPick[]
    strategicReserveExempt?: boolean
    startingReservesExcluded?: true
    arrivesEarly?: boolean
    embarksWithBodyguard?: boolean
    embarkedSpace?: number
    embarksWithOwnUnit?: OwnUnitEmbarking
    embarksAs?: readonly EmbarksAs[]
    transport?: boolean
  }[]
}

type UnitDetails = readonly {
  entryId: string
  wounds?: number
  transportAbility?: string
  transportCapacity?: PrintedTransport
  scoutsTransport?: ScoutsTransport
  splitsUnit?: SplitsUnit
}[]

/** Kept for a sealed list's readable copy (`sealedRosterText`), which a battle never reads. */
export type SealedTextFacts = {
  borrowedDetachment?: string
  /** By pick position; every unit names its book, its army's own as null. */
  units: ReadonlyMap<number, { joinRole?: JoinRole; alliedFaction: string | null; allegiance?: string; kindLines?: KindLine[] }>
}

export function rosterSnapshot(saved: SavedRoster, priced: PricedRoster, details: UnitDetails, sealed?: SealedTextFacts): Roster {
  const pointsBudget = customPointsBudget(saved.limit, saved.pointsBudget)
  return {
    // The log and the seat then keep the label it was fielded under, whatever the library later folds.
    name: saved.name || priced.label,
    id: saved.id,
    reminders: saved.reminders && frozenReminders(saved.reminders, priced.units),
    remindersEnabled: saved.remindersEnabled ?? true,
    text: [
      `${priced.points} / ${pointsBudgetOf(saved)} pts`,
      ...(priced.edition ? [`Codex: ${editionLabel(priced.edition)}`] : []),
      ...priced.detachments.map(
        (detachment, index) => `${index ? 'Detachment' : 'Primary detachment'}: ${detachment.name} (${detachment.points ?? '?'} DP)`,
      ),
      '',
      ...priced.units.map(
        (unit) =>
          `${nicknamedUnit(unit.name, saved.picks[unit.key]?.nickname)}${unit.size.resizable ? ` (${unit.size.models})` : ''} — ${unit.points}`,
      ),
    ].join('\n'),
    built: {
      catalogueId: saved.catalogueId,
      ...(priced.edition ? { edition: { ...priced.edition } } : {}),
      revision: priced.revision,
      limit: saved.limit,
      ...(pointsBudget === null ? {} : { pointsBudget }),
      ...(priced.strategicReserveFactsComplete ? { strategicReserveLimit: strategicReserveLimit(pointsBudgetOf(saved)) } : {}),
      detachment: priced.detachment,
      detachments: [...priced.detachments],
      detachmentPointBudget: priced.detachmentPointBudget,
      disposition: priced.disposition ?? null,
      dispositions: [...priced.dispositions],
      detachmentIds: [...saved.detachmentIds],
      // A waiver left behind would report the roster as illegal on the one screen where nothing can be done about it.
      waivedRules: [...saved.waivedRules],
      // Whole for a sealed list, whose player is told once it no longer matches the saved one; a battle drops the plan from them.
      picks: saved.picks.map((pick) => ({ ...pick })),
      printedDefaults: true,
      ...(sealed?.borrowedDetachment ? { borrowedDetachment: sealed.borrowedDetachment } : {}),
      units: frozenUnits(saved.picks, priced.units, details, sealed?.units),
    },
  }
}

/** Pick positions become positions among the priced units. */
export function frozenReminders(reminders: readonly RosterReminder[], units: readonly { key: number }[]): RosterReminder[] {
  const placeOf = (key: number) => units.findIndex((unit) => unit.key === key)
  const reserveMove = (move: NonNullable<RosterReminder['toReserves']>) => ({
    timings: move.timings.map((timing) => ({ ...timing })),
    ...(move.units ? { units: move.units.map(placeOf).filter((place) => place !== -1) } : {}),
  })
  return reminders.flatMap((reminder) => {
    const { toReserves, fromReserves } = reminder
    const unitIndex = reminder.unit?.index
    const index = unitIndex === undefined ? 0 : placeOf(unitIndex)
    if (index === -1) return []
    return [
      {
        ...reminder,
        ...(reminder.unit ? { unit: { ...reminder.unit, index } } : {}),
        timings: reminder.timings.map((timing) => ({ ...timing })),
        ...(toReserves ? { toReserves: reserveMove(toReserves) } : {}),
        ...(fromReserves ? { fromReserves: reserveMove(fromReserves) } : {}),
      },
    ]
  })
}

/** The builder reads its own list through this too, so the embarks it offers are judged on the army setup will be handed. */
export function frozenUnits(
  picks: readonly RosterPick[],
  units: PricedRoster['units'],
  details: UnitDetails,
  sealed?: SealedTextFacts['units'],
): SubmittedUnit[] {
  const keyedPicks = picks.map((pick, key) => ({ ...pick, key }))
  // A pick the catalogue could not build has neither.
  const unitsByPick = picks.map((pick, at) => {
    const unit = units.find((candidate) => candidate.key === at)
    return unit && { ...unit, name: nicknamedUnit(unit.name, pick.nickname) }
  })
  const keysByPick = new Map(units.map((unit, index) => [unit.key, `${index}-${unit.entryId}`]))
  const hostsByPick = new Map(
    picks.flatMap((pick, at) => {
      const host = pick.attachedTo === undefined ? undefined : keysByPick.get(pick.attachedTo)
      return host === undefined ? [] : [[at, host] as const]
    }),
  )
  // Kept on the unit a character joined.
  const startsByPick = new Map(
    picks.flatMap((pick, at): [number, PlannedStart][] => {
      if (pick.attachedTo !== undefined) return []
      const transportKey = pick.embarkedIn === undefined ? undefined : keysByPick.get(pick.embarkedIn)
      if (transportKey !== undefined) return [[at, { formation: 'embarked', transportKey }]]
      return pick.embarkedIn === undefined && pick.startsIn ? [[at, { formation: pick.startsIn }]] : []
    }),
  )
  const detailsByEntry = new Map(details.map((entry) => [entry.entryId, entry]))
  const splittingTransports = units.flatMap(({ entryId }) => detailsByEntry.get(entryId) ?? []).filter(({ splitsUnit }) => splitsUnit)
  return units.map((unit, index) => {
    const detail = detailsByEntry.get(unit.entryId)
    const wounds = unit.wounds === undefined ? detail?.wounds : unit.wounds
    const { nickname, note } = picks[unit.key] ?? {}
    const facts = sealed?.get(unit.key)
    const canSplit = splittingTransports.some((transport) => splitsThisUnit(transport, unit))
    const keepsWargearRecords = canSplit || detail?.transportCapacity?.conditions.some(({ equipment }) => equipment?.kind === 'wargear')
    return {
      key: `${index}-${unit.entryId}`,
      entryId: unit.entryId,
      name: unit.name,
      ...(nickname ? { nickname } : {}),
      ...(note ? { note } : {}),
      ...(isCustomPick(picks[unit.key]) ? { custom: true as const } : {}),
      points: unit.points,
      models: unit.size.models,
      ...(wounds ? { wounds } : {}),
      ...(unit.modelLines
        ? {
            modelLines: unit.modelLines.map((line) => ({
              ...line,
              wargear: line.wargear.map(({ records, ...piece }) => ({ ...piece, ...(canSplit && records ? { records } : {}) })),
            })),
          }
        : {}),
      ...(detail?.transportAbility ? { transportAbility: detail.transportAbility } : {}),
      ...(detail?.transportCapacity ? { transportCapacity: detail.transportCapacity } : {}),
      ...(detail?.scoutsTransport ? { scoutsTransport: detail.scoutsTransport } : {}),
      ...(detail?.splitsUnit ? { splitsUnit: detail.splitsUnit } : {}),
      keywords: [...unit.keywords],
      group: unit.group,
      warlord: hasWarlordToggle(unit.toggles),
      warlordEligible: unit.toggles.some(isWarlordToggle),
      // Pricing names a Legends or Crucible copy and leaves a matched-play unit unmarked, which freezes as such.
      nonMatchedPlay: unit.nonMatchedPlay ?? null,
      wargear: unit.wargear.map((piece, gearIndex) => {
        const records = keepsWargearRecords ? unit.wargearRecords?.[gearIndex] : undefined
        return { ...piece, ...(records ? { records: records.map((record) => ({ ...record })) } : {}) }
      }),
      enhancements: [...unit.enhancements],
      upgrades: [...unit.upgrades],
      joined: attachmentRows(keyedPicks, unitsByPick, unit.key).map(({ label, name }) => ({ label, name })),
      ...(hostsByPick.has(unit.key) ? { attachedTo: hostsByPick.get(unit.key) } : {}),
      formationOptions: [...unit.formationOptions],
      prebattleRules: [...unit.prebattleRules],
      ...(unit.grantPicks?.length ? { grantPicks: unit.grantPicks.map((pick) => ({ ...pick })) } : {}),
      ...(unit.strategicReserveExempt ? { strategicReserveExempt: true } : {}),
      ...(unit.startingReservesExcluded ? { startingReservesExcluded: true } : {}),
      ...(unit.arrivesEarly ? { arrivesEarly: true } : {}),
      ...(unit.embarksWithBodyguard ? { embarksWithBodyguard: true } : {}),
      ...(unit.embarkedSpace ? { embarkedSpace: unit.embarkedSpace } : {}),
      ...(unit.embarksWithOwnUnit
        ? {
            embarksWithOwnUnit: {
              ...unit.embarksWithOwnUnit,
              models: [...unit.embarksWithOwnUnit.models],
              keywords: [...unit.embarksWithOwnUnit.keywords],
            },
          }
        : {}),
      ...(unit.embarksAs?.length
        ? { embarksAs: unit.embarksAs.map((rule) => ({ ...rule, as: [...rule.as], within: [...rule.within] })) }
        : {}),
      ...(unit.transport ? { transport: true } : {}),
      ...(startsByPick.has(unit.key) ? { plannedStart: startsByPick.get(unit.key) } : {}),
      ...(facts && {
        ...(facts.joinRole && hostsByPick.has(unit.key) ? { joinRole: facts.joinRole } : {}),
        alliedFaction: facts.alliedFaction,
        ...(facts.allegiance ? { allegiance: facts.allegiance } : {}),
        // Parsed fresh for this freeze (`sealedTextFacts`), so the snapshot can keep them as they are.
        ...(facts.kindLines ? { kindLines: facts.kindLines } : {}),
      }),
    }
  })
}
