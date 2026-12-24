import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { build, type Rolldown } from 'vite'
import { afterEach, expect, it } from 'vitest'
import { clientChunkGroups } from './clientChunks'

const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

/** Builds `files` from `entry.ts` with the client's groups and lists each output file's modules by the file's name. */
async function chunksOf(files: Record<string, string>) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-chunks-')))
  directories.push(root)
  for (const [name, source] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    fs.writeFileSync(path.join(root, name), source)
  }
  const { output } = (await build({
    root,
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      rolldownOptions: { input: path.join(root, 'entry.ts'), output: { codeSplitting: { groups: clientChunkGroups } } },
    },
  })) as Rolldown.RolldownOutput
  return output
    .filter((file) => file.type === 'chunk')
    .map((chunk) => ({
      name: chunk.name,
      modules: chunk.moduleIds.filter((id) => id.startsWith(root)).map((id) => path.relative(root, id)),
    }))
}

it("puts only what every page loads in the packages' file, without the app's code, and every icon in one file", async () => {
  const chunks = await chunksOf({
    'entry.ts': "import 'framework'\nimport 'library'\nimport('./first')\nimport('./second')",
    'app.ts': "console.log('app')",
    'first.ts': "import 'lucide-react/sword.js'\nimport 'chart'\nconsole.log('first')",
    'second.ts': "import 'lucide-react/sword.js'\nimport 'lucide-react/shield.js'\nconsole.log('second')",
    // TanStack Start's own modules import the app like this.
    'node_modules/framework/index.js': "import '../../app.ts'\nconsole.log('framework')",
    // Only one page needs this, so no other page may load it.
    'node_modules/chart/index.js': "console.log('chart')",
    'node_modules/library/index.js': "console.log('library')",
    'node_modules/lucide-react/sword.js': "console.log('sword')",
    'node_modules/lucide-react/shield.js': "console.log('shield')",
  })
  const modules = (name: string) => chunks.find((chunk) => chunk.name === name)?.modules.toSorted()
  expect(modules('packages')).toEqual(['node_modules/library/index.js'])
  expect(modules('first')).toEqual(['first.ts', 'node_modules/chart/index.js'])
  expect(modules('icons')).toEqual(['node_modules/lucide-react/shield.js', 'node_modules/lucide-react/sword.js'])
})
