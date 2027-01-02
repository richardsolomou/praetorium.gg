import { version } from '../../package.json'
import type { Attachment, HostRole } from '../core/attach'
import { attachmentRows } from '../core/attachmentRows'
import type { NonMatchedPlayKind } from '../core/name'
import { hasWarlordToggle, type UnitToggle } from '../core/unitChoices'
import { textNickname } from '../core/textRoster'
import { picksWithoutPlan, plansRedeploy } from '../core/startingPlan'
import { nicknamedUnit } from '../core/unitNotes'
import { battleScribeRosterFile } from './battleScribeRoster'
import { customTextParts, type ListTextRoster, readableWargear, sectionOf, toListText } from '../core/listText'
import type { UnitGroup } from '../core/unitGroups'
import { type CombatPatrol, patrolListText } from '../core/combatPatrol'
import { listPatrol } from './combatPatrols'
import type { Roster } from '../core/battle'
import { battleSizeTitle } from '../core/battleFormat'
import { kindLinesSchema } from '../core/commands'
import type { SealedTextFacts } from '../core/rosterSnapshot'
import { bookNameIn, factionDisplayName } from './factionNames'
import {
  type FrozenDatasheetNames,
  vsDatasheetName,
  vsDetachmentName,
  vsEnhancementName,
  vsFactionName,
  vsWargearNames,
} from './vsDataNames'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsDefinitionsOf } from './vsDataBuild'
import { withoutUpgrade } from './mfm'
import type { ExportRosterInput } from '../contracts/schemas'
import { calculateRosterExportPrice, calculateRosterPrice, unavailablePriceSelections } from './pricing'
import { alliedSource } from './vsDataOffers'
import type { LoadedRules } from './rules'

type ExportPrice = {
  points: number
  disposition: string | null
  borrowedDetachment?: string | null
  borrowedError?: string | null
  detachments: { id: string; name: string; points: number | null }[]
  units: {
    key: number
    entryId: string
    size: { models: number }
    name: string
    choices: readonly { kind?: 'enhancement' | 'upgrade'; options: readonly { name: string; count: number; vsDataId?: string }[] }[]
    points: number
    group: UnitGroup
    attachment: Attachment | null
    joinRole?: HostRole
    enhancements: string[]
    upgrades: string[]
    wargear: { name: string; count: number }[]
    toggles: readonly UnitToggle[]
    nonMatchedPlay?: NonMatchedPlayKind
    kindLines?: readonly { name: string; models: number; wargear: readonly { name: string; count: number }[] }[]
  }[]
}

export const pricedDispositionNames = (
  priced: { disposition?: string | null; dispositions: readonly string[] },
  rules: Pick<LoadedRules, 'dispositions'> | null,
) => (priced.disposition ? [priced.disposition] : priced.dispositions).map((id) => rules?.dispositions.get(id) ?? id)

/**
 * Null where its army data is unavailable; only the readable text prices each unit's models by kind
 * (`calculateRosterExportPrice`).
 */
export function pricedRosterExport(sent: ExportRosterInput, loaded: LoadedCatalogue, rules: LoadedRules | null) {
  const data = sent.startingPlanShown ? sent : { ...sent, units: picksWithoutPlan(sent.units) }
  const priced = (data.format === 'ros' ? calculateRosterPrice : calculateRosterExportPrice)(data, loaded, rules)
  if (!priced) return null
  const disposition = priced.disposition ?? null
  return {
    points: priced.points,
    file: exportRosterFile(data, loaded, { ...priced, disposition }, pricedDispositionNames(priced, rules), rules),
  }
}

