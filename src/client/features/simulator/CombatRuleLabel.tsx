import type { CombatRule } from '../../../core/combatRules'
import type { Datasheet } from '../../../core/datasheet'
import { HoverTooltip } from '../../components/HoverTooltip'
import type { KeywordRule } from '../../components/Keyword'
import { RuleText, SummaryById } from '../../components/RuleText'
import { DatasheetUnit } from '../../components/UnitFromVsData'

/**
 * Whose records a unit's combat rules read: the unit's own abilities, each detachment's owner by detachment id, and the
 * catalogue whose rules version a rule's VS Data id is read in.
 */
export type CombatRuleOwners = {
  abilities: readonly Pick<Datasheet['abilities'][number], 'id' | 'kind' | 'source' | 'vsDataId'>[]
  detachments?: Readonly<Record<string, string>>
  catalogueId?: string
}

/** The rule a summary shows: a rule whose own `vsDataId` keys combat takes the record its projection verified for display. */
export const summarizedRule = <T extends Pick<CombatRule, 'id' | 'vsDataId'>>(
  rule: T,
  vsDataIds: Readonly<Record<string, string>> | undefined,
): T => {
  const verified = rule.vsDataId ? undefined : vsDataIds?.[rule.id]
  return verified ? { ...rule, vsDataId: verified } : rule
}

/**
 * Whether an ability is the unit's own record: its wargear and datasheet abilities, which the catalogue may name apart
 * from their entry, and a faction or core ability it was not granted; an upgrade is its detachment's.
 */
export const ownAbility = ({ kind, source }: Pick<Datasheet['abilities'][number], 'kind' | 'source'>) =>
  kind === 'wargear' || kind === 'datasheet' || (kind !== 'upgrade' && !source)

/** A rule id's kind and the id it holds, which may itself hold a colon. */
const ruleKind = (id: string) => {
  const at = id.indexOf(':')
  return at < 0 ? [id, undefined] : [id.slice(0, at), id.slice(at + 1)]
}

/**
 * What finds a combat rule's summary as its datasheet finds it: the unit's own ability by its BSData id and name, an army
 * rule by its name, and a detachment rule by its name under the detachment. An enhancement or a granted ability, which
 * its detachment owns, and a Stratagem read by their words alone, as the unit around them would filter their records out.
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
 * The VS Data record a combat rule's summary is, read by its id alone: the rule's own record, which its projection sets
 * for a Detachment's or the army's rules and verifies for an ability, a Stratagem's by its id, and one of the unit's own
 * abilities whose datasheet holds the record, as a unit only VS Data defines does.
 */
export function combatRuleVsDataId({ id, vsDataId }: Pick<CombatRule, 'id' | 'vsDataId'>, owners: CombatRuleOwners) {
  if (vsDataId) return vsDataId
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
}: {
  rule: Pick<CombatRule, 'id' | 'name' | 'description' | 'vsDataId'>
  owners: CombatRuleOwners
  rules?: KeywordRule[]
  className?: string
}) {
  const { owner, ...lookup } = combatRuleLookup(rule, owners)
  const text = <RuleText text={rule.description} rules={rules} className={className} fallback={NO_DESCRIPTION} {...lookup} />
  const worded = owner ? <DatasheetUnit.Provider value={owner}>{text}</DatasheetUnit.Provider> : text
  // A rule is its VS Data record by its id where it has one; one VS Data publishes no summary for still reads as its
  // words, or its owner's record of its name, do.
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
  rule: Pick<CombatRule, 'id' | 'name' | 'description' | 'vsDataId'>
  /** The `datasheetUnit` of the datasheet holding the rule, whose records its summary is read from. */
  unit: string | null
  owners: CombatRuleOwners
  rules?: KeywordRule[]
}) {
  // The summary decides whether the rule has one: a Stratagem holding neither words nor a `vsDataId` is still its record.
  return (
    <HoverTooltip
      label={`${side} ${rule.name} rules`}
      title={rule.name}
      className="min-w-0 text-left text-sm text-bone"
      body={
        <DatasheetUnit.Provider value={unit}>
          <CombatRuleSummary rule={rule} owners={owners} rules={rules} className="mt-0 text-xs" />
        </DatasheetUnit.Provider>
      }
    >
      {rule.name}
    </HoverTooltip>
  )
}
