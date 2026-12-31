import { hash } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { catalogueAuthoring } from './compilerSources.ts'

const read = (file: string) => {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

export type CatalogueState = 'current' | 'snapshot' | 'outdated' | 'unknown'

export const CATALOGUE_STATES: Record<CatalogueState, string> = {
  current: 'matches this checkout',
  snapshot: "the pinned snapshot, without this checkout's changes to catalogue readers",
  outdated: 'OLD: run just catalogue-prepare, then just dev-restart',
  unknown: 'not prepared by this checkout, so it may be old: just catalogue-prepare replaces it',
}

/**
 * Remembers what this checkout pinned when it prepared its catalogue data. The data can't say: a build from public sources
 * leaves out old editions, so its revisions never equal the ones `catalogue.json` locks.
 */
export function preparedCatalogue(worktree: string, directory: string, authoring = catalogueAuthoring) {
  const record = path.join(worktree, `data-dev/prepared-catalogue-${hash('sha256', directory).slice(0, 12)}.json`)
  const data = () => JSON.stringify([directory, read(path.join(directory, 'revision.json'))])
  const pins = async () => JSON.stringify([read(path.join(worktree, 'catalogue.json')), await authoring()])
  return {
    remember: async () => writeFileSync(record, `${JSON.stringify({ data: data(), pins: await pins() })}\n`),
    forget: () => rmSync(record, { force: true }),
    /**
     * A snapshot was built elsewhere, so preparing it again would not take up a changed reader. Unknown data was put there by
     * something else, such as `just catalogue-latest` or a copy, so it is never replaced unasked.
     */
    async state(): Promise<CatalogueState> {
      const installed = JSON.parse(read(path.join(directory, '.snapshot.json')) ?? '{}') as { id?: string }
      const { pointer } = JSON.parse(read(path.join(worktree, 'catalogue.json'))!) as { pointer: { id: string } }
      if (installed.id === pointer.id) return 'snapshot'
      const saved = JSON.parse(read(record) ?? '{}') as { data?: string; pins?: string }
      if (saved.data !== data()) return 'unknown'
      // Readers that don't bundle, as halfway through an edit, are not the ones that prepared this data.
      return saved.pins === (await pins().catch(() => undefined)) ? 'current' : 'outdated'
    },
  }
}
