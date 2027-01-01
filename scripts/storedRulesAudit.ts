import { z } from 'zod'
import type { Roster } from '../src/core/battle'
import { fieldedUnits } from '../src/core/battleUnits'
import { commandSchema, rosterSnapshotOrNull } from '../src/core/commands'
import { printedTransport } from '../src/core/storedTransportText'
import { isEntryPoint } from './lib/entryPoint'

// Keep every attachment, including one a correction or later undo took off the table. A replay can still open it.
// The command writers use JSON.stringify. Keep the text intact because PostgreSQL's JSON operators reject escapes
// (such as an unpaired surrogate in an old nickname) that the application's JSON.parse accepts.
const query = `
BEGIN READ ONLY;
SELECT json_build_array('battle', body)
FROM public.commands
WHERE body LIKE '%"attach-roster"%';
SELECT json_build_array('sealed', roster_snapshot)
FROM public.sealed_event_entries WHERE roster_snapshot IS NOT NULL;
COMMIT;
SELECT '"end"';
`

const rowSchema = z.union([z.tuple([z.enum(['battle', 'sealed']), z.string()]), z.literal('end')])

function hasTransportProse(roster: Roster): boolean {
  const units = fieldedUnits(roster.built?.units ?? [])
  return units.some((unit) => !unit.transportCapacity && printedTransport(unit.transportRule) !== null)
}

/** psql separates rows with LF. Unicode line and paragraph separators belong to the stored JSON string. */
export async function* storedRuleLines(chunks: AsyncIterable<string> | Iterable<string>) {
  let pending = ''
  for await (const chunk of chunks) {
    const [first, ...rest] = chunk.split('\n')
    pending += first!
    for (const tail of rest) {
      yield pending
      pending = tail
    }
  }
  if (pending) yield pending
}

/** Fold the dependency flag over every stored attachment and sealed list. No row data reaches the result. */
export async function auditStoredRules(lines: AsyncIterable<string> | Iterable<string>): Promise<string> {
  let needed = false
  let ended = false
  for await (const line of lines) {
    if (ended) throw new Error('Rows after the end of the stored rules audit input')
    const row = rowSchema.parse(JSON.parse(line))
    if (row === 'end') ended = true
    else if (row[0] === 'sealed') {
      const roster = rosterSnapshotOrNull(row[1])
      if (roster && hasTransportProse(roster)) needed = true
    } else {
      // The battle log skips commands its schema refuses. The SQL text filter can also return other kinds.
      const command = commandSchema.safeParse(JSON.parse(row[1])).data
      if (command?.kind !== 'attach-roster') continue
      if (hasTransportProse(command.roster)) needed = true
    }
  }
  if (!ended) throw new Error('Incomplete stored rules audit input')
  return `storedTransportText: ${needed ? 'needed' : 'not needed'}`
}

if (isEntryPoint(import.meta.url)) {
  if (process.argv[2] === '--query') process.stdout.write(query)
  else {
    try {
      console.log(await auditStoredRules(storedRuleLines(process.stdin.setEncoding('utf8'))))
    } catch {
      // Schema and JSON errors can quote stored data.
      console.error('The stored rules audit could not finish')
      process.exitCode = 1
    }
  }
}
