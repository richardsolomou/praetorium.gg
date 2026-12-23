import { spawn, execFile as execFileCallback } from 'node:child_process'
import { createServer, get, type IncomingMessage, type ServerResponse } from 'node:http'
import { isIP, type Socket } from 'node:net'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import httpProxy from 'http-proxy'
import { databaseUrl, openDatabase, signedUpCount } from '../src/db/database.ts'
import { localPublicObject } from '../src/server/localPublicObject.ts'
import { localObjectStore } from '../src/server/localObjectStore.ts'
import { nodeLifecycle } from './lib/nodeLifecycle.ts'
import { publicAssetsR2Client } from '../src/server/r2Client.ts'
import { isEntryPoint } from './lib/entryPoint.ts'
import { startCatalogueRefresh } from './lib/catalogueRefreshProcess.ts'
import { serveLiveCatalogueAsset } from './lib/liveCatalogueAssets.ts'
import { bucketAssets } from './lib/bucketAssets.ts'
import { startupRemainingMs } from './lib/startupBudget.ts'

const execFile = promisify(execFileCallback)

/**
 * The status of one health request. Not `fetch`: it gives up on response headers after 300 s, and production
 * readiness can hold the first health request longer, which logged a server failure on every start.
 */
function healthStatus(url: string, signal: AbortSignal) {
  return new Promise<number | undefined>((resolve, reject) => {
    get(url, { signal }, (response) => {
      response.resume()
      resolve(response.statusCode)
    }).on('error', reject)
  })
}

function nodeBuildDirectory(environment: NodeJS.ProcessEnv = process.env) {
  return environment.LOCAL_BUILD_DIR ? path.resolve(environment.LOCAL_BUILD_DIR) : fileURLToPath(new URL('../.output', import.meta.url))
}

export function cacheAssetResponse(
  request: Pick<IncomingMessage, 'url' | 'method'>,
  response: Pick<IncomingMessage, 'statusCode' | 'headers'>,
) {
  const pathname = request.url?.split('?')[0] ?? ''
  const policy = pathname === '/logo.svg' || pathname === '/favicon.svg' ? 'public, max-age=86400' : null
  if ((pathname.startsWith('/assets/') || policy) && (response.statusCode ?? 0) >= 400) {
    response.headers['cache-control'] = 'no-store'
  } else if (
    policy &&
    (request.method === 'GET' || request.method === 'HEAD') &&
    (response.statusCode === 200 || response.statusCode === 304) &&
    !response.headers['cache-control'] &&
    !response.headers['set-cookie']
  ) {
    response.headers['cache-control'] = policy
  }
}

/**
 * The edge in front of this server replaces `x-forwarded-for` with its own address, so PostHog (through the ingest
 * proxy), the reference rate limit and the crawler log would see one client. Cloudflare's `cf-connecting-ip` still names
 * the visitor; it goes first, and anything that is not an address is ignored.
 */
export function forwardVisitor(request: Pick<IncomingMessage, 'headers'>) {
  const visitor = request.headers['cf-connecting-ip']
  if (typeof visitor === 'string' && isIP(visitor)) request.headers['x-forwarded-for'] = visitor
}

function send(response: ServerResponse, status: number, body?: Uint8Array) {
  response.writeHead(status, { 'cache-control': 'no-store', ...(body ? { 'content-type': 'application/json' } : {}) })
  response.end(body)
}

/** Returns false when no local object exists, so the caller can let Vite serve a repository file at the same path. */
async function serveLocalObject(request: IncomingMessage, response: ServerResponse, root: string) {
  const url = new URL(request.url ?? '/', 'http://localhost')
  const headers = new Headers()
  if (request.headers['if-none-match']) headers.set('if-none-match', request.headers['if-none-match'])
  const result = await localPublicObject(new Request(url, { method: request.method, headers }), localObjectStore(root))
  if (result.status === 404) return false
  response.writeHead(result.status, Object.fromEntries(result.headers))
  response.end(result.body ? Buffer.from(await result.arrayBuffer()) : undefined)
  return true
}

/**
 * Applies pending migrations before the application serves anything, so `app()` can open its pool synchronously. A
 * preview seeds its own empty database once.
 */