export function exportRosterFile(
  data: ExportRosterInput,
  loaded: LoadedCatalogue,
  priced: ExportPrice,
  dispositionNames: string[],
  rules: LoadedRules | null = null,
) {
  const patrol = listPatrol(loaded, data)
  if (patrol) return exportedPatrol(data, patrol, loaded)
  const file = data.format === 'ros' ? battleScribeRosterFile(data, loaded, rules, priced) : null
  return {
    text: file ? file.xml : toListText(listTextRoster(data, loaded, priced, dispositionNames, rules?.importNames?.datasheetNames), version),
    name: data.name,
    omittedUnitCount: data.units.length - priced.units.length,
    // Each description is a token beside the record the browser swaps it for
    // (`RosterFileDescription`), in file order.
    ...(file
      ? {
          leftOutOfFile: priced.units.filter((unit) => file.leftOut.includes(unit.key)).map((unit) => unit.name),
          descriptions: file.descriptions,
        }
      : {}),
    omittedSelectionCount:
      data.detachmentIds.filter((id) => !loaded.detachments.get(data.catalogueId)?.options.some((option) => option.id === id)).length +
      unavailablePriceSelections(data, loaded).filter((problem) => problem.kind !== 'datasheet').length,
  }
}

function exportedPatrol(
  data: ExportRosterInput,
  patrol: CombatPatrol,
  loaded: LoadedCatalogue,
): {
  text: string
  name: string
  omittedUnitCount: number
  omittedSelectionCount: number
  leftOutOfFile?: undefined
  descriptions?: undefined
} {
  const faction = vsFactionName(loaded, data.catalogueId) ?? factionDisplayName(bookNameIn(loaded, data.catalogueId) ?? data.catalogueId)
  return {
    text: patrolListText({ name: data.name, faction, picks: data.units }, patrol, version),
    name: data.name,
    omittedUnitCount: 0,
    omittedSelectionCount: 0,
  }
}

function listTextRoster(
  data: ExportRosterInput,
  loaded: LoadedCatalogue,
  price: ExportPrice,
  dispositionNames: readonly string[],
  frozen: FrozenDatasheetNames | undefined,
): ListTextRoster {
  const places = new Map(price.units.map((unit, at) => [unit.key, at]))
  const placeOf = (key: number | undefined) => (key === undefined ? undefined : places.get(key))
  const units = price.units.map((priced) => {
    const pick = data.units[priced.key]
    const unit = vsNamedUnit(priced, loaded, data.catalogueId, frozen)
    const shownAs = vsWargearNames(loaded, data.catalogueId, priced.entryId)
    const shown = (pieces: readonly { name: string; count: number }[]) => pieces.map((piece) => ({ ...piece, name: shownAs(piece.name) }))
    const { joinRole, alliedFaction, allegiance, modelLines, wargear } = readableUnitFacts(loaded, data.catalogueId, priced, pick)
    return {
      name: unit.name,
      ...(pick?.nickname ? { nickname: pick.nickname } : {}),
      models: priced.size.models,
      points: priced.points,
      group: priced.group,
      warlord: hasWarlordToggle(priced.toggles),
      attachedTo: placeOf(pick?.attachedTo),
      ...(joinRole ? { joinRole } : {}),
      embarkedIn: placeOf(pick?.embarkedIn),
      ...(pick?.startsIn ? { startsIn: pick.startsIn, ...(plansRedeploy(pick) ? { redeploys: true as const } : {}) } : {}),
      ...(alliedFaction ? { alliedFaction } : {}),
      ...(priced.nonMatchedPlay ? { nonMatchedPlay: priced.nonMatchedPlay } : {}),
      enhancements: unit.enhancements,
      upgrades: unit.upgrades,
      ...(customTextParts(pick).length ? { custom: customTextParts(pick) } : {}),
      ...(allegiance ? { allegiance } : {}),
      ...(modelLines ? { modelLines: modelLines.map((line) => ({ ...line, wargear: shown(line.wargear) })) } : {}),
      wargear: shown(wargear),
    }
  })
  const borrowedFrom = borrowedDetachmentName(loaded, data, price)
  return {
    name: data.name,
    faction: vsFactionName(loaded, data.catalogueId) ?? factionDisplayName(bookNameIn(loaded, data.catalogueId) ?? data.catalogueId),
    size: battleSizeTitle(data.limit),
    limit: data.limit,
    ...(data.pointsBudget ? { pointsBudget: data.pointsBudget } : {}),
    points: price.points,
    detachments: price.detachments.map((detachment) => ({
      name: vsDetachmentName(loaded, detachment.id) ?? detachment.name,
      points: detachment.points,
    })),
    disposition: dispositionNames.length
      ? {
          chosen: price.disposition ? dispositionNames[0]! : null,
          offered: dispositionNames,
          ...(borrowedFrom ? { borrowedFrom } : {}),
        }
      : null,
    units,
  }
}

