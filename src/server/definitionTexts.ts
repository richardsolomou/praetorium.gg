import type { CatalogueFile } from '../core/catalogue'
import { datasheetCharacteristicKind, datasheetProfileKind, weaponShaped } from '../core/datasheetStructure'
import { resolvedText, textKey, textToken, textTokensIn } from '../core/sourceText'
import { heldFactsKey, holderFactsKey, sheetHolderFactsKey, type TextFacts } from '../core/textFacts'
import { remember } from '../core/collections'
import { paragraphsOf } from '../shared/datacards'
import type { DefinitionTexts, LoadedCatalogue } from '../shared/catalogueIndex'
import { rulesNamed } from '../shared/catalogueRules'
import { definitionFactsOf } from '../shared/textFacts'
import { publishedTexts } from './sourceTexts'

/** Profiles whose characteristics are numbers and keywords; every other profile's are its rules text. */
const STRUCTURE_PROFILES = new Set(['unit', 'ranged-weapon', 'melee-weapon'])

/** A profile whose characteristics are rules text: not a statline, even one printed under its own type such as a C'tan power. */
const isRulesProfile = (node: Node) =>
  typeof node.typeName === 'string' &&
  Array.isArray(node.characteristics) &&
  !STRUCTURE_PROFILES.has(datasheetProfileKind(node.typeName)) &&
  !weaponShaped((node.characteristics as { name?: unknown }[]).map(({ name }) => datasheetCharacteristicKind(String(name))))
/** Modifiers that write a characteristic's text rather than count. */
const TEXT_MODIFIERS = new Set(['set', 'append', 'replace'])

type Node = Record<string, unknown>

/**
 * The definitions with every rules text — a rule's description, a rule-like profile's characteristics, and a
 * modifier that rewrites one — swapped for its token, and what the rules read from each.
 *
 * A string several files hold is published as the token of the first file read that holds it, as reference
 * pages always published it. A paragraph of a text has a token of its own, as a card that prints a table as
 * an image quotes the catalogue's paragraphs for it.
 */
export function definitionTexts(
  files: readonly { file: CatalogueFile; path: string }[],
): DefinitionTexts & { withTwins: (twins: ReadonlyMap<string, { own: string; token: string; references: string[] }>) => TwinnedTexts } {
  const tokens = new Map<string, string>()
  const words = new Map<string, string>()
  const holders = new Map<string, TextHolder[]>()
  // Each rule or profile's whole texts, as it prints them rather than a paragraph of one, and every entry it sits within.
  const holderTexts = new Map<string, { texts: Set<string>; within: Set<string> }>()
  // A statline's string takes part in which file names a string first, as published tokens always chose, but has no words to keep.
  const register = (raw: string, token: string, rules: boolean, holder: TextHolder | undefined, whole = false) => {
    if (!tokens.has(raw)) tokens.set(raw, token)
    if (!rules) return
    const key = textKey(textTokensIn(tokens.get(raw)!)[0]!)
    words.set(key, raw)
    if (holder && !holders.get(key)?.some((held) => held.id === holder.id)) remember(holders, key, () => []).push(holder)
    if (holder && whole) {
      const held = remember(holderTexts, holder.id, () => ({ texts: new Set<string>(), within: new Set<string>() }))
      held.texts.add(key)
      for (const entry of holder.within) held.within.add(entry)
    }
  }
  const textTypes = new Set<string>()
  for (const { file, path } of files) {
    const texts = publishedTexts(path)
    const catalogue = (file.catalogue ?? file.gameSystem)?.id
    visitTexts(
      file,
      (raw, rules, found) => {
        const holder = found && typeof catalogue === 'string' ? { ...found, catalogue } : found
        register(raw, texts(raw, 'plain'), rules, holder, true)
        for (const [at, paragraph] of paragraphsOf(raw).entries())
          if (paragraph !== raw) register(paragraph, texts(raw, `para${at}`), rules, holder)
      },
      textTypes,
    )
  }
  for (const { file, path } of files) {
    const texts = publishedTexts(path)
    visitModifiers(file, textTypes, (raw) => register(raw, texts(raw, 'plain'), true, undefined))
  }
  const token = (raw: string) => tokens.get(raw) ?? null
  const facts = new Map<string, TextFacts>()
  const factsOf = (key: string) => {
    let found = facts.get(key)
    const raw = words.get(key)
    if (!found && raw !== undefined) facts.set(key, (found = definitionFactsOf(raw)))
    return found
  }
  const tokenized = files.map(({ file, path }) => ({ file: withRulesTokens(file, textTypes, (raw) => tokens.get(raw) ?? raw), path }))
  /**
   * The definitions with each text that has a card twin showing the card's token instead. The card token reads back
   * into the catalogue's words and carries the catalogue's facts, so every rule answers as it did from its own text.
   */
  const withTwins = (twins: ReadonlyMap<string, { own: string; token: string; references: string[] }>): TwinnedTexts => {
    const twinOf = new Map([...twins].map(([key, twin]) => [textKey(textTokensIn(twin.token)[0]!), key]))
    const ownKey = (key: string) => twinOf.get(key) ?? key
    const twinFacts = new Map<string, TextFacts>()
    const factOf = (key: string) => {
      const own = twinOf.get(key)
      if (own === undefined) return factsOf(key)
      return remember(twinFacts, key, () => {
        // Copied by descriptor so combat stays read only when asked.
        const found = Object.defineProperties({}, Object.getOwnPropertyDescriptors(factsOf(own)!)) as TextFacts
        const references = twins.get(own)!.references
        if (references.length) found.references = references
        else delete found.references
        // A reader suggests a reminder from the words it shows where none is recorded, and those are the card's.
        found.reminder ??= { timings: [] }
        return found
      })
    }
    const twinTokens = new Map([...twins.values()].map((twin) => [twin.own, twin.token]))
    const shownKey = (key: string) => {
      const twin = twins.get(key)
      return twin ? textKey(textTokensIn(twin.token)[0]!) : key
    }
    const shown = <T>(value: T): T => (twinTokens.size ? withTokensSwapped(value, twinTokens) : value)
    let shownFiles: DefinitionTexts['files'] | undefined
    return {
      get files() {
        return (shownFiles ??= shown(tokenized))
      },
      token,
      words: (text) => resolvedText(text, (found) => words.get(ownKey(textKey(found))) ?? null, textToken),
      facts: () => new Map([...words.keys(), ...twinOf.keys()].map((key) => [key, factOf(key)!])),
      fact: factOf,
      said: (key) => words.get(ownKey(key)),
      holders: (key) => holders.get(ownKey(key)) ?? [],
      held: (id) => {
        const held = holderTexts.get(id)
        return held && { texts: [...held.texts].map(shownKey), within: [...held.within] }
      },
      shown,
    }
  }
  const own = withTwins(new Map())
  return { files: own.files, token, words: own.words, facts: own.facts, fact: own.fact, holders: own.holders, held: own.held, withTwins }
}

