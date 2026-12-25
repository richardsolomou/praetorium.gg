import { vsRosterData } from '../../src/shared/vsDataLegality'

/**
 * `vsDataPoints` reading a release that defines no book, so any snapshot compiles to an empty runtime: for tests that read
 * only how a runtime is stored.
 */
export const withEmptyRelease = (original: typeof import('../../src/server/vsDataPoints')) => ({
  ...original,
  *vsRosterDefinitionsSteps() {
    yield
    const roster = vsRosterData(
      { release: 'test', rulesVersion: { edition: '11th', update: 'test' }, unavailable: [], points: [], definitions: {} },
      { books: {}, detachments: {}, units: {}, enhancements: {} },
      null,
      () => undefined,
    )
    return { ...roster, rulesVersion: 'test' }
  },
})
