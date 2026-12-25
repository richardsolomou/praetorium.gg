import {
  COMBAT_PHASES,
  inRange,
  rerollRank,
  rollAdjustmentMatters,
  SNAP_SHOOTING_IGNORES,
  type CombatInput,
  type CombatPhase,
} from './combat'
import type { CombatAdjustments } from './combatAdjustments'

/** `modifier` is its path in the adjustments, such as `weapons.ranged.damage`. */
export type IgnoredAdjustment = { modifier: string; value: unknown; reason: string }

type Scope = 'all' | CombatPhase
/** `without` holds the adjustments that drop this modifier; it changes nothing only when none of them changes a phase. */
type Leaf = { path: string; value: unknown; phases: readonly CombatPhase[]; without: CombatAdjustments[]; scope?: Scope; field: string }

const inactive = (value: unknown) => value === undefined || value === false || value === 0

export const without = <Holder extends object>(holder: Holder | undefined, ...fields: readonly string[]): Holder =>
  Object.fromEntries(Object.entries(holder ?? {}).filter(([key]) => !fields.includes(key))) as Holder

// Numeric steps add up across scopes, while every other choice a phase makes replaces the one All makes.
const ADDS = new Set(['hitModifier', 'woundModifier', 'skill', 'strength', 'attacks', 'ap', 'damage'])
/**
 * Such a choice is judged both against All's, which takes over without it, and against neither, so a phase "none" that undoes All's
 * re-roll counts, and of two equal choices only All's is reported.
 */
const alsoAll = (scope: Scope, field: string) => scope !== 'all' && !ADDS.has(field)

function adjustmentLeaves(adjustments: CombatAdjustments): Leaf[] {
  const scopes = ['all', ...COMBAT_PHASES] as const
  const reach = (scope: Scope) => (scope === 'all' ? COMBAT_PHASES : [scope])
  return [
    ...scopes.flatMap((scope) =>
      Object.entries(adjustments[scope] ?? {}).flatMap(([field, value]) =>
        inactive(value)
          ? []
          : [
              {
                path: `${scope}.${field}`,
                value,
                phases: reach(scope),
                scope,
                field,
                without: [
                  { ...adjustments, [scope]: without(adjustments[scope], field) },
                  ...(alsoAll(scope, field)
                    ? [{ ...adjustments, [scope]: without(adjustments[scope], field), all: without(adjustments.all, field) }]
                    : []),
                ],
              },
            ],
      ),
    ),
    ...scopes.flatMap((scope) =>
      Object.entries(adjustments.weapons?.[scope] ?? {}).flatMap(([field, value]) =>
        inactive(value)
          ? []
          : [
              {
                path: `weapons.${scope}.${field}`,
                value,
                phases: reach(scope),
                scope,
                field,
                without: [
                  { ...adjustments, weapons: { ...adjustments.weapons, [scope]: without(adjustments.weapons?.[scope], field) } },
                  ...(alsoAll(scope, field)
                    ? [
                        {
                          ...adjustments,
                          weapons: {
                            ...adjustments.weapons,
                            [scope]: without(adjustments.weapons?.[scope], field),
                            all: without(adjustments.weapons?.all, field),
                          },
                        },
                      ]
                    : []),
                ],
              },
            ],
      ),
    ),
    ...Object.entries(adjustments.target ?? {}).flatMap(([field, value]) =>
      inactive(value)
        ? []
        : [
            {
              path: `target.${field}`,
              value,
              phases: COMBAT_PHASES,
              field,
              without: [{ ...adjustments, target: without(adjustments.target, field) }],
            },
          ],
    ),
    ...(adjustments.feelNoPain
      ? [
          {
            path: 'feelNoPain',
            value: adjustments.feelNoPain,
            phases: COMBAT_PHASES,
            field: 'feelNoPain',
            without: [{ ...adjustments, feelNoPain: undefined }],
          },
        ]
      : []),
  ]
}

export const SNAP_SHOOTING_REASON =
  'Fire Overwatch hits on its own unmodified roll, with no re-rolls or Critical Hits, whatever the BS or modifiers.'
