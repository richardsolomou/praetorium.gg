import { randomUUID } from 'node:crypto'

/** Its own id, no person, and no placing at the server's address. */
export const anonymousEvent = <Properties extends object>(event: string, properties: Properties) => ({
  distinctId: randomUUID(),
  event,
  properties: { ...properties, $process_person_profile: false, $geoip_disable: true },
})
