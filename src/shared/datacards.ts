import { canonicalDetachmentName } from '../core/detachmentName'
import { routeSlug } from '../core/slug'
import { cardName } from './cardName'
import { catalogueFactionName } from './factionNames'
import { countLabel, joinKey } from '../core/text'
import type { TextTransform } from '../core/sourceText'
export type ConstructionDetachment = {
  name: string
  faction: string
  points: number | null
  pointOverrides: ReadonlyMap<string, number | null>
  dispositions: string[]
  globallyValid: boolean
}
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
