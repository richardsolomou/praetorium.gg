import { z } from 'zod'
import { legacyOptionLabelMatches, menuOptionSchema as menuOption, type ChoiceOption } from '../core/choiceOption'
import type { CombatFacts } from '../core/combatReading'

const text = z.string().regex(/\S/)
const idSchema = z.string().regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/)
const ref = z.strictObject({ kind: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), id: idSchema })
const key = { id: idSchema.optional(), record: ref.optional() }
const oneKey = ({ id, record }: { id?: string; record?: { kind: string; id: string } }) => (id === undefined) !== (record === undefined)
const optionRef = z.strictObject({ rule: ref, ...key }).refine(oneKey)
const linkSchema = z.strictObject({ label: text, ...key }).refine(oneKey)
const choiceSchema = z.strictObject({ label: text, ...key, aliases: z.array(text).min(1).optional() }).refine(oneKey)
export const optionIdentitySchema = z
  .strictObject({
    choices: z.array(choiceSchema).min(1).optional(),
    links: z
      .array(
        z
          .strictObject({
            rule: ref,
            category: text.optional(),
            options: z.array(linkSchema).min(1).optional(),
            activates: z.array(linkSchema).min(1).optional(),
          })
          .refine(({ category, options, activates }) => category !== undefined || options !== undefined || activates !== undefined),
      )
      .min(1)
      .optional(),
    alert: optionRef.optional(),
    requiresOption: optionRef.optional(),
  })
  .refine(({ choices, links, alert, requiresOption }) => [choices, links, alert, requiresOption].some((value) => value !== undefined))

const optionLink = z.strictObject({ label: text, target: menuOption })
export const compactOptionIdentitySchema = z.object({
  choices: z.array(z.strictObject({ label: text, optionId: text, aliases: z.array(text).optional() })).optional(),
  alert: menuOption.optional(),
  requiresOption: menuOption.optional(),
  recordsUnitOption: z.literal(true).optional(),
  reopensUnitOptions: z.array(text).optional(),
  links: z
    .array(
      z.strictObject({
        ruleRecord: text,
        category: text.optional(),
        options: z.array(optionLink).optional(),
        activates: z.array(optionLink).optional(),
      }),
    )
    .optional(),
})
export type CompactOptionIdentity = z.infer<typeof compactOptionIdentitySchema>

const duration = z.enum(['phase', 'turn', 'attacks', 'next-command-phase', 'next-own-command-phase', 'next-own-turn', 'battle', 'attack'])
const address = { reading: z.int().nonnegative(), branch: z.enum(['shown', 'fallback']).optional(), choice: z.int().nonnegative() }
const index = z.int().nonnegative()
const attackerScope = z.union([
  z.enum([
    'all-attackers',
    'triggering-enemy',
    'selected-enemy',
    'one-attack',
    'attacker-condition',
    'model-condition',
    'attack-condition',
  ]),
  z.strictObject({ unresolved: text }),
])
export const combatAttackerScopesSchema = z
  .array(z.union([z.strictObject({ ...address, index, attackerScope }), z.strictObject({ extraAttack: index, attackerScope })]))
  .min(1)
export type CombatAttackerScopes = z.infer<typeof combatAttackerScopesSchema>

export const combatMetadataSchema = z
  .array(
    z.strictObject({
      ...address,
      optionRef: optionRef.optional(),
      effects: z
        .array(
          z.strictObject({
            index,
            activatesOptions: z.array(optionRef).min(1).optional(),
            lasts: z.union([duration, z.strictObject({ unresolved: text })]).optional(),
          }),
        )
        .min(1)
        .optional(),
    }),
  )
  .min(1)

const resolvedOption = menuOption.extend({ aliases: z.array(text).optional() })
export const compactCombatMetadataSchema = z.array(
  z.strictObject({
    ...address,
    option: resolvedOption.optional(),
    effects: z
      .array(
        z.strictObject({
          index,
          activatesOptions: z.array(resolvedOption).min(1).optional(),
          lasts: duration.nullable().optional(),
        }),
      )
      .optional(),
  }),
)
export type CompactCombatMetadata = z.infer<typeof compactCombatMetadataSchema>

export function combatOptionIdentities(combat: CombatFacts, identity: CompactOptionIdentity | undefined): CombatFacts {
  if (!identity?.choices && !identity?.links?.some(({ activates }) => activates)) return combat
  const choices = identity.choices ?? []
  const links = identity.links?.flatMap(({ activates }) => activates ?? []) ?? []
  const identify = <T extends { option?: string; effects: CombatFacts['leaves'][number]['legacy'][number]['effects'] }>(choice: T): T => {
    const option =
      choice.option && !('optionId' in choice) ? choices.find((entry) => legacyOptionLabelMatches(entry, choice.option!)) : undefined
    return {
      ...choice,
      ...(option ? { optionId: option.optionId, ...(option.aliases ? { optionAliases: option.aliases } : {}) } : {}),
      effects: choice.effects.map((effect) => {
        if (!effect.activates || effect.activatesOptions) return effect
        const options = links.filter(({ label }) => effect.activates!.includes(label))
        if (!options.length) return effect
        // A tab or downloaded battle from an earlier build still reads activates.
        return { ...effect, activatesOptions: options.map(({ target, label }) => ({ ...target, sourceLabel: label })) }
      }),
    }
  }
  return {
    ...combat,
    leaves: combat.leaves.map((leaf) => ({
      ...leaf,
      compiled: leaf.compiled && { ...leaf.compiled, choices: leaf.compiled.choices.map(identify) },
      ...(leaf.shown ? { shown: { ...leaf.shown, choices: leaf.shown.choices.map(identify) } } : {}),
      legacy: leaf.legacy.map(identify),
    })),
  }
}

export function identifiedOptionLabel(identity: CompactOptionIdentity | undefined, ruleRecord: string | undefined, label: string): string {
  return (
    identity?.links
      ?.flatMap((link) => (link.ruleRecord === ruleRecord ? (link.options ?? []) : []))
      .find((option) => option.label === label)?.target.label ?? label
  )
}

export function ownChoiceOption(choices: readonly ChoiceOption[] | undefined, label: string) {
  return choices?.find((option) => legacyOptionLabelMatches(option, label))?.label ?? label
}
