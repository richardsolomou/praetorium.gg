import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { applyPatches } from './cataloguePatches'

let root: string
let patches: string

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-patches-'))
  patches = path.join(root, 'patches')
  fs.mkdirSync(patches)
  fs.mkdirSync(path.join(root, 'translations'))
  execFileSync('git', ['init', '--quiet', root])
})

afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

it('rejects a correction targeting another source', () => {
  fs.writeFileSync(
    path.join(patches, '001-other.patch'),
    'diff --git a/icons/other.json b/icons/other.json\nnew file mode 100644\n--- /dev/null\n+++ b/icons/other.json\n@@ -0,0 +1 @@\n+{}\n',
  )

  expect(() => applyPatches(root, patches, 'translations')).toThrow('outside translations')
})

it('applies additions and dependent corrections in filename order', () => {
  fs.writeFileSync(
    path.join(patches, '001-add.patch'),
    'diff --git a/translations/unit.json b/translations/unit.json\nnew file mode 100644\n--- /dev/null\n+++ b/translations/unit.json\n@@ -0,0 +1 @@\n+{"name":"Unit"}\n',
  )
  fs.writeFileSync(
    path.join(patches, '002-correct.patch'),
    'diff --git a/translations/unit.json b/translations/unit.json\n--- a/translations/unit.json\n+++ b/translations/unit.json\n@@ -1 +1 @@\n-{"name":"Unit"}\n+{"name":"Corrected"}\n',
  )
  applyPatches(root, patches, 'translations')

  expect(JSON.parse(fs.readFileSync(path.join(root, 'translations', 'unit.json'), 'utf8'))).toEqual({ name: 'Corrected' })
})
