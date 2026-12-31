/**
 * The rules that let a unit which started the battle in reserves arrive in round 1, by VS Data ID, since VS Data types none of them. A
 * rule reaches its own unit, or where it names some, any unit of the army it matches. One that only brings back a unit it moved during
 * the battle isn't here (`repositioned` says that), nor is one acting in the opponent's turn.
 */
const RULES: Readonly<Record<string, 'own-unit' | readonly string[]>> = {
  'adeptus-custodes.lions-of-the-emperor.lightning-descent': 'own-unit',
  'adeptus-mechanicus.archaeopter-transvector.aerial-deployment': 'own-unit',
  'astra-militarum.aquila-lander.aerial-deployment': 'own-unit',
  'astra-militarum.arvus-lighter.aerial-deployment': 'own-unit',
  'astra-militarum.bridgehead-strike.priority-drop-beacon': 'own-unit',
  'astra-militarum.designation-force.recon-star-upgrade': 'own-unit',
  'chaos-space-marines.dreadclaw-drop-pod.dreadclaw-assault': 'own-unit',
  'chaos-space-marines.fellgor-beastmen.bestial-raiders': 'own-unit',
  'chaos-space-marines.kharybdis-assault-claw.kharybdis-assault': 'own-unit',
  'chaos-space-marines.warpstrike-champions.akshurs-binding-runes': 'own-unit',
  'dark-angels.darkflight-pursuit.thundercowl-turbines-upgrade': 'own-unit',
  'dark-angels.wrath-of-the-rock.deathwing-assault': 'own-unit',
  'emperors-children.rapid-evisceration.sublime-prescience': ['TRANSPORT'],
  'grey-knights.immaterial-interdiction.predestined-coordinates-upgrade': 'own-unit',
  'leagues-of-votann.delve-assault-shift.multiwave-system-jammer': ['CTHONIAN'],
  'orks.flyboyz.impulsive-recon-upgrade': 'own-unit',
  'space-marines.deathstorm-drop-pod.deathstorm-assault': 'own-unit',
  'space-marines.dreadnought-drop-pod.drop-pod-assault': 'own-unit',
  'space-marines.drop-pod.drop-pod-assault': 'own-unit',
  'space-marines.shadowmark-talon.hunters-instincts': 'own-unit',
  'space-marines.spearpoint-task-force.chogorian-huntmaster-upgrade': 'own-unit',
  'space-marines.terminator-storm-force.corporeum-reliquary': 'own-unit',
  'space-marines.terrax-pattern-termite.termite-assault': 'own-unit',
  'space-wolves.logan-grimnar.high-king-of-fenris-once-per-battle-round-per-unit': ['ADEPTUS ASTARTES'],
  'thousand-sons.brayherd-chieftain.fates-guide': 'own-unit',
  'tyranids.subterranean-assault.vanguard-intellect': 'own-unit',
  'tyranids.tyrannocyte.aerial-seeding': 'own-unit',
}

/** The same for the Detachments whose own rule or Stratagem does it: Ride the Wind and Seeded Broods. */
const DETACHMENTS: Readonly<Record<string, readonly string[]>> = {
  'aeldari.windrider-host': ['ASURYANI MOUNTED', 'VYPER'],
  'tyranids.vanguard-onslaught': ['TYRANIDS'],
}

export const arrivesEarlyBy = (rules: readonly string[]) => rules.some((rule) => RULES[rule] === 'own-unit')

/** The keywords of the units that an army of these Detachments, holding these rules, may bring in early. */
export const earlyArrivalSelectors = (detachments: readonly (string | undefined)[], rules: readonly string[]): string[] => [
  ...detachments.flatMap((id) => (id && DETACHMENTS[id]) || []),
  ...rules.flatMap((rule) => {
    const reach = RULES[rule]
    return reach && reach !== 'own-unit' ? reach : []
  }),
]
