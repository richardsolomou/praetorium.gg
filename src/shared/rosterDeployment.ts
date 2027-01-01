import type { ModelLine, OwnUnitEmbarking } from '../core/battle'
import type { Datasheet } from '../core/datasheet'
import { grantedDeployment, type DeploymentAbility } from '../core/deploymentAbility'
import { matchesKeywordSelector } from '../core/keywords'
import type { AbilityRemoval, TextFacts } from '../core/textFacts'
import type { CoreAbility, VsDataDefinitions } from '../core/vsDataConstruction'
import type { VsRosterUnit } from '../core/vsDataRoster'
import { removesAbility } from './removedAbilities'
import { everyModelHas } from './vsDataCoreAbilities'

/** `core` is the core ability it is where VS Data types it, as a granted Deep Strike. */
export type GrantedAbility = Pick<Datasheet['abilities'][number], 'name' | 'core'>

export type Embarking = NonNullable<TextFacts['embarking']>

/**
 * Pre-v1.12.0 catalogue downloads can still be used to price a list offline and freeze its units
 * for a battle. Those downloads lack typed `embarking` facts.
 */
function embarkingByName(abilityNames: readonly string[]): Embarking[] {
  const abilities = new Set(abilityNames.map((ability) => ability.toLocaleLowerCase()))
  return [
    ...(['authority of the inquisition', 'attachés'].some((name) => abilities.has(name)) ? [{ with: 'attached-unit' as const }] : []),
    ...(abilities.has('loyal protector') ? [{ with: 'attached-unit' as const, space: 3 }] : []),
  ]
}

/**
 * `own` is the core abilities VS Data records for the datasheet, none where it records the unit
 * without them, and only `granted` adds to them; `removed` go first, so a grant can still add one
 * back. `embarking` is what the unit's abilities type, or null where the release types none, when
 * `abilityNames` say who embarks with the unit it is attached to.
 */
export function deploymentRules(
  abilityNames: readonly string[],
  { own, granted, removed = [] }: { own: readonly CoreAbility[]; granted: readonly GrantedAbility[]; removed?: readonly AbilityRemoval[] },
  embarking: readonly Embarking[] | null = null,
) {
  const kept = own.filter((held) => !removed.some((removal) => removesAbility(removal, { core: held })))
  const has = (ability: DeploymentAbility) =>
    everyModelHas(kept, ability) || granted.some((abilityGrant) => grantedDeployment(abilityGrant) === ability)
  const rules = embarking ?? embarkingByName(abilityNames)
  const attached = rules.filter((entry) => 'with' in entry && entry.with === 'attached-unit')
  const embarksAs = rules.filter((entry) => 'as' in entry)
  // A rule that fixes the space wins over one that leaves it to the transport.
  const space = attached.find((entry) => entry.space)?.space
  return {
    formationOptions: has('deep-strike') ? (['deep-strike'] as const) : [],
    prebattleRules: [...(has('infiltrators') ? (['infiltrators'] as const) : []), ...(has('scouts') ? (['scouts'] as const) : [])],
    ...(attached.length ? { embarksWithBodyguard: true } : {}),
    ...(space ? { embarkedSpace: space } : {}),
    ...(embarksAs.length ? { embarksAs } : {}),
  }
}

/**
 * The models an `own-unit` rule names, by VS Data model ID. Nothing where the unit fields none of
 * them, or where its model lines do not tell them apart, as a transport counts them only so.
 */
export function ownUnitEmbarking(
  definitions: VsDataDefinitions,
  picked: Pick<VsRosterUnit, 'unit' | 'models'>,
  unitKeywords: readonly string[],
  modelLines: readonly Pick<ModelLine, 'model'>[] | undefined,
  embarking: readonly Embarking[],
): OwnUnitEmbarking | undefined {
  const rule = embarking.find((entry) => 'with' in entry && entry.with === 'own-unit')
  if (!rule) return undefined
  const fielded = definitions.modelsOf(picked.unit).filter((model) => (picked.models?.[model.id] ?? 0) > 0)
  const shared = definitions.get('unit', picked.unit)?.data.keywords ?? []
  // Older releases identify the riders only by selector. A published ID still matches after a model is renamed.
  const legacyRiderBySelector = (model: (typeof fielded)[number]) =>
    rule.models.some((selector) => matchesKeywordSelector(selector, [model.name, ...shared, ...(model.data.keywords ?? [])]))
  const reading = (model: (typeof fielded)[number]) => (rule.modelIds ? rule.modelIds.includes(model.id) : legacyRiderBySelector(model))
  const riding = fielded.filter(reading)
  const rest = fielded.filter((model) => !reading(model))
  if (!riding.length || !rest.length || !riding.every((model) => modelLines?.some((line) => line.model === model.id))) return undefined
  // A keyword the unit holds only through those models is not one the rest of it rides by, as GRAVIS.
  const theirs = new Set(
    riding.flatMap((model) => model.data.keywords ?? []).filter((keyword) => !rest.some((model) => model.data.keywords?.includes(keyword))),
  )
  const keywords = unitKeywords.filter((keyword) => ![...theirs].some((own) => own.toLocaleLowerCase() === keyword.toLocaleLowerCase()))
  return { models: riding.map((model) => model.id), keywords, ...(rule.space ? { space: rule.space } : {}) }
}
