import path from 'node:path'
import { parseArgs } from 'node:util'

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
