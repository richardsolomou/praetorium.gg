import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { build, type Plugin } from 'vite'

/** A process of its own, as compiling the reference would hold up the bundling it runs beside. */
async function prepareReference() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'praetorium-reference-'))
  const script = path.join(import.meta.dirname, '../prepareOfflineReference.ts')
  const { stdout, stderr } = await promisify(execFile)(process.execPath, ['--import', 'tsx', script, directory])
  process.stderr.write(stderr)
  process.stdout.write(stdout)
  return directory
}

export function offlineAppPlugin(): Plugin {
  let reference: Promise<string> | undefined
  return {
    name: 'offline-reference-app',
    enforce: 'post',
    apply: 'build',
    buildStart() {
      if (this.environment.name !== 'client' || process.env.CATALOGUE_RUNTIME_FETCH === 'true') return
      reference = prepareReference()
      // `writeBundle` reports a failure; before it waits, one would end the process as an unhandled rejection.
      reference.catch(() => {})
    },
    async writeBundle(_options, bundle) {
      if (this.environment.name !== 'client') return
      const entry = Object.values(bundle).find((chunk) => chunk.type === 'chunk' && chunk.isEntry && chunk.name === 'index')
      if (!entry) throw new Error('Offline app entry missing')
      const outDir = this.environment.config.build.outDir
      const css = Object.values(bundle).find((asset) => asset.type === 'asset' && /^assets\/styles-.*\.css$/.test(asset.fileName))
      if (!css) throw new Error('Offline app styles missing')
      const importMap = bundle['importmap.json']
      if (importMap?.type !== 'asset') throw new Error('Chunk import map missing')
      const { imports } = JSON.parse(String(importMap.source)) as { imports: Record<string, string> }
      // Rolldown hands over importers by their real path, which differs from outDir under a symlinked temporary directory.
      const root = await realpath(outDir)
      await build({
        configFile: false,
        publicDir: false,
        plugins: [
          {
            // Chunks import each other by the stable names the import map resolves in the browser.
            name: 'offline-chunk-import-map',
            resolveId(source, importer) {
              if (!importer || !source.startsWith('.')) return
              const real = imports['/' + path.relative(root, path.resolve(path.dirname(importer), source))]
              return real ? path.join(root, real) : undefined
            },
          },
          {
            name: 'offline-preload-hints',
            transform(code, id) {
              if (!id.includes('/assets/')) return
              // No separate chunks are left to preload, and PostHog's random chunk ids name symbol sets for the original chunks,
              // so they would mismap stack traces and change the revision on every build.
              return code
                .replace(/__vite__mapDeps\(\[[\d,]+\]\)/g, '[]')
                .replace(/!function\(\)\{try\{[^\n]*?_posthogChunkIds\[n\]="[0-9a-f-]{36}"\)\}catch\(e\)\{\}\}\(\);/g, '')
                .replace(/\n\/\/# chunkId=[0-9a-f-]{36}/g, '')
            },
          },
        ],
        logLevel: 'warn',
        build: {
          emptyOutDir: false,
          chunkSizeWarningLimit: 3_000,
          outDir,
          lib: { entry: path.resolve(outDir, entry.fileName), formats: ['es'], fileName: () => 'offline-app.js' },
          rolldownOptions: { output: { codeSplitting: false } },
        },
      })
      const bundled = path.resolve(outDir, 'offline-app.js')
      // Android's web view takes a page only up to its first NUL, which dependencies write raw inside untagged templates.
      const script = (await readFile(bundled, 'utf8')).replaceAll('\0', '\\x00')
      await writeFile(bundled, script)
      const styles = await readFile(path.resolve(outDir, css.fileName))
      const revision = createHash('sha256').update(script).update(styles).digest('hex')
      const scriptPath = `/assets/offline-app-${revision}.js`
      await rename(bundled, path.join(outDir, scriptPath))
      await writeFile(
        path.resolve(outDir, 'offline-app-version.json'),
        JSON.stringify({ revision, css: '/' + css.fileName, script: scriptPath }),
      )
      if (reference) {
        const prepared = await reference
        await cp(prepared, outDir, { recursive: true })
        await rm(prepared, { recursive: true, force: true })
      }
    },
  }
}
