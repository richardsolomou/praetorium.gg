import { execFile, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LANES } from './testedLanes'

const repository = 'owner/app'
const script = path.join(import.meta.dirname, 'testedLanes.ts')
const testedSha = 'a'.repeat(40)

let directory: string
let root: string
let base: string
let head: string
let tree: string
let server: http.Server
/** What GitHub answers, by the path under the repository without its query. */
let answers: Record<string, unknown>

const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd: root,
    encoding: 'utf8',
  }).trim()
function commit(file: string) {
  fs.writeFileSync(path.join(root, file), file)
  git('add', '.')
  git('commit', '--quiet', '-m', file)
  return git('rev-parse', 'HEAD')
}

const passedRun = () => ({
  id: 7,
  path: '.github/workflows/ci.yml',
  event: 'pull_request',
  conclusion: 'success',
  head_sha: head,
  head_repository: { full_name: repository },
  actor: { login: 'owner' },
  referenced_workflows: [
    { path: `${repository}/.github/workflows/ci-scope.yml@${testedSha}`, sha: testedSha, ref: 'refs/pull/1/merge' },
    { path: `${repository}/.github/workflows/ci-unit.yml@${testedSha}`, sha: testedSha, ref: 'refs/pull/1/merge' },
  ],
})
const listRun = (run: object) => (answers['actions/workflows/ci.yml/runs'] = { workflow_runs: [{ ...passedRun(), ...run }] })
const testedMerge = (tested: { tree: string; parents: string[] }) =>
  (answers[`git/commits/${testedSha}`] = { tree: { sha: tested.tree }, parents: tested.parents.map((sha) => ({ sha })) })

beforeEach(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-tested-lanes-'))
  root = directory
  git('init', '--quiet', '--initial-branch', 'main')
  commit('first')
  git('checkout', '--quiet', '-b', 'feature')
  head = commit('feature')
  git('checkout', '--quiet', 'main')
  base = commit('second')
  git('merge', '--quiet', '--no-ff', '--no-edit', 'feature')
  tree = git('rev-parse', 'HEAD^{tree}')
  answers = {}
  listRun({})
  testedMerge({ tree, parents: [base, head] })
  server = http.createServer((request, response) => {
    const answer = answers[new URL(request.url!, 'http://github').pathname.replace(`/repos/${repository}/`, '')]
    response.writeHead(answer ? 200 : 503, { 'content-type': 'application/json' }).end(JSON.stringify(answer ?? {}))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
})

afterEach(() => {
  server.close()
  fs.rmSync(directory, { recursive: true, force: true })
})

/** A command's outputs, its log and whether it failed, for the merge checked out in the fixture. */
const run = (...args: string[]) =>
  new Promise<{ failed: boolean; output: string; log: string }>((resolve) => {
    const file = path.join(root, '.git', 'output')
    fs.writeFileSync(file, '')
    const env = {
      ...process.env,
      GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      GITHUB_REPOSITORY: repository,
      GITHUB_OUTPUT: file,
      GITHUB_SERVER_URL: 'https://github.com',
      GITHUB_STEP_SUMMARY: '',
      GH_TOKEN: 'token',
    }
    execFile(process.execPath, [script, ...args], { cwd: root, env }, (error, stdout, stderr) =>
      resolve({ failed: error !== null, output: fs.readFileSync(file, 'utf8'), log: stdout + stderr }),
    )
  })

it('finds the run that tested the merge of the same two commits', async () => {
  expect(await run('find')).toMatchObject({ failed: false, output: 'id=7\n' })
})

it.each<[string, () => void]>([
  ['main moved after the run', () => testedMerge({ tree: 'b'.repeat(40), parents: ['c'.repeat(40), head] })],
  ['the merge was edited', () => testedMerge({ tree: 'b'.repeat(40), parents: [base, head] })],
  ['the run merged into another commit', () => testedMerge({ tree, parents: ['c'.repeat(40), head] })],
  ['the run failed, as a draft does', () => listRun({ conclusion: 'failure' })],
  ['another workflow', () => listRun({ path: '.github/workflows/other.yml' })],
  ['another event', () => listRun({ event: 'workflow_dispatch' })],
  ['another head', () => listRun({ head_sha: base })],
  ['a fork', () => listRun({ head_repository: { full_name: 'someone/app' } })],
  ['a Dependabot run', () => listRun({ actor: { login: 'dependabot[bot]' } })],
  ['no record of what it tested', () => listRun({ referenced_workflows: [] })],
  [
    'lanes taken from two commits',
    () =>
      listRun({
        referenced_workflows: [...passedRun().referenced_workflows, { path: `${repository}/x.yml`, sha: head, ref: 'refs/pull/2/merge' }],
      }),
  ],
  [
    'lanes taken from a branch',
    () => listRun({ referenced_workflows: [{ path: `${repository}/x.yml@main`, sha: testedSha, ref: 'refs/heads/main' }] }),
  ],
  ['no run', () => (answers['actions/workflows/ci.yml/runs'] = { workflow_runs: [] })],
])('finds nothing for %s', async (_, arrange) => {
  arrange()
  expect(await run('find')).toMatchObject({ failed: false, output: '' })
})

it('finds nothing for a commit pushed straight to main', async () => {
  commit('direct')
  expect(await run('find')).toMatchObject({ failed: false, output: '' })
})

it.each(['.github/workflows/ci-unit.yml', '.github/actions/setup/action.yml', 'scripts/lib/git.ts', 'scripts/testedLanes.ts'])(
  'finds nothing for a merge that edits %s',
  async (file) => {
    git('reset', '--quiet', '--hard', base)
    git('checkout', '--quiet', 'feature')
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true })
    head = commit(file)
    git('checkout', '--quiet', 'main')
    git('merge', '--quiet', '--no-ff', '--no-edit', 'feature')
    listRun({})
    testedMerge({ tree: git('rev-parse', 'HEAD^{tree}'), parents: [base, head] })
    expect(await run('find')).toMatchObject({ failed: false, output: '' })
  },
)

