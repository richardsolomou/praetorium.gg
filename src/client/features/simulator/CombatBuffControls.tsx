import { combatUnitKeywords } from '../../../core/combatUnit'
import { Button } from '@/components/ui/button'
import {
  type CombatRule,
  combatEffectAppliesTo,
  combatRuleAppliesTo,
  combatRuleChoices,
  combatRuleDefault,
  combatRuleOptionPicks,
} from '../../../core/combatRules'
import { combatReadingFor } from '../../../core/combatReading'
import type { ReactNode } from 'react'
import type { LoadoutChoice, LoadoutUnit } from '../rosters/builder/loadoutModel'
import { CombatRuleLabel } from './CombatRuleLabel'
import { datasheetUnit } from '../../components/UnitFromVsData'
import { Choice, Toggle } from './CombatControls'
import type { Combatant } from './useCombatant'
import { Problem } from '../../components/Problem'
import { formatList } from '../../text'

export function CombatBuffControls({ side, combatant, opponent }: { side: string; combatant: Combatant; opponent: Combatant }) {
  const role = side === 'Attacker' ? 'attacker' : 'defender'
  const opposingKeywords = opponent.snapshot ? combatUnitKeywords(opponent.snapshot) : undefined
  // Leaders join their bodyguard as members, so each member's enhancements are offered, not only the bodyguard's.
  const members = [
    { index: combatant.pickIndex, sheet: combatant.sheets.data?.selected },
    ...(combatant.sheets.data?.companions ?? []).map((member) => ({ index: member.pickIndex, sheet: member.selected })),
  ]
  const enhancements = members.flatMap(({ index, sheet }) => {
    const unit: LoadoutUnit | undefined = combatant.price.data?.units[index]
    if (!unit) return []
    return unit.choices.flatMap((choice) => {
      if (choice.kind !== 'enhancement' && choice.kind !== 'upgrade') return []
      const options = choice.options.filter((option) => {
        if (typeof option.description !== 'string') return false
        const rule: CombatRule = {
          id: option.id,
          name: option.name,
          source: choice.name,
          scope: 'unit',
          description: option.description,
          included: sheet?.profiles.some((profile) => profile.values.some((value) => value.modifiers?.includes(option.name))),
          models: unit.size.models,
          keywords: sheet?.keywords,
        }
        const reading = option.combat === undefined ? null : combatReadingFor(option.combat, rule)
        return combatRuleAppliesTo(reading ? { ...rule, reading } : rule, role, opposingKeywords)
      })
      return options.length
        ? [{ ...choice, options, index, label: index === combatant.pickIndex ? choice.name : `${unit.name} ${choice.name.toLowerCase()}` }]
        : []
    })
  })
  // A rule reads its records as the datasheet holding it does: a leader's own rule as the leader's, the rest as the bodyguard's.
  const holderOf = (rule: CombatRule) => members.find(({ sheet }) => sheet?.name === rule.source) ?? members[0]
  const unitOf = (holder: (typeof members)[number] | undefined) =>
    holder?.sheet ? datasheetUnit(combatant.picks.positioned[holder.index]?.catalogueId ?? combatant.catalogueId, holder.sheet.id) : null
  const rules = combatant.allRules
    .filter((rule) => combatRuleAppliesTo(rule, role, opposingKeywords))
    .map((rule) => {
      const picks = combatRuleOptionPicks(rule)
      // An option switched on stays shown though it changes nothing against this target, so it can still be switched off.
      const picked = picks?.[(combatant.ruleSelections[rule.id] ?? combatRuleDefault(rule)) - 1] ?? []
      const switchedOn = (value: number) => picks?.[value - 1]?.length === 1 && picked.includes(picks[value - 1]![0]!)
      return {
        rule,
        picks,
        choices: combatRuleChoices(rule)
          .map((choice, index) => ({ ...choice, value: index + 1 }))
          .filter(
            (choice) => choice.effects.some((effect) => combatEffectAppliesTo(effect, role, opposingKeywords)) || switchedOn(choice.value),
          ),
      }
    })
  return (
    <CombatBuffList
      side={side}
      detachmentNames={combatant.detachmentNames}
      enhancements={enhancements}
      rules={rules}
      selections={combatant.ruleSelections}
      ready={combatant.ready}
      onChoose={(choice, id) => combatant.edit.choose(choice.index, choice.key, id)}
      onSelectRule={combatant.selectRule}
      renderRuleLabel={(rule) => {
        const holder = holderOf(rule)
        return (
          <CombatRuleLabel
            side={side}
            rule={rule}
            unit={unitOf(holder)}
            owners={{ abilities: holder?.sheet?.abilities ?? [], catalogueId: combatant.catalogueId }}
            rules={combatant.sheets.data?.selected?.keywordRules}
          />
        )
      }}
      problem={
        combatant.sheets.isError ? (
          <Problem>
            Buffs could not load.{' '}
            <Button variant="outline" size="sm" onClick={() => void combatant.sheets.refetch()}>
              Retry
            </Button>
          </Problem>
        ) : null
      }
      empty={combatant.unit ? 'No combat buffs available.' : 'Choose a unit to see its buffs.'}
    />
  )
}

