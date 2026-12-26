import type { z } from 'zod'
import type { StatChange, UnitKeywordPath, WeaponChange } from '../core/textFacts'
import { titleCaseAbility } from './catalogueAbilityGrants'
import type { changeSchema, VsDataEffect, choiceSchema, treeNodeSchema, combatSchema } from './vsDataEffectBlocks'

export const PROFILE = { ranged: 'Ranged Weapons', melee: 'Melee Weapons' } as const

/** A psychic question adds no keyword answer. */
function pathsOf(tree: readonly z.infer<typeof treeNodeSchema>[]) {
  const found: { reading: number; path: UnitKeywordPath }[] = []
  const walk = (at: number, path: UnitKeywordPath, seen: ReadonlySet<number>) => {
    const node = tree[at]
    if (!node || seen.has(at)) return
    if ('reading' in node) return void found.push({ reading: node.reading, path })
    const next = new Set([...seen, at])
    if ('everyModelHas' in node.ask) {
      const asked = node.ask.everyModelHas
      walk(node.yes, { ...path, every: [...(path.every ?? []), asked] }, next)
      walk(node.no, { ...path, notEvery: [...(path.notEvery ?? []), asked] }, next)
      return
    }
    const asked = 'unitHas' in node.ask ? node.ask.unitHas : 'keyword' in node.ask ? node.ask.keyword : null
    if (asked === null) return
    walk(node.yes, { ...path, has: [...path.has, asked] }, next)
    walk(node.no, { ...path, lacks: [...path.lacks, asked] }, next)
  }
  walk(0, { has: [], lacks: [] }, new Set())
  return found
}

const integral = (change: z.infer<typeof changeSchema> | undefined): change is number => typeof change === 'number'

function shownChangeOf(effect: VsDataEffect, where: Omit<WeaponChange, 'profileTypes'>): { weapon?: WeaponChange; stats: StatChange[] } {
  const scoped = {
    ...where,
    ...(effect.modelKeywords ? { modelKeywords: effect.modelKeywords } : {}),
    ...(effect.excludedModelKeywords ? { excludedModelKeywords: effect.excludedModelKeywords } : {}),
    ...(effect.bearerOnly ? { bearerOnly: true as const } : {}),
  }
  if (effect.role === 'defender') {
    const { unitStat } = effect
    // A defence against some attackers alone is no characteristic of the unit's.
    if (effect.attackerKeywords) return { stats: [] }
    return {
      stats: [
        ...(unitStat && !unitStat.per && (unitStat.add !== undefined || unitStat.set !== undefined) ? [{ ...scoped, ...unitStat }] : []),
        ...(effect.wounds !== undefined ? [{ ...scoped, kind: 'wounds' as const, add: effect.wounds, inCombat: true as const }] : []),
        ...(effect.toughness !== undefined
          ? [{ ...scoped, kind: 'toughness' as const, add: effect.toughness, inCombat: true as const }]
          : []),
        ...(effect.save !== undefined ? [{ ...scoped, kind: 'save' as const, set: effect.save, inCombat: true as const }] : []),
        // A line prints only a save against every attack from every attacker, on every model.
        ...(effect.invulnerable !== undefined &&
        effect.attacks.includes('ranged') &&
        effect.attacks.includes('melee') &&
        !effect.targetKeywords &&
        !effect.excludedTargetKeywords &&
        !effect.weapon &&
        !effect.excludedWeapons &&
        !effect.weaponHas &&
        !effect.weaponLacks &&
        !effect.condition &&
        !effect.modelKeywords &&
        !effect.excludedModelKeywords &&
        !effect.bearerOnly
          ? [{ ...scoped, kind: 'invulnerable-save' as const, set: effect.invulnerable, inCombat: true as const }]
          : []),
      ],
    }
  }
  // A change against some targets is shown only as a weapon ability naming them, as a datasheet
  // prints Lethal Hits: Non-Monster/Vehicle.
  const targeted = Boolean(effect.targetKeywords || effect.excludedTargetKeywords)
  if (effect.condition || effect.lostWeaponAbility || effect.excludedWeapons || (effect.targetKeywords && effect.excludedTargetKeywords))
    return { stats: [] }
  if (targeted && !effect.weaponAbility) return { stats: [] }
  const targets = effect.targetKeywords ?? effect.excludedTargetKeywords
  const ability =
    effect.weaponAbility &&
    `${titleCaseAbility(effect.weaponAbility)}${targets ? `: ${effect.excludedTargetKeywords ? 'Non-' : ''}${targets.map(titleCaseAbility).join('/')}` : ''}`
  const characteristic = targeted || effect.characteristic?.per ? undefined : effect.characteristic
  const changed =
    characteristic &&
    !characteristic.multiply &&
    !characteristic.divide &&
    (integral(characteristic.add) || integral(characteristic.set)) &&
    (characteristic.add === undefined || integral(characteristic.add)) &&
    (characteristic.set === undefined || integral(characteristic.set))
      ? {
          kind: characteristic.name,
          ...(characteristic.add !== undefined ? { add: characteristic.add } : {}),
          ...(characteristic.set !== undefined ? { set: characteristic.set } : {}),
        }
      : undefined
  if (!ability && !changed) return { stats: [] }
  return {
    weapon: {
      ...scoped,
      profileTypes: effect.attacks.map((attacks) => PROFILE[attacks]),
      ...(ability ? { keyword: ability } : {}),
      ...(changed ? { characteristic: changed } : {}),
      ...(effect.weapon ? { weapon: effect.weapon } : {}),
      ...(effect.weaponHas ? { weaponHas: titleCaseAbility(effect.weaponHas) } : {}),
      ...(effect.weaponLacks ? { weaponLacks: titleCaseAbility(effect.weaponLacks) } : {}),
    },
    stats: [],
  }
}

