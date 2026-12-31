import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { catalogueAuthoring, compilerFingerprint, treeFingerprint } from './compilerSources'

describe('catalogue compiler fingerprint', () => {
  let root: string
  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), content)
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'compiler-sources-'))
    write('scripts/catalogueRefresh.ts', "import { compile } from '../src/server/compiler'\nconsole.log(compile())")
    write('scripts/compileCatalogueRuntime.ts', "import { compile } from '../src/server/compiler'\nconsole.log(compile())")
    write(
      'src/server/compiler.ts',
      "import { pack } from 'packer'\nimport { limit } from '../core/limits'\nexport const compile = () => pack(limit)",
    )
    write('src/core/limits.ts', 'export const limit = 1\nexport const unused = 2')
    write('src/server/sealed-events.ts', 'export const sealedEvent = 1')
    write('node_modules/packer/package.json', '{"name":"packer","type":"module","main":"index.js"}')
    write('node_modules/packer/index.js', 'export const pack = (value) => [value]')
    write('node_modules/unused/package.json', '{"name":"unused","type":"module","main":"index.js"}')
    write('node_modules/unused/index.js', 'export const other = 1')
  })
  afterEach(() => {
    for (const leftover of [root, `${root}-dependencies`]) fs.rmSync(leftover, { recursive: true, force: true })
  })

  const unchangedAfter = async (change: () => void) => {
    const before = await compilerFingerprint(root)
    change()
    return (await compilerFingerprint(root)) === before
  }

  it('reuses prepared catalogues after an unrelated module changes', async () => {
    expect(await unchangedAfter(() => write('src/server/sealed-events.ts', 'export const sealedEvent = 2'))).toBe(true)
  })

  it('reuses prepared catalogues after a compiler comment changes', async () => {
    const compiler = (comment: string) =>
      write(
        'src/server/compiler.ts',
        `import { pack } from 'packer'\nimport { limit } from '../core/limits'\n/** ${comment} */\nexport function compile() {\n  return pack(limit)\n}`,
      )
    compiler('Packs the limit.')
    expect(await unchangedAfter(() => compiler('Packs the configured limit.'))).toBe(true)
  })

  it('reuses prepared catalogues after an unused export changes', async () => {
    expect(await unchangedAfter(() => write('src/core/limits.ts', 'export const limit = 1\nexport const unused = 3'))).toBe(true)
  })

  it('reuses prepared catalogues after a package the compiler does not import changes', async () => {
    expect(await unchangedAfter(() => write('node_modules/unused/index.js', 'export const other = 2'))).toBe(true)
  })

  it('invalidates prepared catalogues after a transitive compiler change', async () => {
    expect(await unchangedAfter(() => write('src/core/limits.ts', 'export const limit = 2\nexport const unused = 2'))).toBe(false)
  })

  it('invalidates prepared catalogues after a package the compiler imports changes', async () => {
    expect(await unchangedAfter(() => write('node_modules/packer/index.js', 'export const pack = (value) => [value, value]'))).toBe(false)
  })

  it('invalidates prepared catalogues after catalogue configuration changes', async () => {
    write('catalogue/retired-ids.json', '{}')
    expect(await unchangedAfter(() => write('catalogue/retired-ids.json', '{"updated":true}'))).toBe(false)
  })

  it('names the same compiler wherever its dependencies are installed', async () => {
    const before = await compilerFingerprint(root)
    const installed = `${root}-dependencies`
    const checkout = path.join(`${root}-elsewhere`, 'nested')
    fs.mkdirSync(path.dirname(checkout))
    fs.renameSync(path.join(root, 'node_modules'), installed)
    fs.renameSync(root, checkout)
    root = checkout
    fs.symlinkSync(installed, path.join(root, 'node_modules'), 'dir')
    expect(await compilerFingerprint(root)).toBe(before)
  })

  it('names the same compiler after a release bumps the package version and its scripts change', async () => {
    write('package.json', '{"name":"app","version":"1.0.0","scripts":{"build":"vite build"}}')
    write('src/core/limits.ts', "import app from '../../package.json'\nexport const limit = app.version\nexport const unused = 2")
    expect(
      await unchangedAfter(() => write('package.json', '{"name":"app","version":"1.0.1","scripts":{"build":"vite build --strict"}}')),
    ).toBe(true)
  })

  it('names the same compiler whatever Vite variables the build environment sets', async () => {
    write('src/core/limits.ts', 'export const limit = import.meta.env\nexport const unused = 2')
    const before = await compilerFingerprint(root)
    process.env.VITE_COMPILER_FINGERPRINT_PROBE = 'set'
    try {
      expect(await compilerFingerprint(root)).toBe(before)
    } finally {
      delete process.env.VITE_COMPILER_FINGERPRINT_PROBE
    }
  })

  it('rejects missing local dependencies', async () => {
    write('src/core/limits.ts', "export { limit } from './missing'")
    await expect(compilerFingerprint(root)).rejects.toThrow('missing')
  })
})

