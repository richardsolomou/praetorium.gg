import { canonicalDetachmentName } from '../core/detachmentName'
import { routeSlug } from '../core/slug'
import { cardName } from './cardName'
import { catalogueFactionName } from './factionNames'
import type { TextFacts } from '../core/textFacts'
import type { PrintedTransport } from '../core/transport'
/**
 * The shapes Game Datacards' cards took, which a download saved before the catalogue stopped reading them still
 * restores (`LoadedDatacards`), and the keys the catalogue still joins construction by. Nothing reads a card file.
 */
export type DatasheetDetails = {
  composition: string[]
  loadout: string | null
  wargear: string[]
  wargearGroups?: { instruction: string; options: string[] }[]
  transport: string | null
  /** How many models the composition prints, read before its lines are published only as tokens. */
  modelCount?: string
  /** What the transport text states, read before the text is published only as a token. */
  transportCapacity?: PrintedTransport
  points: { models: string; cost: string; keyword: string | null; faction: string | null; detachment: string | null }[]
  attachesTo: { kind: 'leader' | 'support'; name: string }[]
  leaders: string[]
  supporters: string[]
  /** Each ability the card describes in words, by the name it prints, which the server matches to the catalogue's texts. */
  abilities?: RuleCard[]
}
export type RuleCard = {
  name: string
  description: string
}
export type ConstructionDetachment = {
  name: string
  faction: string
  points: number | null
  pointOverrides: ReadonlyMap<string, number | null>
  dispositions: string[]
  globallyValid: boolean
}
type ConstructionEnhancement = {
  ids?: readonly string[]
  name: string
  detachment: string
  points: number | null
  description: string | null
  eligibility: EnhancementEligibility | null
}
import type { EnhancementEligibility } from '../contracts/factions'
export type FactionContent = {
  name: string
  attribution?: string
  parentName?: string | null
  datasheets: Set<string>
  datasheetDetails: Map<string, DatasheetDetails>
  detachments: Set<string>
  detachmentFactions?: ReadonlyMap<string, string>
  /** Unambiguous cards by their detachment's accent- and spacing-insensitive join key. */
  enhancements: ReadonlyMap<string, readonly ConstructionEnhancement[]>
  armyRules: RuleCard[]
  /** The army rules its datasheets print by name, whether or not the file carries the card. */
  factionAbilityNames: Set<string>
  /** Units and keywords the army rules refuse, read from their words before those are published only as tokens. */
  restrictions: readonly FactionRestriction[]
  /** Every unit an army rule lists as refused, so a list the restrictions did not read is reported. */
  restrictionLists: readonly { faction: string; names: readonly string[] }[]
}
type FactionRestriction = {
  owner: string
  excludedNames: readonly (readonly [string, string | null])[]
  excludedKeywords: readonly string[]
}
export type LoadedDatacards = {
  /** By the slug of every name a faction answers to. */
  factions: Map<string, FactionContent>
  /**
   * Always empty: a Detachment's rules are its VS Data record's, never its Game Datacards cards'. Kept in the offline
   * download, as a tab still running the previous release reads it for a Detachment VS Data names no rules for.
   */
  detachmentRules: ReadonlyMap<string, readonly RuleCard[]>
  /** By `descriptionKey`. */
  enhancements: ReadonlyMap<string, string>
  /** Every army rule by its slug, where the files agree on what it says. */
  armyRules: ReadonlyMap<string, string>
  /** By detachment slug, retaining every exact-name candidate so conflicts fail closed. */
  constructionDetachments: ReadonlyMap<string, readonly ConstructionDetachment[]>
  /** What the roster rules read from each published text, by `textKey`. */
  textFacts?: ReadonlyMap<string, TextFacts>
  /** A digest of the words each published text shows, by `textKey`, so texts that read alike are one; the server's alone. */
  textReadings?: ReadonlyMap<string, string>
  /** A card rule's words by `factsKey`, read from its file when asked; the server's alone. */
  textWords?: (key: string) => string | undefined
}
/**
 * No cards: the server loads no Game Datacards file, so it and a device's download carry these, in the shape a tab on an
 * earlier release requires of the download's cards part. A download saved before then still restores its own cards.
 */
export const noDatacards = (): LoadedDatacards => ({
  factions: new Map(),
  detachmentRules: new Map(),
  enhancements: new Map(),
  armyRules: new Map(),
  constructionDetachments: new Map(),
})
/** A card names its detachment and itself. */
export const descriptionKey = (detachment: string, name: string) => `${routeSlug(canonicalDetachmentName(detachment))}|${cardName(name)}`
/** The source's own faction name and the catalogue name already declared for it. */
export const datacardsFactionKeys = (name: string) => new Set([routeSlug(name), routeSlug(catalogueFactionName(name))])