const HIT_FIELDS = new Set<string>([...SNAP_SHOOTING_IGNORES.options, ...SNAP_SHOOTING_IGNORES.weapon])
export const snapShootingIgnores = (input: CombatInput | null | undefined, field: string, value?: unknown) =>
  Boolean(input?.options.snapShooting) && (HIT_FIELDS.has(field) || (field === 'commandReroll' && value === 'hit'))

/** A Command Re-roll then has no die left to take. */
function alreadyRerolled(input: CombatInput, kind: 'hit' | 'wound') {
  const full = rerollRank.failed
  return input.weapons
    .filter((weapon) => inRange(weapon, input.options))
    .every((weapon) => {
      if (kind === 'hit' && weapon.torrent) return true
      const option = kind === 'hit' ? input.options.hitReroll : input.options.woundReroll
      const printed = kind === 'hit' ? weapon.hitReroll : weapon.twinLinked ? 'failed' : weapon.woundReroll
      return Math.max(rerollRank[option], rerollRank[printed ?? 'none']) >= full
    })
}

/** Torrent hits without a roll, so it never scores the Critical Hit that Sustained Hits needs. */
export function onlyTorrentAttacks(input: CombatInput) {
  const reaching = input.weapons.filter((weapon) => inRange(weapon, input.options))
  return reaching.length > 0 && reaching.every((weapon) => weapon.torrent)
}

export interface SustainedSplit {
  /** Phases whose own choice replaces an All one. */
  replaced: CombatPhase[]
  /** Phases whose attacks all have Torrent. */
  torrent: CombatPhase[]
  /** Phases whose weapons already print equal or better Sustained Hits. */
  printed: CombatPhase[]
}

/** Each phase goes under the first reason that holds. */
export function splitSustained(
  phases: readonly CombatPhase[],
  replaced: (phase: CombatPhase) => boolean,
  scenarios: Partial<Record<CombatPhase, CombatInput | null>>,
): SustainedSplit {
  const own = phases.filter(replaced)
  const torrent = phases.filter((phase) => !own.includes(phase) && onlyTorrentAttacks(scenarios[phase]!))
  return { replaced: own, torrent, printed: phases.filter((phase) => !own.includes(phase) && !torrent.includes(phase)) }
}

/** Undefined where every phase shares one reason, which each caller words itself. */
export function sustainedMixedReason({ replaced, torrent, printed }: SustainedSplit) {
  const clauses = [
    torrent.length &&
      `the ${torrent.join(' and ')} attacks all have Torrent, which hits without a roll, so none scores a Critical Hit for Sustained Hits`,
    replaced.length && `the ${replaced.join(' and ')} choice replaces this one`,
    printed.length && `the ${printed.join(' and ')} weapons already have equal or better Sustained Hits`,
  ].filter((clause): clause is string => Boolean(clause))
  if (clauses.length < 2) return undefined
  const reason = clauses.join(', and ')
  return `${reason[0]!.toUpperCase()}${reason.slice(1)}.`
}

const ownValue = (leaf: Leaf, adjustments: CombatAdjustments, phase: CombatPhase) =>
  leaf.path.startsWith('weapons.') ? adjustments.weapons?.[phase]?.[leaf.field as never] : adjustments[phase]?.[leaf.field as never]

/** Undefined where it changes some phase, or the leaf is no Sustained Hits. */
function sustainedInert(
  leaf: Leaf,
  reached: readonly CombatPhase[],
  adjustments: CombatAdjustments,
  scenarios: Partial<Record<CombatPhase, CombatInput>>,
  unchangedIn: (phase: CombatPhase) => boolean,
) {
  if (!leaf.path.startsWith('weapons.') || leaf.field !== 'sustained') return undefined
  const split = splitSustained(reached, (phase) => leaf.scope === 'all' && ownValue(leaf, adjustments, phase) !== undefined, scenarios)
  return [...split.replaced, ...split.printed].every(unchangedIn) ? split : undefined
}

