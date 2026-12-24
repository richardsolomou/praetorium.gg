import { DISCORD_CHOICE_MAX, type DiscordCommand } from '../contracts/discordCommands'
import type { LoadedRules } from '../shared/rules'
import { remember } from '../core/collections'
import { fuzzyNameScore, matchSearchText, queryWords } from '../core/datasheetSearch'
import type { GlobalSearchIndex, GlobalSearchResult } from '../core/referenceSearch'
import { clipped, foldedText, searchedText } from '../core/text'

/** Something a command can look up: what the player picks, and the page it is read from. */
export type DiscordName = {
  name: string
  /** The name as a typed one is compared with it. */
  folded: string
  /** The number a rule is printed under. */
  code?: string
  /** What tells it from others of its name, such as its faction. */
  context: string
  /** The choice as Discord shows it and sends it back. */
  label: string
  url: string
}

export type NameKind = 'unit' | 'stratagem' | 'detachment' | 'rule' | 'disposition'

/** What each option completed as a player types looks for. */
export const NAME_KINDS: Partial<Record<DiscordCommand, NameKind>> = {
  unit: 'unit',
  stratagem: 'stratagem',
  detachment: 'detachment',
  rule: 'rule',
  mission: 'disposition',
  layout: 'disposition',
}

const named = (name: string, context: string, url: string, code?: string): DiscordName => ({
  name,
  folded: foldedText(name),
  ...(code ? { code } : {}),
  context,
  label: clipped(`${code ? `${code} ` : ''}${name}${context ? ` (${context})` : ''}`, DISCORD_CHOICE_MAX),
  url,
})

const ofResult = (result: GlobalSearchResult, context = result.detail) => named(result.label, context, result.href)

/** The core Stratagems, which are core rules that print a CP cost, and every other rule. */
function ruleNames(rules: LoadedRules) {
  return rules.ruleDocuments.flatMap((document) =>
    document.sections.flatMap((section) =>
      section.entries.map((entry) => ({
        stratagem: entry.cost !== null,
        // One document prints some titles once per section, as each kind of event's steps, so the section tells them apart.
        entry: named(
          entry.title,
          [...new Set([section.title, document.title])].join(', '),
          `/rules/${document.slug}/${section.slug}#${entry.anchor}`,
          entry.code ?? undefined,
        ),
      })),
    ),
  )
}

function namesOf(index: GlobalSearchIndex, rules: LoadedRules | null): Record<NameKind, DiscordName[]> {
  // A unit several armies may ally in is listed under each of them; it reads on the page of the army it belongs to.
  const own = new Set(index.datasheets.flatMap(({ allied, targetId }) => (allied ? [] : [targetId])))
  const printed = rules ? ruleNames(rules) : []
  const byLabel = (names: DiscordName[]) => names.toSorted((left, right) => left.label.localeCompare(right.label))
  return {
    unit: byLabel(index.datasheets.flatMap(({ allied, targetId, result }) => (allied && own.has(targetId) ? [] : [ofResult(result)]))),
    detachment: byLabel(index.detachments.map(({ result }) => ofResult(result))),
    stratagem: byLabel([
      ...printed.flatMap(({ stratagem, entry }) => (stratagem ? [named(entry.name, 'Core', entry.url)] : [])),
      ...index.detachments.flatMap(({ cards, result }) =>
        (cards ?? []).flatMap(({ kind, name }) =>
          kind === 'stratagem' ? [named(name, `${result.label}, ${result.detail}`, result.href)] : [],
        ),
      ),
    ]),
    rule: printed.map(({ entry }) => entry),
    disposition: index.missions.flatMap(({ result }) => (result.id.startsWith('disposition:') ? [ofResult(result, '')] : [])),
  }
}

const held = new WeakMap<GlobalSearchIndex, ReturnType<typeof namesOf>>()

/** Every name a command completes, read once from the index the site's own search uses. */
export const discordNames = (index: GlobalSearchIndex, rules: LoadedRules | null) => remember(held, index, () => namesOf(index, rules))

/** What a player typed, prepared once before it is compared with thousands of names. */
export function typedName(value: string) {
  const text = value.slice(0, DISCORD_CHOICE_MAX).trim()
  return { text, folded: searchedText(text), words: queryWords(text) }
}
type TypedName = ReturnType<typeof typedName>

/**
 * The names what a player typed matches, best first: by name or number, then by name and faction together. Only names are
 * read, never what a rule says, because Discord asks again on every keystroke. `close` marks a guess at a misspelt name.
 */
export function matchingNames(names: readonly DiscordName[], { text, words }: TypedName): { found: DiscordName[]; close: boolean } {
  if (!text) return { found: [...names], close: false }
  const scored = names.flatMap((entry) => {
    const own = matchSearchText(words, entry.name)
    const score = entry.code === text ? 0 : (own ?? labelScore(words, entry))
    return score === null ? [] : [{ entry, score }]
  })
  if (scored.length) return { found: inOrder(scored), close: false }
  const close = names.flatMap((entry) => {
    const score = fuzzyNameScore(words, entry.name)
    return score === null ? [] : [{ entry, score }]
  })
  return { found: inOrder(close), close: true }
}

/** Behind every match by name alone, whose worst score is 3. */
function labelScore(words: readonly string[], entry: DiscordName) {
  const score = matchSearchText(words, entry.label)
  return score === null ? null : 4 + score
}

const inOrder = (scored: { entry: DiscordName; score: number }[]) =>
  scored.toSorted((left, right) => left.score - right.score || left.entry.name.length - right.entry.name.length).map(({ entry }) => entry)

/** The one thing the player named, by the choice they picked, its whole name or number, or the only match; else the candidates. */
export function resolveName(names: readonly DiscordName[], typed: TypedName): { found: DiscordName } | { candidates: DiscordName[] } {
  const { text, folded } = typed
  const picked = names.filter((entry) => entry.label === text)
  if (picked.length === 1) return { found: picked[0]! }
  const whole = picked.length ? picked : names.filter((entry) => entry.folded === folded || entry.code === text)
  if (whole.length === 1) return { found: whole[0]! }
  if (whole.length) return { candidates: whole }
  const { found, close } = text ? matchingNames(names, typed) : { found: [], close: false }
  return found.length === 1 && !close ? { found: found[0]! } : { candidates: found }
}
