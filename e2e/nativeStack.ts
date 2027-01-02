import { spawn } from 'node:child_process'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { catalogueDataDirectory } from '../scripts/lib/catalogueFiles'
import type { localTestEnvironment } from '../scripts/lib/localStack'

export const root = path.join(import.meta.dirname, '..')

export function run(command: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd ?? root, env: options.env ?? process.env, stdio: 'inherit' })
    child.once('exit', (code, signal) => {
      if (code === 0) resolve()
      else reject(new Error(`${command} exited with ${code ?? signal}.`))
    })
    child.once('error', reject)
  })
}

/** The production browser-test stack, for an installed app to open. */
export function startNativeStack(
  ports: Awaited<ReturnType<typeof localTestEnvironment>>,
  environment: NodeJS.ProcessEnv & { LOCAL_PUBLIC_URL: string },
) {
  const stack = spawn(process.execPath, ['--import', 'tsx', 'scripts/localDev.ts'], {
    cwd: root,
    env: {
      ...process.env,
      CATALOGUE_DIR: catalogueDataDirectory(),
      LOCAL_APP_PORT: ports.PLAYWRIGHT_PORT,
      LOCAL_INTERNAL_PORT: ports.PLAYWRIGHT_INTERNAL_PORT,
      LOCAL_POSTGRES_PORT: ports.PLAYWRIGHT_POSTGRES_PORT,
      LOCAL_CENTRIFUGO_PORT: ports.PLAYWRIGHT_CENTRIFUGO_PORT,
      LOCAL_READY_PORT: ports.PLAYWRIGHT_READY_PORT,
      LOCAL_DATA_DIR: ports.PLAYWRIGHT_DATA_ROOT,
      LOCAL_TEST_MODE: 'true',
      EXPO_PUSH_ACCESS_TOKEN: 'unused-native-e2e-token',
      ...environment,
    },
    stdio: 'inherit',
  })
  const stopped = () => stack.exitCode !== null || stack.signalCode !== null
  const waitForHealth = async () => {
    for (let attempt = 0; attempt < 240; attempt += 1) {
      if (stopped()) throw new Error('The native test stack stopped before becoming healthy')
      if ((await fetch(`http://127.0.0.1:${ports.PLAYWRIGHT_READY_PORT}/ready`).catch(() => null))?.ok) return
      await delay(1_000)
    }
    throw new Error('The native test stack did not become healthy.')
  }
  return {
    healthy: waitForHealth(),
    stop: async () => {
      if (stopped()) return
      const exited = new Promise<void>((resolve) => stack.once('exit', () => resolve()))
      stack.kill('SIGTERM')
      await exited
    },
  }
}
