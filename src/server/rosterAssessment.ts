import { createHash } from 'node:crypto'
import { ROSTER_TOO_LARGE, rosterAssessmentContentKey, type AssessmentSource, type RosterReview } from '../contracts/rosterAssessment'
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
import { foughtCombatant, rosterProjectionCache } from '../shared/rosterCombatRules'
import { foughtList } from '../shared/rosterDetachments'
import { rosterDatasheetSelections } from '../shared/rosterDatasheetContext'
import { withVsDataSaves } from '../shared/vsDataSaves'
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
// A warm replica grades a 2,000-point list in about a second, so a few seconds covers it with room for a busy pool.
const GRADE_BUDGET_MS = 5_000
const DAILY_RUNS = 50
const DAILY_RUNS_PER_ADDRESS = 2
const CACHE_SIZE = 256
const limitGeneration = fixedWindowRateLimit('Too many roster assessments. Try again in a minute.', 2)

const reviews = new RecentlyUsed<string, RosterReview>(CACHE_SIZE)
const pending = new Map<string, Promise<RosterReview>>()
/**
 * Reviews made without their grade because it ran past its budget, by review key, with whether the grade has landed in
 * the cache since. Once it has, the next open makes the review again with it, once: a refreshed key never waits again.
 */
const provisional = new Map<string, { landed: boolean }>()
const refreshed = new Set<string>()
const refreshDue = (key: string) => provisional.get(key)?.landed === true
const remember = <T>(collection: Set<T> | Map<T, unknown>, key: T) => {
  if (collection.size > CACHE_SIZE) collection.delete(collection.keys().next().value as T)
  return key
}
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
  const spent = quotaSpent(request)
  // A review made without its grade stays current until the grade lands, then asks for its one refresh.
  const due = review !== null && refreshDue(current.key) && !spent
  return { review, current: review !== null && !due, waitingForSave: !current.matches, quotaSpent: spent }
}

const summaryText = (summary: Parameters<typeof servedRuleSummary>[0] | null | undefined) =>
  summary ? servedRuleSummary(summary).text : undefined

const profileFacts = ({ name, values }: Datasheet['profiles'][number]) => ({
  name,
  stats: Object.fromEntries(
    values.filter(({ name: label }) => datasheetCharacteristicKind(label) !== 'other').map(({ name: label, value }) => [label, value]),
  ),
})

const OUT_OF_TIME = Symbol('out of time')

/**
 * The roster's measured grade, or null when it fails or takes longer than its budget, so the grade never fails or
 * holds up the review: a busy pool can take far longer than the review should wait. The measurement itself keeps
 * running into the shared cache, and `landing` settles with it when the budget ran out first.
 */