describe('catalogue authoring fingerprint', () => {
  it('hashes configuration without parsing its text as code', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'compiler-authoring-'))
    try {
      fs.mkdirSync(path.join(root, 'catalogue/patches'), { recursive: true })
      fs.writeFileSync(path.join(root, 'catalogue/patches/rules.json'), '{"text":"import(foo)"}')
      const before = treeFingerprint(root, ['catalogue'])
      fs.writeFileSync(path.join(root, 'catalogue/patches/rules.json'), '{"text":"updated"}')
      expect(treeFingerprint(root, ['catalogue'])).not.toBe(before)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  describe('of a checkout', () => {
    let root: string
    const write = (file: string, content: string) => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      fs.writeFileSync(path.join(root, file), content)
    }
    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'compiler-authoring-'))
      write('catalogue/retired-ids.json', '{}')
      write('node_modules/vs-data/dist/src/catalogue-releases/join.js', 'export const joined = 1')
      write(
        'scripts/lib/catalogueMaterialize.ts',
        "import { fetchInto } from '../../src/server/sync'\nimport { compact } from '../../src/server/vsDataRelease'\nexport const materialize = () => compact(fetchInto())",
      )
      write('src/server/sync.ts', "import { get } from './fetch'\nexport const fetchInto = () => [get(), 1]")
      write('src/server/fetch.ts', 'export const get = () => 1')
      write(
        'src/server/vsDataRelease.ts',
        "import { joined } from 'vs-data/join'\nimport { key } from '../shared/keys'\nexport const compact = (value) => [key, value, joined]",
      )
      write('src/shared/keys.ts', 'export const key = 1\nexport const unused = 1')
    })
    afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

    it.each([
      ['a module compaction only reaches through another', 'src/shared/keys.ts', 'export const key = 2\nexport const unused = 1', false],
      ['the installed vs-data package', 'node_modules/vs-data/dist/src/catalogue-releases/join.js', 'export const joined = 2', false],
      ['the configuration', 'catalogue/retired-ids.json', '{"updated":true}', false],
      ['an export compaction does not use', 'src/shared/keys.ts', 'export const key = 1\nexport const unused = 2', true],
      ['how sources are unpacked', 'src/server/sync.ts', "import { get } from './fetch'\nexport const fetchInto = () => [get(), 2]", false],
      ['how sources are downloaded', 'src/server/fetch.ts', 'export const get = () => 2', true],
    ])('follows a change to %s', async (_, file, content, same) => {
      const before = await catalogueAuthoring(root)
      write(file, content)
      expect((await catalogueAuthoring(root)) === before).toBe(same)
    })

    it('refuses to name a checkout without the vs-data package, whose changes it could not see', async () => {
      fs.rmSync(path.join(root, 'node_modules'), { recursive: true })
      await expect(catalogueAuthoring(root)).rejects.toThrow('vs-data')
    })
  })
})
