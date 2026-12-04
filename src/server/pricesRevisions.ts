import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

// The release image's catalogue refresh reaches this module under plain `node`, so it imports no extensionless module.

export const CATALOGUE_COMPOSITION_FILE = 'composition.json'
/**
 * Each rules version's prices revision by its ID: a hash of only what it prices from, so it moves with a correction to
 * that version and with nothing else. A snapshot written before the file has none.
 */
export const PRICES_FILE = 'prices.json'

const composedVersionsSchema = z.object({ editions: z.array(z.object({ edition: z.object({ id: z.string() }) })) })

export function readPricesRevisions(directory: string): Record<string, string> | null {
  const file = path.join(directory, PRICES_FILE)
  if (!fs.existsSync(file)) return null
  return z.record(z.string().min(1).max(80), z.string().regex(/^[a-f0-9]{64}$/)).parse(JSON.parse(fs.readFileSync(file, 'utf8')))
}

/**
 * Whether `directory` records a prices revision for every rules version its composition names, as a catalogue composed
 * by this code does; one composed before `prices.json` existed must be composed again rather than reused or published.
 */
export function recordsPrices(directory: string) {
  const file = path.join(directory, CATALOGUE_COMPOSITION_FILE)
  if (!fs.existsSync(file)) return true
  try {
    const { editions } = composedVersionsSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
    const prices = readPricesRevisions(directory)
    return editions.every(({ edition }) => Boolean(prices?.[edition.id]))
  } catch {
    return false
  }
}
