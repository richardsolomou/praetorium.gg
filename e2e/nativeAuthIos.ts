import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { hash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer as createHttpsServer, request as httpsRequest, type Server as HttpsServer } from 'node:https'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { localControlPort } from '../scripts/localDevPreview'
import { localTestEnvironment, reserveLocalPort } from '../scripts/lib/localStack'
import { nativeSignInProof, productOperator, sqlIn, userIdFor } from './storage'
import { parseAppSnapshot } from '../src/contracts/appSnapshot'
import { nativeAuthCallbackUrl } from '../src/contracts/nativeAuth'
import { parseSavedReference } from '../mobile/src/offlineReference'
import { catalogueDataDirectory } from '../scripts/lib/catalogueFiles'

const root = path.join(import.meta.dirname, '..')
const execute = promisify(execFile)
const stackEnvironment = await localTestEnvironment('native-auth-ios', { PLAYWRIGHT_PORT: process.env.NATIVE_AUTH_BACKEND_PORT })
const backendPort = Number(stackEnvironment.PLAYWRIGHT_PORT)
const publicReservation = await reserveLocalPort(Number(process.env.NATIVE_AUTH_PUBLIC_PORT ?? 0))
const publicPort = publicReservation.port
const dataDirectory = stackEnvironment.PLAYWRIGHT_DATA_ROOT
const backendUrl = `http://127.0.0.1:${backendPort}`
const readyUrl = `http://127.0.0.1:${stackEnvironment.PLAYWRIGHT_READY_PORT}/ready`
const publicUrl = `https://localhost:${publicPort}`
const publicHost = new URL(publicUrl).host
const appId = 'gg.praetorium'
const savedGeneration = /^\d+-[\w-]+\.json$/
const fixtureName = 'Native Auth Simulator'
const fixtureEmail = `native-auth-${randomUUID()}@example.test`
const events: string[] = []
const nativeAppVersion = (JSON.parse(readFileSync(path.join(root, 'mobile', 'app.json'), 'utf8')) as { expo: { version: string } }).expo
  .version
const expectedNativeUserAgent = `PraetoriumNative/${nativeAppVersion}`
const tlsDirectory = path.join(root, 'mobile', '.simulator-derived', 'native-auth-e2e', 'tls')
const tlsCertificate = path.join(tlsDirectory, 'localhost.crt')
const tlsKey = path.join(tlsDirectory, 'localhost.key')
let fixtureCookie = ''
let fixtureUserId = ''
const guestDraftJourney = process.env.NATIVE_GUEST_DRAFT_VERIFY === '1'
// LIVE-RUN ONLY (#3742): end the provider session on a lookalike of the callback address.
const lookalikeJourney = process.env.NATIVE_AUTH_LOOKALIKE === '1'
// The guest journey starts as a visitor on Home; the others start at sign-in.
let initialNativeRouteHandled = guestDraftJourney
let expectedAuthenticatedDestination: URL | undefined
let stopStack: (() => Promise<void>) | undefined
let deviceReservation: Awaited<ReturnType<typeof reserveLocalPort>> | undefined
let proxy: HttpsServer | undefined

function isExpectedAuthenticatedDestination(target: URL, withMarker: boolean) {
  if (!expectedAuthenticatedDestination || target.pathname !== expectedAuthenticatedDestination.pathname) return false
  const actual = new URLSearchParams(target.search)
  if (withMarker) actual.delete('__native_auth')
  const expected = new URLSearchParams(expectedAuthenticatedDestination.search)
  actual.sort()
  expected.sort()
  return actual.toString() === expected.toString()
}

function run(command: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd ?? root, env: options.env ?? process.env, stdio: 'inherit' })
    child.once('exit', (code, signal) => {
      if (code === 0) resolve()
      else reject(new Error(`${command} exited with ${code ?? signal}.`))
    })
    child.once('error', reject)
  })
}

async function output(command: string, args: string[]) {
  return (await execute(command, args, { cwd: root })).stdout
}

