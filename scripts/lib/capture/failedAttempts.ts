import { appendFileSync } from 'node:fs'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter'
import { capture, FAILURES, INTERRUPTED } from './options'

/** Playwright calls a run good once a retry passes, whatever failed before it. */
export default class FailedAttempts implements Reporter {
  onTestEnd(test: TestCase, { status, error, annotations }: TestResult) {
    if (status === 'passed' || annotations.some(({ type }) => type === INTERRUPTED)) return
    const [reason = status] = stripVTControlCharacters(error?.message ?? status).split('\n')
    appendFileSync(path.join(capture().directory, FAILURES), `${test.parent.project()?.name} attempt failed: ${reason}\n`)
  }
}
