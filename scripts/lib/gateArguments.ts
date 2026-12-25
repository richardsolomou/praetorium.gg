import path from 'node:path'
import { parseArgs } from 'node:util'

/**
 * What a gate over a local production copy (`scripts/fetchProductionCopy.ts`) is run with, as each gate's own usage line
 * says: the catalogue directory, the list copy, the `--out` file (`out` by default), the base run's file and `--gate`.
 */
export function gateArguments(out: string) {
  const { values, positionals } = parseArgs({
    options: {
      out: { type: 'string', default: out },
      against: { type: 'string' },
      gate: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  })
  // The run writes `--out` before it reads `--against`, so one file for both would compare the run with itself.
  if (values.against && path.resolve(values.against) === path.resolve(values.out)) {
    throw new Error('--out and --against name the same file; give each side its own')
  }
  return {
    ...values,
    directory: path.resolve(positionals[0] ?? 'catalogue-data'),
    listFile: path.resolve(positionals[1] ?? 'data-dev/production-lists.ndjson.gz'),
  }
}