async function ensureTlsCertificate() {
  if (existsSync(tlsCertificate) && existsSync(tlsKey)) return
  mkdirSync(tlsDirectory, { recursive: true })
  await run('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-sha256',
    '-days',
    '3650',
    '-nodes',
    '-keyout',
    tlsKey,
    '-out',
    tlsCertificate,
    '-subj',
    '/CN=localhost',
    '-addext',
    'subjectAltName=DNS:localhost,IP:127.0.0.1',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
    '-addext',
    'keyUsage=critical,digitalSignature,keyEncipherment,keyCertSign',
  ])
}

function requestPublic(pathname: string, method: string, headers: Record<string, string>, body?: string) {
  return new Promise<{ body: string; headers: IncomingMessage['headers']; status: number }>((resolve, reject) => {
    const request = httpsRequest(
      {
        hostname: '127.0.0.1',
        port: publicPort,
        path: pathname,
        method,
        headers: { ...headers, host: publicHost },
        ca: readFileSync(tlsCertificate),
        servername: 'localhost',
      },
      (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.once('end', () =>
          resolve({ body: Buffer.concat(chunks).toString(), headers: response.headers, status: response.statusCode ?? 502 }),
        )
      },
    )
    request.once('error', reject)
    if (body) request.write(body)
    request.end()
  })
}

/**
 * Which origin signals WKWebView sent with a proof post. The server refuses one that carries no origin, no Fetch Metadata
 * and no same-origin Referer, and browsers on a desktop do not show what the app's WebView sends.
 */
function originSignals(request: IncomingMessage) {
  const { origin, referer } = request.headers
  const named = (value: string | undefined) => (value === undefined ? 'absent' : URL.parse(value)?.origin === publicUrl ? 'same' : value)
  return `origin=${origin === 'null' ? 'null' : named(origin)},site=${request.headers['sec-fetch-site'] ?? 'absent'},referer=${named(referer)}`
}

function forward(request: IncomingMessage, response: ServerResponse) {
  const target = new URL(request.url ?? '/', backendUrl)
  return new Promise<void>((resolve, reject) => {
    const forwarded = httpRequest(
      {
        hostname: '127.0.0.1',
        port: backendPort,
        path: `${target.pathname}${target.search}`,
        method: request.method,
        headers: {
          ...request.headers,
          host: publicHost,
          'x-forwarded-host': publicHost,
          'x-forwarded-proto': 'https',
        },
      },
      (upstream) => {
        const status = upstream.statusCode ?? 502
        const pathname = target.pathname
        if (pathname.endsWith('/native-auth-token/exchange'))
          events.push(`exchange:${status}`, `exchange-signals:${originSignals(request)}`)
        if (pathname.endsWith('/native-auth-token/consume')) events.push(`consume:${status}`, `consume-signals:${originSignals(request)}`)
        if (target.searchParams.has('__native_auth') && isExpectedAuthenticatedDestination(target, true)) {
          events.push(`authenticated-redirect:${status}`)
        }
        if (isExpectedAuthenticatedDestination(target, false) && request.headers.cookie?.includes('session_token')) {
          events.push(`authenticated-reload:${status}`)
        }
        response.writeHead(status, upstream.headers)
        upstream.pipe(response)
        upstream.once('end', resolve)
      },
    )
    forwarded.once('error', reject)
    request.pipe(forwarded)
  })
}

async function nativeAuth(requestUrl: URL, response: ServerResponse) {
  const action = requestUrl.searchParams.get('action')
  const challenge = requestUrl.searchParams.get('challenge')
  const next = requestUrl.searchParams.get('next')
  const provider = requestUrl.searchParams.get('provider')
  const destination = next ? new URL(next, publicUrl) : null
  if (action !== 'sign-in' || !challenge || !destination || destination.origin !== publicUrl || provider !== 'google' || !fixtureCookie) {
    response.writeHead(400).end('Invalid native authentication fixture request.')
    return
  }
  expectedAuthenticatedDestination = destination
  events.push('native-auth-start')
  const exchange = await nativeSignInProof(fixtureUserId, { challenge, next, provider }, dataDirectory)
  const real = nativeAuthCallbackUrl({ action, next, provider, version: 3 }, exchange, challenge)
  const callback = lookalikeJourney ? real.replace('praetorium://auth?', 'praetorium://authx?') : real
  if (lookalikeJourney) events.push(`lookalike-redirect:${new URL(callback).protocol}//${new URL(callback).hostname}`)
  response.writeHead(302, { location: callback, 'cache-control': 'no-store' }).end()
}

