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
const revisions = workflow.jobs['coverage-data'].steps.find((step) => step.name === 'Resolve compared revisions')!.run!

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

function compare(change: 'catalogue' | 'source' | 'application' | 'introduced') {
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

it('does not reuse catalogue exceptions on later application changes', () => {
  expect(compare('application')).not.toContain('--accept')
})

it('does not reuse catalogue exceptions when only the source release changes', () => {
  expect(compare('source')).not.toContain('--accept')
})

/**
 * The coverage base the workflow picks for a branch that pins its own catalogue: `pr` merges main into the branch after
 * its pin and runs on the pull request's merge commit, `main` runs on main's own pin commit.
 */
function coverageBase(event: 'pr' | 'main') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-coverage-base-'))
  temporaryDirectories.push(root)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
  const signed = ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false']
  const commit = (file: string, text: string) => {
    fs.writeFileSync(path.join(root, file), text)
    git('add', file)
    git(...signed, 'commit', '-m', file)
    return git('rev-parse', 'HEAD')
  }
  git('init', '-b', 'main')
  const first = commit('catalogue.json', '{"pointer":{"id":"first"}}')
  if (event === 'main') {
    const pinned = commit('catalogue.json', '{"pointer":{"id":"second"}}')
    git('update-ref', 'refs/remotes/origin/main', pinned)
    return { base: run(root, pinned, pinned), expected: first }
  }
  git('checkout', '-b', 'branch')
  commit('catalogue.json', '{"pointer":{"id":"second"}}')
  git('checkout', 'main')
  const moved = commit('application.ts', 'export {}')
  git('checkout', 'branch')
  git(...signed, 'merge', '--no-edit', 'main')
  const head = git('rev-parse', 'HEAD')
  git('checkout', 'main')
  git(...signed, 'merge', '--no-ff', '--no-edit', 'branch')
  git('update-ref', 'refs/remotes/origin/main', moved)
  return { base: run(root, git('rev-parse', 'HEAD'), head), expected: moved }
}

/** Runs the workflow's revision step as GitHub would, on `githubSha` for the head `headSha`, and returns its base. */
function run(root: string, githubSha: string, headSha: string) {
  const output = path.join(root, 'output')
  execFileSync('bash', ['-c', revisions], {
    cwd: root,
    env: { ...process.env, GITHUB_SHA: githubSha, HEAD_SHA: headSha, BASE_REF: 'main', GITHUB_OUTPUT: output },
  })
  return /base-sha=(\w+)/.exec(fs.readFileSync(output, 'utf8'))![1]
}

it('measures a pinning branch that merged main from main, not from its own previous commit', () => {
  const { base, expected } = coverageBase('pr')
  expect(base).toBe(expected)
})

it('measures main’s own pin from main’s previous commit', () => {
  const { base, expected } = coverageBase('main')
  expect(base).toBe(expected)
})
