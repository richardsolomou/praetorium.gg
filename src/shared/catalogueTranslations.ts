import { remember } from '../core/collections'
import { normalized } from './importMismatch'
import { type Steps, type Stepwise, stepThrough, stepwise } from './steps'

/** By English catalogue name, as New Recruit's community translates them. */
export type CatalogueTranslations = ReadonlyMap<string, readonly string[]>

export const NO_TRANSLATIONS: CatalogueTranslations = new Map()

export const translationsOf = (name: string, translations: CatalogueTranslations) => [name, ...(translations.get(name) ?? [])]

type EnglishNames = { exact: Map<string, string[]>; loose: Map<string, string[]> }
const englishCache = new WeakMap<CatalogueTranslations, Stepwise<EnglishNames>>()
const englishOf = (translations: CatalogueTranslations) =>
  remember(englishCache, translations, () => stepwise(() => englishSteps(translations)))
/** Some names at a time. */
export const prepareEnglishNames = (translations: CatalogueTranslations): Steps<unknown> => stepThrough(englishOf(translations))

/**
 * Sets aside accents, plural endings and word order, which a list builder's own translation can
 * differ from the official app's in, as Mini Headquarters' "Carnivores Kroot" for the app's
 * "Carnivores Kroots".
 */
const loosely = (name: string) =>
  normalized(name)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^\p{L}\d]+/u)
    .filter(Boolean)
    .map((word) => (word.length > 3 ? word.replace(/[sx]$/, '') : word))
    .toSorted()
    .join(' ')

/**
 * More than one where a language gives two names the same word; a name no translation spells
 * exactly is matched loosely.
 */
export function englishNames(translated: string, translations: CatalogueTranslations): readonly string[] {
  const { exact, loose } = englishOf(translations).get()
  return exact.get(normalized(translated)) ?? loose.get(loosely(translated)) ?? []
}

/** A few milliseconds' work. */
const NAMES_PER_STEP = 200

function* englishSteps(translations: CatalogueTranslations): Steps<EnglishNames> {
  const found: EnglishNames = { exact: new Map(), loose: new Map() }
  const add = (map: Map<string, string[]>, key: string, name: string) => {
    const names = map.get(key) ?? []
    if (!names.includes(name)) names.push(name)
    map.set(key, names)
  }
  let left = NAMES_PER_STEP
  for (const [name, others] of translations) {
    if (!left--) {
      left = NAMES_PER_STEP
      yield
    }
    for (const other of others) {
      add(found.exact, normalized(other), name)
      add(found.loose, loosely(other), name)
    }
  }
  return found
}
