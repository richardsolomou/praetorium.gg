import { choiceTextKey } from '../core/choiceRule'
import {
  combatMetadataSchema,
  optionIdentitySchema,
  type CompactCombatMetadata,
  type CompactOptionIdentity,
} from '../shared/vsDataOptionIdentity'
import { grantIdentitiesSchema, vsDataEffectBlocksSchema, type VsDataEffectsFile } from '../shared/vsDataEffectBlocks'
import type { z } from 'zod'

type Identity = z.infer<typeof optionIdentitySchema>
type RecordRef = { kind: string; id: string }
type Key = { id?: string; record?: RecordRef }
const recordKey = ({ kind, id }: RecordRef) => `${kind}:${id}`
const optionKey = ({ id, record }: Key) => (record ? recordKey(record) : id!)

/** Resolve complete links against this release while every menu's identity is still available. */
export function compactOptionIdentities(effects: VsDataEffectsFile['effects'], referencesByRecord: ReadonlyMap<string, readonly string[]>) {
  const identities = new Map<string, Identity>()
  for (const [record, blocks] of Object.entries(effects)) {
    if (blocks.optionIdentity === undefined) continue
    const identity = optionIdentitySchema.safeParse(blocks.optionIdentity)
    delete blocks.optionIdentity
    if (identity.success) identities.set(record, identity.data)
  }
  const alertMenus = new Set([...identities.values()].flatMap(({ alert }) => (alert ? [recordKey(alert.rule)] : [])))
  const statusesOf = (blocks: Record<string, unknown> | undefined) => {
    const statuses = vsDataEffectBlocksSchema.shape.statuses.safeParse(blocks?.statuses).data
    return statuses && 'gives' in statuses ? (statuses.gives ?? []).filter(({ to }) => to === 'unit') : []
  }
  const statusesByMenu = new Map([...alertMenus].map((record) => [record, statusesOf(effects[record]).map(({ status }) => status)]))

  for (const [source, blocks] of Object.entries(effects)) {
    if (blocks.grantIdentities !== undefined) linkGrantOptions(blocks, identities)
    const identity = identities.get(source)
    const optionOf = (rule: RecordRef, ref: Key) => {
      const ruleRecord = recordKey(rule)
      const optionId = optionKey(ref)
      const choice = identities.get(ruleRecord)?.choices?.find((entry) => optionKey(entry) === optionId)
      if (!choice) throw new Error(`${source}: optionIdentity refers to missing option ${optionId} in ${ruleRecord}`)
      return { ruleRecord, optionId, label: choice.label, ...(choice.aliases ? { aliases: choice.aliases } : {}) }
    }
    if (blocks.combatMetadata !== undefined) {
      const metadata = combatMetadataSchema.safeParse(blocks.combatMetadata).data
      blocks.combatMetadata = metadata
        ? (metadata.map(({ optionRef, effects: effectMetadata, ...address }) => ({
            ...address,
            ...(optionRef ? { option: optionOf(optionRef.rule, optionRef) } : {}),
            ...(effectMetadata
              ? {
                  effects: effectMetadata.map(({ index, activatesOptions, lasts }) => ({
                    index,
                    ...(activatesOptions ? { activatesOptions: activatesOptions.map((option) => optionOf(option.rule, option)) } : {}),
                    ...(lasts === undefined ? {} : { lasts: typeof lasts === 'string' ? lasts : null }),
                  })),
                }
              : {}),
          })) satisfies CompactCombatMetadata)
        : { unresolved: 'Praetorium cannot read this combat metadata' }
    }
    const referencedMenus = (referencesByRecord.get(source) ?? []).filter((record) => alertMenus.has(record))
    const untimed = referencedMenus.length ? statusesOf(blocks).filter(({ optional, when, after }) => optional && !when && !after) : []
    const reopens = referencedMenus.filter((record) => untimed.some(({ status }) => statusesByMenu.get(record)?.includes(status)))
    if (!identity && !reopens.length) continue
    const labelLinks = (rule: RecordRef, links: NonNullable<NonNullable<Identity['links']>[number]['options']>) =>
      links.map(({ label, ...key }) => {
        const { aliases: _aliases, ...target } = optionOf(rule, key)
        return { label, target }
      })
    const choices = identity?.choices?.map(({ label, aliases, ...key }) => ({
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
    const links = identity?.links?.map(({ rule, category, options, activates }) => {
      const ruleRecord = recordKey(rule)
      if (!(ruleRecord in effects)) throw new Error(`${source}: optionIdentity names a missing menu ${ruleRecord}`)
      return {
        ruleRecord,
        ...(category ? { category } : {}),
        ...(options ? { options: labelLinks(rule, options) } : {}),
        ...(activates ? { activates: labelLinks(rule, activates) } : {}),
      }
    })
    const menuOptionOf = (ref: Key & { rule: RecordRef }) => {
      const { ruleRecord, optionId, label } = optionOf(ref.rule, ref)
      return { ruleRecord, optionId, label }
    }
    const alert = identity?.alert && menuOptionOf(identity.alert)
    const requiresOption = identity?.requiresOption && menuOptionOf(identity.requiresOption)
    effects[source]!.optionIdentity = {
      ...(choices ? { choices } : {}),
      ...(links ? { links } : {}),
      ...(alert ? { alert } : {}),
      ...(requiresOption ? { requiresOption } : {}),
      ...(alertMenus.has(source) ? { recordsUnitOption: true } : {}),
      ...(reopens.length ? { reopensUnitOptions: reopens } : {}),
    } satisfies CompactOptionIdentity
  }
}

/** Some grants name a choice by the local ID the referenced menu owns. */
function linkGrantOptions(blocks: Record<string, unknown>, identities: ReadonlyMap<string, Identity>) {
  const rows = grantIdentitiesSchema.safeParse(blocks.grantIdentities).data
  const grants = vsDataEffectBlocksSchema.shape.grants.safeParse(blocks.grants).data
  if (!rows || !grants || 'unresolved' in grants) return
  blocks.grantIdentities = rows.map((row) => {
    const grant = (row.normalized ? grants.normalized : grants)?.abilities?.[row.grant]
    if (!row.localId || !grant?.statedIn || grant.record || grant.core) return row
    const optionRule = `ability:${grant.statedIn}`
    return identities.get(optionRule)?.choices?.some(({ id }) => id === row.localId) ? { ...row, optionRule } : row
  })
}
