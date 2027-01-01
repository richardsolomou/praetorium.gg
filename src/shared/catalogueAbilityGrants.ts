import { normalizeRuleReference, ruleReferenceMatches } from '../core/ruleReference'
import { escapeRegExp } from '../core/text'
import type { AbilityGrantAgainst, AbilityGrantStatement } from '../core/textFacts'
import type { CoreAbility } from '../core/vsDataConstruction'

export const grantLocalKey = (source: string, { localId, optionRule }: { localId?: string; optionRule?: string }) =>
  localId ? (optionRule ? `granted:${optionRule}:option:${localId}` : `granted:${source}:local:${localId}`) : undefined

type AbilityGrant = {
  name: string
  recipient: 'bearer' | 'leader' | 'unit' | 'models'
  models?: string
  against?: AbilityGrantAgainst[]
  condition?: string
  conditional?: true
  option?: string
  /** Set where VS Data links the grant to one record. */
  record?: string
  localId?: string
  optionRule?: string
  /** The record whose summary states an ability with no record of its own, for its text alone. */
  statedIn?: string
  /** A keyword rather than an ability, which a unit has where any of its models has it. */
  keyword?: true
  /** Set where VS Data types it. */
  core?: CoreAbility
}

/**
 * Feel No Pain and Deadly Demise hold for just the models that bear them, where any other core
 * ability, as Stealth, holds for a unit only where every model has it.
 */
export const heldPerModel = (name: string, core?: CoreAbility) =>
  core ? core.ability === 'feel-no-pain' || core.ability === 'deadly-demise' : /^(?:feel no pain|deadly demise)\b/iu.test(name.trim())

export const onBearers = ({ bearers, models }: { bearers: number; models: number }) => `on ${bearers} of ${models} models`

export function parseAbilityGrants(
  description: AbilityGrantStatement | null | undefined,
  attached: boolean,
  linkedAbilities: readonly string[],
  allowUnlinkedDeployment: boolean,
  counterpartReferences: readonly string[] = [],
  counterpartUnitIds: readonly string[] = [],
): { matched: boolean; grants: AbilityGrant[] } {
  const statement = description ?? NO_GRANTS
  const linked = (written: string) =>
    linkedAbilities.some((name) => ruleReferenceMatches(written, name) || ruleReferenceMatches(name, written))
  const mayUseUnlinked = (written: string) => !deploymentAbilities(written).length || allowUnlinkedDeployment || linked(written)
  const grant = (
    written: string,
    recipient: Exclude<AbilityGrant['recipient'], 'models'>,
    explicitDeployment = false,
    limits: Pick<
      AbilityGrant,
      'against' | 'condition' | 'conditional' | 'option' | 'record' | 'localId' | 'optionRule' | 'statedIn' | 'keyword' | 'core'
    > = {},
  ): AbilityGrant[] => {
    // A typed identity describes one ability, including an inline grant with no record of its own.
    if (limits.localId) return [{ name: printedAbility(written), recipient, ...limits }]
    if (limits.record || limits.core)
      return [{ name: explicitDeployment ? printedAbility(written) : titleCaseAbility(written), recipient, ...limits }]
    // An invulnerable save is a characteristic the save collectors read, never a named ability.
    if (/\binvulnerable save\b/iu.test(written)) return []
    const matched = linkedAbilities.filter((name) => ruleReferenceMatches(written, name) || ruleReferenceMatches(name, written))
    const listed = listedAbilities(written, linkedAbilities)
    // An explicit grant names its abilities as printed: a list of deployment abilities splits, and
    // a name only containing one, as Localised Stealth Projectors, stays whole.
    const explicit = explicitDeployment ? deploymentAbilities(written) : []
    if (!explicitDeployment && !listed.length && mentionsDeploymentAbility(written)) return []
    // The explicit grant's spelling wins.
    const seen = new Set<string>()
    const names = [...explicit, ...matched, ...listed].filter((name) => {
      const key = name.toLowerCase()
      return !seen.has(key) && Boolean(seen.add(key))
    })
    // A link that names the same ability with another value is a correction the prose has not
    // caught up with.
    if (!names.length) names.push(linkedAbilities.length === 1 && sameAbility(written, linkedAbilities[0]!) ? linkedAbilities[0]! : written)
    return (
      names
        .filter((name) => explicitDeployment || mayUseUnlinked(name))
        // An explicit name keeps its casing, as Protocol (Beta), while a deployment ability reads
        // as the core ability it is.
        .map((name) => ({
          name: explicitDeployment && !deploymentAbilities(name).length ? printedAbility(name) : titleCaseAbility(name),
          recipient,
          ...limits,
        }))
    )
  }
  return {
    matched: statement.matched,
    grants: statement.grants.flatMap((written): AbilityGrant[] => {
      if (written.attached && !attached) return []
      if (written.counterpartUnits) {
        if (!attached || !written.counterpartUnits.some((id) => counterpartUnitIds.includes(id))) return []
      } else if (written.target !== undefined && !legacyAttachmentTargetMatches(written.target, counterpartReferences)) return []
      if (written.recipient === 'models') {
        const { attached: _attached, target: _target, counterpartUnits: _counterpartUnits, ...models } = written
        // A list of deployment abilities splits and reads as the core abilities, as a unit's does;
        // any other name stays as printed.
        if (models.record || models.core || models.localId) return [models]
        const deploying = deploymentAbilities(models.name)
        return deploying.length ? deploying.map((name) => ({ ...models, name: titleCaseAbility(name) })) : [models]
      }
      if (written.linked && !allowUnlinkedDeployment && (written.localId || !linked(written.written))) return []
      return grant(written.written, written.recipient, written.explicit, {
        ...(written.against ? { against: written.against } : {}),
        ...(written.condition ? { condition: written.condition } : {}),
        ...(written.conditional ? { conditional: written.conditional } : {}),
        ...(written.option ? { option: written.option } : {}),
        ...(written.record ? { record: written.record } : {}),
        ...(written.localId ? { localId: written.localId } : {}),
        ...(written.optionRule ? { optionRule: written.optionRule } : {}),
        ...(written.statedIn ? { statedIn: written.statedIn } : {}),
        ...(written.keyword ? { keyword: written.keyword } : {}),
        ...(written.core ? { core: written.core } : {}),
      })
    }),
  }
}

