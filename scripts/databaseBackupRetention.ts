import { readFileSync } from 'node:fs'
import { databaseBackupTime } from '../src/server/databaseBackupCheck'
import { isEntryPoint } from './lib/entryPoint.ts'

const day = 24 * 60 * 60 * 1000

/**
 * The dumps retention drops: it keeps every dump from the last two days, the newest of each UTC day until fourteen days old,
 * and the newest of each UTC week (Monday start) until six weeks old. Keys it cannot date are never dropped.
 */
export function prunableBackups(keys: readonly string[], now: number) {
  const dated = keys.flatMap((key) => {
    const time = databaseBackupTime(key)
    return time === null ? [] : [{ key, time }]
  })
  const periods = new Set<string>()
  const prunable: string[] = []
  for (const { key, time } of dated.sort((left, right) => right.time - left.time)) {
    const age = now - time
    if (age < 2 * day) continue
    if (age >= 42 * day) {
      prunable.push(key)
      continue
    }
    const date = new Date(time)
    const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - ((date.getUTCDay() + 6) % 7)))
    const period = age < 14 * day ? `day ${date.toISOString().slice(0, 10)}` : `week ${monday.toISOString().slice(0, 10)}`
    if (periods.has(period)) prunable.push(key)
    periods.add(period)
  }
  return prunable
}

// Reads the bucket's keys, one per line, and prints the ones to delete.
if (isEntryPoint(import.meta.url)) {
  const keys = readFileSync(0, 'utf8').split('\n').filter(Boolean)
  for (const key of prunableBackups(keys, Date.now())) console.log(key)
}