async function closeProxy() {
  proxy?.closeAllConnections()
  if (proxy) await new Promise<void>((resolve) => proxy!.close(() => resolve()))
}

function startProxy() {
  proxy = createHttpsServer({ cert: readFileSync(tlsCertificate), key: readFileSync(tlsKey) }, (request, response) => {
    void (async () => {
      const requestUrl = new URL(request.url ?? '/', publicUrl)
      if (request.method === 'GET' && requestUrl.pathname === '/native-auth') {
        await nativeAuth(requestUrl, response)
        return
      }
      const userAgentProducts = request.headers['user-agent']?.split(/\s+/) ?? []
      if (request.method === 'GET' && requestUrl.pathname === '/' && userAgentProducts.includes(expectedNativeUserAgent)) {
        if (initialNativeRouteHandled) {
          await forward(request, response)
          return
        }
        initialNativeRouteHandled = true
        response.writeHead(302, { location: '/sign-in' }).end()
        return
      }
      await forward(request, response)
    })().catch((error: unknown) => {
      console.error(error)
      if (!response.headersSent) response.writeHead(502)
      response.end('Native authentication test proxy failed.')
    })
  })
  return new Promise<void>((resolve, reject) => {
    proxy!.once('error', reject)
    proxy!.listen(publicPort, '127.0.0.1', resolve)
  })
}

async function waitForHealth(stack: ChildProcess) {
  for (let attempt = 0; attempt < 240; attempt += 1) {
    if (stack.exitCode !== null || stack.signalCode !== null) throw new Error('The native test stack stopped before becoming healthy')
    if ((await fetch(readyUrl).catch(() => null))?.ok) return
    await delay(1_000)
  }
  throw new Error('The native authentication test stack did not become healthy.')
}

async function createFixture() {
  const response = await requestPublic(
    '/api/auth/sign-up/email',
    'POST',
    { 'content-type': 'application/json', origin: publicUrl },
    JSON.stringify({ email: fixtureEmail, name: fixtureName, password: 'a-long-enough-password' }),
  )
  if (response.status !== 200) throw new Error(`Fixture account creation returned ${response.status}.`)
  fixtureCookie = (response.headers['set-cookie'] ?? []).map((cookie) => cookie.split(';', 1)[0]).join('; ')
  if (!fixtureCookie) throw new Error('Fixture account creation did not return a session cookie.')

  fixtureUserId = await userIdFor(fixtureEmail, dataDirectory)
  await sqlIn(
    dataDirectory,
  )`INSERT INTO account (id, "accountId", issuer, "providerId", "userId", "createdAt", "updatedAt") VALUES (${randomUUID()}, ${hash('sha256', fixtureEmail)}, 'https://accounts.google.com', 'google', ${fixtureUserId}, now(), now())`
  if (process.env.NATIVE_OFFLINE_VERIFY === '1') await seedSavedApp()
}

async function seedSavedApp(updated = false) {
  const operator = await productOperator(dataDirectory)
  const source = await operator.roster('preview-necrons-cursed-skyshroud')
  if (!source) throw new Error('The native offline roster fixture is missing')
  await operator.saveRoster({
    ...source,
    id: 'native-saved-army',
    userId: fixtureUserId,
    name: updated ? 'Updated native army' : 'Native saved army',
    automaticName: false,
    now: Date.now(),
  })
  const opponentIds = await operator.practiceOpponentIds()
  await operator.createBattle({
    id: updated ? 'native-cache-game-new' : 'native-cache-game',
    token: updated ? 'native-cache-game-new' : 'native-cache-game',
    userId: fixtureUserId,
    opponentIds: opponentIds.slice(0, 1),
    now: Date.now(),
    initialCommands: [
      {
        kind: 'configure-battle',
        limit: 2000,
        missionPackId: null,
        terrainLayoutId: null,
        twistId: null,
        clockLimitMinutes: null,
      },
    ],
  })
}

