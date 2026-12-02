import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { AssessmentSource } from '../contracts/rosterAssessment'
import { RecentlyUsed } from '../core/collections'
import { canonicalJson } from '../core/text'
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

const MODEL = '@cf/openai/gpt-oss-20b'
const PROMPT = `Assess this Warhammer 40,000 roster using only the supplied evidence. Give three short paragraphs: its likely game plan, the units it depends on, and one tradeoff the player should consider. Name the relevant units and explain why they matter together. Treat reference damage as full-strength potential and distinguish shooting from melee when the evidence supports it. State uncertainty about missing rules or an unknown mission. Do not give a numerical grade, odds of winning, or claims from memory. Respond in plain text.`
const PROMPT_BYTES = 24_000
const OUTPUT_TOKENS = 1_024
const DAILY_RUNS = 20
const DAILY_RUNS_PER_ADDRESS = 5
const CACHE_SIZE = 256
const limitGeneration = fixedWindowRateLimit('Too many roster assessments. Try again in a minute.', 2)

const reviews = new RecentlyUsed<string, string>(CACHE_SIZE)
const pending = new Map<string, Promise<string>>()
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
  if (source.source === 'public' && (!('updatedAt' in roster) || roster.updatedAt !== source.updatedAt))
    throw new Response('The saved roster changed. Reopen the roster to assess this version.', { status: 409 })
  const picks = roster.picks.map(({ nickname: _nickname, note: _note, ...pick }) => pick)
  if (!picks.length) return null
  const input = {
    ...savedRosterPriceInput({ ...roster, picks }),
    pointsBudget: roster.pointsBudget ?? null,
  }
  const key = createHash('sha256')
    .update(canonicalJson([snapshotRevision(), MODEL, PROMPT, input]))
    .digest('hex')
  return { input, key }
}

export async function rosterAssessmentStatus(source: AssessmentSource) {
  if (!configuration()) return null
  const current = await assessmentInput(source)
  if (!current) return null
  const review = reviews.get(current.key) ?? null
  return { review, current: review !== null, quotaSpent: dailyBudget().used >= DAILY_RUNS }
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
        movement: sheet.profiles.flatMap((profile) => profile.values.filter(({ kind }) => kind === 'movement').map(({ value }) => value)),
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
  const evidence = {
    roster: {
      faction: roster.faction,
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
        .filter(({ key }) => !['movement', 'generation'].includes(key))
        .map(({ label, detail, units: contributingUnits, notCalculated }) => ({ label, detail, units: contributingUnits, notCalculated })),
    ),
    attachments: grades.units.flatMap(({ name, attached }) => (attached?.length ? [{ name, attached }] : [])),
    detachments,
    unitRules,
  }
  const full = canonicalJson(evidence)
  if (Buffer.byteLength(full) <= PROMPT_BYTES) return full
  const compact = canonicalJson({
    ...evidence,
    unitRules: [],
    omitted: 'Datasheet rule summaries and movement profiles exceed the context budget.',
  })
  if (Buffer.byteLength(compact) <= PROMPT_BYTES) return compact
  throw new Response('This roster is too large to assess in the pilot.', { status: 422 })
}

const responseSchema = z.object({
  choices: z.tuple([z.object({ finish_reason: z.string().optional(), message: z.object({ content: z.string().max(5_000) }) })]),
})

async function generate(
  source: AssessmentSource,
  current: NonNullable<Awaited<ReturnType<typeof assessmentInput>>>,
  config: NonNullable<ReturnType<typeof configuration>>,
  address: string,
) {
  const evidence = await assessmentEvidence(current.input)
  // Evidence can take several seconds to calculate. Check publication and the revision again before sending it.
  if ((await assessmentInput(source))?.key !== current.key)
    throw new Response('This roster changed. Reopen its assessment and try again.', { status: 409 })
  const today = checkBudget(address)
  today.used++
  today.addresses.set(address, (today.addresses.get(address) ?? 0) + 1)
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.account)}/ai/v1/chat/completions`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        reasoning_effort: 'low',
        messages: [
          { role: 'system', content: PROMPT },
          { role: 'user', content: evidence },
        ],
        max_tokens: OUTPUT_TOKENS,
      }),
      signal: AbortSignal.timeout(30_000),
    },
  ).catch(() => null)
  if (response?.status === 429) throw new Response('The assessment service is at its limit right now. Try again later.', { status: 429 })
  if (!response?.ok) throw new Response('The roster assessment service is unavailable right now.', { status: 503 })
  const result = responseSchema.safeParse(await response.json().catch(() => null))
  if (!result.success) throw new Response('The assessment could not be read. Try again later.', { status: 503 })
  const choice = result.data.choices[0]
  const review = choice.message.content.replace(/^\s*<think>[\s\S]*?<\/think>/i, '').trim()
  if (!review || choice.finish_reason === 'length') throw new Response('The assessment did not finish. Try again later.', { status: 503 })
  reviews.set(current.key, review)
  return review
}

export async function generateRosterAssessment(source: AssessmentSource, request: Request) {
  const config = configuration()
  const current = config && (await assessmentInput(source))
  if (!config || !current) throw new Response('This roster is unavailable for assessment.', { status: 404 })
  const cached = reviews.get(current.key)
  if (cached) return { review: cached, current: true, quotaSpent: dailyBudget().used >= DAILY_RUNS }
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
  const sameVersion = source.source !== 'public' || ('updatedAt' in latest && latest.updatedAt === source.updatedAt)
  return { review, current: sameVersion, quotaSpent: dailyBudget().used >= DAILY_RUNS }
}