type ReadablePrice = {
  borrowedDetachment?: string | null
  borrowedError?: string | null
  units: readonly Pick<ExportPrice['units'][number], 'key' | 'entryId' | 'attachment' | 'joinRole' | 'wargear' | 'kindLines'>[]
}

const alliedBookOf = (loaded: LoadedCatalogue, catalogueId: string, entryId: string) => {
  const source = alliedSource(loaded, catalogueId, entryId)
  return source ? factionDisplayName(source) : null
}

/**
 * How the unit joins, the one book an import looks it up in, its sworn allegiance, and its models
 * by kind apart from what the unit holds (`readableWargear`).
 */
function readableUnitFacts(
  loaded: LoadedCatalogue,
  catalogueId: string,
  priced: ReadablePrice['units'][number],
  pick: { vs?: { allegiance?: string } } | undefined,
) {
  // A VS pick's allegiance is priced last beside its wargear, but the list writes it on its own.
  const allegiance = pick?.vs?.allegiance ? (vsDefinitionsOf(loaded)?.get('allegiance', pick.vs.allegiance)?.name ?? undefined) : undefined
  return {
    joinRole: priced.joinRole ?? (priced.attachment?.joins?.length ? ('joins' as const) : priced.attachment?.kind),
    alliedFaction: alliedBookOf(loaded, catalogueId, priced.entryId),
    allegiance,
    ...readableWargear(priced.wargear, allegiance, priced.kindLines),
  }
}

/** Only a borrow pricing accepts gives a disposition, so only that one is named. */
const borrowedDetachmentName = (loaded: LoadedCatalogue, data: { borrowedDetachmentId?: string | null }, price: ReadablePrice) =>
  price.borrowedDetachment && !price.borrowedError
    ? (data.borrowedDetachmentId && vsDetachmentName(loaded, data.borrowedDetachmentId)) || price.borrowedDetachment
    : undefined

/**
 * What a sealed list's readable copy (`sealedRosterText`) needs; every unit names its book, its
 * army's own as null, which tells it from a list sealed before books were frozen
 * (`withAlliedBooks`).
 */
export function sealedTextFacts(
  saved: { catalogueId: string; picks: readonly { vs?: { allegiance?: string } }[]; borrowedDetachmentId?: string | null },
  price: ReadablePrice,
  loaded: LoadedCatalogue,
): SealedTextFacts {
  const borrowed = borrowedDetachmentName(loaded, saved, price)
  const units = price.units.map((priced) => {
    const facts = readableUnitFacts(loaded, saved.catalogueId, priced, saved.picks[priced.key])
    // Lines a battle command can't hold leave the unit's copy to write its wargear whole.
    const kindLines = kindLinesSchema.safeParse(facts.modelLines)
    return [
      priced.key,
      {
        ...(facts.joinRole ? { joinRole: facts.joinRole } : {}),
        alliedFaction: facts.alliedFaction,
        ...(facts.allegiance ? { allegiance: facts.allegiance } : {}),
        ...(kindLines.success ? { kindLines: kindLines.data } : {}),
      },
    ] as const
  })
  return { ...(borrowed ? { borrowedDetachment: borrowed } : {}), units: new Map(units) }
}

export const sealedWithoutBooks = (roster: Roster) => roster.built?.units.some((unit) => unit.alliedFaction === undefined) ?? false