function ignoredReason(
  leaf: Leaf,
  reached: readonly CombatPhase[],
  adjustments: CombatAdjustments,
  scenarios: Partial<Record<CombatPhase, CombatInput>>,
  sustained: ReturnType<typeof sustainedInert>,
) {
  if (leaf.scope === 'all' && !ADDS.has(leaf.field)) {
    if (reached.every((phase) => ownValue(leaf, adjustments, phase) !== undefined))
      return `The ${reached.join(' and ')} choice replaces this one.`
  }
  if (leaf.field === 'commandReroll' && (leaf.value === 'hit' || leaf.value === 'wound')) {
    const kind = leaf.value
    if (reached.every((phase) => alreadyRerolled(scenarios[phase]!, kind)))
      return `Every attack here can already re-roll its ${kind === 'hit' ? 'Hit' : 'Wound'} roll, and a die is never re-rolled twice.`
  }
  if (sustained) {
    const mixed = sustainedMixedReason(sustained)
    if (mixed) return mixed
    if (sustained.torrent.length)
      return 'Every attack here has Torrent, which hits without a roll, so none scores a Critical Hit for Sustained Hits.'
    return 'The weapons here already have equal or better Sustained Hits.'
  }
  if (
    leaf.path.startsWith('weapons.') &&
    (leaf.field === 'damage' || leaf.field === 'attacks') &&
    typeof leaf.value === 'number' &&
    leaf.value < 0
  )
    return leaf.field === 'damage'
      ? 'A Damage of 1 cannot go lower, and a random Damage such as D6 keeps its dice. For −1 Damage to attacks against the defender, set target.damageReduction instead.'
      : 'An Attacks of 1 cannot go lower, and a random Attacks such as D6 keeps its dice.'
  return 'It changes no attack in this matchup.'
}

/** Each with why, so a caller never reads a result that silently left one out. */
export function ignoredAdjustments(
  adjustments: CombatAdjustments,
  scenario: (phase: CombatPhase, adjustments: CombatAdjustments) => CombatInput | null,
): IgnoredAdjustment[] {
  const scenarios = Object.fromEntries(
    COMBAT_PHASES.flatMap((phase) => [[phase, scenario(phase, adjustments)]]).filter(([, input]) => input),
  ) as Partial<Record<CombatPhase, CombatInput>>
  // A phase with no attacks can't be changed by any modifier, so one that reaches no other phase is reported on its own.
  const attacking = new Set(COMBAT_PHASES.filter((phase) => scenarios[phase]?.weapons.length || scenarios[phase]?.mortalWounds?.length))
  return adjustmentLeaves(adjustments).flatMap((leaf) => {
    const built = leaf.phases.filter((phase) => scenarios[phase])
    if (!built.length) return []
    const reached = built.filter((phase) => attacking.has(phase))
    if (!reached.length)
      return [{ modifier: leaf.path, value: leaf.value, reason: `The attacker makes no ${built.join(' or ')} attacks here.` }]
    // A BS or WS step can change the weapon and still no roll, where it passes 2+ or 6+ or the weapon ignores Cover.
    const same = (current: CombatInput, other: CombatInput | null) =>
      leaf.field === 'skill' && other ? !rollAdjustmentMatters(current, other, 'hit') : JSON.stringify(other) === JSON.stringify(current)
    const unchangedIn = (phase: CombatPhase) => leaf.without.every((other) => same(scenarios[phase]!, scenario(phase, other)))
    const unchanged = reached.every(unchangedIn)
    // Snap Shooting has a reason of its own, so any other is given for the phases it leaves.
    const snap = reached.filter((phase) => snapShootingIgnores(scenarios[phase], leaf.field, leaf.value))
    const others = reached.filter((phase) => !snap.includes(phase))
    const sustained = others.length ? sustainedInert(leaf, others, adjustments, scenarios, unchangedIn) : undefined
    const rerolled =
      leaf.field === 'commandReroll' &&
      (leaf.value === 'hit' || leaf.value === 'wound') &&
      others.length > 0 &&
      others.every((phase) => alreadyRerolled(scenarios[phase]!, leaf.value as 'hit' | 'wound'))
    if (!unchanged && !rerolled && !sustained) return []
    const reasons = [
      ...(snap.length ? [SNAP_SHOOTING_REASON] : []),
      ...(others.length ? [ignoredReason(leaf, others, adjustments, scenarios, sustained)] : []),
    ]
    return [{ modifier: leaf.path, value: leaf.value, reason: reasons.join(' ') }]
  })
}
