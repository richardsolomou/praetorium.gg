import type { ModelLine, OwnUnitEmbarking } from '../core/battle'
import type { Datasheet } from '../core/datasheet'
import { grantedDeployment, type DeploymentAbility } from '../core/deploymentAbility'
import { matchesKeywordSelector } from '../core/keywords'
import type { TextFacts } from '../core/textFacts'
import type { CoreAbility, VsDataDefinitions } from '../core/vsDataConstruction'
import type { VsRosterUnit } from '../core/vsDataRoster'
import { abilityKey } from './vsDataAbilities'
import { everyModelHas } from './vsDataCoreAbilities'

/** `core` is the core ability it is where VS Data types it, as a granted Deep Strike. */
export type GrantedAbility = Pick<Datasheet['abilities'][number], 'name' | 'core'>

// VS Data names a removed ability as printed, its value included, as Scouts 6", and types no core
// ability for it yet, so a removal still matches the held one by name.
const kept = ({ own, removed = [] }: { own: readonly CoreAbility[]; removed?: readonly string[] }) =>
  own.filter((held) => !removed.some((name) => abilityKey(name).startsWith(abilityKey(held.ability))))

export type Embarking = NonNullable<TextFacts['embarking']>

/**
 * Who embarks with the unit it is attached to by its abilities' names, for a release from before VS
 * Data typed `embarking`. Delete it once the pinned release types it, as every release from
 * rules-mfm-1-7-v1.12.0 does.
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
  vs: { own: readonly CoreAbility[]; granted: readonly GrantedAbility[]; removed?: readonly string[] },
  embarking: readonly Embarking[] | null = null,
) {
  const has = (ability: DeploymentAbility) =>
    everyModelHas(kept(vs), ability) || vs.granted.some((granted) => grantedDeployment(granted) === ability)
  const attached = (embarking ?? embarkingByName(abilityNames)).filter((entry) => entry.with === 'attached-unit')
  // A rule that fixes the space wins over one that leaves it to the transport.
  const space = attached.find((entry) => entry.space)?.space
  return {
    formationOptions: has('deep-strike') ? (['deep-strike'] as const) : [],
    prebattleRules: [...(has('infiltrators') ? (['infiltrators'] as const) : []), ...(has('scouts') ? (['scouts'] as const) : [])],
    ...(attached.length ? { embarksWithBodyguard: true } : {}),
    ...(space ? { embarkedSpace: space } : {}),
  }
}

/**
 * The models of the unit an `own-unit` rule names, by VS Data model ID: by their name in capitals, as
 * VS Data names a model no keyword holds, or by their keywords. Nothing where the unit fields none of
 * them, or where its model lines do not tell them apart, as a transport counts them only so.
 */
export function ownUnitEmbarking(
  definitions: VsDataDefinitions,
  picked: Pick<VsRosterUnit, 'unit' | 'models'>,
  unitKeywords: readonly string[],
  modelLines: readonly Pick<ModelLine, 'model'>[] | undefined,
  embarking: readonly Embarking[],
): OwnUnitEmbarking | undefined {
  const rule = embarking.find((entry) => entry.with === 'own-unit')
  if (!rule) return undefined
  const fielded = definitions.modelsOf(picked.unit).filter((model) => (picked.models?.[model.id] ?? 0) > 0)
  const shared = definitions.get('unit', picked.unit)?.data.keywords ?? []
  const named = (model: (typeof fielded)[number]) =>
    rule.models.some((selector) => matchesKeywordSelector(selector, [model.name, ...shared, ...(model.data.keywords ?? [])]))
  const riding = fielded.filter(named)
  const rest = fielded.filter((model) => !named(model))
  if (!riding.length || !rest.length || !riding.every((model) => modelLines?.some((line) => line.model === model.id))) return undefined
  // A keyword the unit holds only through those models is not one the rest of it rides by, as GRAVIS.
  const theirs = new Set(
    riding.flatMap((model) => model.data.keywords ?? []).filter((keyword) => !rest.some((model) => model.data.keywords?.includes(keyword))),
  )
  const keywords = unitKeywords.filter((keyword) => ![...theirs].some((own) => own.toLocaleLowerCase() === keyword.toLocaleLowerCase()))
  return { models: riding.map((model) => model.id), keywords, ...(rule.space ? { space: rule.space } : {}) }
}
