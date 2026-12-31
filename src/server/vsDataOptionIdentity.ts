import { choiceTextKey } from '../core/choiceRule'
import { optionIdentitySchema, type CompactOptionIdentity } from '../shared/vsDataOptionIdentity'
import type { VsDataEffectsFile } from '../shared/vsDataEffectBlocks'
import type { z } from 'zod'

type Identity = z.infer<typeof optionIdentitySchema>
type RecordRef = { kind: string; id: string }
type Key = { id?: string; record?: RecordRef }
const recordKey = ({ kind, id }: RecordRef) => `${kind}:${id}`
const optionKey = ({ id, record }: Key) => (record ? recordKey(record) : id!)

/** Resolve complete links against this release while every menu's identity is still available. */
export function compactOptionIdentities(effects: VsDataEffectsFile['effects']) {
  const identities = new Map<string, Identity>()
  for (const [record, blocks] of Object.entries(effects)) {
    if (blocks.optionIdentity === undefined) continue
    const identity = optionIdentitySchema.safeParse(blocks.optionIdentity)
    delete blocks.optionIdentity
    if (identity.success) identities.set(record, identity.data)
  }

  for (const [source, identity] of identities) {
    const optionOf = (rule: RecordRef, ref: Key) => {
      const ruleRecord = recordKey(rule)
      const optionId = optionKey(ref)
      const choice = identities.get(ruleRecord)?.choices?.find((entry) => optionKey(entry) === optionId)
      if (!choice) throw new Error(`${source}: optionIdentity refers to missing option ${optionId} in ${ruleRecord}`)
      return { ruleRecord, optionId, label: choice.label }
    }
    const labelLinks = (rule: RecordRef, links: NonNullable<NonNullable<Identity['links']>[number]['options']>) =>
      links.map(({ label, ...key }) => ({ label, target: optionOf(rule, key) }))
    const choices = identity.choices?.map(({ label, aliases, ...key }) => ({
      label,
      optionId: optionKey(key),
      ...(aliases ? { aliases } : {}),
    }))
    const seen = new Map<string, string>()
    const ids = new Set<string>()
    for (const { optionId, label, aliases } of choices ?? []) {
      if (ids.has(optionId)) throw new Error(`${source}: optionIdentity repeats ${optionId}`)
      ids.add(optionId)
      for (const spelling of [label, ...(aliases ?? [])]) {
        const key = choiceTextKey(spelling)
        const owner = seen.get(key)
        if (owner !== undefined && owner !== optionId) throw new Error(`${source}: optionIdentity reuses the option label ${spelling}`)
        seen.set(key, optionId)
      }
    }
    const links = identity.links?.map(({ rule, category, options, activates }) => {
      const ruleRecord = recordKey(rule)
      if (!(ruleRecord in effects)) throw new Error(`${source}: optionIdentity names a missing menu ${ruleRecord}`)
      return {
        ruleRecord,
        ...(category ? { category } : {}),
        ...(options ? { options: labelLinks(rule, options) } : {}),
        ...(activates ? { activates: labelLinks(rule, activates) } : {}),
      }
    })
    const alert = identity.alert && optionOf(identity.alert.rule, identity.alert)
    effects[source]!.optionIdentity = {
      ...(choices ? { choices } : {}),
      ...(links ? { links } : {}),
      ...(alert ? { alert } : {}),
    } satisfies CompactOptionIdentity
  }
}
