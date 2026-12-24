import { describe, expect, it } from 'vitest'
import type { ArmyChoiceUse, PlayerId, UnitState } from '../../../core/battle'
import type { BattleChoicePick, StratagemChoicePick } from '../../../core/battleChoices'
import type { BattleView } from '../../../core/battleView'
import type { CombatRule, CombatRuleChoice } from '../../../core/combatRules'
import { battleUnitPicks } from './battlePicks'

const ALICE = 'alice' as PlayerId
const BOB = 'bob' as PlayerId
const DOCTRINES = 'Combat Doctrines'
const [ASSAULT, DEVASTATOR, TACTICAL] = ['Assault Doctrine', 'Devastator Doctrine', 'Tactical Doctrine'] as const

const doctrines: CombatRule = {
  id: 'doctrines',
  name: DOCTRINES,
  source: 'Adeptus Astartes',
  scope: 'unit',
  description: '',
  reading: {
    compiled: {
      choices: [ASSAULT, DEVASTATOR, TACTICAL].map((option): CombatRuleChoice => ({
        label: option,
        option,
        armyWide: true,
        effects: [{ role: 'attacker', phases: ['ranged'], keyword: option }],
      })),
      defaultChoice: 0,
    },
    legacy: [],
    legacyDefault: 0,
    roles: ['attacker'],
  },
}
const until = { rule: DOCTRINES, lasts: 'next-own-command-phase' } as const
const acumen: BattleChoicePick = { ...until, source: 'Strategic Acumen', to: 'unit', with: 'replaces' }
const tactician: BattleChoicePick = { ...until, source: 'Master Tactician', to: 'selected-friendly', with: 'replaces' }
const author: BattleChoicePick = { ...until, source: 'Author of the Codex', to: 'selected-friendly', with: 'adds' }
const adaptive: StratagemChoicePick = {
  ...until,
  source: 'Adaptive Strategy',
  to: 'target',
  with: 'replaces',
  stratagem: 'adaptive-strategy',
  stratagemLimit: 'phase',
}

const SQUAD = '0-squad'
const CAPTAIN = '1-captain'
const CALGAR = '2-calgar'
const units = [
  { key: SQUAD, entryId: 'squad', name: 'Intercessor Squad' },
  { key: CAPTAIN, entryId: 'captain', name: 'Captain' },
  { key: CALGAR, entryId: 'calgar', name: 'Marneus Calgar' },
].map((unit) => ({ ...unit, destroyed: false }) as UnitState)
const combatants = [undefined, [acumen], [tactician, author]].map((picks) => ({
  rules: [doctrines],
  selected: { keywords: ['Infantry'] },
  ...(picks ? { battleChoicePicks: picks } : {}),
}))
const use = (option: string, over: Partial<ArmyChoiceUse> = {}): ArmyChoiceUse => ({
  rule: DOCTRINES,
  option,
  round: 2,
  phase: 'command',
  turn: ALICE,
  ...over,
})

/** The doctrines each unit fights under with these uses recorded, in Alice's Shooting phase of round 2. */
function fought(choiceUses: ArmyChoiceUse[] | undefined, over: Partial<UnitState>[] = [], read = combatants) {
  const player = {
    id: ALICE,
    side: 0,
    choiceUses,
    units: units.map((unit, at) => ({ ...unit, ...over[at] })),
    roster: { name: 'Army', text: '', built: { picks: units.map(({ entryId }) => ({ entryId })) } },
  } as unknown as BattleView['players'][number]
  const view = {
    status: 'playing',
    round: 2,
    phase: 'shooting',
    activePlayerId: ALICE,
    firstPlayerId: ALICE,
    players: [player, { id: BOB, side: 1 }],
  } as unknown as BattleView
  const picks = battleUnitPicks(view, player, read, [adaptive])
  return units.map(({ key }) => picks[key]?.[DOCTRINES])
}

describe('the options each unit of a battle’s simulator fights under', () => {
  it('are the army’s pick', () => expect(fought([use(TACTICAL)])).toEqual([[TACTICAL], [TACTICAL], [TACTICAL]]))

  it('are the unit’s own pick in place of the army’s', () =>
    expect(fought([use(TACTICAL), use(ASSAULT, { unitKey: CAPTAIN, source: 'Strategic Acumen' })])).toEqual([
      [TACTICAL],
      [ASSAULT],
      [TACTICAL],
    ]))

  it('are another unit’s pick, in the army’s place or beside it', () =>
    expect([
      fought([use(TACTICAL), use(DEVASTATOR, { unitKey: SQUAD, source: 'Master Tactician' })])[0],
      fought([use(TACTICAL), use(DEVASTATOR, { unitKey: SQUAD, source: 'Author of the Codex' })])[0],
    ]).toEqual([[DEVASTATOR], [TACTICAL, DEVASTATOR]]))

  it('are a Stratagem’s pick', () =>
    expect(fought([use(TACTICAL), use(ASSAULT, { unitKey: SQUAD, source: 'Adaptive Strategy' })])[0]).toEqual([ASSAULT]))

  it('are one pick for a whole attached unit, whichever member it was recorded under', () =>
    expect(
      fought([use(TACTICAL), use(ASSAULT, { unitKey: CAPTAIN, source: 'Strategic Acumen' })], [{}, { attachedTo: SQUAD }]).slice(0, 2),
    ).toEqual([[ASSAULT], [ASSAULT]]))

  it('return to the army’s pick once the unit’s own has ended', () =>
    expect(fought([use(ASSAULT, { round: 1, unitKey: CAPTAIN, source: 'Strategic Acumen' }), use(TACTICAL)])[1]).toEqual([TACTICAL]))

  it('leave out an option a fallen leader’s rule kept on, which the list as fielded still reads', () => {
    const adept: CombatRule = {
      ...doctrines,
      id: 'adept',
      name: 'Adept of the Codex',
      reading: {
        ...doctrines.reading!,
        compiled: {
          choices: [{ label: 'Active', effects: [{ role: 'attacker', phases: ['ranged'], activates: [TACTICAL] }] }],
          defaultChoice: 1,
        },
      },
    }
    const led = combatants.map((combatant, at) => (at ? combatant : { ...combatant, rules: [doctrines, adept] }))
    expect(fought([use(DEVASTATOR)], [{}, { attachedTo: SQUAD, destroyed: true }], led)[0]).toEqual([DEVASTATOR])
  })

  it('are none where nothing was recorded, as from an older server’s view', () =>
    expect([fought([]), fought(undefined)]).toEqual([
      [undefined, undefined, undefined],
      [undefined, undefined, undefined],
    ]))
})
