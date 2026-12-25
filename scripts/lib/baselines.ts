/** Pull requests fail on a regression against one pinned snapshot; the publisher only reports upstream disagreement. */

import fs from 'node:fs'

/** Never throws, so one shortfall doesn't hide the rest of the run's. */
export function baselineShortfall(message: string) {
  console.log(`\n## baseline shortfall\n  ${message}`)
  if (process.env.CATALOGUE_BASELINES !== 'report') {
    process.exitCode = 1
    return
  }
  const summary = process.env.GITHUB_STEP_SUMMARY
  if (summary) fs.appendFileSync(summary, `- Catalogue baseline shortfall: ${message}\n`)
}
