import {
  type AbilitySearchFields,
  type DatasheetSearchFields,
  type DatasheetSearchReason,
  searchDatasheetEntries,
  withAbilityFields,
} from '../../../core/datasheetSearch'
import { nicknamedUnit } from '../../../core/unitNotes'

type FindableCard = {
  index: number
  name: string
  unit: { entryId: string; wargear: readonly { name: string }[]; enhancements: readonly string[]; upgrades: readonly string[] }
}

/** Why a search found a unit, for its card to say. */
export type UnitMatch = { query: string; reasons: readonly DatasheetSearchReason[] | undefined; fuzzy?: boolean }

const NO_DATASHEET: DatasheetSearchFields = { name: '', keywords: [], abilities: [], weapons: [], weaponKeywords: [], wargear: [] }

/**
 * The units a search finds, by their places in the list, and whether only names close to it matched. A datasheet is matched
 * as the picker matches it, and by what this roster gave the unit besides.
 */
export function findUnits(
  cards: readonly FindableCard[],
  query: string,
  known: {
    nickname: (index: number) => string | undefined
    customAbilities: (index: number) => readonly string[]
    datasheets: ReadonlyMap<string, DatasheetSearchFields | null>
    abilities: Readonly<Record<string, AbilitySearchFields>> | undefined
  },
) {
  const found = searchDatasheetEntries(cards, query, ({ index, name, unit }) => {
    const datasheet = known.datasheets.get(unit.entryId)
    const described = datasheet ? withAbilityFields(datasheet, known.abilities?.[unit.entryId]) : NO_DATASHEET
    return {
      ...described,
      name: nicknamedUnit(name, known.nickname(index)),
      abilities: [...described.abilities, ...unit.enhancements, ...unit.upgrades, ...known.customAbilities(index)],
      weapons: [...described.weapons, ...unit.wargear.map((item) => item.name)],
    }
  })
  // An enhancement or upgrade is matched as an ability is, but named for what it is.
  const named = (reason: DatasheetSearchReason, { enhancements, upgrades }: FindableCard['unit']): DatasheetSearchReason => {
    if (reason.kind !== 'ability') return reason
    if (enhancements.includes(reason.value)) return { kind: 'enhancement', value: reason.value }
    return upgrades.includes(reason.value) ? { kind: 'upgrade', value: reason.value } : reason
  }
  return {
    matches: new Map<number, UnitMatch>(
      found.map(({ index, unit, matchReasons, fuzzy }) => [
        index,
        { query, reasons: matchReasons?.map((reason) => named(reason, unit)), fuzzy },
      ]),
    ),
    onlyClose: found.every(({ fuzzy }) => fuzzy),
  }
}
