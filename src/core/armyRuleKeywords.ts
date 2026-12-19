import type { Datasheet } from './datasheet'

type Sheet = Pick<Datasheet, 'keywords' | 'abilities'>

const keyOf = (name: string) => name.trim().toLowerCase()

const FACTION = 'faction:'

/**
 * Every keyword an army's datasheets hold, which `withArmyRuleKeywords` reads an army rule's name against, apart from the
 * army's own faction. A rule named for the faction, as Anathema Psykana, belongs to every unit of it: its units carry the
 * name as `Faction: Anathema Psykana`, so reading it as a keyword would say they lack it.
 */
export function armyKeywords(sheets: readonly Partial<Pick<Datasheet, 'keywords'>>[]): ReadonlySet<string> {
  const keywords = new Set(sheets.flatMap((sheet) => sheet.keywords?.map(keyOf) ?? []))
  for (const keyword of keywords) if (keyword.startsWith(FACTION)) keywords.delete(keyword.slice(FACTION.length).trim())
  return keywords
}

/**
 * A datasheet with each army rule it repeats that is named for one of its army's keywords (`armyKeywords`), as Tyranids'
 * Synapse is for SYNAPSE, marked with whether this datasheet holds that keyword (`holdsKeyword`). Every datasheet of an
 * army repeats its army rules, so a Trygon lists Synapse without being a SYNAPSE unit. The sheet itself where none of its
 * army rules is named for a keyword.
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
