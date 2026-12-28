import { listUnitCount } from '../core/attachedUnits'
import { isCustomPick } from '../core/customUnits'
import { rosterTelemetryProperties } from '../shared/rosterTelemetry'
import type { z } from 'zod'
import type { saveRosterSchema } from '../contracts/schemas'
import type { app } from './app'
import { captureWrite } from './mutationTelemetry'

export async function captureRosterCreated(
  instance: Pick<ReturnType<typeof app>, 'catalogueFor' | 'rulesFor'>,
  userId: string,
  data: z.infer<typeof saveRosterSchema>,
  { delivery = 'direct', ...extra }: { delivery?: 'sync' | 'direct'; played?: boolean; from_version?: boolean } = {},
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
