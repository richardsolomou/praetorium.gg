// Hand-written mutants of the PR's changed hunks, each run against the check named to kill it: the type check, or named
// unit or integration test files. Usage: node tmp-sweep/run.mjs <shard> <shards>.
// A mutant is killed when the check reports a failure it did not report on the unmutated code.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const [shard, shards] = process.argv.slice(2).map(Number)
const mutants = JSON.parse(readFileSync('tmp-sweep/mutants.json', 'utf8'))
const env = { ...process.env, TZ: 'UTC', CI: 'true' }

function typeErrors() {
  let out = ''
  try {
    out = execFileSync('pnpm', ['exec', 'tsc', '--noEmit', '--pretty', 'false'], { encoding: 'utf8', env, timeout: 20 * 60 * 1000, maxBuffer: 1 << 28 })
  } catch (error) {
    out = `${error.stdout ?? ''}${error.stderr ?? ''}`
  }
  // Without line numbers, so a mutant that removes a line does not move the unmutated errors below it.
  return new Set(out.split('\n').filter((line) => /error TS\d+/.test(line)).map((line) => line.replace(/\(\d+,\d+\)/, '')))
}

function testFailures(config, files) {
  rmSync('tmp-sweep/out.json', { force: true })
  const present = files.filter((file) => existsSync(file))
  if (!present.length) return { failed: new Set(), total: 0, missing: true }
  try {
    execFileSync('pnpm', ['exec', 'vitest', 'run', '--config', config, ...present, '--reporter=json', '--outputFile=tmp-sweep/out.json'], {
      stdio: ['ignore', 'ignore', 'ignore'],
      env,
      timeout: 20 * 60 * 1000,
    })
  } catch {}
  const failed = new Set()
  let total = 0
  if (!existsSync('tmp-sweep/out.json')) {
    failed.add(`${present.join(' ')} (no report: the run did not load)`)
    return { failed, total }
  }
  const out = JSON.parse(readFileSync('tmp-sweep/out.json', 'utf8'))
  for (const result of out.testResults) {
    const name = result.name.slice(result.name.lastIndexOf('/src/') >= 0 ? result.name.lastIndexOf('/src/') + 1 : result.name.lastIndexOf('/scripts/') + 1)
    if (result.status === 'failed' && !result.assertionResults.some((test) => test.status === 'failed')) failed.add(`${name} (file failed to load)`)
    for (const test of result.assertionResults) {
      total++
      if (test.status === 'failed') failed.add(`${name} > ${test.fullName}`)
    }
  }
  return { failed, total }
}

function check(kill) {
  if (kill === 'tsc') return { failed: typeErrors(), total: 1 }
  const [kind, list] = [kill.slice(0, kill.indexOf(':')), kill.slice(kill.indexOf(':') + 1)]
  return testFailures(kind === 'int' ? 'vitest.integration.config.ts' : 'vitest.unit.config.ts', list.split(','))
}

const baselines = new Map()
function baseline(kill) {
  if (!baselines.has(kill)) {
    const base = check(kill)
    baselines.set(kill, base)
    console.log(`SWEEP shard ${shard}: unmutated ${kill}: ${base.total} checks, ${base.failed.size} failing${base.missing ? ', no such file' : ''}`)
    for (const name of base.failed) console.log(`SWEEP shard ${shard}: unmutated failure: ${name}`)
  }
  return baselines.get(kill)
}

mutants.forEach(({ file, find, replace, kill }, index) => {
  if (index % shards !== shard) return
  const original = readFileSync(file, 'utf8')
  const at = original.indexOf(find)
  const line = original.slice(0, Math.max(at, 0)).split('\n').length
  if (at < 0 || original.indexOf(find, at + 1) >= 0) {
    console.log(`SWEEP invalid mutant ${index} in ${file}: its search ${at < 0 ? 'is missing' : 'is not unique'}`)
    return
  }
  if (kill.startsWith('eq:')) {
    console.log(`equivalent ${file}:${line} because ${kill.slice(3)}`)
    return
  }
  const killers = kill.split('|')
  for (const killer of killers) baseline(killer)
  writeFileSync(file, original.slice(0, at) + replace + original.slice(at + find.length))
  try {
    for (const killer of killers) {
      const fresh = [...check(killer).failed].filter((name) => !baseline(killer).failed.has(name))
      if (fresh.length) {
        const by = killer === 'tsc' ? `tsc --noEmit (${fresh[0].trim().slice(0, 160)})` : fresh[0]
        console.log(`killed ${file}:${line} by ${by}`)
        return
      }
    }
    console.log(`survived ${file}:${line} mutant ${index} under ${kill}`)
  } finally {
    writeFileSync(file, original)
  }
})
console.log(`SWEEP shard ${shard}/${shards} done`)
