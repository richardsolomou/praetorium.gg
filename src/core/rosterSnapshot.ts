import type { Attachment } from './attach'
import type { PrintedTransport } from './transport'
import { attachmentRows } from './attachmentRows'
import {
  customPointsBudget,
  type FormatRuleId,
  type GrantPick,
  type JoinRole,
  type KindLine,
  type ModelLine,
  pointsBudgetOf,
  type Roster,
  strategicReserveLimit,
  type SubmittedUnit,
} from './battle'
import type { RosterPick } from './roster'
import type { RosterReminder } from './reminders'
import { nicknamedUnit } from './unitNotes'
import type { UnitGroup } from './unitGroups'
import type { NonMatchedPlayKind } from './name'
import { type CatalogueEdition, editionLabel } from './catalogueEdition'
import { hasWarlordToggle } from './unitChoices'
import { KIND_LINE_PIECES_MAX, MODEL_LINES_MAX } from './commands'
import { wargearKey } from './wargearNames'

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
  /** What an unnamed list is called, frozen here: a battle keeps the name it was fielded under. */
  label: string
  detachment: string | null
  detachments: readonly { name: string; points: number | null }[]
  detachmentPointBudget: number | null
  disposition: string | null | undefined
  dispositions: readonly string[]
  /** The Detachment the list borrows a Force Disposition from, which pricing grants only where `borrowedError` is empty. */
  borrowedDetachment?: string | null
  borrowedError?: string | null
  units: readonly {
    /** The position of the pick this was priced from, since a pick that cannot be built has no unit. */
    key: number
    entryId: string
    name: string
    points: number
    group: UnitGroup
    keywords: readonly string[]
    toggles: readonly { name: string; selected: boolean }[]
    size: { models: number; resizable: boolean }
    /** Whether it is a Legends or Crucible copy, record first, or null for a matched-play one. */
    nonMatchedPlay?: NonMatchedPlayKind | null
    modelLines?: readonly ModelLine[]
    /** Its models by kind as a readable list writes them, which only an export's pricing reads. */
    kindLines?: readonly { name: string; models: number; wargear: readonly { name: string; count: number }[] }[]
    /** A VS pick's sworn allegiance, which `wargear` lists last. */
    allegiance?: string
    /**
     * Its fielded models' wounds as its datasheet holding its wargear reads them, null where each model line names its
     * own; absent where its printed lines decide.
     */
    wounds?: number | null
    attachment: Attachment | null
    wargear: readonly { name: string; count: number }[]
    enhancements: readonly string[]
    upgrades: readonly string[]
    formationOptions: readonly ('battlefield' | 'strategic-reserves' | 'deep-strike' | 'embarked')[]
    prebattleRules: readonly ('infiltrators' | 'scouts')[]
    grantPicks?: readonly GrantPick[]
    strategicReserveExempt?: boolean
    embarksWithBodyguard?: boolean
    embarkedSpace?: number
    transport?: boolean
  }[]
}

type UnitDetails = readonly {
  entryId: string
  /** The book an allied datasheet is borrowed from, as players name it. */
  alliedFaction?: string
  wounds?: number
  transportRule?: string
  transportAbility?: string
  transportCapacity?: PrintedTransport
}[]

export function rosterSnapshot(saved: SavedRoster, priced: PricedRoster, details: UnitDetails): Roster {
  const pointsBudget = customPointsBudget(saved.limit, saved.pointsBudget)
  return {
    // A list nobody named is fielded under the label it had when it was fielded. The
    // log and the seat then keep saying that, whatever the library later folds.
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
      // Carried into the battle so the snapshot is priced under the rules it was
      // built under: a waiver left behind would report the roster as illegal on the
      // one screen where nothing can be done about it.
      waivedRules: [...saved.waivedRules],
      picks: saved.picks.map((pick) => ({ ...pick })),
      printedDefaults: true,
      ...(priced.borrowedDetachment && !priced.borrowedError ? { borrowedDetachment: priced.borrowedDetachment } : {}),
      units: frozenUnits(saved.picks, priced.units, details),
    },
  }
}

/** Alerts named by pick position, renamed to the position of the unit each pick was priced into. */
export function frozenReminders(reminders: readonly RosterReminder[], units: readonly { key: number }[]): RosterReminder[] {
  return reminders.flatMap((reminder) => {
    const unitIndex = reminder.unit?.index
    const index = unitIndex === undefined ? 0 : units.findIndex((unit) => unit.key === unitIndex)
    if (index === -1) return []
    return [
      {
        ...reminder,
        ...(reminder.unit ? { unit: { ...reminder.unit, index } } : {}),
        timings: reminder.timings.map((timing) => ({ ...timing })),
      },
    ]
  })
}

/**
 * The units a battle fields from these picks, keyed as its log will name them.
 *
 * The builder reads its own list through this too, so the embarks it offers are
 * judged on the army setup will be handed.
 */
