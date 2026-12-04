import { createHash } from 'node:crypto'
import { rosterAssessmentContentKey, type AssessmentSource, type RosterReview } from '../contracts/rosterAssessment'
import { RecentlyUsed } from '../core/collections'
import { carriedCount } from '../core/combatLoadout'
import { datasheetCharacteristicKind, datasheetProfileKind, weaponPhase } from '../core/datasheetStructure'
import { ruleReferenceMatches, splitWeaponKeywords } from '../core/ruleReference'
import { routeSlug } from '../core/slug'
import type { Datasheet } from '../core/datasheet'
import type { RosterGrades } from '../core/rosterGrades'
import { canonicalJson } from '../core/text'
import type { PriceInput } from '../contracts/schemas'
import { savedRosterPriceInput } from '../shared/pricing'
import { currentFactionIdsOf } from '../shared/factionReferences'
import { rosterCombatant, rosterProjectionCache } from '../shared/rosterCombatRules'
import { rosterDatasheetSelections } from '../shared/rosterDatasheetContext'
import { withVsDataSaves } from '../shared/vsDataSaves'
import { untilAborted } from '../lib/untilAborted'
import { app } from './app'
import { clientAddress } from './crawlerRequests'
import { fixedWindowRateLimit } from './rateLimit'
import { activeReferenceCorpus } from './referenceApi'
import { referenceDetachment } from './referenceService'
import { detachmentSummaries, servedRuleSummary } from './referenceSummaries'
import { calculateRosterGrades } from './rosterGrades'
import { rosterSummary } from './rosterTools'
import { servedVsDataUnits } from './servedVsData'
import { snapshotRevision } from './snapshotMemo'
import { ASSESSMENT_MODEL, ASSESSMENT_RUBRIC, assessWithModel } from './rosterAssessmentModel'

const PROMPT_BYTES = 36_000
// The grade shares the simulator's workers with every other caller; a review waits this long for it, then goes on without it.
// A measurement still running then finishes into the shared memo, which the next grade of the list reads at once.
const GRADE_TIMEOUT_MS = 30_000
const DAILY_RUNS = 50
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

