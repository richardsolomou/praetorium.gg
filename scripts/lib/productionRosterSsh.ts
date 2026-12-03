import { execFile } from 'node:child_process'
import { z } from 'zod'
import { listUnitCount } from '../../src/core/attachedUnits'
import { productionRosterSnapshotSchema, MAX_ROSTER_SNAPSHOT_BYTES, type NormalisedRoster } from './productionRosters'

function checkTarget(host: string, webService: string) {
  if (!/^[a-zA-Z0-9_.@-]+$/.test(host) || host.startsWith('-')) throw new Error('Invalid production SSH host')
  if (!/^[a-z][a-z0-9-]+$/.test(webService)) throw new Error('Invalid production web service')
}

/** The remote script's output, with any failure, so writes made before it are still reported. */
function runOverSsh(host: string, webService: string, script: string) {
  return new Promise<{ stdout: string; failure: string | null }>((resolve) => {
    const child = execFile(
      'ssh',
      ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', host, `python3 - ${webService}`],
      {
        timeout: 120_000,
        maxBuffer: MAX_ROSTER_SNAPSHOT_BYTES,
      },
      (error, stdout, stderr) => resolve({ stdout, failure: error ? stderr.trim().slice(0, 500) || String(error.code) : null }),
    )
    child.stdin!.end(script)
  })
}

/** Reads every saved roster in the production web container, through its own `DATABASE_URL`. */
export const productionRosterReader = String.raw`
const env = process.env;
const sql = require('postgres').default(env.DATABASE_URL, { max: 1, onnotice: false });
(async () => {
  const rows = await sql.unsafe('SELECT * FROM rosters ORDER BY user_id, created_at DESC LIMIT 10001');
  if (rows.length > 10000) throw new Error('Production roster count exceeds export limit');
  const rosters = rows.map(row => ({
    id: row.id, catalogueId: row.catalogue_id, disposition: row.disposition ?? null, limit: row.limit, pointsBudget: row.points_budget ?? null,
    borrowedDetachmentId: row.borrowed_detachment_id ?? null, baseRosterId: row.base_roster_id ?? null, source: row.source,
    createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
    detachmentIds: !row.detachment_id ? [] : row.detachment_id.startsWith('[') ? JSON.parse(row.detachment_id) : [row.detachment_id],
    picks: JSON.parse(row.picks), waivedRules: JSON.parse(row.waived_rules), optionalRules: JSON.parse(row.optional_rules),
  }));
  const output = JSON.stringify({ version: 1, fetchedAt: Date.now(), source: { url: env.APP_URL, database: new URL(env.DATABASE_URL).pathname.slice(1) }, rosters });
  if (Buffer.byteLength(output) > 64 * 1024 * 1024) throw new Error('Roster snapshot exceeds 64 MiB');
  process.stdout.write(output);
})().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => sql.end({ timeout: 5 }));
`

/** Runs `program` with Node in the production web container, given `input` on stdin. */
function inProductionWebContainer(program: string, input: string) {
  return `
import base64, json, subprocess, sys
service = sys.argv[1]
spec = json.loads(subprocess.check_output(["docker", "service", "inspect", service]))[0]["Spec"]["TaskTemplate"]["ContainerSpec"]
env = dict(item.split("=", 1) for item in spec["Env"])
if env.get("APP_URL") != "https://praetorium.gg":
    raise SystemExit("Selected service is not the production Praetorium application")
containers = subprocess.check_output(["docker", "ps", "--filter", "label=com.docker.swarm.service.name=" + service, "--format", "{{.ID}}"], text=True).splitlines()
if not containers:
    raise SystemExit("Production web service has no running container")
result = subprocess.run(["docker", "exec", "-i", containers[0], "node", "-e", base64.b64decode("${Buffer.from(program).toString('base64')}").decode()], input=base64.b64decode("${Buffer.from(input).toString('base64')}").decode(), text=True, stdout=sys.stdout, stderr=subprocess.PIPE, timeout=110)
if result.returncode:
    raise SystemExit("Production script stopped: " + result.stderr[:300])
`
}

export async function fetchProductionRostersOverSsh(host: string, webService: string) {
  checkTarget(host, webService)
  const { stdout, failure } = await runOverSsh(host, webService, inProductionWebContainer(productionRosterReader, ''))
  if (failure) throw new Error(`Production SSH export failed: ${failure}`)
  return productionRosterSnapshotSchema.parse(JSON.parse(stdout))
}