/**
 * The changes a datasheet can print: a tree's default choice where it holds under no condition, and
 * each choice held under one of the rule's options alone, since any other condition holds only in
 * play.
 */
export function shownChangesOf(combat: z.infer<typeof combatSchema>) {
  const weapons = new Map<string, WeaponChange>()
  const stats = new Map<string, StatChange>()
  const keep = <T extends { units?: UnitKeywordPath[] }>(into: Map<string, T>, change: T, path: UnitKeywordPath) => {
    const key = JSON.stringify(change)
    const reaches = path.has.length || path.lacks.length || path.every?.length || path.notEvery?.length ? [path] : null
    const kept = into.get(key)
    if (!kept) return void into.set(key, reaches ? { ...change, units: reaches } : change)
    // A path answering no question reaches every unit.
    if (kept.units) into.set(key, reaches ? { ...kept, units: [...kept.units, ...reaches] } : { ...change })
  }
  for (const scope of ['own', 'leading', 'army'] as const) {
    const tree = combat.trees[combat.contexts[`${scope}.many.known`] ?? -1]
    for (const { reading, path } of tree ? pathsOf(tree) : []) {
      const read = combat.readings[reading]
      const shown = read?.shown === undefined ? read && { choices: read.choices, default: read.default } : read.shown
      // A choice held only while the rule's model leads a unit holds whenever it does.
      const leadingOnly = (choice: z.infer<typeof choiceSchema>) =>
        choice.conditions.length > 0 && choice.conditions.every((condition) => condition.kind === 'leading')
      const held = (shown?.choices ?? []).filter(
        (choice, at) =>
          (!choice.conditions.length && shown?.default === at + 1) ||
          (choice.option && choice.conditions.every((condition) => condition.kind === 'option')) ||
          leadingOnly(choice),
      )
      for (const choice of held)
        for (const effect of choice.effects) {
          const change = shownChangeOf(effect, {
            scope,
            ...(leadingOnly(choice) ? { whileLeading: true as const } : choice.conditions.length ? { option: choice.option! } : {}),
          })
          if (change.weapon) keep(weapons, change.weapon, path)
          for (const stat of change.stats) keep(stats, stat, path)
        }
    }
  }
  return { weaponChanges: [...weapons.values()], statChanges: [...stats.values()] }
}
