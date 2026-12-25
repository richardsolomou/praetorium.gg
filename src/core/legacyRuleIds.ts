import rawPages from '../../catalogue/legacy-ids/rule-pages.json' with { type: 'json' }
import rawRules from '../../catalogue/legacy-ids/rules.json' with { type: 'json' }
import { groupBy } from './collections'
import { legacyIds, legacyIdsSchema } from './legacyIds'

const formerIds = groupBy(Object.entries(legacyIdsSchema.parse(rawRules).ids), ([, rule]) => rule)

/** A rule that printed no number was addressed by a Game Datacards id, so a link made then still names it. */
export const formerRuleIds = (rule: string): string[] => (formerIds.get(rule) ?? []).map(([id]) => id)

/** Answers with the document slug, or `document/section` slugs, for a page stored or linked by its Game Datacards id. */
export const currentRulePage = legacyIds(rawPages)
