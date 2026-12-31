import { appendFileSync, readFileSync } from 'node:fs'

type Advisory = { id: number; github_advisory_id?: string; severity: string; module_name: string; title: string }

function readAudit(file: string, exitCode: string, side: string) {
  const report: { advisories?: Record<string, Advisory>; error?: unknown; metadata?: { vulnerabilities?: unknown } } = JSON.parse(
    readFileSync(file, 'utf8'),
  )
  if (
    report.error ||
    !report.advisories ||
    Array.isArray(report.advisories) ||
    typeof report.advisories !== 'object' ||
    !report.metadata?.vulnerabilities
  ) {
    throw new Error(`${side} audit did not return an advisory report (exit ${exitCode})`)
  }
  const advisories = Object.values(report.advisories)
  if (exitCode !== (advisories.length ? '1' : '0')) throw new Error(`${side} audit exited ${exitCode} with ${advisories.length} advisories`)
  return advisories
}

const idOf = (advisory: Advisory) => advisory.github_advisory_id || String(advisory.id)
const keyOf = (advisory: Advisory) => `${advisory.module_name}:${idOf(advisory)}`
const [baseFile, baseExit, headFile, headExit] = process.argv.slice(2)
if (baseFile === undefined || baseExit === undefined || headFile === undefined || headExit === undefined) {
  throw new Error('Usage: node scripts/compareDependencyAudits.ts <base.json> <base exit> <head.json> <head exit>')
}

const baseKeys = new Set(readAudit(baseFile, baseExit, 'Base').map(keyOf))
const head = readAudit(headFile, headExit, 'PR')
const added = head.filter((advisory) => !baseKeys.has(keyOf(advisory)))
const existing = head.filter((advisory) => baseKeys.has(keyOf(advisory)))

function section(title: string, advisories: Advisory[]) {
  if (!advisories.length) return `${title}\n\nNone.\n`
  const lines = advisories.map((advisory) =>
    `${idOf(advisory)} ${advisory.severity} ${advisory.module_name}: ${advisory.title}`.replace(/\s+/g, ' '),
  )
  return `${title}\n\n\`\`\`text\n${lines.join('\n')}\n\`\`\`\n`
}

const summary = `${section('### New production advisories', added)}\n${section('### Production advisories already on base', existing)}`
console.log(summary)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
if (added.length) process.exitCode = 1
