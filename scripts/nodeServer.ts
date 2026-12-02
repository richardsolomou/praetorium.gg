import { spawn, execFile as execFileCallback } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { isIP, type Socket } from 'node:net'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import httpProxy from 'http-proxy'
import { backupAuthSqlite, importAuthSqlite, migrateAuthSqlite } from './nodeAuthSqlite.ts'
import { localPublicObject } from '../src/server/localPublicObject.ts'
import { localObjectStore } from '../src/server/localObjectStore.ts'
import { nodeLifecycle } from './lib/nodeLifecycle.ts'
import { publicAssetsR2Client } from '../src/server/r2Client.ts'
import { isEntryPoint } from './lib/entryPoint.ts'
import { isSpacetimeInternalHost } from './lib/spacetimeInternalHost.ts'
import { startCatalogueRefresh } from './lib/catalogueRefreshProcess.ts'
import { serveLiveCatalogueAsset } from './lib/liveCatalogueAssets.ts'
import { bucketAssets } from './lib/bucketAssets.ts'
import { startupRemainingMs } from './lib/startupBudget.ts'

const execFile = promisify(execFileCallback)

function nodeBuildDirectory(environment: NodeJS.ProcessEnv = process.env) {
  return environment.LOCAL_BUILD_DIR ? path.resolve(environment.LOCAL_BUILD_DIR) : fileURLToPath(new URL('../.output', import.meta.url))
}

type SpacetimeRoute = 'identity' | 'exchange' | 'subscribe' | 'method-not-allowed' | null

export function spacetimeRoute(request: Pick<IncomingMessage, 'url' | 'method' | 'headers'>, database: string): SpacetimeRoute {
  if (!request.url?.startsWith('/') || request.url.startsWith('//') || request.url.length > 4_096) return null
  const pathname = new URL(request.url, 'http://localhost').pathname
  if (pathname === '/spacetime/v1/identity' && request.method === 'POST') return 'identity'
  if (pathname === '/spacetime/v1/identity/websocket-token' && request.method === 'POST') return 'exchange'
  // Some crawler renderers resend the token POST as a GET; a distinct status keeps that apart from an upstream 403 or 404.
  if (pathname === '/spacetime/v1/identity' || pathname === '/spacetime/v1/identity/websocket-token') return 'method-not-allowed'
  if (
    pathname === `/spacetime/v1/database/${database}/subscribe` &&
    request.method === 'GET' &&
    request.headers.upgrade?.toLowerCase() === 'websocket'
  )
    return 'subscribe'
  return null
}

export function spacetimeOrigin(environment: NodeJS.ProcessEnv) {
  const upstream = new URL(environment.SPACETIME_URL ?? '')
  const internal =
    isSpacetimeInternalHost(environment.SPACETIME_INTERNAL_HOST ?? '') && upstream.hostname === environment.SPACETIME_INTERNAL_HOST
  const loopback = ['localhost', '127.0.0.1'].includes(upstream.hostname)
  if (
    (upstream.protocol !== 'https:' && !(upstream.protocol === 'http:' && (internal || loopback))) ||
    upstream.pathname !== '/' ||
    upstream.username ||
    upstream.password ||
    upstream.search ||
    upstream.hash
  )
    throw new Error('Invalid SpacetimeDB proxy origin')
  return upstream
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

async function requestBody(request: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk)
    size += bytes.length
    if (size > 4_096) return null
    chunks.push(bytes)
  }
  return Buffer.concat(chunks)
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

async function proxySpacetimeHttp(request: IncomingMessage, response: ServerResponse, route: 'identity' | 'exchange', upstream: URL) {
  if (route === 'exchange' && !request.headers.authorization?.startsWith('Bearer ')) return send(response, 401)
  if (Number(request.headers['content-length'] ?? 0) > 4_096) return send(response, 413)
  const body = await requestBody(request)
  if (!body) return send(response, 413)
  const target = new URL(request.url!.slice('/spacetime'.length), upstream)
  const headers = new Headers()
  if (route === 'exchange') headers.set('authorization', request.headers.authorization!)
  headers.set('content-type', request.headers['content-type'] ?? 'application/json')
  if (process.env.SPACETIME_ACCESS_CLIENT_ID && process.env.SPACETIME_ACCESS_CLIENT_SECRET) {
    headers.set('CF-Access-Client-Id', process.env.SPACETIME_ACCESS_CLIENT_ID)
    headers.set('CF-Access-Client-Secret', process.env.SPACETIME_ACCESS_CLIENT_SECRET)
  }
  try {
    const result = await fetch(target, { method: 'POST', headers, body, signal: AbortSignal.timeout(10_000), redirect: 'manual' })
    send(response, result.status, new Uint8Array(await result.arrayBuffer()))
  } catch {
    send(response, 502)
  }
}

