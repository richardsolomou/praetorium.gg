import { hash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

const port = z.number().int().min(1).max(65_535)
const localDevPreviewSchema = z.object({
  pid: z.number().int().positive(),
  token: z.uuid(),
  worktree: z.string(),
  mode: z.literal('dev'),
  ready: z.boolean(),
  appPort: port,
  internalPort: port,
  postgresPort: port,
  centrifugoPort: port,
  controlPort: port,
  dataDir: z.string(),
  catalogueDir: z.string(),
  publicUrl: z.url(),
})
export type LocalDevPreview = z.infer<typeof localDevPreviewSchema>

export function localControlPort(worktree: string) {
  return 20_000 + (hash('sha256', worktree, 'buffer').readUInt16BE(0) % 20_000)
}

export function readLocalDevPreview(file: string): LocalDevPreview | undefined {
  const invalid = (cause: unknown) =>
    new Error(`Invalid local preview record: ${file}. Stop an older runner in its owning terminal before starting just dev.`, { cause })
  let value: unknown
  try {
    value = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw invalid(error)
  }
  if (value && typeof value === 'object' && 'spacetimePort' in value) {
    throw new Error(
      'This development data was made for SpacetimeDB. Stop its runner from the branch that started it, then delete data-dev/hosted and data-dev/active-preview.json.',
    )
  }
  const result = localDevPreviewSchema.safeParse(value)
  if (!result.success) throw invalid(result.error)
  return result.data
}

export const localDevPreviewFile = (worktree: string) => path.join(worktree, 'data-dev/active-preview.json')

/** This worktree's development runner, or undefined when none answers. */
export function runningLocalDevPreview(worktree: string) {
  const saved = readLocalDevPreview(localDevPreviewFile(worktree))
  return inspectLocalDevPreview(worktree, saved?.controlPort ?? localControlPort(worktree), saved?.token)
}

export async function inspectLocalDevPreview(worktree: string, controlPort: number, token?: string) {
  let response: Response
  try {
    response = await fetch(`http://127.0.0.1:${controlPort}/status`, { signal: AbortSignal.timeout(1_000) })
  } catch {
    return undefined
  }
  if (response.status === 503) return undefined
  const result = localDevPreviewSchema.safeParse(await response.json().catch(() => null))
  if (!response.ok || !result.success || result.data.worktree !== worktree || (token && result.data.token !== token)) {
    throw new Error(`Port ${controlPort} is not owned by this worktree's development runner`)
  }
  return result.data
}

export function assertPreviewOverrides(preview: LocalDevPreview, environment: NodeJS.ProcessEnv) {
  const expected = {
    LOCAL_APP_PORT: String(preview.appPort),
    LOCAL_INTERNAL_PORT: String(preview.internalPort),
    LOCAL_POSTGRES_PORT: String(preview.postgresPort),
    LOCAL_CENTRIFUGO_PORT: String(preview.centrifugoPort),
    LOCAL_CONTROL_PORT: String(preview.controlPort),
    LOCAL_DATA_DIR: preview.dataDir,
    CATALOGUE_DIR: preview.catalogueDir,
    LOCAL_PUBLIC_URL: preview.publicUrl,
  }
  for (const [name, value] of Object.entries(expected)) {
    if (environment[name] !== undefined && environment[name] !== value) {
      throw new Error(`${name} differs from the running preview. Use just dev-restart to apply it.`)
    }
  }
}

export function assertSavedDevData(preview: LocalDevPreview, next: Pick<LocalDevPreview, 'dataDir' | 'appPort' | 'publicUrl'>) {
  if (next.dataDir === preview.dataDir && (next.appPort !== preview.appPort || next.publicUrl !== preview.publicUrl)) {
    throw new Error(
      `Saved development authentication is bound to ${preview.publicUrl}. Keep its app port and public URL, or set LOCAL_DATA_DIR to a fresh directory inside this worktree.`,
    )
  }
}
