import { createHmac, timingSafeEqual } from 'node:crypto'
import { discoverListSchema, type DiscoverList, type RosterActivity } from '../core/rosterTrending'
import { app } from './app'
import { reportServerFailure } from './serverTelemetry'

const digest = (scope: string, value: string) =>
  createHmac('sha256', process.env.AUTH_SECRET ?? '')
    .update(scope)
    .update(':')
    .update(value)

export const rosterReaderKey = (reader: string) => digest('roster-engagement', reader).digest('hex')
const listKey = (json: string) => digest('roster-engagement-list', json).digest('hex')
const signature = (key: string) => digest('roster-engagement-activity', key).digest('base64url')
export const signRosterActivityKey = (key: string) => `${key}.${signature(key)}`

export async function saveRosterEngagement(list: DiscoverList, reader: string, kept: boolean) {
  const json = JSON.stringify(discoverListSchema.parse(list))
  await app().repository.recordRosterEngagement(listKey(json), rosterReaderKey(reader), json, kept)
}

export async function readRosterActivity(signedKeys: readonly string[]) {
  const permitted = signedKeys.flatMap((signed, index) => {
    const [key = '', value = ''] = signed.split('.')
    const given = Buffer.from(value)
    const expected = Buffer.from(signature(key))
    return given.length === expected.length && timingSafeEqual(given, expected) ? [{ key, index }] : []
  })
  const rows = permitted.length ? await app().repository.rosterEngagementCounts(permitted.map(({ key }) => key)) : []
  const byIndex = new Map(permitted.map(({ index }, at) => [index, rows[at]]))
  return signedKeys.map((_, index) => byIndex.get(index) ?? null)
}

export async function withRosterEngagement<T>(rows: T[], listOf: (row: T) => DiscoverList, enabled = true) {
  let activity: RosterActivity[] | undefined
  if (enabled && rows.length) {
    const keys = rows.map((row) => listKey(JSON.stringify(discoverListSchema.parse(listOf(row)))))
    try {
      const counts = await app().repository.rosterEngagementCounts(keys)
      activity = keys.map((key, index) => ({ key: signRosterActivityKey(key), counts: counts[index] ?? undefined }))
    } catch (error) {
      reportServerFailure({ event: 'roster_engagement_read_failed', error })
      activity = keys.map((key) => ({ key: signRosterActivityKey(key) }))
    }
  }
  return rows.map((row, index) => ({ ...row, activity: activity?.[index] }))
}