it('fails without naming a run when GitHub does not answer', async () => {
  answers = {}
  expect(await run('find')).toMatchObject({ failed: true, output: '', log: expect.stringContaining('GitHub answered 503') as string })
})

// Vitest counts an uncommitted file as changed, so one under scripts/ makes a narrowed integration run look full.
it('names no lane from a checkout with uncommitted files', async () => {
  answers['actions/runs/7/jobs'] = { jobs: [], total_count: 0 }
  fs.writeFileSync(path.join(root, 'left-over'), '')
  expect(await run('lanes', '7')).toMatchObject({ failed: true, output: '', log: expect.stringContaining('left-over') as string })
})

// Runs the repository's own selections, which a pull request's lanes used: one that stopped narrowing would skip untested lanes.
it.each<[string, string, string]>([
  ['every lane for a change that narrows none', 'mise.toml', 'static unit integration build e2e points'],
  ['only the lanes that never narrow for a change to one feature', 'src/client/features/legal/DeleteAccount.tsx', 'static unit build'],
])('names %s', async (_, file, lanes) => {
  const repositoryRoot = path.join(import.meta.dirname, '..')
  const checkout = path.join(directory, 'checkout')
  fs.mkdirSync(checkout)
  execFileSync('sh', ['-c', 'git archive HEAD | tar -x -C "$1"', 'sh', checkout], { cwd: repositoryRoot })
  fs.symlinkSync(path.join(repositoryRoot, 'node_modules'), path.join(checkout, 'node_modules'))
  root = checkout
  git('init', '--quiet', '--initial-branch', 'main')
  fs.appendFileSync(path.join(root, '.git/info/exclude'), 'node_modules\n')
  git('add', '.')
  git('commit', '--quiet', '-m', 'base')
  git('checkout', '--quiet', '-b', 'feature')
  fs.appendFileSync(path.join(root, file), '\n')
  git('commit', '--quiet', '-am', 'change')
  git('checkout', '--quiet', 'main')
  git('merge', '--quiet', '--no-ff', '--no-edit', 'feature')
  const names = LANES.map((lane) => `${lane}-lane / job`)
  answers['actions/runs/7/jobs'] = { jobs: names.map((name) => ({ name, conclusion: 'success' })), total_count: names.length }
  expect(await run('lanes', '7')).toMatchObject({ failed: false, output: `lanes=${lanes}\n` })
})