/** Definitions that show card twins' tokens, and the same swap for files already built from the definitions. */
type TwinnedTexts = DefinitionTexts & {
  shown: <T>(value: T) => T
  /** A text's words by `textKey`, the catalogue's where a card twin stands in for it. */
  said: (key: string) => string | undefined
}

/** A value with every string `swaps` names replaced, sharing every part that holds none. */
function withTokensSwapped<T>(value: T, swaps: ReadonlyMap<string, string>): T {
  const visit = (entry: unknown): unknown => {
    if (typeof entry === 'string') return swaps.get(entry) ?? entry
    if (!entry || typeof entry !== 'object') return entry
    if (Array.isArray(entry)) {
      let next: unknown[] | undefined
      for (let at = 0; at < entry.length; at++) {
        const visited = visit(entry[at])
        if (visited !== entry[at]) (next ??= [...entry])[at] = visited
      }
      return next ?? entry
    }
    let next: Node | undefined
    for (const key in entry) {
      const child = (entry as Node)[key]
      const visited = visit(child)
      if (visited !== child) (next ??= { ...(entry as Node) })[key] = visited
    }
    return next ?? entry
  }
  return visit(value) as T
}

/**
 * The rule or profile a rules text belongs to, by its catalogue id and name, the ids of the entries it sits within,
 * outermost first, and the catalogue file holding it.
 */
export type TextHolder = { id: string; name: string; within: string[]; catalogue?: string }

/**
 * Calls `found` with every description and characteristic a file holds, in the order a reader meets them, whether it is
 * rules text, and the rule or profile holding it, collecting the rule-like characteristics' types.
 */
