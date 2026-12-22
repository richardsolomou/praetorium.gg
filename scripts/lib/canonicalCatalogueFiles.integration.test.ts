import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { vsOnlySnapshot } from '../../src/server/vsOnly.fixtures'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

it('writes the compiled catalogue to the requested output instead of the input snapshot', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-canonical-files-'))
  roots.push(root)
  const input = vsOnlySnapshot()
  roots.push(input)
  const output = path.join(root, 'output', 'catalogue.json')

  execFileSync('pnpm', ['catalogue:compile'], {
    env: { ...process.env, CATALOGUE_DIR: input, CATALOGUE_CANONICAL_FILE: output },
  })

  expect(fs.existsSync(output)).toBe(true)
  expect(fs.existsSync(path.join(input, 'canonical', 'catalogue.json'))).toBe(false)
})
