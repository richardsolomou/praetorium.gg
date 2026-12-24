import { listUnitCount } from '../core/attachedUnits'
import { isCustomPick } from '../core/customUnits'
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
    has_custom_units: data.picks.some(isCustomPick),
    source: data.source,
    visibility: data.visibility,
    ...extra,
  })
}

/** Telemetry waits at most this long for its reads, so a slow read never holds up the write it describes. */
const VARIANT_READ_DEADLINE_MS = 1_000

/**
 * Whether a saved list is a variant, or a base other lists vary, and how many lists its variant group holds (itself
 * included). Null for a list that is gone or, given an `owner`, one they do not own; a failed read throws.
 */
async function variantFacts(rosterId: string, owner?: string) {
  const instance = app()
  const row = await instance.repository.roster(rosterId)
  if (!row || (owner && row.userId !== owner)) return null
  const size = Math.max((await instance.service.rosterService.rosterGroup(row.userId, row)).length, 1)
  return { variant: Boolean(row.baseRosterId), has_variants: !row.baseRosterId && size > 1, variant_group_size: size }
}

async function withinDeadline<T>(work: Promise<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('variant reads ran past their deadline')), VARIANT_READ_DEADLINE_MS)
  })
  try {
    return await Promise.race([work, deadline])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * A saved list's variant facts for an event, so plays, seals and deletes can be told apart by variant without naming a
 * list. A list that is gone, not the `owner`'s, slow or failing to read reports nothing rather than a guess.
 */
export async function rosterVariantProperties(rosterId: string | undefined, { owner }: { owner?: string } = {}) {
  if (!rosterId) return {}
  try {
    return (await withinDeadline(variantFacts(rosterId, owner))) ?? {}
  } catch {
    return {}
  }
}

/** The battle's armies counted by the saved lists they were fielded from; nothing at all when any read fails, so a zero is a zero. */
export async function armyVariantCounts(rosterIds: readonly (string | undefined)[]) {
  try {
    const armies = await withinDeadline(Promise.all(rosterIds.map((id) => (id ? variantFacts(id) : Promise.resolve(null)))))
    const saved = armies.filter((army) => army !== null)
    return {
      saved_armies: saved.length,
      variant_armies: saved.filter((army) => army.variant).length,
      armies_with_variants: saved.filter((army) => army.has_variants).length,
    }
  } catch {
    return {}
  }
}
