import { unreadStoredCombatText, type CombatRule } from '../../../core/combatRules'
import type { Datasheet } from '../../../core/datasheet'
import { HoverTooltip } from '../../components/HoverTooltip'
import type { KeywordRule } from '../../components/Keyword'
import { RuleText, SummaryById } from '../../components/RuleText'
import { DatasheetUnit } from '../../components/UnitFromVsData'

/** `catalogueId` is the book whose rules version a rule's VS Data id is read in. */
export type CombatRuleOwners = {
  abilities: readonly Pick<Datasheet['abilities'][number], 'id' | 'kind' | 'source' | 'vsDataId'>[]
  detachments?: Readonly<Record<string, string>>
  catalogueId?: string
}

/**
 * The unit's wargear and datasheet abilities, which the catalogue may name apart from their entry, and a
 * faction or core ability it was not granted; an upgrade is its detachment's.
 */
export const ownAbility = ({ kind, source }: Pick<Datasheet['abilities'][number], 'kind' | 'source'>) =>
  kind === 'wargear' || kind === 'datasheet' || (kind !== 'upgrade' && !source)

/** A rule id's kind and the id it holds, which may itself hold a colon. */
const ruleKind = (id: string) => {
  const at = id.indexOf(':')
  return at < 0 ? [id, undefined] : [id.slice(0, at), id.slice(at + 1)]
}

/**
 * An enhancement or a granted ability, which its detachment owns, and a Stratagem read by their words
 * alone, as the unit around them would filter their records out.
 */
export function combatRuleLookup(
  { id, name }: Pick<CombatRule, 'id' | 'name'>,
  owners: CombatRuleOwners,
): { name?: string; abilityId?: string; owner?: string } {
  const [kind, held] = ruleKind(id)
  if (kind === 'unit')
    return owners.abilities.some((ability) => ability.id === held && ownAbility(ability)) ? { name, abilityId: held } : {}
  if (kind === 'army') return { name }
  const owner = kind === 'detachment' && held ? owners.detachments?.[held] : undefined
  return owner ? { name, owner } : {}
}

/**
 * By the rule's own record, the one its projection verified on the datasheet holding this copy, or, as a
 * battle frozen before rules carried theirs reads, the unit's own ability whose datasheet holds the
 * record.
 */
export function combatRuleVsDataId(
  { id, vsDataId, summaryVsDataId }: Pick<CombatRule, 'id' | 'vsDataId' | 'summaryVsDataId'>,
  owners: CombatRuleOwners,
) {
  const carried = vsDataId ?? summaryVsDataId
  if (carried) return carried
  const [kind, held] = ruleKind(id)
  if (kind === 'stratagem') return held
  if (kind === 'unit') return owners.abilities.find((ability) => ability.id === held && ownAbility(ability))?.vsDataId
  return undefined
}

const NO_DESCRIPTION = 'No description available.'

export function CombatRuleSummary({
  rule,
  owners,
  rules,
  className,
  savedText,
}: {
  rule: Pick<CombatRule, 'id' | 'name' | 'description' | 'vsDataId' | 'summaryVsDataId'>
  owners: CombatRuleOwners
  rules?: KeywordRule[]
  className?: string
  savedText?: string
}) {
  const { owner, ...lookup } = combatRuleLookup(rule, owners)
  // Only an older frozen projection can supply this fallback. Prefer its VS Data summary when one is available.
  const fallback = savedText ? <RuleText text={savedText} rules={rules} className={className} authored /> : NO_DESCRIPTION
  const text = <RuleText text={savedText ? '' : rule.description} rules={rules} className={className} fallback={fallback} {...lookup} />
  const worded = owner ? <DatasheetUnit.Provider value={owner}>{text}</DatasheetUnit.Provider> : text
  // A record VS Data publishes no summary for still reads as the rule's words, or its owner's record of its
  // name.
  const vsDataId = combatRuleVsDataId(rule, owners)
  if (vsDataId && owners.catalogueId)
    return <SummaryById catalogueId={owners.catalogueId} id={vsDataId} className={className} fallback={worded} />
  return worded
}

export function CombatRuleLabel({
  side,
  rule,
  unit,
  owners,
  rules,
}: {
  side: string
  rule: Pick<CombatRule, 'id' | 'name' | 'description' | 'vsDataId' | 'summaryVsDataId' | 'reading'>
  /** The `datasheetUnit` of the datasheet holding the rule, whose records its summary is read from. */
  unit: string | null
  owners: CombatRuleOwners
  rules?: KeywordRule[]
}) {
  const savedText = unreadStoredCombatText(rule)
  // The summary decides whether the rule has one: a Stratagem holding neither words nor a `vsDataId` is still its record.
  return (
    <HoverTooltip
      label={`${side} ${rule.name} rules`}
      title={rule.name}
      className="min-w-0 text-left text-sm text-bone"
      body={
        <DatasheetUnit.Provider value={unit}>
          <CombatRuleSummary rule={rule} owners={owners} rules={rules} className="mt-0 text-xs" savedText={savedText} />
        </DatasheetUnit.Provider>
      }
    >
      {rule.name}
    </HoverTooltip>
  )
}