const NO_GRANTS: AbilityGrantStatement = { matched: false, grants: [] }

const sameAbility = (left: string, right: string) => {
  const unparameterised = (name: string) => normalizeRuleReference(name).replace(/\s+\S*\d\S*$/u, '')
  return unparameterised(left) === unparameterised(right)
}

export function parsedAbilityGrants(
  description: AbilityGrantStatement | null | undefined,
  attached: boolean,
  linkedAbilities: readonly string[],
  allowUnlinkedDeployment: boolean,
  counterpartReferences: readonly string[] = [],
  counterpartUnitIds: readonly string[] = [],
): AbilityGrant[] {
  return parseAbilityGrants(description, attached, linkedAbilities, allowUnlinkedDeployment, counterpartReferences, counterpartUnitIds)
    .grants
}

function legacyAttachmentTargetMatches(written: string, references: readonly string[]): boolean {
  const normalize = (value: string) =>
    normalizeRuleReference(value)
      .replaceAll(/[’']/g, '')
      .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  const available = references
    .map(normalize)
    .filter(Boolean)
    .toSorted((left, right) => right.length - left.length)
  return normalize(written)
    .split(/\s+or\s+/u)
    .some((alternative) => {
      let remaining = alternative
      for (const reference of available) {
        const pattern = new RegExp(`(?:^|\\s)${escapeRegExp(reference)}(?=\\s|$)`, 'u')
        remaining = remaining.replace(pattern, ' ')
      }
      return !remaining.replaceAll(/\b(?:a|an|the|unit|units|model|models|with|ability|abilities)\b/gu, '').trim()
    })
}

const DEPLOYMENT_ABILITY = String.raw`(?:Stealth|Infiltrators|Deep Strike|Scouts \d+["″])`
const DEPLOYMENT_ABILITY_LIST = new RegExp(
  String.raw`^${DEPLOYMENT_ABILITY}(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+)${DEPLOYMENT_ABILITY})*$`,
  'iu',
)
const DEPLOYMENT_ABILITIES = new RegExp(DEPLOYMENT_ABILITY, 'giu')
const DEPLOYMENT_ABILITY_MENTION = new RegExp(DEPLOYMENT_ABILITY, 'iu')

export function deploymentAbilities(written: string): string[] {
  const normalized = normalizeAbilityText(written)
  return DEPLOYMENT_ABILITY_LIST.test(normalized) ? (normalized.match(DEPLOYMENT_ABILITIES) ?? []) : []
}

function listedAbilities(written: string, linkedAbilities: readonly string[]): string[] {
  const normalized = normalizeRuleReference(normalizeAbilityText(written))
  const candidates = [
    ...new Set([...linkedAbilities.map(normalizeRuleReference), ...(normalized.match(DEPLOYMENT_ABILITIES) ?? [])]),
  ].toSorted((left, right) => right.length - left.length)
  if (!candidates.length) return []
  const ability = candidates.map(escapeRegExp).join('|')
  const list = new RegExp(`^(?:${ability})(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)(?:${ability}))*$`, 'iu')
  return list.test(normalized) ? (normalized.match(new RegExp(ability, 'giu')) ?? []) : []
}

function mentionsDeploymentAbility(written: string): boolean {
  return DEPLOYMENT_ABILITY_MENTION.test(normalizeAbilityText(written))
}

function normalizeAbilityText(written: string): string {
  return written.replaceAll(/[″“”]/g, '"').normalize('NFKC').replaceAll('′′', '"')
}

const printedAbility = (name: string) => name.normalize('NFKC').replaceAll(/\s+/g, ' ').trim()

export const titleCaseAbility = (name: string) =>
  name
    .normalize('NFKC')
    .replaceAll(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replaceAll(/(^|[\s-])\p{L}/gu, (letter) => letter.toUpperCase())
