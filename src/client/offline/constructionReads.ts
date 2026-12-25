import type * as server from '../../server/functions'
import {
  priceSchema,
  exportRosterSchema,
  datasheetSchema,
  combatLoadoutSchema,
  offeredPicksSchema,
  detachmentRulesSchema,
  combatPatrolSchema,
  reminderAbilitiesSchema,
} from '../../contracts/schemas'
import { datasheetReminderAbilities } from '../../shared/reminderAbilities'
import { calculateRosterPrice } from '../../shared/pricing'
import { pickerUnitsFor, booksOffering } from '../../shared/pickerUnits'
import { rosterDatasheet, rosterLoadoutDatasheets } from '../../shared/rosterReads'
import { datasheetCombatant } from '../../shared/rosterCombatRules'
import { combatLoadoutSpace } from '../../shared/combatLoadouts'
import { vsOfferedPicksOf } from '../../shared/vsDataPicks'
import { importRosterFile, importRosterExchange, pricedRosterExport } from '../../shared/rosterFiles'
import { ROSTER_EXCHANGE_RULES_UNAVAILABLE, type decodeRosterExchange } from '../../core/rosterExchange'
import { battleDetachmentData, selectedBattleDetachmentData } from '../../shared/battleDetachmentData'
import { unitBattleDetailsIn } from '../../shared/unitBattleDetails'
import { listPatrol } from '../../shared/combatPatrols'
import { rosterCombatantsSchema } from '../../contracts/combatCalculation'
import { rosterCombatants } from '../../shared/rosterCombatants'
import type { LoadedCatalogue } from '../../shared/catalogueIndex'
import type { LoadedRules } from '../../shared/rules'
import { ROSTER_PRICED_SAMPLE_RATE, rosterDatasheetLoadedProperties, rosterPricedProperties } from '../../shared/rosterTelemetry'

type Construction = { catalogue: LoadedCatalogue; rules: LoadedRules }
type Data<F extends (...args: never[]) => unknown> = Parameters<F>[0] extends { data: infer D } ? D : never

/**
 * Reads answered from downloaded construction data, by name so the construction worker and the page run the same
 * function. Each takes only data that survives `postMessage`.
 */
export const constructionReads = {
  priceRoster: ({ catalogue, rules }: Construction, data: Data<typeof server.priceRoster>) =>
    calculateRosterPrice(priceSchema.parse(data), catalogue, rules),
  units: ({ catalogue, rules }: Construction, data: Data<typeof server.units>) =>
    pickerUnitsFor(catalogue, rules, data.catalogueId, data.query ?? '', data.battleSize, data.waivedRules, data.detachmentIds),
  booksOffering: ({ catalogue }: Construction, data: { entryId: string; catalogueId: string }) =>
    booksOffering(catalogue, data.entryId, [data.catalogueId]),
  datasheet: ({ catalogue, rules }: Construction, data: Data<typeof server.datasheet>) => {
    // One parse for the projection and the sheet, so both read the same migrated IDs.
    const parsed = datasheetSchema.parse(data)
    return rosterDatasheet(catalogue, parsed, parsed.everyWeapon, rules)
  },
  loadoutDatasheets: ({ catalogue, rules }: Construction, data: Data<typeof server.loadoutDatasheets>) =>
    rosterLoadoutDatasheets(catalogue, datasheetSchema.parse(data), rules),
  combatantDatasheet: ({ catalogue, rules }: Construction, data: Data<typeof server.combatantDatasheet>) =>
    datasheetCombatant(catalogue, rules, { ...datasheetSchema.parse(data), inactivePicks: data.inactivePicks }),
  combatantDatasheets: ({ catalogue, rules }: Construction, data: Data<typeof server.combatantDatasheets>) =>
    rosterCombatants(catalogue, rules, rosterCombatantsSchema.parse(data)),
  combatLoadouts: ({ catalogue }: Construction, data: Data<typeof server.combatLoadouts>) =>
    combatLoadoutSpace(catalogue, combatLoadoutSchema.parse(data)),
  offeredPicks: ({ catalogue }: Construction, data: Data<typeof server.offeredPicks>) =>
    vsOfferedPicksOf(catalogue, offeredPicksSchema.parse(data)),
  reminderAbilities: ({ catalogue, rules }: Construction, data: Data<typeof server.reminderAbilities>) =>
    datasheetReminderAbilities(catalogue, rules, reminderAbilitiesSchema.parse(data)),
  unitBattleDetails: ({ catalogue }: Construction, data: Data<typeof server.unitBattleDetails>) =>
    unitBattleDetailsIn(catalogue, data.catalogueId, data.entryIds),
  detachmentRules: ({ catalogue, rules }: Construction, data: Data<typeof server.detachmentRules>) => {
    // Read under current IDs as the server reads it, so the device picks the same records.
    const { catalogueId, detachmentNames, detachmentIds } = detachmentRulesSchema.parse(data)
    const selected = battleDetachmentData(catalogue, rules, catalogueId)
    return selected ? selectedBattleDetachmentData(selected, detachmentNames, detachmentIds) : null
  },
  combatPatrol: ({ catalogue }: Construction, data: Data<typeof server.combatPatrol>) => {
    const { catalogueId, patrolId } = combatPatrolSchema.parse(data)
    return listPatrol(catalogue, { catalogueId, detachmentIds: [patrolId] })
  },
  exportRoster: ({ catalogue, rules }: Construction, data: Data<typeof server.exportRoster>) => {
    const exported = pricedRosterExport(exportRosterSchema.parse(data), catalogue, rules)
    if (!exported) throw new Error('Army data is unavailable.')
    return exported.file
  },
  importExchange: (
    { catalogue, rules }: Construction,
    data: { exchange: Awaited<ReturnType<typeof decodeRosterExchange>>; factionName: string | null },
  ) => {
    if (data.factionName === null) throw new Error(ROSTER_EXCHANGE_RULES_UNAVAILABLE)
    return importRosterExchange(data.exchange, catalogue, rules, data.factionName)
  },
  importFile: (
    { catalogue, rules }: Construction,
    data: {
      file: Data<typeof server.importRoster>
      matched: boolean
      statedMissing: boolean
      factionNames: string[]
      translations: [string, string[]][]
    },
  ) => {
    if (data.statedMissing) throw new Error('The exported codex version is not available.')
    return importRosterFile(data.file, data.matched ? catalogue : null, data.factionNames, rules, new Map(data.translations))
  },
}