async function startNodeServer(lifecycle: ReturnType<typeof nodeLifecycle>) {
  if (process.env.APPLE_PRIVATE_KEY_BASE64) {
    if (process.env.APPLE_PRIVATE_KEY) throw new Error('Configure one Apple private key source')
    process.env.APPLE_PRIVATE_KEY = Buffer.from(process.env.APPLE_PRIVATE_KEY_BASE64, 'base64').toString('utf8')
  }
  const authPath = process.env.AUTH_SQLITE_PATH
  if (!authPath || !path.isAbsolute(authPath)) throw new Error('AUTH_SQLITE_PATH must be absolute')
  if (!process.env.LOCAL_VITE_ORIGIN && process.env.CATALOGUE_RUNTIME_FETCH === 'true') {
    process.env.CATALOGUE_LIVE_DIR = await startCatalogueRefresh(
      nodeBuildDirectory(),
      path.resolve(process.env.DATA_DIR ?? '/data'),
      lifecycle.signal,
      startupRemainingMs(),
      // A preview shows the catalogue its pull request pins, and rebuilding newer ones would take CPU production shares.
      { followUpstream: process.env.PRAETORIUM_SEED_PREVIEW !== 'true' },
    )
  }
  if (!existsSync(authPath) && process.env.AUTH_INITIALIZE_EMPTY === 'true') {
    const migration = fileURLToPath(new URL('../drizzle-auth/0000_curly_gambit.sql', import.meta.url))
    if (process.env.PRAETORIUM_SEED_PREVIEW === 'true') {
      const started = performance.now()
      const temporary = `${authPath}.${randomUUID()}.seed`
      try {
        await importAuthSqlite(migration, temporary)
        const seed = await execFile(process.execPath, [path.join(nodeBuildDirectory(), 'server/seed-preview.mjs')], {
          env: { ...process.env, AUTH_SQLITE_PATH: temporary },
          maxBuffer: 4_000_000,
          // Room for a seed that starts over when SpacetimeDB can't confirm a write.
          timeout: 300_000,
        })
        if (seed.stderr) process.stderr.write(seed.stderr)
        await backupAuthSqlite(temporary, authPath)
        console.error(`Node startup: preview seed completed in ${Math.round(performance.now() - started)}ms`)
      } finally {
        await Promise.all([temporary, `${temporary}-wal`, `${temporary}-shm`].map((file) => rm(file, { force: true })))
      }
    } else {
      await importAuthSqlite(migration, authPath)
    }
  }
  if (!existsSync(authPath)) throw new Error('Auth SQLite file is missing')
  migrateAuthSqlite(authPath)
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
  const database = process.env.SPACETIME_DATABASE ?? ''
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(database)) throw new Error('Invalid SpacetimeDB database')
  const upstream = spacetimeOrigin(process.env)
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
      const response = await fetch(`${appOrigin}/api/health`, { signal: readinessSignal })
      if (response.ok) {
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
  proxy.on('proxyReqWs', (upstreamRequest, request) => {
    if (!request.url?.startsWith(`/v1/database/${database}/subscribe`)) return
    if (process.env.SPACETIME_ACCESS_CLIENT_ID && process.env.SPACETIME_ACCESS_CLIENT_SECRET) {
      upstreamRequest.setHeader('CF-Access-Client-Id', process.env.SPACETIME_ACCESS_CLIENT_ID)
      upstreamRequest.setHeader('CF-Access-Client-Secret', process.env.SPACETIME_ACCESS_CLIENT_SECRET)
    }
  })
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
    if (request.url?.startsWith('/spacetime/')) {
      const route = spacetimeRoute(request, database)
      if (route === 'identity' || route === 'exchange') {
        void proxySpacetimeHttp(request, response, route, upstream)
        return
      }
      send(response, route === 'method-not-allowed' ? 405 : 404)
      return
    }
    proxy.web(request, response, { target: appOrigin }, appError)
  })
  lifecycle.ownServer(server, proxy)
  lifecycle.signal.throwIfAborted()
  server.on('upgrade', (request, socket, head) => {
    if (spacetimeRoute(request, database) === 'subscribe') {
      delete request.headers.cookie
      delete request.headers['cf-access-client-id']
      delete request.headers['cf-access-client-secret']
      request.url = request.url!.slice('/spacetime'.length)
      proxy.ws(request, socket, head, { target: upstream.origin.replace(/^http/, 'ws'), changeOrigin: true }, appError)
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