function visitTexts(
  value: unknown,
  found: (raw: string, rules: boolean, holder: Omit<TextHolder, 'catalogue'> | undefined) => void,
  textTypes: Set<string>,
  ruleProfile = false,
  holder?: Omit<TextHolder, 'catalogue'>,
) {
  if (Array.isArray(value)) for (const entry of value) visitTexts(entry, found, textTypes, ruleProfile, holder)
  else if (value && typeof value === 'object') {
    const node = value as Node
    const rules = isRulesProfile(node)
    const named = typeof node.id === 'string' && typeof node.name === 'string'
    // The entries a text sits within, outermost first, which name the datasheet holding it.
    const held = named
      ? { id: node.id as string, name: node.name as string, within: [...(holder?.within ?? []), ...(holder ? [holder.id] : [])] }
      : holder
    for (const [key, entry] of Object.entries(node)) {
      if (typeof entry === 'string') {
        if (entry.trim() && (key === 'description' || key === '$text')) found(entry, key === 'description' || ruleProfile, held)
      } else visitTexts(entry, found, textTypes, ruleProfile || (rules && key === 'characteristics'), held)
    }
    if (ruleProfile && typeof node.typeId === 'string') textTypes.add(node.typeId)
  }
}

function visitModifiers(value: unknown, textTypes: ReadonlySet<string>, found: (raw: string) => void) {
  if (Array.isArray(value)) for (const entry of value) visitModifiers(entry, textTypes, found)
  else if (value && typeof value === 'object') {
    const node = value as Node
    if (rewritesText(node, textTypes)) found(node.value as string)
    for (const entry of Object.values(node)) if (entry && typeof entry === 'object') visitModifiers(entry, textTypes, found)
  }
}

const rewritesText = (node: Node, textTypes: ReadonlySet<string>) =>
  typeof node.type === 'string' &&
  TEXT_MODIFIERS.has(node.type) &&
  typeof node.field === 'string' &&
  textTypes.has(node.field) &&
  typeof node.value === 'string' &&
  node.value.trim() !== ''

/** A file with its rules texts swapped by `swap`, sharing every part that holds none. */
function withRulesTokens(file: CatalogueFile, textTypes: ReadonlySet<string>, swap: (raw: string) => string): CatalogueFile {
  const visit = (value: unknown, ruleProfile: boolean): unknown => {
    if (Array.isArray(value)) {
      let changed = false
      const next = value.map((entry) => {
        const visited = visit(entry, ruleProfile)
        changed ||= visited !== entry
        return visited
      })
      return changed ? next : value
    }
    if (!value || typeof value !== 'object') return value
    const node = value as Node
    const rules = isRulesProfile(node)
    let next: Node | undefined
    for (const [key, entry] of Object.entries(node)) {
      const visited =
        typeof entry === 'string'
          ? entry.trim() &&
            (key === 'description' || (key === '$text' && ruleProfile) || (key === 'value' && rewritesText(node, textTypes)))
            ? swap(entry)
            : entry
          : visit(entry, ruleProfile || (rules && key === 'characteristics'))
      if (visited !== entry) (next ??= { ...node })[key] = visited
    }
    return next ?? node
  }
  return visit(file, false) as CatalogueFile
}

/**
 * The facts a device downloads: what the catalogue's rules read of every text its definitions and cards hold, for each
 * rule or profile holding one where they read differently (`heldFactsKey`), and for each by its id (`holderFactsKey`),
 * and on each datasheet it sits on where those are different records (`sheetHolderFactsKey`), as the server reads them. A reference that names no rule the catalogue holds matches nothing, and bold text can mark a whole
 * sentence, so only references to known rules travel.
 */
export function downloadedDefinitionFacts(loaded: LoadedCatalogue) {
  const texts = [...loaded.definitions!.facts().keys(), ...(loaded.datacards.textFacts ? [...loaded.datacards.textFacts.keys()] : [])]
  const holders = texts.flatMap((key) => (loaded.definitions!.holders?.(key) ?? []).map((holder) => [key, holder] as const))
  const held = holders.map(([key, holder]) => heldFactsKey(key, holder.id))
  // A shared profile sits within a shared entry, not the datasheets the frozen map files it under, so those are asked too.
  const onSheets = [
    ...holders.flatMap(([, holder]) => holder.within.map((sheet) => sheetHolderFactsKey(sheet, holder.id))),
    ...Object.keys(loaded.vsRoster?.abilities?.records.bySheet ?? {}).map((key) => `@${key}`),
  ]
  const keys = new Set([...texts, ...held, ...holders.map(([, holder]) => holderFactsKey(holder.id)), ...onSheets])
  return new Map(
    [...keys].flatMap((key) => {
      const facts = loaded.index.textFacts?.get(key)
      if (!facts) return []
      const { references, ...rest } = facts
      const known = references?.filter((name) => rulesNamed(loaded, [name]).length)
      return [[key, known?.length ? { ...rest, references: known } : rest] as const]
    }),
  )
}
