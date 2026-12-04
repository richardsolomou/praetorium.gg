import {
  allocation,
  convolve,
  diceExpression,
  diceWeights,
  targetModels,
  targetWounds,
  type CombatInput,
  type DiceExpression,
} from './combat'
import { uniqueBy } from './collections'
import { combatTextKey, normalizeCombatText } from './combatRuleCompiler'
import { combatRuleTarget, type CombatTarget } from './combatRules'

/** The end of a phase a recovery happens at: one of the player's own turn, or of any phase in either player's turn. */
export type RecoveryMoment = {
  at: 'phase-end'
  phase: 'command' | 'movement' | 'shooting' | 'charge' | 'fight' | 'any'
  turn: 'own' | 'any'
}

/** The rule's own unit, or one the player selects, or each unit standing, within range of the rule's model and with its keywords. */
export type RecoveryReach = { to: 'own' } | { to: 'selected' | 'aura'; withinInches: number; target: CombatTarget }

/**
 * What a rule restores between attacks. A unit heals one wound at a time: a model that has lost wounds regains one, else a
 * destroyed model that is not a CHARACTER returns with one wound left. One model regains lost wounds alone, and no wound
 * it cannot take returns a model. A heal that `activates` a named ability, as Reanimation Protocols, heals the `extra`
 * wounds every rule adding to that ability gives too.
 */
export type CombatRecovery =
  | {
      heals: 'unit' | 'model'
      wounds: DiceExpression
      moment: RecoveryMoment
      reach: RecoveryReach
      activates?: string
      oncePerBattle?: true
      /** The member of an attached unit whose rule it is, by its datasheet's name: it heals only while that member stands. */
      source?: string
    }
  | { extra: string; wounds: DiceExpression; reach: RecoveryReach }

export type CombatHeal = Extract<CombatRecovery, { heals: string }>

/** A text's recovery as typed effects; `unread` where its words restore wounds or models in a way this reader cannot type. */
export type RecoveryReading = { recovery: CombatRecovery[] } | { unread: true }

const DICE = String.raw`(\d*D[36](?:\+\d+)?|\d+)`
const PHASE = String.raw`(Command|Movement|Shooting|Charge|Fight)`
/** A keyword phrase in capitals, as NECRONS or NECRONS INFANTRY/NECRONS MOUNTED; any other naming is left unread. */
const KEYWORDS = String.raw`([A-Z][A-Z0-9 '/-]*?)`

const RECOVERS =
  /\bheals?\b|\bregains?\b.*\bwounds?\b|\bresurrects?\b|\breanimates?\b|\bregenerat\w*\b|\bactivat\w*\b[^.]*\b(?:roll|wounds?)\b|\breturn(?:s|ed)?\b.*\bdestroyed\b|\bdestroyed\b.*\breturned\b/i

const READERS: { pattern: RegExp; read: (match: RegExpExecArray) => CombatRecovery | null }[] = [
  {
    // Each unit with the rule activates the named ability at the end of a phase of its own turn, healing as it does.
    pattern: new RegExp(
      String.raw`^(?:If your Army Faction is [^,]+, )?at the end of your ${PHASE} phase, each friendly unit with this ability that is on the battlefield activates its ([^:]+): - When a unit's \2 activate, that unit heals ${DICE} wounds?\.?$`,
      'i',
    ),
    read: ([, phase, ability, wounds]) =>
      heal('unit', wounds!, { at: 'phase-end', phase: phaseOf(phase!), turn: 'own' }, { to: 'own' }, { activates: ability! }),
  },
  {
    // Once per battle, at the end of any phase, the rule's unit or one selected nearby activates the named ability, healing more than it would.
    pattern: new RegExp(
      String.raw`^\(Once per battle(?:, per unit)?\) At the end of any phase, you can use this ability\. If you do, (?:this unit|select up to one friendly ${KEYWORDS} unit within (\d+)" of this (?:unit|model)\. That unit) resurrects: - When a unit resurrects, that unit's ([^,]+?) activate, but that unit heals ${DICE} wounds? \(instead of ${DICE} wounds?\)\. You cannot resurrect more than one unit per turn\.?$`,
      'i',
    ),
    read: ([, keywords, inches, ability, wounds]) =>
      heal('unit', wounds!, { at: 'phase-end', phase: 'any', turn: 'any' }, reach('selected', keywords, inches), {
        activates: ability!,
        oncePerBattle: true,
      }),
  },
  {
    // Units standing near the rule's model heal more each time the named ability activates for them.
    pattern: new RegExp(
      String.raw`^While a friendly ${KEYWORDS} unit is within (\d+)" of this model, each time that unit's ([^,]+?) activate, that unit heals an additional ${DICE} wounds?\.?$`,
      'i',
    ),
    read: ([, keywords, inches, ability, wounds]) => {
      const amount = diceExpression(wounds!)
      const near = reach('aura', keywords, inches)
      return amount && near ? { extra: ability!, wounds: amount, reach: near } : null
    },
  },
  {
    // At the end of a phase of the player's own turn, one model the player selects near the rule's model regains lost wounds.
    pattern: new RegExp(
      String.raw`^At the end of your ${PHASE} phase, select one friendly ${KEYWORDS} model within (\d+)" of (?:the bearer|this model)\. That model regains up to ${DICE} lost wounds?\.(?: Each model can only be selected for this ability once per turn\.?)?$`,
      'i',
    ),
    read: ([, phase, keywords, inches, wounds]) =>
      heal('model', wounds!, { at: 'phase-end', phase: phaseOf(phase!), turn: 'own' }, reach('selected', keywords, inches)),
  },
]

