import { createHash } from 'node:crypto'
import { rosterAssessmentContentKey, type AssessmentSource, type RosterReview } from '../contracts/rosterAssessment'
import { RecentlyUsed } from '../core/collections'
import { canonicalJson } from '../core/text'
import { gradedTargets } from '../core/rosterGrades'
import { savedRosterPriceInput } from '../shared/pricing'
import { currentFactionIdsOf } from '../shared/factionReferences'
import { agentPoolWork } from './agentPoolWork'
import { app } from './app'
import { clientAddress } from './crawlerRequests'
import { fixedWindowRateLimit } from './rateLimit'
import { activeReferenceCorpus } from './referenceApi'
import { factionDatasheets, referenceDetachment } from './referenceService'
import { datasheetSummaries, detachmentSummaries, servedRuleSummary } from './referenceSummaries'
import { calculateRosterGrades } from './rosterGrades'
import { rosterSummary } from './rosterTools'
import { snapshotRevision } from './snapshotMemo'
import { ASSESSMENT_MODEL, ASSESSMENT_RUBRIC, assessWithModel } from './rosterAssessmentModel'

const PROMPT_BYTES = 24_000
const DAILY_RUNS = 5
const DAILY_RUNS_PER_ADDRESS = 2
const CACHE_SIZE = 256
const limitGeneration = fixedWindowRateLimit('Too many roster assessments. Try again in a minute.', 2)

const reviews = new RecentlyUsed<string, RosterReview>(CACHE_SIZE)
const pending = new Map<string, Promise<RosterReview>>()
let budget = { day: 0, used: 0, addresses: new Map<string, number>() }

function dailyBudget() {
  const day = Math.floor(Date.now() / 86_400_000)
  if (budget.day !== day) budget = { day, used: 0, addresses: new Map() }
  return budget
}

function checkBudget(address: string) {
  const today = dailyBudget()
  if (today.used >= DAILY_RUNS) throw new Response('Today’s roster assessments have been used. Try again tomorrow.', { status: 429 })
  if ((today.addresses.get(address) ?? 0) >= DAILY_RUNS_PER_ADDRESS)
    throw new Response('You’ve reached today’s assessment limit. Try again tomorrow.', { status: 429 })
  return today
}

function configuration() {
  const account = process.env.ROSTER_AI_ACCOUNT_ID
  const token = process.env.ROSTER_AI_TOKEN
  return account && token ? { account, token } : null
}

async function savedPublicRoster(id: string) {
  const roster = await app().service.rosterService.sharedRoster(id)
  return roster?.visibility === 'public' ? roster : null
}

async function publicRoster(source: AssessmentSource) {
  if (source.source === 'public') return savedPublicRoster(source.id)
  const found = await app().winningLists.list(source.id)
  return found ? { ...found.draft, pointsBudget: found.draft.pointsBudget ?? null } : null
}

async function assessmentInput(source: AssessmentSource) {
  const roster = await publicRoster(source)
  if (!roster) return null
  const picks = roster.picks.map(({ nickname: _nickname, note: _note, ...pick }) => pick)
  if (!picks.length) return null
  const input = {
    ...savedRosterPriceInput({ ...roster, picks }),
    pointsBudget: roster.pointsBudget ?? null,
  }
  const key = createHash('sha256')
    .update(canonicalJson([snapshotRevision(), ASSESSMENT_MODEL, ASSESSMENT_RUBRIC, input]))
    .digest('hex')
  const matches = source.source !== 'public' || source.contentKey === (await rosterAssessmentContentKey(roster))
  return { input, key, matches }
}

export async function rosterAssessmentStatus(source: AssessmentSource) {
  if (!configuration()) return null
  const current = await assessmentInput(source)
  if (!current) return null
  const review = current.matches ? (reviews.get(current.key) ?? null) : null
  return { review, current: review !== null, waitingForSave: !current.matches, quotaSpent: dailyBudget().used >= DAILY_RUNS }
}

const summaryText = (summary: Parameters<typeof servedRuleSummary>[0] | null | undefined) =>
  summary ? servedRuleSummary(summary).text : undefined