async function measuredGrade({
  pointsBudget: _pointsBudget,
  ...input
}: PriceInput & { pointsBudget: number | null }): Promise<{ grades: RosterGrades | null; landing?: Promise<RosterGrades | null> }> {
  const measured = (async () => calculateRosterGrades(input, new AbortController().signal))().catch((error: unknown) => {
    console.warn({ event: 'roster_assessment_grade_failed', reason: error instanceof Error ? error.name : 'unknown' })
    return null
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  const outOfTime = new Promise<typeof OUT_OF_TIME>((resolve) => {
    timer = setTimeout(() => resolve(OUT_OF_TIME), GRADE_BUDGET_MS)
  })
  try {
    const first = await Promise.race([measured, outOfTime])
    if (first !== OUT_OF_TIME) return { grades: first }
    console.warn({ event: 'roster_assessment_grade_failed', reason: 'budget' })
    return { grades: null, landing: measured }
  } finally {
    clearTimeout(timer)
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
      rows: rows.map(({ key: row, label: name, score: measured, detail, notCalculated, notCalculatedEntries }) => ({
        key: row,
        label: name,
        score: measured,
        ...(compact ? {} : { detail }),
        ...(notCalculated?.length ? { notCalculated } : {}),
        ...(notCalculatedEntries?.length ? { notCalculatedEntries } : {}),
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
  const [roster, corpus, loaded, rules, factions, faction, defences, measured] = await Promise.all([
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
  const { grades, landing } = measured

  const currentIds = currentFactionIdsOf(factions?.factions ?? [])
  const factionOwner = faction && { catalogueId: input.catalogueId, subject: `@${routeSlug(faction.displayName)}` }
  // A rule only its VS Data record lists has no words, and a chapter inherits it from its parent's record, so its id is
  // what finds it.
  const armyRules = (faction?.armyRules ?? []).map(({ name, description, vsDataId }) => ({
    name,
    summary: summaryText(
      (!description && vsDataId && corpus.summaries.byId(input.catalogueId, vsDataId)) ||
        corpus.summaries.rule(description, { name, owner: factionOwner ?? undefined }),
    ),
  }))
  // Filtered to the Detachments the list buys once, so each unit's projection reuses the selections prepared from it.
  const fielded = foughtList(loaded, { catalogueId: input.catalogueId, detachmentIds: input.detachmentIds, picks: units })
  const prepared = rosterDatasheetSelections(loaded, fielded)
  const cache = rosterProjectionCache()
  const entriesByLoadout = new Map<string, number[]>()
  const missingLoadouts: number[] = []
  const unitRules = units.flatMap((pick, pickIndex) => {
    const combatant = foughtCombatant(loaded, rules, { ...fielded, pickIndex }, prepared, { attachmentChoices: false, cache })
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
      rules: [...sheet.abilities, ...(sheet.enhancements ?? [])].map(({ id, name, kind, description, vsDataId, models, condition }) => {
        const summary = summaryText(
          (vsDataId && corpus.summaries.byId(catalogueId, vsDataId)) || corpus.summaries.rule(description, { name, id, owner }),
        )
        // A datasheet lists its army's rules among its abilities. Where a unit's rule has the same name and summary as one,
        // it points at that army rule instead of repeating the summary, which armyRules gives once: repeated on every unit,
        // it can fill a quarter of the budget. A same-named rule with its own wording keeps its own summary.
        const armyRule = summary ? armyRules.findIndex((rule) => rule.name === name && rule.summary === summary) : -1
        return armyRule < 0 ? { name, kind, models, condition, summary } : { name, kind, models, condition, summary: undefined, armyRule }
      }),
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
  // The last step keeps which rules each unit has, but not what they do. A rule that is one of the army rules still
  // points at it, whose summary armyRules keeps.
  const ruleNames = {
    ...withoutWeapons,
    unitRules: withoutWeapons.unitRules.map(({ rules: summarised, ...rest }) => ({
      ...rest,
      rules: summarised.map(({ summary: _summary, ...rule }) => rule),
    })),
    omitted: `${withoutWeapons.omitted} Unit rule summaries also exceed the budget, so unit rules list names only: a missing summary does not mean the rule has no effect.`,
  }
  const fullGrade = grades && { grade: gradeEvidence(grades, false) }
  const compactGrade = grades && { grade: gradeEvidence(grades, true) }
  const compacted = { ...essential, omitted }
  // Each step of roster evidence tries the full grade, then the compact one, then none, before dropping any of that
  // evidence: the grade never takes the place of roster evidence that fitted before it.
  const candidates = [evidence, compacted, withoutWeapons, ruleNames].flatMap((step) =>
    fullGrade && compactGrade ? [{ ...step, ...fullGrade }, { ...step, ...compactGrade }, step] : [step],
  )
  let bytes = Infinity
  for (const candidate of candidates) {
    const text = canonicalJson(candidate)
    const size = Buffer.byteLength(text)
    if (size <= PROMPT_BYTES) return { text, context, keys: Object.keys(candidate), landing }
    bytes = Math.min(bytes, size)
  }
  // Counts how often, and by how much, a list misses the budget, to judge whether compacting the evidence further pays.
  console.warn({ event: 'roster_assessment_too_large', bytes })
  throw new Response(ROSTER_TOO_LARGE, { status: 422 })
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
  provisional.delete(current.key)
  if (evidence.landing && !refreshed.has(current.key)) {
    const mark = { landed: false }
    provisional.set(remember(provisional, current.key), mark)
    void evidence.landing.then((grades) => (mark.landed = grades !== null))
  }
  return review
}

const saveMismatch = () => new Response('This roster version is not saved on the server yet.', { status: 409 })

export async function generateRosterAssessment(source: AssessmentSource, request: Request) {
  const config = configuration()
  const current = config && (await assessmentInput(source))
  if (!config || !current) throw new Response('This roster is unavailable for assessment.', { status: 404 })
  if (!current.matches) throw saveMismatch()
  const cached = reviews.get(current.key)
  const refresh = cached !== undefined && refreshDue(current.key)
  if (cached && !refresh) return { review: cached, current: true, waitingForSave: false, quotaSpent: quotaSpent(request) }
  const workKey = canonicalJson([source.source, source.id, current.key])
  let work = pending.get(workKey)
  // Waiting on an assessment that is already running costs nothing, so reopening the dialog meanwhile is never refused.
  if (!work) {
    const limited = limitGeneration(request)
    const busy = pending.size >= 2
    // A refresh the limits refuse keeps serving the review it would have replaced.
    if (cached && (limited || busy || quotaSpent(request)))
      return { review: cached, current: true, waitingForSave: false, quotaSpent: quotaSpent(request) }
    if (limited) throw new Response('Too many roster assessments. Try again in a minute.', { status: 429 })
    if (busy) throw new Response('Roster assessments are busy. Try again in a moment.', { status: 429 })
    const address = clientAddress(request) || 'unknown'
    checkBudget(address)
    if (refresh) {
      provisional.delete(current.key)
      refreshed.add(remember(refreshed, current.key))
    }
    work = generate(source, current, config, address).finally(() => pending.delete(workKey))
    pending.set(workKey, work)
  }
  const review = await work
  const latest = await publicRoster(source)
  if (!latest) throw new Response('This roster is unavailable for assessment.', { status: 404 })
  const sameVersion = source.source !== 'public' || source.contentKey === (await rosterAssessmentContentKey(latest))
  return { review, current: sameVersion, waitingForSave: !sameVersion, quotaSpent: quotaSpent(request) }
}
