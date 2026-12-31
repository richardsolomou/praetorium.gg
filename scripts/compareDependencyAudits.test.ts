import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it('fails only for added advisories or an invalid audit result', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dependency-audit-'))
  try {
    const advisory = { id: 1, github_advisory_id: 'GHSA-fixture', severity: 'moderate', module_name: 'fixture', title: 'Fixture advisory' }
    const metadata = { vulnerabilities: {} }
    const existing = join(directory, 'existing.json')
    const empty = join(directory, 'empty.json')
    const unavailable = join(directory, 'unavailable.json')
    const sameAdvisoryOtherPackage = join(directory, 'other-package.json')
    writeFileSync(existing, JSON.stringify({ advisories: { 1: advisory }, metadata }))
    writeFileSync(empty, JSON.stringify({ advisories: {}, metadata }))
    writeFileSync(unavailable, JSON.stringify({ error: 'registry unavailable' }))
    writeFileSync(sameAdvisoryOtherPackage, JSON.stringify({ advisories: { 2: { ...advisory, id: 2, module_name: 'other' } }, metadata }))

    const compare = (base: string, exitCode: string) =>
      spawnSync(process.execPath, [join(import.meta.dirname, 'compareDependencyAudits.ts'), base, exitCode, existing, '1'], {
        env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
        encoding: 'utf8',
      })

    expect(compare(existing, '1')).toMatchObject({ status: 0, stdout: expect.stringContaining('New production advisories\n\nNone.') })
    expect(compare(empty, '0')).toMatchObject({ status: 1, stdout: expect.stringContaining('GHSA-fixture moderate fixture') })
    expect(compare(sameAdvisoryOtherPackage, '1')).toMatchObject({
      status: 1,
      stdout: expect.stringContaining('GHSA-fixture moderate fixture'),
    })
    expect(compare(unavailable, '1')).toMatchObject({ status: 1, stderr: expect.stringContaining('Base audit did not return') })
    expect(compare(existing, '0')).toMatchObject({ status: 1, stderr: expect.stringContaining('Base audit exited 0 with 1 advisories') })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