/** An enhancement or upgrade choice a buff list offers, from one of the unit's members. */
export type BuffEnhancement = Pick<LoadoutChoice, 'key' | 'chosen' | 'optional' | 'kind'> & {
  index: number
  label: string
  options: readonly Pick<LoadoutChoice['options'][number], 'id' | 'name'>[]
}

/** A rule a buff list shows, with the choices that change something against the opponent. */
export type BuffRule = {
  rule: CombatRule
  picks: readonly (readonly number[])[] | null
  choices: readonly { label: string; value: number }[]
}

/**
 * One side's rules and buffs as the simulator lists them, from what that side's reads have found, so the home showcase
 * can draw a made-up side's list too.
 */
export function CombatBuffList({
  side,
  detachmentNames,
  enhancements,
  rules,
  selections,
  ready,
  onChoose,
  onSelectRule,
  renderRuleLabel,
  problem = null,
  empty,
}: {
  side: string
  detachmentNames: readonly string[]
  enhancements: readonly BuffEnhancement[]
  rules: readonly BuffRule[]
  /** The choice switched on for each rule, by rule ID; a rule left out is at its default. */
  selections: Readonly<Record<string, number>>
  ready: boolean
  onChoose: (choice: BuffEnhancement, optionId: string) => void
  onSelectRule: (ruleId: string, choice: number) => void
  renderRuleLabel: (rule: CombatRule) => ReactNode
  /** Shown in place of the empty line, where the side's rules could not be read. */
  problem?: ReactNode
  /** What the list says with nothing in it. */
  empty: string
}) {
  // Rules that only change a profile need no switch, so they sit apart from the ones a player turns on.
  const ruleGroups = [
    ['Abilities', rules.filter(({ rule, choices }) => choices.length && !['detachment', 'stratagem'].includes(rule.scope))],
    ['Detachment', rules.filter(({ rule, choices }) => choices.length && rule.scope === 'detachment')],
    ['Stratagems', rules.filter(({ rule, choices }) => choices.length && rule.scope === 'stratagem')],
    ['Stats applied', rules.filter(({ choices }) => !choices.length)],
  ] as const
  return (
    <section aria-label={`${side} buffs`} className="min-w-0">
      <section aria-label={`${side} rules`} className="space-y-3">
        <h3 className="rubric">{side}</h3>
        {detachmentNames.length ? (
          <p className="text-xs text-dim">
            {detachmentNames.length > 1 ? 'Detachments' : 'Detachment'} · {formatList(detachmentNames)}
          </p>
        ) : null}
        {enhancements.map((choice) => (
          <div key={`${choice.index}:${choice.key}`} className="space-y-2">
            <Choice
              label={choice.label}
              ariaLabel={`${side} ${choice.label}`}
              value={choice.options.some((option) => option.id === choice.chosen) ? choice.chosen : ''}
              disabled={!ready}
              onChange={(id) => onChoose(choice, id)}
              choices={[
                ...(choice.optional
                  ? [
                      [
                        '',
                        choice.chosen && !choice.options.some((option) => option.id === choice.chosen)
                          ? 'No relevant enhancement'
                          : `No ${choice.kind}`,
                      ] as const,
                    ]
                  : []),
                ...choice.options.map((option) => [option.id, option.name] as const),
              ]}
            />
          </div>
        ))}
        {ruleGroups.map(([title, group]) =>
          group.length ? (
            <section
              key={title}
              aria-label={`${side} ${title.toLowerCase()}`}
              className="phone-bleed space-y-2 border-t border-edge bleed-px-0 pt-3"
            >
              <h4 className="eyebrow text-faint">{title}</h4>
              {group.map(({ rule, picks, choices }) => {
                const selected = selections[rule.id] ?? combatRuleDefault(rule)
                const labelContent = renderRuleLabel(rule)
                const note = [
                  rule.source,
                  choices.length === 1 && choices[0]!.label !== 'Active'
                    ? choices[0]!.label
                    : rule.scope === 'nearby'
                      ? 'Check range'
                      : rule.scope === 'attached'
                        ? 'Attached'
                        : '',
                ]
                  .filter(Boolean)
                  .join(' · ')
                return (
                  <div key={rule.id} className="min-w-0 space-y-0.5">
                    {picks ? (
                      <div className="space-y-1.5">
                        <div className="text-xs text-dim">{labelContent}</div>
                        {choices.flatMap(({ label, value }) => {
                          const [option, ...others] = picks[value - 1]!
                          if (others.length) return []
                          const picked = picks[selected - 1] ?? []
                          return [
                            <Toggle
                              key={value}
                              label={label}
                              ariaLabel={`${side} ${rule.name}: ${label}`}
                              checked={picked.includes(option!)}
                              onChange={(checked) => onSelectRule(rule.id, pickedChoice(picks, picked, option!, checked))}
                            />,
                          ]
                        })}
                      </div>
                    ) : choices.length === 1 ? (
                      <Toggle
                        label={rule.name}
                        labelContent={labelContent}
                        ariaLabel={`${side} ${rule.name}`}
                        checked={selected === choices[0]!.value}
                        onChange={(checked) => onSelectRule(rule.id, checked ? choices[0]!.value : 0)}
                      />
                    ) : choices.length ? (
                      <Choice
                        label={rule.name}
                        labelContent={labelContent}
                        ariaLabel={`${side} ${rule.name}`}
                        value={String(selected)}
                        onChange={(value) => onSelectRule(rule.id, Number(value))}
                        choices={[['0', 'Off'], ...choices.map((choice) => [String(choice.value), choice.label] as const)]}
                      />
                    ) : (
                      <span className="text-sm">{labelContent}</span>
                    )}
                    {note ? <p className={`text-xs text-faint ${choices.length === 1 ? 'pl-11' : ''}`}>{note}</p> : null}
                  </div>
                )
              })}
            </section>
          ) : null,
        )}
        {problem ?? (!rules.length && !enhancements.length ? <p className="text-xs text-faint">{empty}</p> : null)}
      </section>
    </section>
  )
}

/**
 * The choice of a rule whose player applies several options together once one option is switched on or off, 0 for none.
 */
function pickedChoice(picks: readonly (readonly number[])[], picked: readonly number[], option: number, on: boolean) {
  const kept = picked.filter((other) => other !== option)
  const next = (on ? [...kept, option] : kept).toSorted((a, b) => a - b)
  return next.length ? picks.findIndex((candidate) => candidate.join() === next.join()) + 1 : 0
}
