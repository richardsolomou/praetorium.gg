Roster grades score what a roster can do on the table. Choose **Grade this roster** from the roster's **⋮** menu, or from its card's **⋮** menu on the Rosters page. You get an overall score out of 100, a score for each of four categories, and a grade for every measure in them. **Worth knowing** names the gaps. Scores describe the list, not your odds of winning: the player, the mission and the dice decide far more than the list does.

![Roster grades for a Blood Angels list: 58 overall, grade C, with scores for board control, charge and deployment, damage and durability, and graded measures below.](screenshot:roster-grades 'The overall score, the four categories and each measure')

## Assess a roster with AI

When the pilot is available, choose **Assess with AI** in Roster grades for a public roster or a tournament example. Cloudflare processes the unit selections, loadouts, relevant rules and simulator results. The assessment scores how well the list supports its likely game plan. A score of 85 or above means the list covers that job strongly and reliably. Each category has a short reason and expandable simulator measures. It stays available while you edit. Choose **Update assessment** when you want a fresh read of your saved changes.

You can also use [your own assistant](/docs/connect-an-assistant) to assess a roster, discuss a matchup or test swaps.

## How scores work

Each measure places your list among 11th-edition tournament lists of the same battle size, the way Lighthouse in Chrome scores a page against real websites. Your list starts from the middle of your own faction's tournament lists, which keeps the grade about your list rather than your army: the simulator leaves out stratagems and conditional rules, and that falls harder on some armies than others. How far it sits above or below that middle is then read against every faction's lists. An army whose tournament lists share most of their units would otherwise see a few percent of damage or durability swing a measure from typical to the bottom tenth. A Space Marine chapter with too few tournament lists of its own is placed among every chapter's, and an army with none among every faction's; the dialog says which under **Overall**.

Tournament lists are 2,000 points. Smaller sizes are compared with lists drawn from those lists' own units, keeping the draw with the most units, the way a player fits as much as they can into a small game. Onslaught is compared with a tournament list joined to a 1,000-point draw from another list of its faction.

Scores follow a curve: a typical tournament list of your faction scores 70. How far a list strays from that depends on how far it sits from your faction's typical list compared with how much lists differ across every faction, so a faction whose lists are much alike rarely reaches the 90s or drops under 40. A category places the average of its measures among the same lists, and the overall places the average of the four categories, so every category counts the same. A list that does every job solidly can place higher in a category than in any one of its measures. The overall never reads lower than your weakest category or higher than your strongest.

Grades split the scores: 85 and above is an A; 65 a B; 40 a C; and below 40 a D. How many lists earn each grade depends on how much your faction's tournament lists differ from one another.

## What each category measures

Counts reward every unit you add. Shares are weighted by points, so a cheap screen sways them no more than it costs.

### Board control

- **Board presence** counts your units, each with whatever is attached to it.
- **Hold objectives** counts your units with OC 10 or more, enough to contest an objective held by a five-model squad.
- **Screens and actions** counts your units that cost 70 points or less, cheap enough to screen, take an action or sit on a home objective.
- **Unit generation** lists recognised abilities that create new units, distinguishing a shooting replacement from a qualifying kill and showing shared limits. It is not scored: future units are not starting board presence, and their number, survival and use depend on the battle. Their objective control, actions and damage are not added to the other measures. This does not mean every spawning ability is recognised.

### Charge & deployment

- **Charge reach** is your points' average chance to charge an enemy at the edge of its deployment zone by battle round two, using each unit's Move, Scouts, Infiltrators, Deep Strike and charge bonuses. The gap is 20″ at King of the Colosseum and 24″ otherwise. Units move without Advancing, at the slowest model's speed including attachments.
- **Deployment options** is the share of your points that can deep strike, infiltrate or scout. A unit counts only when everything attached to it can too.
- **Movement tools** lists normal movement and recognised conditional movement permissions, such as Advance and charge or a casualty-triggered surge. These facts are unscored and do not assume the condition happens. Only supported wording is recognised; the list is not exhaustive.

The score covers charge reach and deployment, rather than all mobility. Reaching objectives without charging, transports, reactive movement and later repositioning can matter more to your battle plan. Their value is not represented by this tournament calibration.

### Damage

**Clear hordes**, **Kill elite infantry**, **Kill vehicles**, **Kill heavy armour** and **Kill monsters** add up how much of 20 Termagants, a Chaos Terminator Squad, a Rhino, a Leman Russ Battle Tank or a Carnifex each of your units takes in one turn of shooting, fighting, or shooting then fighting. A unit can count for up to three of each target, since its damage does not carry over from one model to the next; hordes count one squad at a time, since Blast gains attacks against bigger units. The units that take at least half of one alone are named. A model with a choice of weapons or weapon profiles uses the one that does most against each target.

Heavy armour is left out at King of the Colosseum, which allows nothing above Toughness 9. Each side there may field only one Toughness 9 unit, so vehicle and monster damage is capped at two reference targets in total, with each attacking unit contributing at most one. Most lists reach that cap, so these two measures place your list among your own faction's lists alone.

### Durability

- **Survive a volley** is how much of a unit's wounds a turn of shooting from 10 Intercessors or 3 Eradicators with melta rifles takes on average, weighted by points.
- **Even spread** is the share of your points outside your two costliest units.

The category combines both measures. A high score can reflect spreading points across many units even when those units are individually easy to remove.

## Gaps

A gap is named when nothing in your list can take half of a reference target on its own, and at least nine in ten tournament lists of its size can. A gap is worth knowing about, not always worth fixing: a list may give up one job for speed, bodies or another strength.

**No common damage gaps found** means the list passes those checks. It does not mean every damage measure is strong or that the list covers every matchup.

## Beside winning lists

When at least 10 of your army's top-four tournament lists at your battle size import under today's data, the grades show what share of your points is in units that at least 3 in 10 of those lists field. They also name the units those lists often take that yours doesn't. The **Tournament lists** tab on the Rosters page shows the lists themselves. Read it as a guide to what has been winning, not a list to copy.

## What the grades predict

We checked the grades against about 940 tournament games from October and November 2026 in which both players' lists imported. The players decided far more than the lists did: a rating gap between players mattered about three times as much as anything measured about a list.

Among list measures, having more units and an even spread of points went with winning, by about 5 points of win rate for a typical difference. Fielding more of the units winning lists share went with winning by about 3 points, and so did the overall score. Missing a damage target did not, and neither did one side out-damaging the other in the simulator.

## Where it stops

- Each unit fights at full strength with its saved wargear and its passive rules. Stratagems, conditional rules and abilities you switch on in the simulator stay off.
- Nearby units' auras and abilities that restore models or wounds are not included, so grades do not capture those sources of durability.
- A rule or weapon the simulator cannot calculate is never guessed. Its measure says **Not calculated for** and names the unit; the measure scores only from the units it could calculate, or not at all if those take nothing.
- Lists drawn for smaller sizes keep the tournament lists' unit sizes and ignore the Colosseum's Toughness limit.
- Charge reach ignores terrain, transports, Advances and the opponent's own moves.
- Grades need a connection, since Praetorium works them out.