async function assessmentEvidence(input: NonNullable<Awaited<ReturnType<typeof assessmentInput>>>['input']) {
  const { units, ...setup } = input
  const instance = app()
  const [roster, corpus, loaded, factions] = await Promise.all([
    rosterSummary({ ...setup, picks: units, name: '' }),
    activeReferenceCorpus(input.catalogueId),
    instance.catalogueFor(input.catalogueId),
    instance.factionsFor(),
  ])
  if (!roster || !loaded || !corpus) throw new Response('Roster evidence is unavailable right now.', { status: 503 })

  const grades = await agentPoolWork(() => calculateRosterGrades(input, AbortSignal.timeout(45_000), { attachedShares: true }))
  if (!grades) throw new Response('Roster assessments are busy. Try again in a moment.', { status: 429 })
  const currentIds = currentFactionIdsOf(factions?.factions ?? [])
  const sheets = factionDatasheets(corpus, loaded, input.catalogueId, currentIds)
  const unitRules = [...new Set(units.map((unit) => unit.entryId))].flatMap((id) => {
    const sheet = sheets.get(id)
    if (!sheet) return []
    const summaries = datasheetSummaries(corpus.summaries, sheet)
    return [
      {
        unit: sheet.name,
        profiles: sheet.profiles
          .filter(({ kind }) => kind === 'unit')
          .map(({ name, values }) => ({
            name,
            characteristics: values.filter(({ kind }) => kind === 'movement' || kind === 'objective-control'),
          })),
        rules: sheet.abilities.map(({ name }, index) => ({ name, summary: summaryText(summaries.abilities[index]) })),
      },
    ]
  })
  const selected = new Set(roster.units.flatMap((unit) => [...unit.enhancements, ...unit.upgrades]))
  const detachments = input.detachmentIds
    .flatMap((id) => referenceDetachment(corpus, loaded, input.catalogueId, id, currentIds) ?? [])
    .map((detachment) => {
      const summaries = detachmentSummaries(corpus.summaries, detachment)
      const optionSummaries = [...summaries.enhancements, ...summaries.upgrades]
      const options = [...detachment.enhancements, ...detachment.upgrades].flatMap(({ name }, index) =>
        selected.has(name) ? [{ name, summary: summaryText(optionSummaries[index]) }] : [],
      )
      return {
        name: detachment.name,
        rules: detachment.rules.map(({ name }, index) => ({ name, summary: summaryText(summaries.rules[index]) })),
        options,
      }
    })
  const simulated = new Set(['survive', ...gradedTargets(input.limit).map(({ key }) => key)])
  const evidence = {
    roster: {
      faction: roster.faction,
      catalogueId: input.catalogueId,
      detachments: roster.detachments,
      dispositions: roster.dispositions,
      limit: roster.limit,
      pointsBudget: roster.pointsBudget,
      points: roster.points,
      legalityProblems: roster.problems.length,
      uncheckedRestrictions: roster.unchecked.length,
      units: roster.units.map((unit) => {
        const carrier = units[unit.entry - 1]?.embarkedIn
        return { ...unit, embarkedInEntry: carrier === undefined ? undefined : carrier + 1 }
      }),
    },
    simulation: grades.categories.flatMap(({ rows }) =>
      rows
        .filter(({ key }) => simulated.has(key))
        .map(({ label, detail, units: contributingUnits, notCalculated }) => ({ label, detail, units: contributingUnits, notCalculated })),
    ),
    attachments: grades.units.flatMap(({ name, attached }) => (attached?.length ? [{ name, attached }] : [])),
    detachments,
    unitRules,
  }
  const context = {
    faction: roster.faction,
    detachments: roster.detachments.map(({ name }) => name),
    units: [...new Set(roster.units.map(({ name }) => name))],
  }
  const full = canonicalJson(evidence)
  if (Buffer.byteLength(full) <= PROMPT_BYTES) return { text: full, context }
  const compact = canonicalJson({
    ...evidence,
    unitRules: [],
    omitted: 'Datasheet rule summaries and movement profiles exceed the context budget.',
  })
  if (Buffer.byteLength(compact) <= PROMPT_BYTES) return { text: compact, context }
  throw new Response('This roster is too large to assess in the pilot.', { status: 422 })
}

async function generate(
  source: AssessmentSource,
  current: NonNullable<Awaited<ReturnType<typeof assessmentInput>>>,
  config: NonNullable<ReturnType<typeof configuration>>,
  address: string,
) {
  const evidence = await assessmentEvidence(current.input)
  let charged = false
  const review = await assessWithModel(config, evidence.text, evidence.context, async () => {
    // The owner can change publication while we wait for the simulator or a reference lookup.
    const checked = await assessmentInput(source)
    if (!checked?.matches || checked.key !== current.key) throw saveMismatch()
    if (!charged) {
      const today = checkBudget(address)
      today.used++
      today.addresses.set(address, (today.addresses.get(address) ?? 0) + 1)
      charged = true
    }
  })
  reviews.set(current.key, review)
  return review
}

const saveMismatch = () => new Response('This roster version is not saved on the server yet.', { status: 409 })

export async function generateRosterAssessment(source: AssessmentSource, request: Request) {
  const config = configuration()
  const current = config && (await assessmentInput(source))
  if (!config || !current) throw new Response('This roster is unavailable for assessment.', { status: 404 })
  if (!current.matches) throw saveMismatch()
  const cached = reviews.get(current.key)
  if (cached) return { review: cached, current: true, waitingForSave: false, quotaSpent: dailyBudget().used >= DAILY_RUNS }
  if (limitGeneration(request)) throw new Response('Too many roster assessments. Try again in a minute.', { status: 429 })
  const workKey = canonicalJson([source.source, source.id, current.key])
  let work = pending.get(workKey)
  if (!work) {
    if (pending.size >= 2) throw new Response('Roster assessments are busy. Try again in a moment.', { status: 429 })
    const address = clientAddress(request) || 'unknown'
    checkBudget(address)
    work = generate(source, current, config, address).finally(() => pending.delete(workKey))
    pending.set(workKey, work)
  }
  const review = await work
  const latest = await publicRoster(source)
  if (!latest) throw new Response('This roster is unavailable for assessment.', { status: 404 })
  const sameVersion = source.source !== 'public' || source.contentKey === (await rosterAssessmentContentKey(latest))
  return { review, current: sameVersion, waitingForSave: !sameVersion, quotaSpent: dailyBudget().used >= DAILY_RUNS }
}