/**
 * The recovery a rule's words state, read only from whole texts of the shapes above, so a rule restoring wounds in any other
 * way is reported unread rather than half applied; null where the words restore nothing.
 */
export function recoveryIn(words: string): RecoveryReading | null {
  const text = normalizeCombatText(words)
  if (!RECOVERS.test(text)) return null
  for (const { pattern, read } of READERS) {
    const match = pattern.exec(text)
    if (!match) continue
    const recovery = read(match)
    return recovery ? { recovery: [recovery] } : { unread: true }
  }
  return { unread: true }
}

const phaseOf = (phase: string) => phase.toLowerCase() as RecoveryMoment['phase']

function heal(
  heals: CombatHeal['heals'],
  wounds: string,
  moment: RecoveryMoment,
  recipient: RecoveryReach | null,
  extra: Pick<CombatHeal, 'activates' | 'oncePerBattle'> = {},
): CombatHeal | null {
  const amount = diceExpression(wounds)
  return amount && recipient ? { heals, wounds: amount, moment, reach: recipient, ...extra } : null
}

/** The rule's own unit where no keywords name the units in range, else those units; null where the keywords cannot be read. */
function reach(to: 'selected' | 'aura', keywords: string | undefined, inches: string | undefined): RecoveryReach | null {
  if (keywords === undefined) return { to: 'own' }
  // Slashed keywords are alternatives, which the rule target reads from words joined by "or".
  const target = combatRuleTarget('', keywords.replaceAll('/', ' or '))
  return target?.allowed.length ? { to, withinInches: Number(inches), target } : null
}

/** A gap holds the end of the enemy's turn and the unit's own turn, and each turn sees one unit resurrect. */
const RESURRECTIONS_PER_GAP = 2

/** Heals alike but for their source and reach, field by field, so the order an effect was built in changes nothing. */
const healKey = ({ heals, wounds, moment, activates, oncePerBattle }: CombatHeal) =>
  JSON.stringify([
    heals,
    wounds.dice,
    wounds.sides,
    wounds.bonus,
    moment.at,
    moment.phase,
    moment.turn,
    activates === undefined ? null : combatTextKey(activates),
    oncePerBattle ?? false,
  ])

/** The order recovery resolves in after an enemy turn: as that turn's phases end, then through the player's own turn. */
const MOMENTS: RecoveryMoment['phase'][] = ['any', 'command', 'movement', 'shooting', 'charge', 'fight']

export type CombatRecovered = {
  /** The chance of each number of wounds lost, from the state the target starts in, once recovery resolves. */
  lost: number[]
  meanWounds: number
  meanModels: number
}