async function waitForSavedApp(udid: string) {
  const container = (await output('xcrun', ['simctl', 'get_app_container', udid, appId, 'data'])).trim()
  const origin = Array.from(publicUrl, (character) => character.charCodeAt(0).toString(16)).join('')
  const referenceDirectory = path.join(container, 'Documents', 'offline-app', origin)
  const snapshotDirectory = path.join(container, 'Documents', 'app-state', origin)
  for (let attempt = 0; attempt < 180; attempt++) {
    try {
      const latest = readdirSync(snapshotDirectory)
        .filter((name) => savedGeneration.test(name))
        .sort()
        .at(-1)
      const snapshot = latest ? parseAppSnapshot(JSON.parse(readFileSync(path.join(snapshotDirectory, latest), 'utf8'))) : null
      const reference = readdirSync(referenceDirectory).some((name) => {
        if (!savedGeneration.test(name)) return false
        try {
          return Boolean(parseSavedReference(JSON.parse(readFileSync(path.join(referenceDirectory, name), 'utf8'))))
        } catch {
          return false
        }
      })
      if (
        reference &&
        snapshot?.owner === fixtureUserId &&
        JSON.stringify(snapshot).includes('Native saved army') &&
        snapshot.queries.some((query) => query.key[0] === 'saved-roster-page')
      )
        return
    } catch {
      /* The first background save is still in progress. */
    }
    await delay(1_000)
  }
  throw new Error('The application bundle and account data were not saved automatically')
}

async function terminateSavedRenderer(udid: string) {
  const processes = (await output('ps', ['-ax', '-o', 'pid=,ppid=,comm=']))
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/))
    .filter((row) => row !== null)
  const app = processes.find((row) => row[3].includes(`/Devices/${udid}/`) && row[3].endsWith('/Praetorium.app/Praetorium'))
  if (!app) throw new Error('The owned simulator application is not running')
  const renderers = processes.filter((row) => row[2] === app[2] && row[3].endsWith('/com.apple.WebKit.WebContent'))
  if (!renderers.length) throw new Error('The owned simulator has no WebView renderer to terminate')
  for (const row of renderers) process.kill(Number(row[1]), 'SIGKILL')
}

async function bootedSimulator() {
  const devices = JSON.parse(await output('xcrun', ['simctl', 'list', 'devices', 'booted', '--json'])) as {
    devices: Record<string, { udid: string }[]>
  }
  const booted = Object.values(devices.devices).flat()
  const requested = process.env.NATIVE_AUTH_SIMULATOR_UDID
  const udid = requested ? booted.find((device) => device.udid === requested)?.udid : booted.length === 1 ? booted[0].udid : undefined
  if (!udid) throw new Error('Select one booted iOS Simulator with NATIVE_AUTH_SIMULATOR_UDID when more than one is booted.')
  return udid
}

function assertFlow() {
  const expected = ['native-auth-start', 'exchange:302', 'authenticated-redirect:200', 'consume:200', 'authenticated-reload:200']
  let position = -1
  for (const event of expected) {
    position = events.indexOf(event, position + 1)
    if (position < 0) throw new Error(`Native authentication stopped before ${event}. Observed: ${events.join(', ')}`)
  }
}

async function assertPushRegistered() {
  const targets = await (await productOperator(dataDirectory)).pushTargets([fixtureUserId])
  if (targets.length !== 1) throw new Error(`Expected one registered simulator push device, found ${targets.length}.`)
}

async function assertGuestRosterSaved() {
  const rosters = await (await productOperator(dataDirectory)).rostersByUser(fixtureUserId)
  if (rosters.length !== 1) throw new Error(`Expected the guest roster as the account's only roster, found ${rosters.length}.`)
  const picks = JSON.parse(rosters[0].picks) as unknown[]
  if (picks.length !== 2) throw new Error(`Expected the guest roster's two units, found ${picks.length}.`)
}

function skipLocalPostHogUpload(projectFile: string) {
  const project = readFileSync(projectFile, 'utf8')
  const wrapper =
    /`\\"\$NODE_BINARY\\" --print \\"require\('path'\)\.join\(require\('path'\)\.dirname\(require\.resolve\('posthog-react-native'\)\), '\.\.', 'tooling', 'posthog-xcode\.sh'\)\\"` /
  if (!wrapper.test(project)) throw new Error('The PostHog Xcode wrapper was not found in the generated project.')
  writeFileSync(projectFile, project.replace(wrapper, ''))
}

