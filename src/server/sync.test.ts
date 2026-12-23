import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { zipSync } from 'fflate'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { extractSourceArchive, fetchReleaseInto } from './sync'
import { ustar } from './ustar.fixtures'

let directory: string
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-sync-'))
})

afterEach(() => {
  vi.unstubAllGlobals()
  fs.rmSync(directory, { recursive: true, force: true })
})

it('extracts the configured Game Datacards path without other editions', () => {
  const archive = zipSync({
    'repository/11th/gdc/core.json': new TextEncoder().encode('{}'),
    'repository/10th/gdc/core.json': new TextEncoder().encode('{}'),
  })
  extractSourceArchive(archive, 'repository', directory, '11th/gdc')

  expect(fs.existsSync(path.join(directory, '10th'))).toBe(false)
  expect(fs.existsSync(path.join(directory, '11th', 'gdc', 'core.json'))).toBe(true)
})

it('keeps the current source when an archive lacks its configured subpath', () => {
  fs.writeFileSync(path.join(directory, 'current.json'), '{}')
  const archive = zipSync({ 'repository/tools/package.json': new TextEncoder().encode('{}') })

  expect(() => extractSourceArchive(archive, 'repository', directory, '11th/gdc')).toThrow('archive contains no files under 11th/gdc')
  expect(fs.existsSync(path.join(directory, 'current.json'))).toBe(true)
})

const summaries = (revision: string) => ({
  repository: 'owner/catalogue',
  release: 'v0.1.0',
  asset: 'catalogue.tar',
  revision,
  license: 'MIT',
})

it('lays out a release archive that matches its pin', async () => {
  const { archive, revision } = ustar([['summaries/rule.txt', 'A summary.']])
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(archive)),
  )
  await fetchReleaseInto(summaries(revision), path.join(directory, 'target'))

  expect(fs.readFileSync(path.join(directory, 'target', 'summaries', 'rule.txt'), 'utf8')).toBe('A summary.')
})

it('refuses a release archive that differs from its pin', async () => {
  const { archive } = ustar([['summaries/rule.txt', 'A summary.']])
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(archive)),
  )

  await expect(fetchReleaseInto(summaries('0'.repeat(64)), path.join(directory, 'target'))).rejects.toThrow('does not match')
})

it('refuses a link inside a release archive', async () => {
  const { archive, revision } = ustar([['summaries/rule.txt', '', '2']])
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(archive)),
  )

  await expect(fetchReleaseInto(summaries(revision), path.join(directory, 'target'))).rejects.toThrow('not a regular file')
})

it('lays out a release entry at the long path its PAX header gives', async () => {
  const long = `records/rules-reference/ability/${'a'.repeat(120)}.json`
  const { archive, revision } = ustar([
    ['PaxHeader', `${long.length + 12} path=${long}\n`, 'x'],
    [long.slice(0, 99), '{}'],
  ])
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(archive)),
  )
  await fetchReleaseInto(summaries(revision), path.join(directory, 'target'))

  expect(fs.readFileSync(path.join(directory, 'target', long), 'utf8')).toBe('{}')
})
