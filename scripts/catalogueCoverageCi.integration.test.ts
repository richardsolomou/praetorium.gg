import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parse } from 'yaml'
import { afterEach, expect, it } from 'vitest'

const temporaryDirectories: string[] = []
const workflow = parse(fs.readFileSync(path.join(import.meta.dirname, '../.github/workflows/ci-coverage.yml'), 'utf8')) as {
  jobs: Record<'coverage' | 'coverage-data', { steps: { name?: string; run?: string }[] }>
}
const comparison = workflow.jobs.coverage.steps.find((step) => step.name === 'Compare snapshots')!.run!
const pointsSteps = (
  parse(fs.readFileSync(path.join(import.meta.dirname, '../.github/workflows/ci-points.yml'), 'utf8')) as {
    jobs: { points: { steps: { name?: string; run?: string }[] } }
  }
).jobs.points.steps
/** The step each catalogue lane resolves the revisions it compares with, as its workflow runs it. */
const revisionSteps = {
  coverage: workflow.jobs['coverage-data'].steps.find((step) => step.name === 'Resolve compared revisions')!.run!,
  points: pointsSteps.find((step) => step.name === 'Choose a compatible comparison revision')!.run!,
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

function compare(change: 'catalogue' | 'source' | 'application' | 'introduced', uncommitted = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-coverage-ci-'))
  temporaryDirectories.push(root)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
  const commit = (message: string) =>
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false', 'commit', '-m', message)
  git('init')
  const data = path.join(root, 'catalogue/composition.json')
  const pin = path.join(root, 'catalogue.json')
  fs.writeFileSync(pin, JSON.stringify({ pointer: { id: 'first' } }))
  git('add', 'catalogue.json')
  const accepted = path.join(root, 'catalogue/accepted-coverage-losses.json')
  const acceptedLosses = (...entries: string[]) => JSON.stringify([{ reason: 'withdrawn on purpose', entries }])
  if (change !== 'introduced') {
    fs.mkdirSync(path.dirname(data))
    fs.writeFileSync(data, '{"editions":[]}')
    fs.writeFileSync(accepted, acceptedLosses('accepted before'))
    git('add', 'catalogue')
  }
  commit('base')
  const base = git('rev-parse', 'HEAD')
  fs.mkdirSync(path.dirname(data), { recursive: true })
  fs.writeFileSync(data, change === 'catalogue' ? '{"editions":[{}]}' : '{"editions":[]}')
  if (change === 'catalogue' || change === 'introduced') fs.writeFileSync(accepted, acceptedLosses('accepted before', 'accepted now'))
  fs.writeFileSync(pin, JSON.stringify({ pointer: { id: change === 'source' ? 'second' : 'first' } }))
  fs.writeFileSync(path.join(root, 'application.ts'), 'export {}')
  git('add', 'catalogue', 'catalogue.json', 'application.ts')
  commit('update application')
  // An exception only the checkout holds, as a merged checkout's own list would, is no exception of the measured head.
  if (uncommitted) fs.writeFileSync(accepted, acceptedLosses('accepted before', 'accepted now', 'not in the head'))
  for (const name of ['base-0', 'base-1', 'head-0', 'head-1']) fs.writeFileSync(path.join(root, `${name}.json`), '[]')
  const bin = path.join(root, 'bin')
  fs.mkdirSync(bin)
  fs.writeFileSync(path.join(bin, 'pnpm'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 })
  execFileSync('bash', ['-c', comparison], {
    cwd: root,
    env: { ...process.env, BASE_SHA: base, HEAD_SHA: git('rev-parse', 'HEAD'), PATH: `${bin}:${process.env.PATH}` },
  })
  return fs.readFileSync(path.join(root, 'coverage.txt'), 'utf8').trim().split('\n')
}

/** The entries of the accept list the comparison was given. */
function acceptedEntries(lines: string[]) {
  const file = lines[lines.indexOf('--accept') + 1]!
  return (JSON.parse(fs.readFileSync(file, 'utf8')) as { entries: string[] }[]).flatMap((group) => group.entries)
}

it('uses the coverage exceptions when the catalogue data changes', () => {
  expect(compare('catalogue')).toContain('--accept')
})

it('passes on only the coverage exceptions the change adds, not those its base already holds', () => {
  expect(acceptedEntries(compare('catalogue'))).toEqual(['accepted now'])
})

it('passes on every coverage exception when the base predates the catalogue data', () => {
  expect(acceptedEntries(compare('introduced'))).toEqual(['accepted before', 'accepted now'])
})

it('reads the coverage exceptions from the measured head, not the checkout', () => {
  expect(acceptedEntries(compare('catalogue', true))).toEqual(['accepted now'])
})

it('does not reuse catalogue exceptions on later application changes', () => {
  expect(compare('application')).not.toContain('--accept')
})

it('does not reuse catalogue exceptions when only the source release changes', () => {
  expect(compare('source')).not.toContain('--accept')
})

/**
 * The base and head `lane` compares, with those it should: on `pinned` a branch pins its catalogue and merges main, and
 * main moves on; on `batch` a batch branch merges two branches, one pinning, and main moves on after it; both run on
 * GitHub's merge commit with main's tip. On `main` the lane runs on main's own pin commit.
 */
function revisionsOf(lane: keyof typeof revisionSteps, event: 'pinned' | 'batch' | 'main' | 'dispatch') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-comparison-'))
  temporaryDirectories.push(root)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false']
  const commit = (file: string, text: string) => {
    fs.writeFileSync(path.join(root, file), text)
    git('add', file)
    git(...identity, 'commit', '-m', `${file} ${text}`)
    return git('rev-parse', 'HEAD')
  }
  const merge = (branch: string) => {
    git(...identity, 'merge', '--no-ff', '--no-edit', branch)
    return git('rev-parse', 'HEAD')
  }
  git('init', '-b', 'main')
  const first = commit('catalogue.json', '{"pointer":{"id":"first"}}')
  let githubSha: string
  let headSha: string
  let mainTip: string
  let expected: { base: string; head: string }
  if (event === 'main') {
    githubSha = headSha = mainTip = commit('catalogue.json', '{"pointer":{"id":"second"}}')
    expected = { base: first, head: githubSha }
  } else if (event === 'dispatch') {
    git('checkout', '-b', 'feature')
    commit('catalogue.json', '{"pointer":{"id":"second"}}')
    githubSha = headSha = commit('application.ts', 'export {}')
    git('checkout', 'main')
    mainTip = commit('later.ts', 'export {}')
    expected = { base: first, head: githubSha }
  } else {
    git('checkout', '-b', 'pin')
    commit('catalogue.json', '{"pointer":{"id":"second"}}')
    if (event === 'batch') {
      git('checkout', '-b', 'other', 'main')
      commit('feature.ts', 'export {}')
      git('checkout', '-b', 'batch', 'main')
      merge('pin')
      merge('other')
    } else {
      git('checkout', 'main')
      commit('application.ts', 'export {}')
      git('checkout', 'pin')
      merge('main')
    }
    const branch = git('branch', '--show-current')
    headSha = git('rev-parse', 'HEAD')
    git('checkout', 'main')
    mainTip = commit('later.ts', 'export {}')
    // GitHub's merge commit for the pull request, made off main's tip, which main itself has not taken.
    githubSha = merge(branch)
    git('reset', '--hard', mainTip)
    expected = { base: mainTip, head: githubSha }
  }
  // The steps run the repository's script, which the scratch repository holds untracked, as a checkout would.
  fs.mkdirSync(path.join(root, 'scripts'))
  fs.copyFileSync(path.join(import.meta.dirname, 'ciComparisonRevisions.sh'), path.join(root, 'scripts/ciComparisonRevisions.sh'))
  git('update-ref', 'refs/remotes/origin/main', mainTip)
  const output = path.join(root, 'output')
  execFileSync('bash', ['-c', revisionSteps[lane]], {
    cwd: root,
    env: {
      ...process.env,
      GITHUB_SHA: githubSha,
      HEAD_SHA: headSha,
      BASE_REF: 'main',
      GITHUB_EVENT_NAME: { pinned: 'pull_request', batch: 'pull_request', main: 'push', dispatch: 'workflow_dispatch' }[event],
      GITHUB_REF: { pinned: 'refs/pull/1/merge', batch: 'refs/pull/2/merge', main: 'refs/heads/main', dispatch: 'refs/heads/feature' }[
        event
      ],
      GITHUB_OUTPUT: output,
    },
  })
  const written = fs.readFileSync(output, 'utf8')
  const value = (key: RegExp) => key.exec(written)?.[1]
  return { measured: { base: value(/^(?:base-)?sha=(\w+)$/m), head: value(/^head-sha=(\w+)$/m) }, expected }
}

