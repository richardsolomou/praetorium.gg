import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readFile, realpath, rm } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { hashPassword } from 'better-auth/crypto'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { connect, openDatabase } from '../src/db/database'
import { account, user } from '../src/db/authSchema'
import { isEntryPoint } from './lib/entryPoint.ts'
import { runningLocalDevPreview } from './localDevPreview'
import { PREVIEW_PASSWORD } from './seedPreview'

/**
 * Tables whose rows are secrets: sessions, sign-in credentials and tokens, two-factor secrets, signing keys and OAuth
 * clients. Then the tables whose rows point at those, as the MCP grants, since the restore adds foreign keys once the
 * data is in and fails on a row whose reference stayed behind.
 */
export const LEFT_OUT_TABLES = [
  'session',
  'account',
  'verification',
  'twoFactor',
  'jwks',
  'rateLimit',
  'oauthClient',
  'oauthAccessToken',
  'oauthRefreshToken',
  'oauthConsent',
  'oauthClientResource',
  'oauthClientAssertion',
  'oauthResource',
  'mcpClientUse',
  'mcpAuthorizationConsent',
]

/**
 * Runs on the production host. It waits out a deploy of the production web service and prints the state it settles in,
 * then finds the Postgres service the web service's `DATABASE_URL` names and either dumps it without the rows of the
 * tables its third argument lists (`dump`) or runs the SQL in that argument (`query`), on stdout. A dump never carries a
 * secret table's rows off the host.
 */
const hostScript = String.raw`
import base64, json, shlex, subprocess, sys, time
from urllib.parse import urlsplit
web, mode = sys.argv[1], sys.argv[2]
def inspect():
    return json.loads(subprocess.check_output(["docker", "service", "inspect", web]))[0]
# A deploy in progress waits here, on the host, so a caller needs no other connection to see how the service stands, and
# the spec is read only once it settles, since a rollback swaps it for the previous one. A state that is not settling,
# such as a failed deploy left paused, goes ahead at once: the caller records it.
def update_state():
    return (inspect().get("UpdateStatus") or {}).get("State", "completed")
settling = ("updating", "rollback_started")
deadline = time.time() + 600
state = update_state()
while state in settling and time.time() < deadline:
    print(f"waiting for {web} ({state})", file=sys.stderr, flush=True)
    time.sleep(10)
    state = update_state()
if state in settling:
    raise SystemExit(f"{web} is still deploying ({state}); try again once it settles")
print(f"web service {web}: {state}", file=sys.stderr, flush=True)
env = dict(item.split("=", 1) for item in inspect()["Spec"]["TaskTemplate"]["ContainerSpec"]["Env"])
if env.get("APP_URL") != "https://praetorium.gg":
    raise SystemExit("Selected service is not the production Praetorium application")
service = urlsplit(env["DATABASE_URL"]).hostname
containers = subprocess.check_output(["docker", "ps", "--filter", "label=com.docker.swarm.service.name=" + service, "--format", "{{.ID}}"], text=True).split()
if not containers:
    raise SystemExit(service + " has no running container")
connection = '-U "$POSTGRES_USER" -d "$POSTGRES_DB"'
if mode == "dump":
    excluded = " ".join("--exclude-table-data=" + shlex.quote('"' + table + '"') for table in json.loads(base64.b64decode(sys.argv[3])))
    command, given = "pg_dump -Fc --no-owner --no-acl " + connection + " " + excluded, None
else:
    command, given = "psql -qAt -v ON_ERROR_STOP=1 " + connection, base64.b64decode(sys.argv[3])
sys.exit(subprocess.run(["docker", "exec", "-i", containers[0], "sh", "-c", command], input=given).returncode)
`