/**
 * Reads the server records as product events (`roster_exported`, `roster_imported`). They are one-off actions, so
 * they stay on the server while it answers; the device answers them only when it cannot.
 */
export const SERVER_READS = new Set<ConstructionReadName>(['exportRoster', 'importExchange', 'importFile'])

type ReadEvent = { name: string; properties: Record<string, unknown>; sampleRate?: number }

/** The event the server records for a read, which the device records instead when it answers. */
export const constructionReadEvents: {
  [K in ConstructionReadName]?: (construction: Construction, data: ConstructionReadData<K>, result: ConstructionReadResult<K>) => ReadEvent
} = {
  priceRoster: ({ catalogue, rules }, data, result) => ({
    name: 'roster_priced',
    properties: rosterPricedProperties(data, catalogue, rules, result),
    sampleRate: ROSTER_PRICED_SAMPLE_RATE,
  }),
  loadoutDatasheets: (_, data) => ({
    name: 'roster_datasheet_loaded',
    properties: rosterDatasheetLoadedProperties(datasheetSchema.parse(data), false),
  }),
}

export type ConstructionReadEvent = ReadEvent

type ConstructionReads = typeof constructionReads
export type ConstructionReadName = keyof ConstructionReads
export type ConstructionReadData<K extends ConstructionReadName> = Parameters<ConstructionReads[K]>[1]
export type ConstructionReadResult<K extends ConstructionReadName> = ReturnType<ConstructionReads[K]>

/** What each read's server function answers; the device must answer the same so a page cannot tell them apart. */
type ServerAnswers = {
  priceRoster: Awaited<ReturnType<typeof server.priceRoster>>
  units: Awaited<ReturnType<typeof server.units>>
  booksOffering: Awaited<ReturnType<typeof server.datasheetOfferedBy>>
  datasheet: Awaited<ReturnType<typeof server.datasheet>>
  loadoutDatasheets: Awaited<ReturnType<typeof server.loadoutDatasheets>>
  combatantDatasheet: Awaited<ReturnType<typeof server.combatantDatasheet>>
  combatantDatasheets: Awaited<ReturnType<typeof server.combatantDatasheets>>
  combatLoadouts: Awaited<ReturnType<typeof server.combatLoadouts>>
  offeredPicks: Awaited<ReturnType<typeof server.offeredPicks>>
  reminderAbilities: Awaited<ReturnType<typeof server.reminderAbilities>>
  unitBattleDetails: Awaited<ReturnType<typeof server.unitBattleDetails>>
  detachmentRules: Awaited<ReturnType<typeof server.detachmentRules>>
  combatPatrol: Awaited<ReturnType<typeof server.combatPatrol>>
  exportRoster: Awaited<ReturnType<typeof server.exportRoster>>
  importExchange: Awaited<ReturnType<typeof server.importRoster>>
  importFile: Awaited<ReturnType<typeof server.importRoster>>
}
type Agreement = { [K in ConstructionReadName]: ConstructionReadResult<K> extends ServerAnswers[K] ? true : K }
/** Fails to compile, naming the read, when a device read answers differently from its server function. */
type EveryReadAgrees<T extends Record<ConstructionReadName, true>> = T
export type ReadsAnswerAsServer = EveryReadAgrees<Agreement>
