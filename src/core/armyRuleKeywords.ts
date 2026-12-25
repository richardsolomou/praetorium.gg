import type { Datasheet } from './datasheet'

type Sheet = Pick<Datasheet, 'keywords' | 'abilities'>

const keyOf = (name: string) => name.trim().toLowerCase()

const FACTION = 'faction:'

/**
 * Leaves out the army's own faction: units carry a rule named for it as `Faction: Anathema Psykana`, so reading it as a
 * keyword would say they lack it.
 */
export function armyKeywords(sheets: readonly Partial<Pick<Datasheet, 'keywords'>>[]): ReadonlySet<string> {
  const keywords = new Set(sheets.flatMap((sheet) => sheet.keywords?.map(keyOf) ?? []))
  for (const keyword of keywords) if (keyword.startsWith(FACTION)) keywords.delete(keyword.slice(FACTION.length).trim())
  return keywords
}

/**
 * Every datasheet of an army repeats its army rules, so a Trygon lists Synapse without being a SYNAPSE unit; `holdsKeyword`
 * marks which.
 */
export function withArmyRuleKeywords<T extends Sheet>(sheet: T, army: ReadonlySet<string>): T {
  const named = (ability: Sheet['abilities'][number]) => ability.kind === 'faction' && army.has(keyOf(ability.name))
  if (!sheet.abilities?.some(named)) return sheet
  const own = new Set(sheet.keywords.map(keyOf))
  return {
    ...sheet,
    abilities: sheet.abilities.map((ability) => (named(ability) ? { ...ability, holdsKeyword: own.has(keyOf(ability.name)) } : ability)),
  }
}
