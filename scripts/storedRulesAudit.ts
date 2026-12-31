import { z } from 'zod'
import { fieldedPicks, type Roster } from '../src/core/battle'
import { fieldedUnits } from '../src/core/battleUnits'
import { commandSchema, frozenCombatSchema, rosterSnapshotOrNull, type FrozenCombat } from '../src/core/commands'
import { publishedFacts } from '../src/core/sourceText'
import { printedTransport } from '../src/core/storedTransportText'
import { frozenCombatReader } from '../src/shared/frozenCombat'
import { isEntryPoint } from './lib/entryPoint'

// Keep every attachment, including one a correction or later undo took off the table. A replay can still open it.
// The join follows fieldedCombat: only a stored cache is readable, and the command's own freeze wins.
// The command writers use JSON.stringify. Keep the text intact because PostgreSQL's JSON operators reject escapes
// (such as an unpaired surrogate in an old nickname) that the application's JSON.parse accepts.
const query = `
BEGIN READ ONLY;
SELECT json_build_array('battle', c.body, f.body)
FROM public.commands c
LEFT JOIN public.battle_combat_freezes f ON f.key = c.key AND f.status = 'stored'
WHERE c.body LIKE '%"attach-roster"%';
SELECT json_build_array('sealed', roster_snapshot)
FROM public.sealed_event_entries WHERE roster_snapshot IS NOT NULL;
COMMIT;
SELECT '"end"';
`

const rowSchema = z.union([
  z.tuple([z.literal('battle'), z.string(), z.string().nullable()]),
  z.tuple([z.literal('sealed'), z.string()]),
  z.literal('end'),
])

function hasCombatProse(frozen: FrozenCombat): boolean {
  const read = frozenCombatReader(frozen)
  const unavailable = new Set(frozen.unavailable)
  // Every stored casualty and split variant can be selected. Unreferenced interned entries, display text and rules
  // on the selected datasheet are outside the calculation. Only the projected members carry CombatRules.
  return Object.entries(frozen.units).some(([key, stored]) => {
    if (unavailable.has(key)) return false
    const unit = read(stored)
    return [unit, ...unit.companions].some((member) => member.rules.some((rule) => !rule.reading && publishedFacts(rule.description)))
  })
}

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

/** Fold the dependency flags over every stored attachment and sealed list. No row data reaches the result. */
export async function auditStoredRules(lines: AsyncIterable<string> | Iterable<string>): Promise<string> {
  const needed = { combat: false, transport: false }
  let ended = false
  for await (const line of lines) {
    if (ended) throw new Error('Rows after the end of the stored rules audit input')
    const row = rowSchema.parse(JSON.parse(line))
    if (row === 'end') ended = true
    else if (row[0] === 'sealed') {
      // Planning reads the sealed units, but the server rebuilds combat when the list is fielded.
      const roster = rosterSnapshotOrNull(row[1])
      if (roster && hasTransportProse(roster)) needed.transport = true
    } else {
      // The battle log skips commands its schema refuses. The SQL text filter can also return other kinds.
      const command = commandSchema.safeParse(JSON.parse(row[1])).data
      if (command?.kind !== 'attach-roster') continue
      const { roster } = command
      if (hasTransportProse(roster)) needed.transport = true
      if (roster.built && fieldedPicks(roster.built)?.length) {
        const frozen = roster.frozenCombat ?? (row[2] !== null ? frozenCombatSchema.parse(JSON.parse(row[2])) : undefined)
        if (frozen && hasCombatProse(frozen)) needed.combat = true
      }
    }
  }
  if (!ended) throw new Error('Incomplete stored rules audit input')
  const verdict = (flag: boolean) => (flag ? 'needed' : 'not needed')
  return `storedCombatProse: ${verdict(needed.combat)}\nstoredTransportText: ${verdict(needed.transport)}`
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
