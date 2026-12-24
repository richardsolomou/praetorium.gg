// Runs with Node's own type stripping (`node scripts/realtime.ts`), so it imports only Node built-ins and uses erasable syntax.
import { spawn } from 'node:child_process'
import path from 'node:path'

/** The one Centrifugo pin: local stacks, CI and the production service all run this image. */
export const centrifugoImage = 'centrifugo/centrifugo:v6.10.3@sha256:33fdbbce7d195dde316cbde17bc1d2a17b9e345de82799d1ec3c2bb8916e3803'
export const centrifugoPort = 8000

// Each publication names only what itself changed, so a client that was away needs every one it missed: a reconnect replays
// them, and a page asks for those since it was rendered (`allow_history_for_subscriber`). A gap longer than this history
// fails to recover, and the client refetches everything.
const recovered = {
  history_size: 100,
  history_ttl: '5m',
  force_recovery: true,
  force_recovery_mode: 'stream',
  allow_history_for_subscriber: true,
}
const namespaces = ['user', 'admin', 'public', 'battle'].map((name) => ({
  name,
  ...recovered,
  // A visitor's connection has no user, and follows only the public channels.
  ...(name === 'public' ? { allow_history_for_anonymous: true } : {}),
}))

/**
 * Centrifugo's whole configuration, as environment variables so a Dokploy service needs no config file. `REALTIME_SECRET`
 * signs connection and subscription tokens and is the server API key; `allowedOrigins` is space-separated and compared exactly.
 */
export function centrifugoEnvironment(secret: string, allowedOrigins: string): Record<string, string> {
  return {
    CENTRIFUGO_HTTP_API_KEY: secret,
    CENTRIFUGO_CLIENT_TOKEN_HMAC_SECRET_KEY: secret,
    CENTRIFUGO_CLIENT_SUBSCRIPTION_TOKEN_ENABLED: 'true',
    CENTRIFUGO_CLIENT_SUBSCRIPTION_TOKEN_HMAC_SECRET_KEY: secret,
    CENTRIFUGO_CLIENT_ALLOWED_ORIGINS: allowedOrigins,
    CENTRIFUGO_CHANNEL_NAMESPACES: JSON.stringify(namespaces),
    CENTRIFUGO_HEALTH_ENABLED: 'true',
  }
}

/** `APP_URL`'s origin and, on loopback, the other loopback name, since a local stack answers on both. */
export function developmentOrigins(appUrl: string | undefined) {
  const origin = new URL(appUrl?.trim() || 'http://localhost:3000')
  const origins = [origin.origin]
  const other = origin.hostname === 'localhost' ? '127.0.0.1' : origin.hostname === '127.0.0.1' ? 'localhost' : undefined
  if (other) origins.push(`${origin.protocol}//${other}${origin.port ? `:${origin.port}` : ''}`)
  return origins.join(' ')
}

/**
 * `docker run` arguments for the pinned Centrifugo, published on loopback at `REALTIME_PORT` (8000 by default). The app
 * needs the same `REALTIME_SECRET` and `REALTIME_API_URL=http://127.0.0.1:<port>/api`.
 */
export function developmentArguments(environment: NodeJS.ProcessEnv, directory: string) {
  const secret = environment.REALTIME_SECRET?.trim()
  if (!secret) throw new Error('REALTIME_SECRET is required')
  const settings = centrifugoEnvironment(secret, developmentOrigins(environment.APP_URL))
  return [
    'run',
    '--rm',
    '--name',
    `${path.basename(directory)}-realtime`,
    '-p',
    `127.0.0.1:${environment.REALTIME_PORT?.trim() || centrifugoPort}:${centrifugoPort}`,
    ...Object.entries(settings).flatMap(([name, value]) => ['-e', `${name}=${value}`]),
    centrifugoImage,
    'centrifugo',
  ]
}

if (import.meta.main) {
  if (process.argv[2] !== 'dev') {
    console.error('usage: node scripts/realtime.ts dev')
    process.exitCode = 2
  } else {
    const child = spawn('docker', developmentArguments(process.env, process.cwd()), { stdio: 'inherit' })
    child.once('error', (error) => {
      console.error((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'Docker is required to run Centrifugo in development' : error)
      process.exitCode = 1
    })
    child.once('exit', (code) => (process.exitCode = code ?? 1))
  }
}
