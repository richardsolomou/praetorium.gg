import { canonicalDetachmentName } from '../core/detachmentName'
import { routeSlug } from '../core/slug'
import { cardName } from './cardName'
import { catalogueFactionName } from './factionNames'
import { countLabel, joinKey } from '../core/text'
import type { TextTransform } from '../core/sourceText'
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
/** The faction-scoped construction join, folding accents and optional card-kind suffixes. */
export const constructionCardKey = (name: string) => joinKey(name.replace(/(?:\s*\((?:aura|upgrade)\))+\s*$/i, ''))
/** A card names its detachment and itself. */
export const descriptionKey = (detachment: string, name: string) => `${routeSlug(canonicalDetachmentName(detachment))}|${cardName(name)}`
/** The source's own faction name and the catalogue name already declared for it. */
export const datacardsFactionKeys = (name: string) => new Set([routeSlug(name), routeSlug(catalogueFactionName(name))])
/** A text's paragraphs as `para` tokens number them. */
export const paragraphsOf = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const TABLE = /<table>[^]*?(?:<\/table>|$)/g
/** Convert supported source tags to Markdown, preserve line breaks, and leave tables intact for `RuleText` to render. */
export function prose(text: string) {
  const tables: string[] = []
  const converted = text
    .replaceAll(TABLE, (table) => `\uE000${tables.push(table) - 1}\uE000`)
    .replaceAll('\r', '\n')
    // A doubled bold run names one of several options a card lists, such as a Vow, so it stands on its own line.
    .replaceAll(/<b><b>([^<]*)<\/b><\/b>/g, '\n\n**$1**\n\n')
    .replaceAll(/<\/?(?:k|b)>/g, '**')
    // One bold run closed and the next opened at once is one run, or Markdown prints the asterisks.
    .replaceAll('****', '')
    .replaceAll(/<\/?(?:u|i)>/g, '')
    .replaceAll(/<br\s*\/?>/g, '\n')
    .replaceAll(/<\/?ul>/g, '\n')
    .replaceAll(/<li>/g, '\n- ')
    .replaceAll(/<\/li>/g, '')
    .replaceAll(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, entity: string) => ENTITIES[entity] ?? '')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replaceAll(/\n{3,}/g, '\n\n')
  // Items the source separated with a break are one list, not one list per item.
  let tight = converted
  for (let previous = ''; previous !== tight;) {
    previous = tight
    tight = tight.replace(/(^|\n)(- [^\n]*)\n\n(?=- )/, '$1$2\n')
  }
  return tight.trim().replaceAll(/\uE000(\d+)\uE000/g, (_, at: string) => tables[Number(at)] ?? '')
}
/** How a source string reads once loaded; the server reads the source through this and so does a reader's browser. */
export function transformed(raw: string, transform: TextTransform) {
  if (transform === 'prose') return prose(raw)
  if (transform === 'trim') return raw.trim()
  if (transform === 'rest') return prose(raw.replaceAll(LIST_ITEM, '').replaceAll(/<\/?ul>/g, ''))
  if (transform.startsWith('item')) return prose([...raw.matchAll(LIST_ITEM)][Number(transform.slice(4))]?.[1] ?? '')
  // The catalogue writes a table as one row per line, which Markdown would run together.
  if (transform.startsWith('para')) return (paragraphsOf(raw)[Number(transform.slice(4))] ?? '').replaceAll('\n', '  \n')
  return raw
}

const LIST_ITEM = /<li>([^]*?)<\/li>/g
/** How many models a composition prints, read from its words: a range across its lines and alternatives. */
export function compositionCount(lines: readonly string[]) {
  const alternatives: { minimum: number; maximum: number }[][] = [[]]
  for (const line of lines) {
    if (line.trim().toLocaleLowerCase() === 'or') {
      alternatives.push([])
      continue
    }
    // Any dash the source writes, non-breaking hyphens included, joins one range.
    for (const count of line.matchAll(/(\d+)(?:\s*\p{Pd}\s*(\d+))?/gu)) {
      alternatives.at(-1)?.push({ minimum: Number(count[1]), maximum: Number(count[2] ?? count[1]) })
    }
  }
  const totals = alternatives.flatMap((groups) =>
    groups.length
      ? [
          {
            minimum: groups.reduce((total, group) => total + group.minimum, 0),
            maximum: groups.reduce((total, group) => total + group.maximum, 0),
          },
        ]
      : [],
  )
  if (!totals.length) return countLabel(lines.length, 'model')

  const minimum = Math.min(...totals.map((total) => total.minimum))
  const maximum = Math.max(...totals.map((total) => total.maximum))
  const count = minimum === maximum ? String(minimum) : `${minimum}–${maximum}`
  return `${count} ${maximum === 1 ? 'model' : 'models'}`
}
