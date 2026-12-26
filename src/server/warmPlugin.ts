import { definePlugin } from 'nitro'
import { combatCalculationPool, combatToolPool } from './combatCalculationPool'

// No warm-up starts here: this bundle is separate from the SSR bundle that serves requests, so importing app() would
// warm unread copies of its caches, and `scripts/nodeServer.ts` starts it by probing /api/health.
export default definePlugin((nitro) => {
  nitro.hooks.hook('close', async () => {
    await Promise.all([combatCalculationPool.close(), combatToolPool.close()])
  })
})
