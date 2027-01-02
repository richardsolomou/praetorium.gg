import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { localTestEnvironment } from '../scripts/lib/localStack'
import { root, run, startNativeStack } from './nativeStack'

// The port the emulator sees, which `adb reverse` maps to this run's server, so one build serves every run.
const DEVICE_PORT = 4173
const publicUrl = `http://localhost:${DEVICE_PORT}`
const appId = 'gg.praetorium'
const android = path.join(root, 'mobile', 'android')
const execute = promisify(execFile)

const adb = (...args: string[]) => run('adb', args)
const shell = async (command: string) => (await execute('adb', ['shell', command])).stdout

/** A release build, as only its minified page and its HTML loading match what players install. */
async function buildApp() {
  const environment = { ...process.env, EXPO_PUBLIC_APP_URL: publicUrl, POSTHOG_CLI_DRY_RUN: 'true' }
  await run('pnpm', ['exec', 'expo', 'prebuild', '--clean', '--platform', 'android', '--no-install'], {
    cwd: path.join(root, 'mobile'),
    env: environment,
  })
  // A release build refuses plain HTTP, which the local server speaks.
  const manifestFile = path.join(android, 'app/src/main/AndroidManifest.xml')
  const manifest = await readFile(manifestFile, 'utf8')
  const allowed = manifest.replace('<application ', '<application android:usesCleartextTraffic="true" ')
  if (allowed === manifest) throw new Error('The generated Android manifest has no application to allow plain HTTP for')
  await writeFile(manifestFile, allowed)
  const abi = process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64'
  await run('./gradlew', [':app:assembleRelease', '--no-daemon', `-PreactNativeArchitectures=${abi}`], { cwd: android, env: environment })
}

/** A busy emulator drops a connection now and then, and `adb root` restarts the service that answers, so this tries again. */
async function connect(serverPort: string) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      // Root reads the app's own storage, where the saved copy lands. Becoming root drops forwarded ports, so it comes first.
      await adb('root')
      await adb('wait-for-device')
      await adb('reverse', `tcp:${DEVICE_PORT}`, `tcp:${serverPort}`)
      return
    } catch (error) {
      if (attempt === 10) throw error
      await delay(2_000)
    }
  }
}

async function waitForSavedApp() {
  const origin = Array.from(publicUrl, (character) => character.charCodeAt(0).toString(16)).join('')
  for (let attempt = 0; attempt < 180; attempt += 1) {
    if (/^\d+-[\w-]+\.json$/m.test(await shell(`ls /data/data/${appId}/files/offline-app/${origin} 2>/dev/null || true`))) return
    await delay(1_000)
  }
  throw new Error('The app did not save its offline copy')
}

const maestro = (flow: string) =>
  run(
    'maestro',
    ['test', '--test-output-dir', path.join(root, 'test-results/native-offline-android'), path.join(root, 'e2e', `${flow}.yaml`)],
    {
      env: { ...process.env, MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true', MAESTRO_CLI_NO_ANALYTICS: 'true' },
    },
  )

async function openOffline() {
  const ports = await localTestEnvironment('native-offline-android')
  const stack = startNativeStack(ports, { LOCAL_PUBLIC_URL: publicUrl })
  try {
    await stack.healthy
    await connect(ports.PLAYWRIGHT_PORT)
    await adb('install', '-r', path.join(android, 'app/build/outputs/apk/release/app-release.apk'))
    await shell(`pm clear ${appId}`)
    await maestro('native-offline-save-android')
    await waitForSavedApp()
    await adb('reverse', '--remove', `tcp:${DEVICE_PORT}`)
    await shell('cmd connectivity airplane-mode enable')
    await maestro('native-offline-open-android')
    console.log('The saved app opened from a cold start with no connection.')
  } finally {
    await shell('cmd connectivity airplane-mode disable').catch(() => undefined)
    await stack.stop()
  }
}

const step = process.argv[2]
if (step !== 'open') await buildApp()
if (step !== 'build') await openOffline()