function quotaSpent(request?: Request) {
  const today = dailyBudget()
  const address = request ? clientAddress(request) || 'unknown' : 'unknown'
  return today.used >= DAILY_RUNS || (today.addresses.get(address) ?? 0) >= DAILY_RUNS_PER_ADDRESS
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

/** Anyone holding an unlisted roster's link can already open it, so its owner has shared it as far as grading needs. */
async function savedSharedRoster(id: string) {
  const roster = await app().service.rosterService.sharedRoster(id)
  return roster && roster.visibility !== 'private' ? roster : null
}

async function publicRoster(source: AssessmentSource) {
  if (source.source === 'public') return savedSharedRoster(source.id)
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

export async function rosterAssessmentStatus(source: AssessmentSource, request?: Request) {
  if (!configuration()) return { disabled: true, review: null, current: false, waitingForSave: false, quotaSpent: false }
  const current = await assessmentInput(source)
  if (!current) return null
  const review = current.matches ? (reviews.get(current.key) ?? null) : null
  return { review, current: review !== null, waitingForSave: !current.matches, quotaSpent: quotaSpent(request) }
}

const summaryText = (summary: Parameters<typeof servedRuleSummary>[0] | null | undefined) =>
  summary ? servedRuleSummary(summary).text : undefined

const profileFacts = ({ name, values }: Datasheet['profiles'][number]) => ({
  name,
  stats: Object.fromEntries(
    values.filter(({ name: label }) => datasheetCharacteristicKind(label) !== 'other').map(({ name: label, value }) => [label, value]),
  ),
})

// Review grades measuring at once, counted until each measurement settles rather than until its review gives up on it.
const GRADES_AT_ONCE = 2
let gradesMeasuring = 0

/**
 * The roster's measured grade, or null when the simulator is busy, slow or fails, so the review never fails on it.
 * Reviews keep out of the agents' lane, whose queue would hold them past this deadline, and take their own two slots
 * instead. A slot stays taken until the measurement settles, so grades a review stopped waiting for can't pile up on the
 * shared workers; a review that finds both taken goes on without the grade at once.
 */
async function measuredGrade({ pointsBudget: _pointsBudget, ...input }: PriceInput & { pointsBudget: number | null }) {
  if (gradesMeasuring >= GRADES_AT_ONCE) {
    console.warn({ event: 'roster_assessment_grade_failed', reason: 'busy' })
    return null
  }
  gradesMeasuring++
  const deadline = AbortSignal.timeout(GRADE_TIMEOUT_MS)
  // A measurement that started runs to the pool's own timeouts, never to this deadline, so the slot is freed when it
  // settles; one whose loading outlasts the deadline never starts.
  const measured = (async () => calculateRosterGrades(input, new AbortController().signal, { startBy: deadline }))()
  void measured.catch(() => {}).finally(() => gradesMeasuring--)
  try {
    return await untilAborted(measured, deadline)
  } catch (error) {
    console.warn({ event: 'roster_assessment_grade_failed', reason: error instanceof Error ? error.name : 'unknown' })
    return null
  }
}

/**
 * The grade as review evidence: its scores, what each unit is credited with and the winning lists it is placed against.
 * The compact form keeps the scores, jobs and what went unmeasured, and drops the row details, shares and rules records.
 */
function gradeEvidence(grades: RosterGrades, compact: boolean) {
  const { tournament } = grades
  return {
    score: grades.score,
    comparedWith: grades.comparedWith,
    peerLists: grades.calibration.lists,
    categories: grades.categories.map(({ key, label, score, rows }) => ({
      key,
      label,
      score,
      rows: rows.map(({ key: row, label: name, score: measured, detail, notCalculated }) => ({
        key: row,
        label: name,
        score: measured,
        ...(compact ? {} : { detail }),
        ...(notCalculated?.length ? { notCalculated } : {}),
      })),
    })),
    missing: grades.missing,
    units: grades.units.map(({ name, points, jobs, shares, rules, entries }) => ({
      name,
      // The roster entries the unit covers, so two copies with different loadouts stay apart.
      ...(entries?.length ? { entries: entries.map(({ entry }) => entry) } : {}),
      points,
      jobs,
      ...(compact ? {} : { shares, rules }),
    })),
    ...(tournament && {
      tournament: {
        lists: tournament.lists,
        cohort: tournament.cohort,
        stapleShare: tournament.stapleShare,
        leftOut: tournament.leftOut,
        ...(compact ? {} : { staples: tournament.staples, unproven: tournament.unproven }),
      },
    }),
    ...(grades.notGraded?.length ? { notGraded: grades.notGraded } : {}),
  }
}

async function assessmentEvidence(input: NonNullable<Awaited<ReturnType<typeof assessmentInput>>>['input']) {
  const { units, ...setup } = input
  const instance = app()
  const [roster, corpus, loaded, rules, factions, faction, defences, grades] = await Promise.all([
    rosterSummary({ ...setup, picks: units, name: '' }),
    activeReferenceCorpus(input.catalogueId),
    instance.catalogueFor(input.catalogueId),
    instance.rulesFor(input.catalogueId),
    instance.factionsFor(),
    instance.factionFor(input.catalogueId),
    servedVsDataUnits(input.catalogueId),
    measuredGrade(input),
  ])
  if (!roster || !loaded || !corpus) throw new Response('Roster evidence is unavailable right now.', { status: 503 })

  const currentIds = currentFactionIdsOf(factions?.factions ?? [])
  const factionOwner = faction && { catalogueId: input.catalogueId, subject: `@${routeSlug(faction.displayName)}` }
  const armyRules = (faction?.armyRules ?? []).map(({ name, description }) => ({
    name,
    summary: summaryText(corpus.summaries.rule(description, { name, owner: factionOwner ?? undefined })),
  }))
  const fielded = { catalogueId: input.catalogueId, detachmentIds: input.detachmentIds, picks: units }
  const prepared = rosterDatasheetSelections(loaded, fielded)
  const cache = rosterProjectionCache()
  const entriesByLoadout = new Map<string, number[]>()
  const missingLoadouts: number[] = []
  const unitRules = units.flatMap((pick, pickIndex) => {
    const combatant = rosterCombatant(loaded, rules, { ...fielded, pickIndex }, prepared, { attachmentChoices: false, cache })
    if (!combatant || combatant.refusedModels) {
      missingLoadouts.push(pickIndex + 1)
      return []
    }
    const { selected: sheet, carriers } = withVsDataSaves(combatant, defences)
    const catalogueId = pick.catalogueId ?? input.catalogueId
    const owner = { catalogueId, subject: sheet.id }
    const weapons = sheet.profiles.flatMap((profile) => {
      const phase = weaponPhase(profile.type)
      const count = phase ? carriers.reduce((total, carrier) => total + carriedCount(carrier, profile), 0) : 0
      return count ? [{ ...profileFacts(profile), phase, count }] : []
    })
    const keywords = weapons.flatMap(({ stats }) =>
      Object.entries(stats).flatMap(([label, value]) =>
        datasheetCharacteristicKind(label) === 'keywords' ? splitWeaponKeywords(value) : [],
      ),
    )
    const facts = {
      unit: sheet.name,
      keywords: sheet.keywords,
      modelKeywords: sheet.modelKeywords,
      profiles: sheet.profiles.filter(({ type }) => datasheetProfileKind(type) === 'unit').map(profileFacts),
      defence: sheet.defence?.map(profileFacts),
      bearerSaves: sheet.bearerSaves,
      weapons,
      rules: [...sheet.abilities, ...(sheet.enhancements ?? [])].map(({ id, name, kind, description, vsDataId, models, condition }) => ({
        name,
        kind,
        models,
        condition,
        summary: summaryText(
          (vsDataId && corpus.summaries.byId(catalogueId, vsDataId)) || corpus.summaries.rule(description, { name, id, owner }),
        ),
      })),
      weaponRules: sheet.keywordRules
        .filter(({ name }) => keywords.some((keyword) => ruleReferenceMatches(keyword, name)))
        .map((rule) => ({ name: rule.name, summary: summaryText(corpus.summaries.keywordRule(rule, owner)) })),
    }
    const key = canonicalJson(facts)
    const existing = entriesByLoadout.get(key)
    if (existing) {
      existing.push(pickIndex + 1)
      return []
    }
    const entries = [pickIndex + 1]
    entriesByLoadout.set(key, entries)
    return [{ entries, ...facts }]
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
        stratagems: detachment.stratagems.map(({ name, cp }, index) => ({ name, cp, summary: summaryText(summaries.stratagems[index]) })),
      }
    })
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
    armyRules,
    detachments,
    unitRules,
    ...(missingLoadouts.length ? { missingLoadouts } : {}),
  }
  const context = {
    faction: roster.faction,
    detachments: roster.detachments.map(({ name }) => name),
    units: roster.units.map(({ entry, name, models, attachedToEntry, wargear }) => ({ entry, name, models, attachedToEntry, wargear })),
  }
  const essential = {
    ...evidence,
    detachments: detachments.map(({ stratagems: _stratagems, ...rest }) => rest),
    unitRules: unitRules.map(({ weaponRules: _weaponRules, ...rest }) => rest),
  }
  const omitted = 'Stratagems and weapon keyword summaries exceed the context budget.'
  const withoutWeapons = {
    ...essential,
    unitRules: essential.unitRules.map(({ weapons: _weapons, ...rest }) => rest),
    omitted: `${omitted} Weapon profiles also exceed the budget. Use simulations for numeric combat claims.`,
  }
  const fullGrade = grades && { grade: gradeEvidence(grades, false) }
  const compactGrade = grades && { grade: gradeEvidence(grades, true) }
  const compacted = { ...essential, omitted }
  // Each step of roster evidence tries the full grade, then the compact one, then none, before dropping any of that
  // evidence: the grade never takes the place of roster evidence that fitted before it.
  const candidates = [evidence, compacted, withoutWeapons].flatMap((step) =>
    fullGrade && compactGrade ? [{ ...step, ...fullGrade }, { ...step, ...compactGrade }, step] : [step],
  )
  for (const candidate of candidates) {
    const text = canonicalJson(candidate)
    if (Buffer.byteLength(text) <= PROMPT_BYTES) return { text, context, keys: Object.keys(candidate) }
  }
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
  const review = await assessWithModel(config, evidence, current.input, async () => {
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
  if (cached) return { review: cached, current: true, waitingForSave: false, quotaSpent: quotaSpent(request) }
  const workKey = canonicalJson([source.source, source.id, current.key])
  let work = pending.get(workKey)
  // Waiting on an assessment that is already running costs nothing, so reopening the dialog meanwhile is never refused.
  if (!work) {
    if (limitGeneration(request)) throw new Response('Too many roster assessments. Try again in a minute.', { status: 429 })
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
  return { review, current: sameVersion, waitingForSave: !sameVersion, quotaSpent: quotaSpent(request) }
}