async function main() {
  const udid = await bootedSimulator()
  deviceReservation = await reserveLocalPort(localControlPort(`native-auth-device:${udid}`))
  await ensureTlsCertificate()
  await publicReservation.release()
  await startProxy()
  const stack = spawn(process.execPath, ['--import', 'tsx', 'scripts/localDev.ts'], {
    cwd: root,
    env: {
      ...process.env,
      CATALOGUE_DIR: catalogueDataDirectory(),
      GOOGLE_CLIENT_ID: 'native-auth-simulator',
      GOOGLE_CLIENT_SECRET: 'native-auth-simulator-secret',
      LOCAL_PUBLIC_URL: publicUrl,
      LOCAL_APP_PORT: String(backendPort),
      LOCAL_INTERNAL_PORT: stackEnvironment.PLAYWRIGHT_INTERNAL_PORT,
      LOCAL_POSTGRES_PORT: stackEnvironment.PLAYWRIGHT_POSTGRES_PORT,
      LOCAL_CENTRIFUGO_PORT: stackEnvironment.PLAYWRIGHT_CENTRIFUGO_PORT,
      LOCAL_READY_PORT: stackEnvironment.PLAYWRIGHT_READY_PORT,
      LOCAL_DATA_DIR: dataDirectory,
      LOCAL_TEST_MODE: 'true',
      EXPO_PUSH_ACCESS_TOKEN: 'unused-native-e2e-token',
      NODE_EXTRA_CA_CERTS: tlsCertificate,
    },
    stdio: 'inherit',
  })
  stopStack = async () => {
    if (stack.exitCode !== null || stack.signalCode !== null) return
    const exited = new Promise<void>((resolve) => stack.once('exit', () => resolve()))
    stack.kill('SIGTERM')
    await exited
  }
  await waitForHealth(stack)
  await createFixture()
  await run('xcrun', ['simctl', 'keychain', udid, 'add-root-cert', tlsCertificate])
  const mobile = path.join(root, 'mobile')
  const derived = path.join(mobile, '.simulator-derived', 'native-auth-e2e')
  const app = path.join(derived, 'Build', 'Products', 'Release-iphonesimulator', 'Praetorium.app')
  const buildEnvironment = { ...process.env, EXPO_PUBLIC_NATIVE_AUTH_TEST_APP_URL: publicUrl }
  if (process.env.NATIVE_AUTH_REUSE_BUILD !== '1') {
    await run('pnpm', ['exec', 'expo', 'prebuild', '--platform', 'ios', '--clean'], { cwd: mobile, env: buildEnvironment })
    skipLocalPostHogUpload(path.join(mobile, 'ios', 'Praetorium.xcodeproj', 'project.pbxproj'))
    await run(
      'xcodebuild',
      [
        '-workspace',
        path.join(mobile, 'ios', 'Praetorium.xcworkspace'),
        '-scheme',
        'Praetorium',
        '-configuration',
        'Release',
        '-sdk',
        'iphonesimulator',
        '-destination',
        `platform=iOS Simulator,id=${udid}`,
        '-derivedDataPath',
        derived,
        'ARCHS=arm64',
        'ONLY_ACTIVE_ARCH=YES',
        'build',
      ],
      { env: buildEnvironment },
    )
  }
  await run('codesign', ['--force', '--sign', '-', app])
  await run('xcrun', ['simctl', 'uninstall', udid, appId]).catch(() => undefined)
  await run('xcrun', ['simctl', 'install', udid, app])
  await run('xcrun', ['simctl', 'launch', udid, appId])
  const journey = lookalikeJourney ? 'native-auth-lookalike-ios' : guestDraftJourney ? 'native-guest-draft-ios' : 'native-auth-ios'
  const javaHome = process.env.JAVA_HOME ?? (existsSync('/opt/homebrew/opt/openjdk@21') ? '/opt/homebrew/opt/openjdk@21' : undefined)
  const maestroEnvironment = {
    ...process.env,
    ...(javaHome ? { JAVA_HOME: javaHome, PATH: `${javaHome}/bin:${process.env.PATH ?? ''}` } : {}),
    MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true',
    MAESTRO_CLI_NO_ANALYTICS: 'true',
  }
  const maestro = (flow: string, results: string, options: string[] = []) =>
    run(
      'maestro',
      [
        'test',
        ...options,
        '--udid',
        udid,
        '--test-output-dir',
        path.join(root, 'test-results', results),
        path.join(root, 'e2e', `${flow}.yaml`),
      ],
      { env: maestroEnvironment },
    )
  const relaunch = async () => {
    await run('xcrun', ['simctl', 'terminate', udid, appId])
    await run('xcrun', ['simctl', 'launch', udid, appId])
  }
  await maestro(journey, journey, ['-e', `NATIVE_OFFLINE_VERIFY=${process.env.NATIVE_OFFLINE_VERIFY ?? '0'}`])
  await delay(1_000)
  if (lookalikeJourney) {
    if (!events.includes('native-auth-start') || events.some((event) => event.startsWith('exchange:') || event.startsWith('consume:')))
      throw new Error(`Lookalike journey: expected a start and no exchange or consume. Observed: ${events.join(', ')}`)
    console.log(`LOOKALIKE RESULT: provider session ended on a lookalike; no exchange or consume reached the server: ${events.join(' -> ')}`)
    return
  }
  assertFlow()
  console.log(`Native authentication refreshed without an app restart: ${events.join(' -> ')}`)
  if (guestDraftJourney) {
    await assertGuestRosterSaved()
    console.log("The visitor's unsaved roster survived system-provider sign-in and was saved to the account.")
  } else if (process.env.NATIVE_OFFLINE_VERIFY !== '1') {
    await assertPushRegistered()
    console.log('Simulator notification permission and device registration succeeded.')
  }
  if (process.env.NATIVE_OFFLINE_VERIFY === '1') {
    await maestro('native-offline-save-ios', 'native-offline-ios')
    await waitForSavedApp(udid)
    const offlineProxy = proxy
    await closeProxy()
    proxy = undefined
    await relaunch()
    await maestro('native-offline-read-ios', 'native-offline-ios')
    console.log('Saved reference reopened after a cold launch with the service unreachable.')
    await relaunch()
    await maestro('native-offline-reopen-ios', 'native-offline-ios')
    await terminateSavedRenderer(udid)
    await maestro('native-offline-recovery-ios', 'native-offline-ios')
    console.log('Saved WebView recovered its current rule after renderer termination while disconnected.')
    proxy = offlineProxy
    await new Promise<void>((resolve) => proxy!.listen(publicPort, '127.0.0.1', resolve))
    await maestro('native-offline-sync-ios', 'native-offline-ios')
    const operator = await productOperator(dataDirectory)
    const savedRoster = await operator.roster('native-saved-army')
    const savedBattle = await operator.battleByToken('native-cache-game')
    if (
      savedRoster?.name !== 'Edited native army offline' ||
      !savedBattle?.log.some(
        (entry) => entry.operationId && entry.command.kind === 'attach-roster' && entry.command.roster.id === 'native-saved-army',
      )
    )
      throw new Error('The native offline roster edit and battle command did not sync to the product database')
    console.log('Offline native roster edits and battle commands survived renderer recovery and synced on reconnect.')
    await seedSavedApp(true)
    await maestro('native-offline-resume-ios', 'native-offline-ios')
    console.log('Saved reference revalidated on foreground without navigating away from the current rule.')
  }
}

try {
  await main()
  if (process.env.NATIVE_AUTH_KEEP_STACK === '1') {
    writeFileSync(
      path.join(tlsDirectory, '..', 'preview-owner.json'),
      JSON.stringify({ pid: process.pid, origin: publicUrl, dataDirectory }),
    )
    console.log(`Native preview remains available at ${publicUrl}; stop the owning process ${process.pid} to clean up.`)
    await new Promise<void>((resolve) => {
      process.once('SIGTERM', resolve)
      process.once('SIGINT', resolve)
    })
  }
} catch (error) {
  console.error(`Observed native authentication events: ${events.join(' -> ') || 'none'}`)
  throw error
} finally {
  await stopStack?.()
  await closeProxy()
  await publicReservation.release()
  await deviceReservation?.release()
}
