import type { DokployApi } from './lib/dokployWeb.ts'

export const valkeyImage = 'valkey/valkey:9.2.1-alpine@sha256:3ad5a213cb1bc2fd4a113c89b6248a88655a6bf1dda69519d04e03cd3e3d2742'
export const valkeyPort = 6379

/** The server's command line: a cache only, so nothing persists and the least recently used keys make room. */
export const valkeyArguments = (password?: string) => [
  'valkey-server',
  ...(password ? ['--requirepass', password] : []),
  '--save',
  '',
  '--appendonly',
  'no',
  '--maxmemory',
  '256mb',
  '--maxmemory-policy',
  'allkeys-lru',
]

type Valkey = {
  redisId: string
  environmentId: string
  name: string
  appName: string
  databasePassword: string
  dockerImage: string
  command: string | null
  args: string[] | null
  memoryLimit: string | null
}

// Above Valkey's own 256 MB limit, which counts only its data.
export const valkeyMemoryLimit = String(384 * 1024 ** 2)

/**
 * Keeps the Valkey service on the pinned image and settings, and returns the address the web server reads it at. It
 * restarts only when either changed, so a web deploy keeps the shared answers.
 */
export async function ensureValkey(api: DokployApi, redisId: string, environmentId: string) {
  const read = () => api<Valkey>('redis.one', { query: { redisId } })
  const current = await read()
  if (current?.redisId !== redisId || current.environmentId !== environmentId || current.name !== 'valkey')
    throw new Error('Unexpected Dokploy Valkey service')
  const args = valkeyArguments(current.databasePassword)
  const configured = (valkey: Valkey) =>
    valkey.dockerImage === valkeyImage &&
    !valkey.command &&
    JSON.stringify(valkey.args) === JSON.stringify(args) &&
    valkey.memoryLimit === valkeyMemoryLimit
  if (!configured(current)) {
    // The client's error quotes Dokploy's answer, which may echo the password sent.
    await api('redis.update', { body: { redisId, dockerImage: valkeyImage, command: null, args, memoryLimit: valkeyMemoryLimit } }).catch(
      () => {
        throw new Error('Dokploy Valkey update failed')
      },
    )
    if (!configured(await read())) throw new Error('Dokploy Valkey configuration did not persist')
    await api('redis.deploy', { body: { redisId } })
  }
  return `redis://default:${encodeURIComponent(current.databasePassword)}@${current.appName}:${valkeyPort}`
}