it.each([
  ['coverage', 'pinned'],
  ['points', 'pinned'],
  ['coverage', 'batch'],
  ['points', 'batch'],
  ['coverage', 'main'],
  ['points', 'main'],
  ['coverage', 'dispatch'],
  ['points', 'dispatch'],
] as const)('has the %s lane measure %s as it lands on current main', (lane, event) => {
  const { measured, expected } = revisionsOf(lane, event)
  expect(measured).toEqual(expected)
})

/** Whether `lane`'s gate step passes a head that evaluates the floor against a base that read nothing from the snapshot. */
function passesEmptyBase(lane: 'coverage' | 'points') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-empty-base-'))
  temporaryDirectories.push(root)
  const write = (file: string, text: string) => fs.writeFileSync(path.join(root, file), text)
  let step: string
  if (lane === 'coverage') {
    step = workflow.jobs.coverage.steps.find((candidate) => candidate.name === 'Require no lost coverage')!.run!
    write('coverage.txt', '## lost (0)\n## gained (0)\n')
    write('base.json', '[]')
    write('head.json', JSON.stringify([{ name: 'Faction', datasheets: Array.from({ length: 1600 }, (_, at) => ({ name: `${at}` })) }]))
  } else {
    step = pointsSteps.find((candidate) => candidate.name === 'Require no points regression')!.run!
    write('base-points.txt', 'matched: 0\nevaluated: 0\n')
    write('head-points.txt', 'matched: 1600\nevaluated: 1700\n')
  }
  try {
    execFileSync('bash', ['-c', step], { cwd: root, stdio: 'pipe' })
    return true
  } catch {
    return false
  }
}

it.each(['coverage', 'points'] as const)('fails the %s lane when its base reads nothing from the snapshot', (lane) => {
  expect(passesEmptyBase(lane)).toBe(false)
})
