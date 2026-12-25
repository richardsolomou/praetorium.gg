import { randomUUID } from 'node:crypto'

/** A telemetry event tied to nobody: it has an id of its own, makes no person and is not placed at the server's address. */
export const anonymousEvent = <Properties extends object>(event: string, properties: Properties) => ({
  distinctId: randomUUID(),
  event,
  properties: { ...properties, $process_person_profile: false, $geoip_disable: true },
})
