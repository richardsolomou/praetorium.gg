import { localTestEnvironment } from '../scripts/lib/localStack'
import { catalogueDataDirectory } from '../scripts/lib/catalogueFiles'

if (!process.env.PLAYWRIGHT_READY_PORT) Object.assign(process.env, await localTestEnvironment('e2e'))

export const port = Number(process.env.PLAYWRIGHT_PORT)
export const baseURL = `http://127.0.0.1:${port}`
export const internalPort = Number(process.env.PLAYWRIGHT_INTERNAL_PORT)
export const postgresPort = Number(process.env.PLAYWRIGHT_POSTGRES_PORT)
export const centrifugoPort = Number(process.env.PLAYWRIGHT_CENTRIFUGO_PORT)
export const readyPort = Number(process.env.PLAYWRIGHT_READY_PORT)
export const root = process.env.PLAYWRIGHT_DATA_ROOT!
export const catalogue = catalogueDataDirectory()
