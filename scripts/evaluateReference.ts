import { compileCanonicalCatalogueFromSnapshot, loadCanonicalCatalogue } from '../src/server/canonicalCatalogue'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { referenceCorpusFor } from '../src/server/referenceCorpus'
import { evaluateReference } from '../src/server/referenceEvaluation'
import { vsDataSummariesSteps } from '../src/server/vsDataSummaries'
import { completeSteps } from '../src/shared/steps'
import { referenceEvaluationCases } from './lib/referenceEvaluationCases'
import { catalogueDataDirectory } from './lib/catalogueFiles'
import { loadSnapshotWithRules } from './lib/catalogueSnapshotLoad'

const BASELINE = {
  top1DocumentRecall: 0.875,
  top5DocumentRecall: 1,
  anchorRecall: 0.875,
  citationCompleteness: 1,
  maxResponseBytes: 24_000,
  coldLatencyMs: 2_000,
  maxWarmLatencyMs: 250,
}

const directory = catalogueDataDirectory()
const { catalogue, rules } = loadSnapshotWithRules(directory)
const canonical = loadCanonicalCatalogue(directory) ?? compileCanonicalCatalogueFromSnapshot(catalogue, rules, directory)
// The corpus as the server builds it (`activeReferenceCorpus`): with each faction's army rules, and the VS Data summaries
// its rules read as, since a sheet read from VS Data alone prints no words of its own.
const factions = catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
).factions()?.factions
const summaries = completeSteps(vsDataSummariesSteps(directory, canonical.ruleDocuments))
const corpus = referenceCorpusFor({
  canonicalCatalogue: () => canonical,
  catalogue: () => catalogue,
  rules: () => rules,
  factions,
  summaries,
})
if (!corpus) throw new Error('reference evaluation could not build the active corpus')

const metrics = evaluateReference(corpus, referenceEvaluationCases(corpus))
console.log(JSON.stringify({ revision: corpus.catalogue.revisions, baseline: BASELINE, metrics }, null, 2))

for (const key of ['top1DocumentRecall', 'top5DocumentRecall', 'anchorRecall', 'citationCompleteness'] as const) {
  if (metrics[key] < BASELINE[key]) throw new Error(`${key} ${metrics[key]} is below ${BASELINE[key]}`)
}
for (const key of ['maxResponseBytes', 'coldLatencyMs', 'maxWarmLatencyMs'] as const) {
  if (metrics[key] > BASELINE[key]) throw new Error(`${key} ${metrics[key]} exceeds ${BASELINE[key]}`)
}