async function migrateAndSeed() {
  const started = performance.now()
  const database = await openDatabase(databaseUrl())
  try {
    if (process.env.PRAETORIUM_SEED_PREVIEW !== 'true') return
    const [counted] = await database.execute<{ players: number }>(signedUpCount)
    if (counted && counted.players > 0) return
    const seed = await execFile(process.execPath, [path.join(nodeBuildDirectory(), 'server/seed-preview.mjs')], {
      env: process.env,
      maxBuffer: 4_000_000,
      timeout: 300_000,
    })
    if (seed.stderr) process.stderr.write(seed.stderr)
    console.error(`Node startup: preview seed completed in ${Math.round(performance.now() - started)}ms`)
  } finally {
    await database.$client.end({ timeout: 5 })
  }
}

/** Prints how long each stage before the application's own took; `src/server/startupTimings.ts` prints the application's. */
function startupLaps() {
  let from = performance.now()
  return (stage: string) => {
    const to = performance.now()
    console.error(`Node startup: ${stage} took ${Math.round(to - from)}ms`)
    from = to
  }
}

async function startNodeServer(lifecycle: ReturnType<typeof nodeLifecycle>) {
  if (process.env.APPLE_PRIVATE_KEY_BASE64) {
    if (process.env.APPLE_PRIVATE_KEY) throw new Error('Configure one Apple private key source')
    process.env.APPLE_PRIVATE_KEY = Buffer.from(process.env.APPLE_PRIVATE_KEY_BASE64, 'base64').toString('utf8')
  }
  const lap = startupLaps()
  if (!process.env.LOCAL_VITE_ORIGIN && process.env.CATALOGUE_RUNTIME_FETCH === 'true') {
    process.env.CATALOGUE_LIVE_DIR = await startCatalogueRefresh(
      nodeBuildDirectory(),
      path.resolve(process.env.DATA_DIR ?? '/data'),
      lifecycle.signal,
      startupRemainingMs(),
      // A preview shows the catalogue its pull request pins, and rebuilding newer ones would take CPU production shares.
      { followUpstream: process.env.PRAETORIUM_SEED_PREVIEW !== 'true' },
    )
    lap('first catalogue')
  }
  await migrateAndSeed()
  lap('migrations')
  if (!publicAssetsR2Client() && process.env.PRAETORIUM_LOCAL_DEV !== 'true' && process.env.PRAETORIUM_SEED_PREVIEW !== 'true') {
    throw new Error('Object storage is required')
  }
  const publicPort = Number(process.env.PORT ?? 3000)
  const internalPort = Number(process.env.NODE_INTERNAL_PORT ?? 3001)
  if (
    !Number.isInteger(publicPort) ||
    publicPort < 1 ||
    publicPort > 65_535 ||
    !Number.isInteger(internalPort) ||
    internalPort < 1 ||
    internalPort > 65_535 ||
    publicPort === internalPort
  )
    throw new Error('Invalid Node server ports')
  const realtime = process.env.CENTRIFUGO_ORIGIN ? new URL(process.env.CENTRIFUGO_ORIGIN) : null
  const viteOrigin = process.env.PRAETORIUM_LOCAL_DEV === 'true' ? process.env.LOCAL_VITE_ORIGIN : undefined
  if (process.env.PRAETORIUM_LOCAL_DEV === 'true' && process.env.LOCAL_TEST_MODE !== 'true' && !viteOrigin) {
    throw new Error('Interactive local development requires Vite. Start it with just dev.')
  }
  lifecycle.signal.throwIfAborted()
  if (!viteOrigin) {
    lifecycle.ownChild(
      spawn(
        process.execPath,
        [
          ...(process.env.LOCAL_SERVER_INSPECT_PORT ? [`--inspect=127.0.0.1:${process.env.LOCAL_SERVER_INSPECT_PORT}`] : []),
          path.join(nodeBuildDirectory(), 'server/index.mjs'),
        ],
        {
          env: { ...process.env, NITRO_PORT: String(internalPort), NITRO_HOST: '127.0.0.1' },
          stdio: 'inherit',
        },
      ),
    )
  }
  const appOrigin = viteOrigin ?? `http://127.0.0.1:${internalPort}`
  const started = performance.now()
  const readinessSignal = AbortSignal.any([lifecycle.signal, AbortSignal.timeout(startupRemainingMs())])
  // A production build can hold readiness for minutes, and each health request waits for it in silence.
  const progress = setInterval(
    () =>
      console.error(`Node startup: still waiting for application readiness after ${Math.round((performance.now() - started) / 1_000)}s`),
    60_000,
  )
  let ready = false
  while (!readinessSignal.aborted) {
    try {
      if ((await healthStatus(`${appOrigin}/api/health`, readinessSignal)) === 200) {
        ready = true
        break
      }
    } catch {
      // The application is still warming its catalogue.
    }
    await delay(200, undefined, { signal: readinessSignal }).catch(() => {})
  }
  clearInterval(progress)
  lifecycle.signal.throwIfAborted()
  if (!ready) throw new Error('Node server did not become healthy')
  console.error(`Node startup: application readiness completed in ${Math.round(performance.now() - started)}ms`)
  const proxy = httpProxy.createProxyServer({ changeOrigin: false, xfwd: true })
  proxy.on('proxyRes', (proxyResponse, request) => cacheAssetResponse(request, proxyResponse))
  const appError = (_error: Error, _request: IncomingMessage, response: ServerResponse | Socket) => {
    if ('writeHead' in response && !response.headersSent) send(response, 502)
    else response.destroy()
  }
  const storage = viteOrigin ? null : publicAssetsR2Client()
  const otherReleaseAsset =
    storage &&
    bucketAssets(path.join(nodeBuildDirectory(), 'public/assets'), {
      base: storage.base,
      fetch: (url, init) => storage.client.fetch(url, init),
    })
  const server = createServer((request, response) => {
    forwardVisitor(request)
    if (process.env.CATALOGUE_LIVE_DIR && serveLiveCatalogueAsset(request, response, process.env.CATALOGUE_LIVE_DIR)) return
    if (otherReleaseAsset?.(request, response, () => proxy.web(request, response, { target: appOrigin }, appError))) return
    if (
      process.env.PRAETORIUM_LOCAL_DEV === 'true' &&
      ['/praetorium/', '/catalogue/', '/avatars/'].some((prefix) => request.url?.startsWith(prefix))
    ) {
      void serveLocalObject(request, response, process.env.LOCAL_OBJECT_DIR!)
        .then((served) => served || proxy.web(request, response, { target: appOrigin }, appError))
        .catch((error: unknown) => appError(error as Error, request, response))
      return
    }
    proxy.web(request, response, { target: appOrigin }, appError)
  })
  lifecycle.ownServer(server, proxy)
  lifecycle.signal.throwIfAborted()
  server.on('upgrade', (request, socket, head) => {
    // Production routes /connection/ to Centrifugo at the edge; local stacks have no edge, so this server forwards it.
    if (realtime && request.url?.startsWith('/connection/')) {
      delete request.headers.cookie
      proxy.ws(request, socket, head, { target: realtime.origin.replace(/^http/, 'ws'), changeOrigin: true }, appError)
    } else if (
      viteOrigin &&
      ['vite-hmr', 'vite-ping'].some((protocol) => request.headers['sec-websocket-protocol']?.split(',').includes(protocol))
    ) {
      proxy.ws(request, socket, head, { target: viteOrigin, changeOrigin: true }, appError)
    } else {
      socket.destroy()
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(publicPort, '0.0.0.0', resolve)
  })
  console.log(`Node server ready on port ${publicPort}`)
}

if (isEntryPoint(import.meta.url)) {
  const lifecycle = nodeLifecycle()
  const shutdown = () => {
    void lifecycle.stop()
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)

  try {
    await startNodeServer(lifecycle)
    await lifecycle.finished
    process.exit(lifecycle.failure ? 1 : 0)
  } catch (error) {
    if (!lifecycle.signal.aborted || lifecycle.failure) {
      console.error(lifecycle.failure ?? error)
      process.exitCode = 1
    }
    await lifecycle.stop()
    process.exit(process.exitCode ?? 0)
  }
}
