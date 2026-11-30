import { createHmac, timingSafeEqual } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { DAY_MS } from '../core/listFilter'
import {
  discoverListSchema,
  ROSTER_ENGAGEMENT_DAYS,
  type DiscoverList,
  type RosterActivity,
  type RosterEngagement,
  type TrendingCursor,
} from '../core/rosterTrending'
import { globalSingleton } from '../lib/globalSingleton'
import { reportServerFailure } from './serverTelemetry'

const WINDOW_MS = ROSTER_ENGAGEMENT_DAYS * DAY_MS
const REUSE_HALF_LIFE_MS = 3 * DAY_MS
export const ENGAGEMENT_BATCH = 48

export function rosterEngagementStore(database: DatabaseSync, secret: string, now = Date.now) {
  database.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS roster_engagement (
      key TEXT NOT NULL,
      reader TEXT NOT NULL,
      action TEXT NOT NULL,
      list TEXT NOT NULL,
      at INTEGER NOT NULL,
      PRIMARY KEY (key, reader, action)
    );
    CREATE INDEX IF NOT EXISTS roster_engagement_expiry ON roster_engagement (at);
    CREATE INDEX IF NOT EXISTS roster_engagement_reader ON roster_engagement (reader);
  `)
  const readerKey = (id: string) => createHmac('sha256', secret).update('roster-engagement:').update(id).digest('hex')
  const listKey = (json: string) => createHmac('sha256', secret).update('roster-engagement-list:').update(json).digest('hex')
  const activitySignature = (key: string) =>
    createHmac('sha256', secret).update('roster-engagement-activity:').update(key).digest('base64url')
  const signActivityKey = (key: string) => `${key}.${activitySignature(key)}`
  const save = database.prepare(`
    INSERT INTO roster_engagement (key, reader, action, list, at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (key, reader, action) DO UPDATE SET at = MAX(at, excluded.at)
  `)
  const removeReader = database.prepare('DELETE FROM roster_engagement WHERE reader = ?')
  const expire = database.prepare('DELETE FROM roster_engagement WHERE at <= ?')
  const counts = database.prepare(`
    SELECT key, COUNT(CASE WHEN action = 'keep' THEN 1 END) AS keeps, COUNT(CASE WHEN action = 'open' THEN 1 END) AS opens
    FROM roster_engagement
    WHERE key IN (SELECT value FROM json_each(?)) AND at > ?
    GROUP BY key
  `)
  const read = database.prepare(`
    WITH counts AS (
      SELECT key, MAX(list) AS list,
        CAST(ROUND(1000000 * SUM(CASE WHEN action = 'keep' THEN pow(0.5, (:asOf - at) / :halfLife) ELSE 0 END)) AS INTEGER) AS reuse,
        COUNT(CASE WHEN action = 'keep' THEN 1 END) AS keeps,
        COUNT(CASE WHEN action = 'open' THEN 1 END) AS opens,
        MAX(at) AS at
      FROM roster_engagement
      WHERE at > :cutoff AND at <= :asOf
      GROUP BY key
    )
    SELECT key, list, reuse, keeps, opens, at FROM counts
    WHERE (-reuse, -opens, -at, key) > (-:reuse, -:opens, -:at, :key)
    ORDER BY reuse DESC, opens DESC, at DESC, key
    LIMIT :batch
  `)
  function readCounts(keys: readonly string[]) {
    const rows = counts.all(JSON.stringify(keys), now() - WINDOW_MS) as (RosterEngagement & { key: string })[]
    const byKey = new Map(rows.map(({ key, ...engagement }) => [key, engagement]))
    return keys.map((key) => byKey.get(key))
  }
  return {
    record(list: DiscoverList, reader: string, action: 'open' | 'keep') {
      const json = JSON.stringify(discoverListSchema.parse(list))
      save.run(listKey(json), readerKey(reader), action, json, now())
    },
    signActivityKey,
    readActivity(signedKeys: readonly string[]) {
      const keys = signedKeys.map((signedKey) => {
        const [key = '', signature = ''] = signedKey.split('.')
        const given = Buffer.from(signature)
        const expected = Buffer.from(activitySignature(key))
        return given.length === expected.length && timingSafeEqual(given, expected) ? key : ''
      })
      return readCounts(keys)
    },
    activity(lists: readonly DiscoverList[]) {
      const keys = lists.map((list) => listKey(JSON.stringify(discoverListSchema.parse(list))))
      const found = readCounts(keys)
      return keys.map((key, index) => ({ key: signActivityKey(key), counts: found[index] }))
    },
    removeReader(reader: string) {
      removeReader.run(readerKey(reader))
    },
    expire() {
      expire.run(now() - WINDOW_MS)
    },
    ranked(before: TrendingCursor | null) {
      const currentTime = now()
      // Every page uses the same clock so decaying scores stay comparable to the cursor.
      const asOf = Math.min(before?.asOf ?? currentTime, currentTime)
      const { reuse, opens, at, key } = before ?? { reuse: Number.MAX_SAFE_INTEGER, opens: 0, at: 0, key: '' }
      const rows = read.all({
        asOf,
        halfLife: REUSE_HALF_LIFE_MS,
        cutoff: asOf - WINDOW_MS,
        reuse,
        opens,
        at,
        key,
        batch: ENGAGEMENT_BATCH,
      }) as (Omit<TrendingCursor, 'asOf'> & { keeps: number; list: string })[]
      return rows.map(({ list, keeps, ...rank }) => ({
        cursor: { ...rank, asOf },
        engagement: { keeps, opens: rank.opens },
        list: discoverListSchema.parse(JSON.parse(list)),
      }))
    },
  }
}

export function withRosterEngagement<T>(rows: T[], listOf: (row: T) => DiscoverList, enabled = true) {
  let activity: RosterActivity[] | undefined
  if (enabled && rows.length) {
    try {
      activity = rosterEngagement().activity(rows.map(listOf))
    } catch (error) {
      reportServerFailure({ event: 'roster_engagement_read_failed', error })
    }
  }
  return rows.map((row, index) => ({ ...row, activity: activity?.[index] }))
}

export function rosterEngagement() {
  return globalSingleton('praetorium.roster-engagement', () => {
    const database = new DatabaseSync(path.join(path.dirname(process.env.AUTH_SQLITE_PATH ?? ''), 'roster-engagement.sqlite'))
    const store = rosterEngagementStore(database, process.env.AUTH_SECRET ?? '')
    store.expire()
    const expiry = setInterval(
      () => {
        try {
          store.expire()
        } catch (error) {
          reportServerFailure({ event: 'roster_engagement_expiry_failed', error })
        }
      },
      60 * 60 * 1000,
    ).unref()
    return {
      ...store,
      shutdown: async () => {
        clearInterval(expiry)
        database.close()
      },
    }
  })
}
