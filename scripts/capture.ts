import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { CAPTURE_VARIABLE, FAILURES, SIZES, sizeName, VIEWERS, type Capture, type Viewer } from './lib/capture/options'
import { catalogueDataDirectory } from './lib/catalogueFiles'
import { CATALOGUE_STATES, preparedCatalogue } from './lib/cataloguePin'
import { localDevPreviewFile, runningLocalDevPreview } from './localDevPreview'

const USAGE = `Usage: just capture [--as ${VIEWERS.join('|')}] [--production] <path>... | --script <file.ts>`
const worktree = realpathSync(path.join(import.meta.dirname, '..'))

function options() {
  const { values, positionals: paths } = parseArgs({
    allowPositionals: true,
    options: { as: { type: 'string' }, script: { type: 'string' }, production: { type: 'boolean', default: false } },
  })
  if (paths.length > 0 === (values.script !== undefined)) throw new Error(USAGE)
  if (values.as !== undefined && !VIEWERS.includes(values.as as Viewer)) throw new Error(USAGE)
  const wrong = paths.find((page) => !/^\/(?!\/)/.test(page))
  if (wrong !== undefined) throw new Error(`${wrong} is not a path on the site, such as /factions`)
  const script = values.script && path.resolve(values.script)
  if (script && !existsSync(script)) throw new Error(`No script at ${script}`)
  return { paths, script, as: values.as as Viewer | undefined, production: values.production }
}

const runScript = (script: string, ...args: string[]) =>
  execFileSync(process.execPath, ['--import', 'tsx', path.join(import.meta.dirname, script), ...args], { cwd: worktree, stdio: 'inherit' })

/** What `e2e/stackEnv.ts` reads, so the browser tests' helpers reach this worktree's own running preview. */
async function developmentStack() {
  runScript('dev.ts')
  const preview = await runningLocalDevPreview(worktree)
  if (!preview?.ready) throw new Error('The development server stopped; read data-dev/dev.log')
  return {
    PLAYWRIGHT_PORT: String(preview.appPort),
    PLAYWRIGHT_INTERNAL_PORT: String(preview.internalPort),
    PLAYWRIGHT_POSTGRES_PORT: String(preview.postgresPort),
    PLAYWRIGHT_CENTRIFUGO_PORT: String(preview.centrifugoPort),
    PLAYWRIGHT_READY_PORT: String(preview.controlPort),
    PLAYWRIGHT_DATA_ROOT: preview.dataDir,
    CATALOGUE_DIR: preview.catalogueDir,
  }
}

/** Playwright starts the stack itself, as it does for the browser tests, and stops it at the end. */
function productionStack(): NodeJS.ProcessEnv {
  if (!existsSync(catalogueDataDirectory())) runScript('syncCatalogue.ts', '--prepare')
  return {}
}

const git = (...args: string[]) => execFileSync('git', args, { cwd: worktree, encoding: 'utf8', maxBuffer: Infinity }).trim()
/** By when each file last changed, new ones and `extra` included, so an edit made and undone counts too. */
function checkout(extra: readonly string[]) {
  const files = [...git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean), ...extra]
  const changed = files.map((file) => [file, statSync(path.resolve(worktree, file), { throwIfNoEntry: false })?.mtimeMs])
  return hash('sha256', JSON.stringify([git('rev-parse', 'HEAD'), changed]))
}

async function catalogue(directory: string) {
  const { summaries } = JSON.parse(readFileSync(path.join(directory, 'revision.json'), 'utf8')) as { summaries: string }
  return `${summaries.slice(0, 12)} (${CATALOGUE_STATES[await preparedCatalogue(worktree, directory).state()]})`
}

/** Vite reloads most code, but the running app keeps its catalogue and whatever else `globalSingleton` holds. */
function developmentBuild(directory: string) {
  const started = statSync(localDevPreviewFile(worktree)).mtimeMs
  const kept = git('ls-files', 'src/server', 'src/core', 'src/shared', 'src/db', ':!*.test.ts').split('\n')
  const newer = [...kept.map((file) => path.join(worktree, file)), directory, path.join(directory, 'revision.json')].find(
    (file) => existsSync(file) && lstatSync(file).mtimeMs > started,
  )
  return newer
    ? `development, started before ${path.relative(worktree, newer)} changed: just dev-restart if the server keeps it`
    : 'development'
}

const { production, ...asked } = options()
const stack = production ? productionStack() : await developmentStack()
const catalogueDirectory = path.resolve(stack.CATALOGUE_DIR ?? catalogueDataDirectory())
const commit = git('rev-parse', 'HEAD')
const shown = [path.join(catalogueDirectory, 'revision.json'), ...(asked.script ? [asked.script] : [])]
const before = checkout(shown)
const started = new Date().toISOString().slice(0, 19).replaceAll(':', '')
mkdirSync(path.join(worktree, 'data-dev/capture'), { recursive: true })
const directory = mkdtempSync(path.join(worktree, 'data-dev/capture', `${started}-${commit.slice(0, 7)}-`))

const facts = [
  `Commit: ${commit}${git('status', '--porcelain') ? ' with uncommitted changes' : ''}`,
  `Catalogue: ${await catalogue(catalogueDirectory)}`,
  `Build: ${production ? 'production' : developmentBuild(catalogueDirectory)}`,
  `Seen by: ${asked.as ?? 'a visitor'}`,
  `Captured: ${asked.script ? path.relative(worktree, asked.script) : asked.paths.join(' ')}`,
].join('\n')
writeFileSync(path.join(directory, 'capture.txt'), `${facts}\n`)
console.log(facts)

try {
  execFileSync('pnpm', ['exec', 'playwright', 'test', '--config', 'scripts/lib/capture/playwright.config.ts'], {
    cwd: worktree,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...stack,
      [CAPTURE_VARIABLE]: JSON.stringify({ ...asked, production, directory } satisfies Capture),
      // The browser tests drop every blur to save time, which would show in a picture.
      DOCS_SCREENSHOTS: '1',
    },
  })
} catch {
  // Playwright has printed what failed.
  process.exitCode = 1
}
const pictures = readdirSync(directory).filter((name) => name.endsWith('.png'))
const failures = new Set(
  existsSync(path.join(directory, FAILURES)) ? readFileSync(path.join(directory, FAILURES), 'utf8').trim().split('\n') : [],
)
for (const size of SIZES.map(sizeName)) if (!pictures.some((name) => name.endsWith(`-${size}.png`))) failures.add(`${size} has no picture`)
if (checkout(shown) !== before) failures.add(`the checkout changed during the capture, so the pictures may not show ${commit.slice(0, 9)}`)
for (const file of pictures) console.log(path.join(directory, file))
if (failures.size) {
  console.error(`Failed:\n${[...failures].map((failure) => `- ${failure}`).join('\n')}`)
  process.exitCode = 1
}
