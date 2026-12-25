import type { CombatPatrol, PatrolRule } from '../../../core/combatPatrol'
import { stratagemTiming } from '../../../core/reminders'
import { SummaryById } from '../../components/RuleText'
import { Cost } from '../reference/factions/DetachmentReference'
import { Section } from './builder/Section'
import type { DetachmentRule } from './builder/useDetachmentRules'

/**
 * A Combat Patrol's army rules, Detachment rules and Stratagems under its units, each as a Detachment's page shows its own.
 * It has no such page, and a release that says nothing of its rules shows none of them.
 */
export function PatrolRules({ catalogueId, patrol }: { catalogueId: string; patrol: CombatPatrol }) {
  const { armyRules = [], detachmentRules = [], stratagems = [] } = patrol
  return (
    <>
      <Rules title="Army rules" catalogueId={catalogueId} rules={armyRules} />
      <Rules title="Detachment rules" catalogueId={catalogueId} rules={detachmentRules} />
      {stratagems.length ? (
        <Section title="Stratagems" count={stratagems.length}>
          {stratagems.map((stratagem) => (
            <article key={stratagem.key} className={ENTRY}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base">{stratagem.name}</h3>
                  <p className="eyebrow mt-1">{[stratagem.type, ...stratagemTiming(stratagem)].filter(Boolean).join(' · ')}</p>
                </div>
                <Cost value={stratagem.cp} unit="CP" />
              </div>
              <SummaryById catalogueId={catalogueId} id={stratagem.key} fallback={UNAVAILABLE} />
            </article>
          ))}
        </Section>
      ) : null}
    </>
  )
}

const ENTRY = 'phone-bleed break-inside-avoid border-b border-edge bleed-px-0 py-3 first:pt-1'
const UNAVAILABLE = <p className="mt-2 text-sm text-dim">No description is available.</p>

function Rules({ title, catalogueId, rules }: { title: string; catalogueId: string; rules: readonly PatrolRule[] }) {
  if (!rules.length) return null
  return (
    <Section title={title} count={rules.length}>
      {rules.map((rule) => (
        <article key={rule.id} className={ENTRY}>
          <h3 className="text-base">{rule.name}</h3>
          <SummaryById catalogueId={catalogueId} id={rule.id} fallback={UNAVAILABLE} />
        </article>
      ))}
    </Section>
  )
}

/** What an Enhancement does, under its name; nothing where the release has no rule for it. */
export const EnhancementText = ({ catalogueId, rule }: { catalogueId: string; rule: string | undefined }) =>
  rule ? <SummaryById catalogueId={catalogueId} id={rule} className="mt-1" /> : null

/** A patrol's Detachment rules as a datasheet lists its army's; undefined where the release has none. */
export const patrolDetachmentRules = (patrol: CombatPatrol | null | undefined): DetachmentRule[] | undefined =>
  patrol?.detachmentRules?.map(({ id, name }) => ({ id, name, kind: 'detachment', description: null, vsDataId: id }))
