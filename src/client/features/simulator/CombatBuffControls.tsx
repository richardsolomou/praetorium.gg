import { combatUnitKeywords } from '../../../core/combatUnit'
import { Button } from '@/components/ui/button'
import {
  BATTLE_PICK,
  type CombatRule,
  combatEffectAppliesTo,
  combatRuleAppliesTo,
  combatRuleChoices,
  combatRuleDefault,
  combatRuleOptionPicks,
  combatRulePickLimit,
  unreadStoredCombatText,
} from '../../../core/combatRules'
import { battleChipLabels, battleChoices } from '../../../core/battleChoices'
import { combatTextKey } from '../../../core/combatRuleText'
import { combatReadingFor, NO_READING } from '../../../core/combatReading'
import { carriedCount } from '../../../core/combatLoadout'
import { combatWeapons } from '../../../core/combatProfiles'
import type { LoadoutUnit } from '../rosters/builder/loadoutModel'
import { CombatRuleLabel } from './CombatRuleLabel'
import { ruleReach } from './ruleReach'
import { datasheetUnit } from '../../components/UnitFromVsData'
import { Choice, Toggle } from './CombatControls'
import type { Combatant } from './useCombatant'
import { Problem } from '../../components/Problem'
import { formatList } from '../../text'

export function CombatBuffControls({
  side,
  combatant,
  opponent,
  distance,
  several,
  headed = true,
}: {
  side: string
  combatant: Combatant
  opponent: Combatant
  distance?: number
  several?: boolean
  headed?: boolean
}) {
  const Heading = headed ? 'h4' : 'h3'
  const role = side === 'Defender' ? 'defender' : 'attacker'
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
        // Judged by its VS Data record's combat alone; one with no record takes no part.
        if (option.combat === undefined) return false
        const rule: CombatRule = {
          id: option.id,
          name: option.name,
          source: choice.name,
          scope: 'unit',
          description: option.description ?? '',
          included: sheet?.profiles.some((profile) => profile.values.some((value) => value.modifiers?.includes(option.name))),
          models: unit.size.models,
          keywords: sheet?.keywords,
        }
        return combatRuleAppliesTo({ ...rule, reading: combatReadingFor(option.combat, rule) ?? NO_READING }, role, opposingKeywords)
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
  const fielded = combatant.snapshot ? [combatant.snapshot, ...(combatant.snapshot.companions ?? [])] : []
  const ranged = fielded.flatMap(({ sheet, carriers }) =>
    combatWeapons(sheet, opposingKeywords ?? [], 'ranged').flatMap(({ profile, weapon }) =>
      weapon?.range && carriers.some((carrier) => carriedCount(carrier, profile) > 0)
        ? [{ name: profile.name, equipmentName: profile.equipmentName, range: weapon.range }]
        : [],
    ),
  )
  const rules = combatant.allRules
    .filter((rule) => unreadStoredCombatText(rule) || combatRuleAppliesTo(rule, role, opposingKeywords))
    .map((rule) => {
      const unread = Boolean(unreadStoredCombatText(rule))
      const picks = combatRuleOptionPicks(rule)
      const options = combatRuleChoices(rule).map((choice, index) => ({ ...choice, value: index + 1 }))
      const saved = combatant.ruleSelections[rule.id]
      const unavailable = saved !== undefined && saved > options.length
      const selected = unavailable ? 0 : (saved ?? combatRuleDefault(rule))
      // An option switched on stays shown though it changes nothing against this target, so it can still be switched off.
      const picked = picks ? pickedOptions(rule, picks, selected) : []
      const switchedOn = (value: number) => picks?.[value - 1]?.length === 1 && picked.includes(picks[value - 1]![0]!)
      return {
        rule,
        unread,
        picks,
        picked,
        selected,
        unavailable: unavailable ? saved : undefined,
        choices: [
          // A rule with a switch for each option shows the battle's pick as the switches it turns on.
          ...(rule.battlePick && !picks
            ? [{ value: BATTLE_PICK, label: `${recordedOptions(rule)} · Picked in this battle`, effects: rule.battlePick.effects }]
            : []),
          ...options.filter(
            (choice) => choice.effects.some((effect) => combatEffectAppliesTo(effect, role, opposingKeywords)) || switchedOn(choice.value),
          ),
        ],
      }
    })
  // Rules that only change a profile need no switch, so they sit apart from the ones a player turns on.
  const ruleGroups = [
    ['Abilities', rules.filter(({ rule, choices }) => choices.length && !['detachment', 'stratagem'].includes(rule.scope))],
    ['Detachment', rules.filter(({ rule, choices }) => choices.length && rule.scope === 'detachment')],
    ['Stratagems', rules.filter(({ rule, choices }) => choices.length && rule.scope === 'stratagem')],
    ['Stats applied', rules.filter(({ choices, unread }) => !choices.length && !unread)],
    ['Not calculated', rules.filter(({ unread }) => unread)],
  ] as const
  return (
    <section aria-label={`${side} buffs`} className="min-w-0">
      <section aria-label={`${side} rules`} className="space-y-3">
        {headed ? <h3 className="rubric">{side}</h3> : null}
        {combatant.detachmentNames.length ? (
          <p className="text-xs text-dim">
            {combatant.detachmentNames.length > 1 ? 'Detachments' : 'Detachment'} · {formatList(combatant.detachmentNames)}
          </p>
        ) : null}
        {enhancements.map((choice) => (
          <div key={`${choice.index}:${choice.key}`} className="space-y-2">
            <Choice
              label={choice.label}
              ariaLabel={`${side} ${choice.label}`}
              value={choice.options.some((option) => option.id === choice.chosen) ? choice.chosen : ''}
              disabled={!combatant.ready}
              onChange={(id) => combatant.edit.choose(choice.index, choice.key, id)}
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
              <Heading className="eyebrow text-faint">{title}</Heading>
              {group.map(({ rule, unread, picks, picked, selected, unavailable, choices }) => {
                const holder = holderOf(rule)
                const labelContent = (
                  <CombatRuleLabel
                    side={side}
                    rule={rule}
                    unit={unitOf(holder)}
                    owners={{ abilities: holder?.sheet?.abilities ?? [], catalogueId: combatant.catalogueId }}
                    rules={combatant.sheets.data?.selected?.keywordRules}
                  />
                )
                const note = [
                  rule.source,
                  unread && (rule.included || rule.appliedDefences?.length) ? 'Frozen profile includes this rule’s stats' : '',
                  choices.length === 1 && choices[0]!.label !== 'Active'
                    ? choices[0]!.label
                    : rule.scope === 'nearby'
                      ? 'Check range'
                      : rule.scope === 'attached'
                        ? 'Attached'
                        : '',
                  // What the distance makes of a rule that is on, so one that changes nothing never looks as if it did.
                  choices.flatMap((choice) => (choice.value === selected ? (ruleReach(choice, distance, ranged, several) ?? []) : []))[0],
                ]
                  .filter(Boolean)
                  .join(' · ')
                return (
                  // Two units fielded together can each print the same rule.
                  <div key={`${rule.source}:${rule.id}`} className="min-w-0 space-y-0.5">
                    {picks ? (
                      <div className="space-y-1.5">
                        <div className="text-xs text-dim">{labelContent}</div>
                        {choices.filter(({ value }) => picks[value - 1]?.length === 1).length > combatRulePickLimit(rule) ? (
                          <p className="text-xs text-dim">Choose up to {combatRulePickLimit(rule)}.</p>
                        ) : null}
                        {choices.flatMap(({ label, value }) => {
                          const [option, ...others] = picks[value - 1]!
                          if (others.length) return []
                          const checked = picked.includes(option!)
                          const next = pickedChoice(picks, picked, option!, !checked)
                          return [
                            <Toggle
                              key={value}
                              label={label}
                              ariaLabel={`${side} ${rule.name}: ${label}`}
                              checked={checked}
                              disabled={next === undefined}
                              onChange={() => next !== undefined && combatant.selectRule(rule.id, next)}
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
                        onChange={(checked) => combatant.selectRule(rule.id, checked ? choices[0]!.value : 0)}
                      />
                    ) : choices.length ? (
                      <Choice
                        label={rule.name}
                        labelContent={labelContent}
                        ariaLabel={`${side} ${rule.name}`}
                        value={String(selected)}
                        onChange={(value) => combatant.selectRule(rule.id, Number(value))}
                        choices={[['0', 'Off'], ...choices.map((choice) => [String(choice.value), choice.label] as const)]}
                      />
                    ) : (
                      <span className="text-sm">{labelContent}</span>
                    )}
                    {unavailable === undefined ? null : (
                      <p className="text-xs text-dim">Saved choice {unavailable} is unavailable and is off.</p>
                    )}
                    {note ? <p className={`text-xs text-faint ${choices.length === 1 ? 'pl-11' : ''}`}>{note}</p> : null}
                  </div>
                )
              })}
            </section>
          ) : null,
        )}
        {combatant.sheets.isError ? (
          <Problem>
            Buffs could not load.{' '}
            <Button variant="outline" size="sm" onClick={() => void combatant.sheets.refetch()}>
              Retry
            </Button>
          </Problem>
        ) : !rules.length && !enhancements.length ? (
          <p className="text-xs text-faint">{combatant.unit ? 'No combat buffs available.' : 'Choose a unit to see its buffs.'}</p>
        ) : null}
      </section>
    </section>
  )
}

function recordedOptions(rule: CombatRule) {
  const short = battleChipLabels(rule.name, battleChoices([rule])[0]?.options ?? [])
  return formatList(rule.battlePick!.options.map((option) => short.get(option) ?? option))
}

function pickedOptions(rule: CombatRule, picks: readonly (readonly number[])[], selected: number): readonly number[] {
  if (selected !== BATTLE_PICK) return picks[selected - 1] ?? []
  const recorded = new Set(rule.battlePick?.options.map(combatTextKey))
  return combatRuleChoices(rule).flatMap(({ label }, at) => (picks[at]?.length === 1 && recorded.has(combatTextKey(label)) ? [at] : []))
}

function pickedChoice(picks: readonly (readonly number[])[], picked: readonly number[], option: number, on: boolean) {
  const kept = picked.filter((other) => other !== option)
  const next = (on ? [...kept, option] : kept).toSorted((a, b) => a - b)
  if (!next.length) return 0
  const index = picks.findIndex((candidate) => candidate.length === next.length && candidate.every((at, i) => at === next[i]))
  return index < 0 ? undefined : index + 1
}
