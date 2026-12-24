import fs from 'node:fs'
import path from 'node:path'
import { deploymentHost } from '../adapters/posthog'
import { reportServerFailure } from './serverTelemetry'
import { replaceFileSync } from './replaceFile'

/**
 * Reports a production start on the revision and deploy run of the previous one, which is a restart no deploy explains. The
 * run (`scripts/configureDokployNode.ts`) tells a redeploy of the live revision from a crash.
 */
export function recordServerStart(environment: NodeJS.ProcessEnv = process.env) {
  const revision = environment.GITHUB_SHA?.trim()
  if (!revision || deploymentHost(environment.APP_URL) !== 'praetorium.gg') return
  const start = [revision, environment.DEPLOY_RUN?.trim()].filter(Boolean).join(' ')
  const file = path.join(path.resolve(environment.DATA_DIR ?? '/data'), 'last-start-revision')
  try {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === start) {
      reportServerFailure({ event: 'server_restarted_same_revision', revision })
    }
    replaceFileSync(file, (temporary) => fs.writeFileSync(temporary, start))
  } catch (error) {
    reportServerFailure({ event: 'server_start_record_failed', error }, 'warn')
  }
}