/**
 * A unit's state once the recovery in `recovery` resolves between two enemy turns, each heal once, from the exact chance of
 * each number of wounds it lost to the first (`CombatResult.damage`, by wounds lost from the state `target` starts in),
 * so no heal takes it past that state. Wounds lost follow `target`'s allocation order, so the model a heal restores and
 * the one it returns are the ones attacks reach next. A destroyed unit recovers nothing, and nor does a Bodyguard unit
 * whose last model is destroyed while its Leader stands, as they are separate units from then on (19.01.01). A heal at
 * the end of any phase resolves first, as the enemy's turn ends, before the unit's own turn can take more from it.
 * Heals alike but for their source, as two Technomancers' repairs, heal once, from any source still standing, as a
 * model is picked for a repair once a turn, and alike extras add once, as an aura applies once (22.01). At most two
 * once-per-battle heals resolve in a gap, one in each turn it holds, as one unit resurrects a turn.
 */
export function recoverBetweenTurns(
  target: CombatInput['target'],
  lost: readonly number[],
  recovery: readonly CombatRecovery[],
): CombatRecovered {
  const layout = allocation(target)
  const byHeal = new Map<string, CombatHeal[]>()
  // Each once-per-battle heal is a use of its own; other heals alike are one, brought by every source.
  recovery.forEach((effect, at) => {
    if (!('heals' in effect)) return
    const key = effect.oncePerBattle ? `${healKey(effect)}#${at}` : healKey(effect)
    byHeal.set(key, [...(byHeal.get(key) ?? []), effect])
  })
  const resurrections = new Set([...byHeal.values()].filter((sources) => sources[0]!.oncePerBattle).slice(0, RESURRECTIONS_PER_GAP))
  const heals = [...byHeal.values()]
    .filter((sources) => !sources[0]!.oncePerBattle || resurrections.has(sources))
    .toSorted((left, right) => MOMENTS.indexOf(left[0]!.moment.phase) - MOMENTS.indexOf(right[0]!.moment.phase))
  const extras = uniqueBy(
    recovery.filter((effect): effect is Exclude<CombatRecovery, CombatHeal> => 'extra' in effect),
    ({ extra, wounds }) => JSON.stringify([combatTextKey(extra), wounds.dice, wounds.sides, wounds.bonus]),
  )
  const groupAt = (at: number) => target.groups[layout.group[at]!]!
  // Where one model's wounds end and the next's begin, as allocation counts them, whatever wounds either started with.
  const sameModel = (at: number) => layout.killed[at - 1] === layout.killed[at]
  // How far a heal can take each state: one model regains only the wounds the current model lost, and a unit returns the
  // models allocation reaches before it one at a time. A CHARACTER never returns, and once allocation has reached one,
  // every model ahead of it is destroyed and its Bodyguard unit gone.
  const floor = (kind: CombatHeal['heals'], at: number) => {
    if (at >= layout.total) return at
    const steps = (to: number) => sameModel(to) || (kind === 'unit' && !groupAt(to).character && !groupAt(to - 1).character)
    let to = at
    while (to > 0 && steps(to)) to--
    return to
  }
  // A target that names no group for the source, as a unit of one member, cannot lose it apart from the rest.
  const standing = (source: string, at: number) =>
    !target.groups.some((group) => group.unit === source) ||
    target.groups.some((group, index) => group.unit === source && index >= layout.group[at]!)
  let state = [...lost]
  for (const sources of heals) {
    const step = sources[0]!
    const activation = step.activates && combatTextKey(step.activates)
    const weights = extras
      .filter((effect) => combatTextKey(effect.extra) === activation)
      .reduce((total, effect) => convolve(total, diceWeights(effect.wounds)), diceWeights(step.wounds))
    const next = state.map(() => 0)
    state.forEach((chance, at) => {
      if (!chance) return
      const brought = sources.some(({ source }) => source === undefined || standing(source, at))
      const lowest = brought ? floor(step.heals, at) : at
      weights.forEach((weight, wounds) => {
        if (weight) next[Math.max(lowest, at - wounds)]! += chance * weight
      })
    })
    state = next
  }
  const models = targetModels(target)
  return {
    lost: state,
    meanWounds: state.reduce((total, chance, at) => total + chance * (targetWounds(target) - at), 0),
    meanModels: state.reduce((total, chance, at) => total + chance * (models - layout.killed[at]!), 0),
  }
}
