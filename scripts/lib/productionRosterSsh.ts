import { execFile } from 'node:child_process'
import { productionRosterSnapshotSchema, MAX_ROSTER_SNAPSHOT_BYTES } from './productionRosters'

function checkTarget(host: string, webService: string) {
  if (!/^[a-zA-Z0-9_.@-]+$/.test(host) || host.startsWith('-')) throw new Error('Invalid production SSH host')
  if (!/^[a-z][a-z0-9-]+$/.test(webService)) throw new Error('Invalid production web service')
}

function runOverSsh(host: string, webService: string, script: string) {
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      'ssh',
      ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', host, `python3 - ${webService}`],
      {
        timeout: 120_000,
        maxBuffer: MAX_ROSTER_SNAPSHOT_BYTES,
      },
      (error, stdout, stderr) =>
        error ? reject(new Error(`Production SSH export failed: ${stderr.trim().slice(0, 500) || String(error.code)}`)) : resolve(stdout),
    )
    child.stdin!.end(script)
  })
}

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

function inProductionWebContainer(program: string) {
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
result = subprocess.run(["docker", "exec", containers[0], "node", "-e", base64.b64decode("${Buffer.from(program).toString('base64')}").decode()], text=True, stdout=sys.stdout, stderr=subprocess.PIPE, timeout=110)
if result.returncode:
    raise SystemExit("Production script stopped: " + result.stderr[:300])
`
}

export async function fetchProductionRostersOverSsh(host: string, webService: string) {
  checkTarget(host, webService)
  const stdout = await runOverSsh(host, webService, inProductionWebContainer(productionRosterReader))
  return productionRosterSnapshotSchema.parse(JSON.parse(stdout))
}