export function frozenUnits(picks: readonly RosterPick[], units: PricedRoster['units'], details: UnitDetails): SubmittedUnit[] {
  const keyedPicks = picks.map((pick, key) => ({ ...pick, key }))
  // Both spaces of the same army: what each pick was priced into, under the player's name for it, and what the
  // snapshot calls it. A pick the catalogue could not build has neither.
  const unitsByPick = picks.map((pick, at) => {
    const unit = units.find((candidate) => candidate.key === at)
    return unit && { ...unit, name: nicknamedUnit(unit.name, pick.nickname) }
  })
  const keysByPick = new Map(units.map((unit, index) => [unit.key, `${index}-${unit.entryId}`]))
  // What a character joined, in the keys the snapshot names units by.
  const hostsByPick = new Map(
    picks.flatMap((pick, at) => {
      const host = pick.attachedTo === undefined ? undefined : keysByPick.get(pick.attachedTo)
      return host === undefined ? [] : [[at, host] as const]
    }),
  )
  // Where each unit the list starts embarked rides, kept on the unit a character joined.
  const transportsByPick = new Map(
    picks.flatMap((pick, at) => {
      const transport = pick.attachedTo === undefined && pick.embarkedIn !== undefined ? keysByPick.get(pick.embarkedIn) : undefined
      return transport === undefined ? [] : [[at, transport] as const]
    }),
  )
  const detailsByEntry = new Map(details.map((entry) => [entry.entryId, entry]))
  return units.map((unit, index) => {
    const detail = detailsByEntry.get(unit.entryId)
    const wounds = unit.wounds === undefined ? detail?.wounds : unit.wounds
    const { nickname, note } = picks[unit.key] ?? {}
    return {
      key: `${index}-${unit.entryId}`,
      entryId: unit.entryId,
      name: unit.name,
      ...(nickname ? { nickname } : {}),
      ...(note ? { note } : {}),
      points: unit.points,
      models: unit.size.models,
      ...(wounds ? { wounds } : {}),
      ...(unit.modelLines
        ? { modelLines: unit.modelLines.map((line) => ({ ...line, wargear: line.wargear.map((piece) => ({ ...piece })) })) }
        : {}),
      ...(detail?.transportRule ? { transportRule: detail.transportRule } : {}),
      ...(detail?.transportAbility ? { transportAbility: detail.transportAbility } : {}),
      ...(detail?.transportCapacity ? { transportCapacity: detail.transportCapacity } : {}),
      keywords: [...unit.keywords],
      group: unit.group,
      warlord: hasWarlordToggle(unit.toggles),
      warlordEligible: unit.toggles.some((toggle) => toggle.name === 'Warlord'),
      // Pricing names a Legends or Crucible copy and leaves a matched-play unit unmarked, which freezes as such.
      nonMatchedPlay: unit.nonMatchedPlay ?? null,
      wargear: unit.wargear.map((piece) => ({ ...piece })),
      enhancements: [...unit.enhancements],
      upgrades: [...unit.upgrades],
      joined: attachmentRows(keyedPicks, unitsByPick, unit.key).map(({ label, name }) => ({ label, name })),
      ...(hostsByPick.has(unit.key) ? { attachedTo: hostsByPick.get(unit.key) } : {}),
      ...(hostsByPick.has(unit.key) && unit.attachment ? { joinRole: joinRoleOf(unit.attachment) } : {}),
      ...(detail?.alliedFaction ? { alliedFaction: detail.alliedFaction } : {}),
      ...(unit.allegiance ? { allegiance: unit.allegiance } : {}),
      ...withKindLines(unit),
      formationOptions: [...unit.formationOptions],
      prebattleRules: [...unit.prebattleRules],
      ...(unit.grantPicks?.length ? { grantPicks: unit.grantPicks.map((pick) => ({ ...pick })) } : {}),
      ...(unit.strategicReserveExempt ? { strategicReserveExempt: true } : {}),
      ...(unit.embarksWithBodyguard ? { embarksWithBodyguard: true } : {}),
      ...(unit.embarkedSpace ? { embarkedSpace: unit.embarkedSpace } : {}),
      ...(unit.transport ? { transport: true } : {}),
      ...(transportsByPick.has(unit.key) ? { startsEmbarkedIn: transportsByPick.get(unit.key) } : {}),
    }
  })
}

/** A unit that joins others as part of them, outside the Leader and Support roles, says so rather than taking either. */
const joinRoleOf = (attachment: Attachment): JoinRole => (attachment.joins?.length ? 'joins' : attachment.kind)

/**
 * A unit's models by kind, each piece under the name its wargear holds it by and only what it holds; nothing where the
 * lines would not fit a battle command, which then writes the unit's wargear whole.
 */
function withKindLines(unit: PricedRoster['units'][number]): { kindLines?: KindLine[] } {
  if (!unit.kindLines?.length || unit.kindLines.length > MODEL_LINES_MAX) return {}
  const held = new Map(unit.wargear.map((piece) => [wargearKey(piece.name), piece.name]))
  const kindLines = unit.kindLines.map((line) => ({
    name: line.name,
    models: line.models,
    wargear: line.wargear.flatMap((piece) => {
      const name = held.get(wargearKey(piece.name))
      return name && piece.count > 0 ? [{ name, count: piece.count }] : []
    }),
  }))
  return kindLines.some((line) => line.models < 1 || line.wargear.length > KIND_LINE_PIECES_MAX) ? {} : { kindLines }
}
