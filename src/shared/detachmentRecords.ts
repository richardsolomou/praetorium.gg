// Red-first stub: replaced by the implementation.
import type { LoadedCatalogue } from './catalogueIndex'
import type { LoadedRules } from './rules'

export type VsRuleRef = { id: string; name: string }
export const vsDetachmentRecord = (
  _loaded: Pick<LoadedCatalogue, 'vsRoster'>,
  _rules: Pick<LoadedRules, 'byDetachment'> | null,
  _optionId: string,
) => null as { optionId: string } | null
export const vsArmyRules = (_loaded: Pick<LoadedCatalogue, 'vsRoster'>, _catalogueId: string): VsRuleRef[] => []