/**
 * Runs inside the production web container on its own `DATABASE_URL`. Each roster is re-read and rewritten only while it
 * still holds the version just read and is unlocked, so an edit made since the snapshot, or racing this write, wins and
 * the roster is skipped. The write keeps every other field and stores one millisecond later, as a save would, so data
 * updates since the player last saved still reach the list. A roster already holding the rewrite reports itself current,
 * so a rerun is harmless.
 */
export const normalisedRosterWriter = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const env = process.env;
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const sql = require('postgres').default(env.DATABASE_URL, { max: 1, onnotice: false });
const canonical = value => JSON.stringify(value, (key, held) =>
  held && typeof held === 'object' && !Array.isArray(held) ? Object.fromEntries(Object.entries(held).sort(([one], [other]) => one < other ? -1 : 1)) : held);
const same = (one, other) => canonical(one) === canonical(other);
const detachments = id => !id ? [] : id.startsWith('[') ? JSON.parse(id) : [id];
const report = (id, outcome, reason) => process.stdout.write(JSON.stringify({ id, outcome, reason }) + '\n');
(async () => {
  const catalogue = env.CATALOGUE_DIR || path.join(env.DATA_DIR || '/data', 'catalogue');
  if (!same(JSON.parse(fs.readFileSync(path.join(catalogue, 'revision.json'), 'utf8')), input.revision))
    throw new Error('Production catalogue revision differs from the one these rewrites were checked against');
  for (const roster of input.rosters) {
    const [row] = await sql.unsafe('SELECT * FROM rosters WHERE id = $1', [roster.id]);
    if (!row) { report(roster.id, 'skipped', 'deleted'); continue; }
    const saved = { catalogueId: row.catalogue_id, detachmentIds: detachments(row.detachment_id), borrowedDetachmentId: row.borrowed_detachment_id ?? null, picks: JSON.parse(row.picks) };
    if (same(saved, roster.write)) { report(roster.id, 'current', null); continue; }
    if (row.locked) { report(roster.id, 'skipped', 'locked'); continue; }
    if (Number(row.updated_at) !== roster.updatedAt || !same(saved, roster.expected)) { report(roster.id, 'skipped', 'changed since the snapshot'); continue; }
    const detachmentId = same(saved.detachmentIds, roster.write.detachmentIds) ? row.detachment_id : JSON.stringify(roster.write.detachmentIds);
    const written = await sql.unsafe(
      'UPDATE rosters SET catalogue_id = $2, detachment_id = $3, picks = $4, borrowed_detachment_id = $5, unit_count = $7, updated_at = updated_at + 1 ' +
        'WHERE id = $1 AND updated_at = $6 AND locked IS NOT TRUE RETURNING id',
      [roster.id, roster.write.catalogueId, detachmentId, JSON.stringify(roster.write.picks), roster.write.borrowedDetachmentId, roster.updatedAt, roster.unitCount],
    );
    if (written.length) report(roster.id, 'written', null);
    else report(roster.id, 'skipped', 'changed while writing');
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => sql.end({ timeout: 5 }));
`

const writeOutcomeSchema = z.strictObject({
  id: z.string(),
  outcome: z.enum(['written', 'current', 'skipped']),
  reason: z.string().nullable(),
})
export type RosterWriteOutcome = z.infer<typeof writeOutcomeSchema>

type RosterWrite = NonNullable<NormalisedRoster['write']>
type NormalisedRosterWrite = { id: string; updatedAt: number; expected: RosterWrite; write: RosterWrite }
// The remote script has no app code to count units with, so each write carries its list's count.
export type CountedRosterWrite = NormalisedRosterWrite & { unitCount: number }

export async function writeNormalisedRostersOverSsh(
  host: string,
  webService: string,
  revision: Readonly<Record<string, string>>,
  rosters: readonly NormalisedRosterWrite[],
  log: (outcome: RosterWriteOutcome) => void,
) {
  checkTarget(host, webService)
  if (JSON.stringify({ revision, rosters }).length > MAX_ROSTER_SNAPSHOT_BYTES) throw new Error('Roster rewrites exceed 64 MiB')
  const counted: CountedRosterWrite[] = rosters.map((roster) => ({ ...roster, unitCount: listUnitCount(roster.write.picks) }))
  const script = inProductionWebContainer(normalisedRosterWriter, JSON.stringify({ revision, rosters: counted }))
  const { stdout, failure } = await runOverSsh(host, webService, script)
  const outcomes = stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => writeOutcomeSchema.parse(JSON.parse(line)))
  outcomes.forEach(log)
  if (failure) throw new Error(`Production roster rewrite failed after ${outcomes.length} rosters: ${failure}`)
  return outcomes
}
