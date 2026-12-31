import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { CAPTURE_VARIABLE, PAGE_ERRORS, VIEWERS, type Capture, type Viewer } from './lib/capture/options'
import { catalogueDataDirectory } from './lib/catalogueFiles'
import { runningLocalDevPreview } from './localDevPreview'

const USAGE = `Usage: just capture [--as ${VIEWERS.join('|')}] [--production] <path>... | --script <file.ts>`
const worktree = realpathSync(path.join(import.meta.dirname, '..'))

function options() {
  const { values, positionals: paths } = parseArgs({
    allowPositionals: true,
    options: { as: { type: 'string' }, script: { type: 'string' }, production: { type: 'boolean', default: false } },
  })
  if (paths.length > 0 === (values.script !== undefined)) throw new Error(USAGE)
  if (values.as !== undefined && !VIEWERS.includes(values.as as Viewer)) throw new Error(USAGE)
  const wrong = paths.find((page) => !page.startsWith('/'))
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

const git = (...args: string[]) => execFileSync('git', args, { cwd: worktree, encoding: 'utf8' }).trim()

function catalogueRevision(directory: string) {
  const summaries = (file: string, read: (json: never) => { summaries?: string }) =>
    read(JSON.parse(readFileSync(file, 'utf8')) as never).summaries?.slice(0, 12)
  const installed = summaries(path.join(directory, 'revision.json'), (revisions) => revisions)
  const pinned = summaries(path.join(worktree, 'catalogue.json'), ({ revisions }: { revisions: object }) => revisions)
  return installed === pinned ? installed : `${installed}, while catalogue.json pins ${pinned}`
}

const { production, ...asked } = options()
const stack = production ? productionStack() : await developmentStack()
const commit = git('rev-parse', 'HEAD')
const started = new Date().toISOString().slice(0, 19).replaceAll(':', '')
mkdirSync(path.join(worktree, 'data-dev/capture'), { recursive: true })
const directory = mkdtempSync(path.join(worktree, 'data-dev/capture', `${started}-${commit.slice(0, 7)}-`))

const facts = [
  `Commit: ${commit}${git('status', '--porcelain') ? ' with uncommitted changes' : ''}`,
  `Catalogue: ${catalogueRevision(stack.CATALOGUE_DIR ?? catalogueDataDirectory())}`,
  `Build: ${production ? 'production' : 'development'}`,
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
if (existsSync(path.join(directory, PAGE_ERRORS))) {
  console.error('Failed: a page threw an error, listed above')
  process.exitCode = 1
}
for (const file of readdirSync(directory).filter((name) => name.endsWith('.png'))) console.log(path.join(directory, file))