/**
 * A list sealed before books were frozen gets each unit's book from these rules, so an import reads
 * an allied unit from its one book.
 */
export function withAlliedBooks(roster: Roster, loaded: LoadedCatalogue): Roster {
  const built = roster.built
  if (!built || !sealedWithoutBooks(roster)) return roster
  const units = built.units.map((unit) =>
    unit.alliedFaction !== undefined || !unit.entryId
      ? unit
      : { ...unit, alliedFaction: alliedBookOf(loaded, built.catalogueId, unit.entryId) },
  )
  return { ...roster, built: { ...built, units } }
}

function vsNamedUnit<T extends ExportPrice['units'][number]>(
  unit: T,
  loaded: LoadedCatalogue,
  catalogueId: string,
  frozen: FrozenDatasheetNames | undefined,
): T {
  const enhancements = new Map(
    unit.choices
      .filter((choice) => choice.kind)
      .flatMap((choice) =>
        choice.options.flatMap((option) => {
          const name = option.count > 0 && option.vsDataId ? vsEnhancementName(loaded, option.vsDataId) : undefined
          return name ? [[option.name, choice.kind === 'upgrade' ? withoutUpgrade(name) : name] as const] : []
        }),
      ),
  )
  const enhancement = (name: string) => enhancements.get(name) ?? name
  const wargear = vsWargearNames(loaded, catalogueId, unit.entryId)
  return {
    ...unit,
    name: vsDatasheetName(loaded, catalogueId, unit.entryId, frozen) ?? unit.name,
    enhancements: unit.enhancements.map(enhancement),
    upgrades: unit.upgrades.map(enhancement),
    wargear: unit.wargear.map((piece) => ({ ...piece, name: wargear(piece.name) })),
  }
}

export function readableRoster(
  data: ExportRosterInput,
  loaded: LoadedCatalogue,
  price: ExportPrice,
  dispositionNames: string[],
  frozen?: FrozenDatasheetNames,
) {
  const priced = {
    ...price,
    detachments: price.detachments.map((detachment) => ({
      ...detachment,
      name: vsDetachmentName(loaded, detachment.id) ?? detachment.name,
    })),
    units: price.units.map((unit) => vsNamedUnit(unit, loaded, data.catalogueId, frozen)),
  }
  const keyedPicks = data.units.map((pick, key) => ({ ...pick, key }))
  const unitsByPick = data.units.map((pick, index) => {
    const unit = priced.units.find((candidate) => candidate.key === index)
    return unit && { ...unit, name: nicknamedUnit(unit.name, textNickname(pick.nickname ?? '')) }
  })
  return {
    name: data.name,
    faction: vsFactionName(loaded, data.catalogueId) ?? factionDisplayName(bookNameIn(loaded, data.catalogueId) ?? data.catalogueId),
    detachments: priced.detachments.map(({ name, points }) => ({ name, points })),
    dispositions: dispositionNames,
    size: battleSizeTitle(data.limit),
    limit: data.limit,
    ...(data.pointsBudget ? { pointsBudget: data.pointsBudget } : {}),
    points: priced.points,
    units: priced.units.map((unit) => ({
      name: unit.name,
      nickname: textNickname(data.units[unit.key]?.nickname ?? ''),
      models: unit.size.models,
      entry: unit.key + 1,
      attachedToEntry: data.units[unit.key]?.attachedTo !== undefined ? data.units[unit.key]!.attachedTo! + 1 : undefined,
      points: unit.points,
      group: sectionOf(unit.group),
      warlord: hasWarlordToggle(unit.toggles),
      joined: attachmentRows(keyedPicks, unitsByPick, unit.key).map(({ label, name }) => ({ label, name })),
      enhancements: unit.enhancements,
      upgrades: unit.upgrades,
      wargear: unit.wargear.map(({ name, count }) => ({ name, count })),
    })),
  }
}
