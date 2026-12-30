import path from 'node:path'
import { chunkImportMapPlugin } from './scripts/lib/chunkImportMapPlugin.ts'
import { RecordedTimeSequencer } from './scripts/lib/integrationSequencer.ts'
import { configDefaults, defineConfig } from 'vitest/config'

const clientText = 'scripts/clientText.integration.test.ts'
// Suites that only read `sharedSnapshot`: they share their worker's module state, so none may mock, stub, set a flag or
// write to the snapshot. A suite left off this list runs isolated, which is always correct, only slower.
const sharedSnapshotSuites = [
  'abilityAliases',
  'abilityReminders',
  'allyPointCaps',
  'attachmentRoles',
  'battleDetachmentRecords',
  'battleScribeRoster',
  'battleThreats',
  'bearerWargearAbilities',
  'bondsmanDuties',
  'bridgeheadStrike',
  'cardLimits',
  'detachmentKeywords',
  'detachmentLocks',
  'detachmentNames',
  'enhancementOffers',
  'exclusiveDetachments',
  'fireOverwatch',
  'importedVsPicks',
  'legionaries',
  'libraryDetachmentRoutes',
  'listRulesLimits',
  'loadoutRead',
  'loadoutWeaponProfiles',
  'marineDetachments',
  'movedUnitPicks',
  'offeredPicks',
  'perModelWargear',
  'retiredReleaseLines',
  'retiredVsWargear',
  'rosterMigrations',
  'rosterTextImports',
  'simulatorBoughtDetachments',
  'simulatorCatalogue',
  'simulatorDetachmentRecords',
  'supremeCommanderWarlord',
  'titanDetachments',
  'titanLists',
  'translatedPickTree',
  'unheldUnitLimits',
  'unitBattleDetails',
  'unitChoices',
  'unitHeldWargear',
  'vsBearerLines',
  'vsDataBaseSizes',
  'vsHeldGrants',
  'vsLeaderBuffs',
  'vsLeaderKeywordGrants',
  'vsLegendsLines',
  'vsOnlyUnits',
  'vsOwnAbilities',
  'vsPickAttachments',
  'vsPickDeploymentAbilities',
  'vsPickLegality',
  'vsPicks',
  'vsPicksOutsideCatalogue',
  'vsWargearReads',
  'vsWargearWounds',
].map((name) => `scripts/${name}.integration.test.ts`)

export default defineConfig({
  plugins: [chunkImportMapPlugin()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  assetsInclude: ['**/*.wasm'],
  test: {
    environment: 'node',
    pool: 'forks',
    // Vitest keeps one CPU for itself, which it hardly uses once the suites run; a CI machine runs nothing else.
    ...(process.env.CI ? { maxWorkers: '100%' } : {}),
    sequence: { sequencer: RecordedTimeSequencer },
    // Most suites load a whole catalogue snapshot before their tests, which takes longer than the default on a busy runner.
    hookTimeout: 60_000,
    // Database suites create a database and run whole product flows inside one test.
    testTimeout: 30_000,
    // `--changed` follows imports, and suites read these from disk or run them as processes, so a change to one runs every suite.
    // No suite reads another's test file, so a changed one under `scripts` runs by itself.
    forceRerunTriggers: [
      ...configDefaults.forceRerunTriggers,
      ...[
        'pnpm-lock.yaml',
        'pnpm-workspace.yaml',
        'mise.toml',
        'tsconfig.json',
        'vitest.integration.config.ts',
        'catalogue.json',
        'catalogue/**',
        'drizzle/**',
        'scripts/**/!(*.test.ts)',
        'mobile/**',
        '.github/**',
        'src/**/*.worker.ts',
      ].map((pattern) => path.join(import.meta.dirname, pattern)),
    ],
    // A project inherits this config and concatenates its arrays, so `include` lives only on the projects.
    projects: [
      { extends: true, test: { name: 'catalogue-readers', include: sharedSnapshotSuites, isolate: false } },
      {
        extends: true,
        test: {
          name: 'isolated',
          globalSetup: 'src/db/testDatabaseTemplate.ts',
          include: ['src/**/*.integration.test.ts', 'scripts/**/*.integration.test.ts', 'mobile/src/**/*.integration.test.ts'],
          exclude: [...configDefaults.exclude, ...sharedSnapshotSuites, clientText],
        },
      },
      // Builds every published payload single-threaded, so CI runs it as its own job beside the rest.
      { extends: true, test: { name: 'client-text', include: [clientText] } },
    ],
  },
})
