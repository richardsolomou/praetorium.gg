import { like } from 'drizzle-orm'
import type { AppDatabase } from '../../src/db/database'
import { commands, sealedEventEntries } from '../../src/db/schema'
import { replacedRulesVersion } from '../../src/shared/frozenArmyRules'

/**
 * The rules version the base replaced and the catalogue revisions it was served on (`replacedRulesVersion`), read from
 * every army a battle recorded and every sealed list submitted. An entry with no submission time holds no list to field.
 */
export async function replacedRulesVersionIn(database: AppDatabase, editions: Parameters<typeof replacedRulesVersion>[0]) {
  const attached = await database
    .select({ at: commands.at, body: commands.body })
    .from(commands)
    .where(like(commands.body, '%"attach-roster"%'))
  const sealed = await database
    .select({ at: sealedEventEntries.submittedAt, snapshot: sealedEventEntries.rosterSnapshot })
    .from(sealedEventEntries)
  return replacedRulesVersion(
    editions,
    attached.map(({ at, body }) => ({ at: Number(at), body })),
    sealed.flatMap(({ at, snapshot }) => (at === null ? [] : [{ at: Number(at), snapshot }])),
  )
}
