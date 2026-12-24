import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { reportServerFailure } from './serverTelemetry'
import { recordServerStart } from './serverStartRecord'

vi.mock('./serverTelemetry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./serverTelemetry')>()),
  reportServerFailure: vi.fn(),
}))

let directory: string
const start = (revision: string, run?: string) =>
  recordServerStart({ APP_URL: 'https://praetorium.gg', GITHUB_SHA: revision, DEPLOY_RUN: run, DATA_DIR: directory })

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'server-start-'))
  vi.mocked(reportServerFailure).mockClear()
})

afterEach(() => {
  fs.rmSync(directory, { recursive: true, force: true })
})

test('reports a start on the revision the previous start ran', () => {
  start('release-a')
  start('release-a')
  expect(vi.mocked(reportServerFailure).mock.calls).toEqual([[{ event: 'server_restarted_same_revision', revision: 'release-a' }]])
})

test('stays silent through a deploy and its rollback', () => {
  start('release-a')
  start('release-b')
  start('release-a')
  expect(reportServerFailure).not.toHaveBeenCalled()
})

test('stays silent through a redeploy of the live revision, and reports a restart after it', () => {
  start('release-a', '1.1')
  start('release-a', '2.1')
  expect(reportServerFailure).not.toHaveBeenCalled()
  start('release-a', '2.1')
  expect(reportServerFailure).toHaveBeenCalledOnce()
})

test('starts normally when the record cannot be read', () => {
  fs.mkdirSync(path.join(directory, 'last-start-revision'))
  expect(() => start('release-a')).not.toThrow()
})
