import { defineConfig } from 'vite'
import path from 'node:path'
import { catalogueAuthoring, compilerFingerprint } from './scripts/lib/compilerSources.ts'

const catalogueKey = await compilerFingerprint()
const authoring = await catalogueAuthoring()

export default defineConfig({
  ssr: { noExternal: true },
  // The preview worker inlines its WebAssembly, which only an asset type accepts.
  assetsInclude: ['**/*.wasm'],
  plugins: [
    {
      name: 'catalogue-compiler-key',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'catalogue-compiler.json', source: JSON.stringify({ key: catalogueKey, authoring }) })
      },
    },
  ],
  build: {
    ssr: true,
    outDir: path.join(process.env.LOCAL_BUILD_DIR ?? '.output', 'server'),
    emptyOutDir: false,
    rolldownOptions: {
      input: {
        'seed-preview': 'scripts/seedPreview.ts',
        'combat-calculation-worker': 'src/server/combatCalculation.worker.ts',
        'preview-image-worker': 'src/server/previewImage.worker.ts',
        'catalogue-refresh': 'scripts/catalogueRefresh.ts',
      },
      output: { entryFileNames: '[name].mjs' },
    },
  },
})