/** Runs `hostScript` over SSH, writing its stdout to `file` and passing its wait and state lines to the console. */
export async function overProductionSsh(mode: 'dump' | 'query', argument: string, file: string) {
  const host = process.env.PRODUCTION_SSH_HOST ?? 'hera'
  const webService = process.env.PRODUCTION_WEB_SERVICE ?? 'praetoriumgg-web-ecmusg'
  if (!/^[a-zA-Z0-9_.@-]+$/.test(host) || host.startsWith('-')) throw new Error('Invalid production SSH host')
  if (!/^[a-z][a-z0-9-]+$/.test(webService)) throw new Error('Invalid production web service')
  const child = spawn(
    'ssh',
    [
      '-o',
      'BatchMode=yes',
      '-o',
      'ConnectTimeout=10',
      '-o',
      'ServerAliveInterval=30',
      host,
      // Base64 keeps the argument clear of the remote shell's quoting.
      `python3 - ${webService} ${mode} ${Buffer.from(argument).toString('base64')}`,
    ],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  )
  let failure = ''
  // A chunk can end mid-line, so the unfinished line waits for the next one.
  let pending = ''
  child.stderr.on('data', (chunk: Buffer) => {
    const text = chunk.toString()
    const lines = (pending + text).split('\n')
    pending = lines.pop()!
    for (const line of lines) if (/^(web service|waiting for) /.test(line)) console.log(line)
    failure = (failure + text).slice(-2_000)
  })
  child.stdin.end(hostScript)
  const exited = new Promise<number | null>((resolve) => child.once('close', resolve))
  await pipeline(child.stdout, createWriteStream(file, { mode: 0o600 }))
  if ((await exited) !== 0) throw new Error(`Production ${mode} failed: ${failure.trim() || 'ssh exited early'}`)
}

/**
 * Replaces this worktree's running development database with the dump, migrates it to this branch, and gives every
 * account the preview password, so any player can be signed in as by their email.
 */
export async function loadProductionCopy(file: string) {
  const preview = await runningLocalDevPreview(await realpath(process.cwd()))
  if (!preview?.ready) throw new Error('Start this worktree with just dev before copying production into it')
  const { DATABASE_URL: url } = z
    .object({ DATABASE_URL: z.string() })
    .parse(JSON.parse(await readFile(path.join(preview.dataDir, 'services.json'), 'utf8')))
  const reset = connect(url)
  try {
    for (const statement of ['DROP SCHEMA IF EXISTS drizzle CASCADE', 'DROP SCHEMA public CASCADE', 'CREATE SCHEMA public'])
      await reset.execute(sql.raw(statement))
  } finally {
    await reset.$client.end({ timeout: 5 })
  }
  // The restore runs in Docker, so it needs no Postgres client tools on this machine.
  const target = new URL(url)
  target.hostname = 'host.docker.internal'
  const restore = spawn(
    'docker',
    [
      'run',
      '--rm',
      '-i',
      '--add-host',
      'host.docker.internal:host-gateway',
      'postgres:19.0-alpine@sha256:cac45fb483caee3668946088a1c0532db89d5285c28dbfeac889b4068296e06f',
      'pg_restore',
      '--no-owner',
      '--no-acl',
      '--exit-on-error',
      `--dbname=${target.href}`,
    ],
    { stdio: ['pipe', 'inherit', 'pipe'] },
  )
  let failure = ''
  restore.stderr.on('data', (chunk: Buffer) => (failure = (failure + chunk.toString()).slice(-2_000)))
  const restored = new Promise<number | null>((resolve) => restore.once('close', resolve))
  await pipeline(createReadStream(file), restore.stdin)
  if ((await restored) !== 0) throw new Error(`Restoring the production copy failed: ${failure.trim()}`)

  const database = await openDatabase(url)
  try {
    await database.update(user).set({ twoFactorEnabled: false })
    const users = await database.select({ id: user.id }).from(user)
    const password = await hashPassword(PREVIEW_PASSWORD)
    const now = new Date()
    for (let start = 0; start < users.length; start += 1_000) {
      await database.insert(account).values(
        users.slice(start, start + 1_000).map(({ id }) => ({
          id: randomUUID(),
          accountId: id,
          providerId: 'credential',
          userId: id,
          password,
          createdAt: now,
          updatedAt: now,
        })),
      )
    }
    console.log(
      `Copied production with ${users.length} accounts. Restart this stack (just dev-restart) so the server reconnects, then sign in\n` +
        `at ${preview.publicUrl} as any player by their email with the preview password from scripts/seedPreview.ts.`,
    )
  } finally {
    await database.$client.end({ timeout: 5 })
  }
}

async function productionCopyMain() {
  const file = path.resolve('data-dev', `production-copy-${randomUUID()}.dump`)
  await mkdir(path.dirname(file), { recursive: true })
  try {
    await overProductionSsh('dump', JSON.stringify(LEFT_OUT_TABLES), file)
    await loadProductionCopy(file)
  } finally {
    await rm(file, { force: true })
  }
}

if (isEntryPoint(import.meta.url)) await productionCopyMain()
