import path from 'node:path'
import type { Plugin } from 'vite'

const serverApp = path.resolve(import.meta.dirname, '../../src/server/app.ts')
const stub = path.resolve(import.meta.dirname, 'serverAppStub.ts')

/**
 * The TanStack Start compiler strips it from the real client build, and importing it would cost each test file better-auth and
 * its database.
 */
export function stubServerAppPlugin(): Plugin {
  return {
    name: 'stub-server-app',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || !/(^|\/)app(\.[jt]s)?$/.test(source)) return null
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      return resolved?.id === serverApp ? stub : null
    },
  }
}
