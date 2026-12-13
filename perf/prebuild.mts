// Builds the browser-test production bundle into the worktree's e2e build cache, as scripts/localDev.ts would.
import { spawn } from 'node:child_process'
import path from 'node:path'
const worktree = process.cwd()
const { browserTestBuildEnvironment, ensureBrowserTestBuild } = await import(path.join(worktree, 'scripts/lib/browserTestBuild.ts'))
const root = path.resolve(process.argv[2]!)
const buildDir = path.join(root, 'build')
const catalogue = path.resolve('catalogue-data')
const env = browserTestBuildEnvironment({ ...process.env, LOCAL_BUILD_DIR: buildDir, CATALOGUE_DIR: catalogue, AUTH_RATE_LIMIT: 'off', CATALOGUE_UPDATE_MODE: 'off', LOCAL_TEST_MODE: 'true' })
const result = await ensureBrowserTestBuild(worktree, catalogue, env, buildDir, path.join(worktree, 'data-dev/e2e-build'), () =>
  new Promise<void>((resolve, reject) => {
    const child = spawn('pnpm', ['build'], { env, stdio: 'inherit' })
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`build exited ${code}`))))
  }))
console.log('prebuild', result)
