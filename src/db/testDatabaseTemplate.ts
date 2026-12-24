import { TEMPLATE_VARIABLE, freshDatabase } from './testDatabase'

/** Vitest global setup: migrates one database for the run's suites to copy, and drops it after them. */
export default async function setup() {
  if (!process.env.DATABASE_URL) return
  const template = await freshDatabase()
  // Postgres copies only a database nobody is connected to.
  await template.database.$client.end({ timeout: 5 })
  process.env[TEMPLATE_VARIABLE] = new URL(template.url).pathname.slice(1)
  return () => template.close()
}
