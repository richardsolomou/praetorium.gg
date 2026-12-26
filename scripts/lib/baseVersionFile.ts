import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { vsDataConstructionSchema, vsDataDefinitions } from '../../src/core/vsDataConstruction'
import { readCatalogueComposition } from '../../src/server/catalogueComposition'
import { catalogueDataDirectory } from './catalogueFiles'

/** For a script whose `--write|--check` keeps the base rules version's entry in a checked-in file. */
export function baseVersionFile(file: string, script: string) {
  const { values } = parseArgs({
    options: { catalogue: { type: 'string' }, write: { type: 'boolean', default: false }, check: { type: 'boolean', default: false } },
  })
  if (values.write === values.check) throw new Error('pass one of --write or --check')
  const target = path.join(import.meta.dirname, '..', '..', file)
  const text = fs.readFileSync(target, 'utf8')

  const directory = values.catalogue ? path.resolve(values.catalogue) : catalogueDataDirectory()
  const base = readCatalogueComposition(directory)?.editions.find((entry) => entry.base)
  if (!base) throw new Error(`${directory} composes no base rules version`)
  const rulesVersion = base.edition.id
  // The file the snapshot's VS Data loaders read the base's construction from (`constructionIn`).
  const constructionFile = path.join(directory, 'summaries', `${base.summaries ?? rulesVersion}.construction.json`)
  if (!fs.existsSync(constructionFile)) throw new Error(`${constructionFile} is missing; sync or materialize the catalogue first`)

  return {
    rulesVersion,
    definitions: vsDataDefinitions(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(constructionFile, 'utf8')))),
    held: JSON.parse(text) as unknown,
    save: (content: unknown) => {
      const written = `${JSON.stringify(content, null, 2)}\n`
      if (values.write) fs.writeFileSync(target, written)
      else if (text !== written) {
        console.error(`${file} differs for ${rulesVersion}; run pnpm exec tsx ${script} --write`)
        process.exitCode = 1
      }
    },
  }
}
