import { listUnitCount } from '../core/attachedUnits'
import { rosterTelemetryProperties } from '../shared/rosterTelemetry'
import type { z } from 'zod'
import type { saveRosterSchema } from '../contracts/schemas'
import { app } from './app'
import { captureWrite } from './mutationTelemetry'

export async function captureRosterCreated(
  instance: Pick<ReturnType<typeof app>, 'catalogueFor' | 'rulesFor'>,
  userId: string,
  data: z.infer<typeof saveRosterSchema>,
  { delivery = 'direct', ...extra }: { delivery?: 'sync' | 'direct'; variant?: boolean; played?: boolean } = {},
) {
  captureWrite(userId, 'roster_created', delivery, {
    ...rosterTelemetryProperties(data, await instance.catalogueFor(data.catalogueId), await instance.rulesFor(data.catalogueId)),
    unit_count: listUnitCount(data.picks),
    source: data.source,
    visibility: data.visibility,
    ...extra,
  })
}

/**
 * Whether a saved list is a variant, or a base other lists vary, and how many lists its variant group holds (itself
 * included), so plays, seals and deletes can be told apart by variant without naming a list. A list no longer saved,
 * or one the read fails for, reports nothing rather than a guess.
 */
export async function rosterVariantProperties(rosterId: string | undefined) {
  if (!rosterId) return {}
  try {
    const { repository } = app()
    const row = await repository.roster(rosterId)
    if (!row) return {}
    // The group is keyed by the base its variants store, which outlives a deleted base.
    const group = await repository.rosterGroupByUser(row.userId, row.baseRosterId ?? row.id)
    const size = Math.max(group.length, 1)
    return { variant: Boolean(row.baseRosterId), has_variants: !row.baseRosterId && size > 1, variant_group_size: size }
  } catch {
    return {}
  }
}

/** The battle's armies counted by the saved lists they were fielded from, for `rosterVariantProperties` on every seat at once. */
export async function armyVariantCounts(rosterIds: readonly (string | undefined)[]) {
  const armies = await Promise.all(rosterIds.map(rosterVariantProperties))
  const saved = armies.filter((army) => 'variant' in army)
  return {
    saved_armies: saved.length,
    variant_armies: saved.filter((army) => army.variant).length,
    armies_with_variants: saved.filter((army) => army.has_variants).length,
  }
}
