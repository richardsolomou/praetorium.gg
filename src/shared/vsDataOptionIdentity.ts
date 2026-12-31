import { z } from 'zod'
import type { ChoiceOption } from '../core/choiceOption'
import type { CombatFacts } from '../core/combatReading'

const text = z.string().regex(/\S/)
const idSchema = z.string().regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/)
const ref = z.strictObject({ kind: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), id: idSchema })
const key = { id: idSchema.optional(), record: ref.optional() }
const oneKey = ({ id, record }: { id?: string; record?: { kind: string; id: string } }) => (id === undefined) !== (record === undefined)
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
    alert: z
      .strictObject({ rule: ref, ...key })
      .refine(oneKey)
      .optional(),
  })
  .refine(({ choices, links, alert }) => choices !== undefined || links !== undefined || alert !== undefined)

const menuOption = z.strictObject({ label: text, optionId: text, ruleRecord: text })
const optionLink = z.strictObject({ label: text, target: menuOption })
export const compactOptionIdentitySchema = z.object({
  choices: z.array(z.strictObject({ label: text, optionId: text, aliases: z.array(text).optional() })).optional(),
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
  alert: menuOption.optional(),
})
export type CompactOptionIdentity = z.infer<typeof compactOptionIdentitySchema>

export function combatOptionIdentities(combat: CombatFacts, identity: CompactOptionIdentity | undefined): CombatFacts {
  if (!identity?.choices && !identity?.links?.some(({ activates }) => activates)) return combat
  const choices = new Map(identity.choices?.map((choice) => [choice.label, choice]))
  const links = identity.links?.flatMap(({ activates }) => activates ?? []) ?? []
  const identify = <T extends { option?: string; effects: CombatFacts['leaves'][number]['legacy'][number]['effects'] }>(choice: T): T => {
    const option = choice.option ? choices.get(choice.option) : undefined
    return {
      ...choice,
      ...(option ? { optionId: option.optionId, ...(option.aliases ? { optionAliases: option.aliases } : {}) } : {}),
      effects: choice.effects.map((effect) => {
        if (!effect.activates) return effect
        const options = links.filter(({ label }) => effect.activates!.includes(label))
        if (!options.length) return effect
        // Keep only the activation labels for which VS Data still gives no option reference.
        const legacy = effect.activates.filter((label) => !options.some((link) => link.label === label))
        const { activates: _handled, ...rest } = effect
        return { ...rest, ...(legacy.length ? { activates: legacy } : {}), activatesOptions: options.map(({ target }) => target) }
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
  return choices?.find((option) => option.label === label || option.aliases?.includes(label))?.label ?? label
}
