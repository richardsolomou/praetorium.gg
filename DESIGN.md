---
name: Praetorium
description: Warhammer 40,000 army building and game tracking, from setup to final score.
colors:
  field-green: '#9bd0a9'
  field-green-ink: '#0c2014'
  side-a-red: '#f57a7a'
  side-a-ink: '#0f1113'
  side-b-blue: '#5fc8ea'
  side-b-ink: '#0f1113'
  purge-red: '#f57a7a'
  disruption-blue: '#5fc8ea'
  signal-amber: '#e3ab52'
  unread-yellow: '#ffd83d'
  map-green: '#4fbf6a'
  rust: '#d0625a'
  chart-blue: '#9db6d4'
  admin-violet: '#b9a0df'
  supporter-gold: '#e8cf86'
  custom-gold: '#e8cf86'
  saved-gold: '#e8cf86'
  measure-terrain: '#c39bff'
  measure-lines: '#f57fd8'
  measure-edges: '#f4e25c'
  measure-published: '#8b97ff'
  measure-mat: '#b4e85a'
  void: '#0f1113'
  masthead: '#090d0f'
  panel: '#141a1e'
  raised: '#1b2328'
  sunken: '#090d0f'
  edge: '#28323a'
  runner: '#3a4650'
  runner-hi: '#55636e'
  bone: '#e7ece9'
  dim: '#a6b0ae'
  faint: '#86918f'
typography:
  display:
    fontFamily: 'Barlow, ui-sans-serif, system-ui, sans-serif'
    fontWeight: 700
    letterSpacing: '0'
  rubric:
    fontFamily: 'Barlow, ui-sans-serif, system-ui, sans-serif'
    fontSize: '1.125rem'
    fontWeight: 600
    letterSpacing: '0'
  body:
    fontFamily: 'Sofia Sans Semi Condensed Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '18px'
  label:
    fontFamily: 'Sofia Sans Semi Condensed Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '0.8125rem'
  chip:
    fontFamily: 'Sofia Sans Semi Condensed Variable, ui-sans-serif, system-ui, sans-serif'
    fontSize: '0.75rem'
    fontWeight: 500
    fontFeature: 'tnum'
  figure:
    fontFamily: 'Barlow, ui-sans-serif, system-ui, sans-serif'
    fontWeight: 700
    fontFeature: 'tnum'
  code:
    fontFamily: 'Martian Mono Variable, ui-monospace, SF Mono, Menlo, monospace'
rounded:
  sm: '0.3rem'
  md: '0.4rem'
  lg: '0.5rem'
  xl: '0.7rem'
  full: '9999px'
spacing:
  page-gutter: '0.75rem'
  page-gutter-wide: '1rem'
  page-max: '64rem'
  rail-width: '12.25rem'
  rail-folded: '4.25rem'
  phone-header: '3rem'
  tab-bar: '4rem'
components:
  button-primary:
    backgroundColor: '{colors.field-green}'
    textColor: '{colors.field-green-ink}'
    rounded: '{rounded.lg}'
    height: '2rem'
  button-primary-disabled:
    backgroundColor: '{colors.raised}'
    textColor: '{colors.faint}'
  button-outline:
    backgroundColor: '{colors.panel}'
    textColor: '{colors.bone}'
    rounded: '{rounded.lg}'
  part:
    backgroundColor: '{colors.panel}'
    rounded: '{rounded.xl}'
  part-tag:
    backgroundColor: '{colors.bone}'
    textColor: '{colors.void}'
    rounded: '{rounded.full}'
    height: '1.25rem'
  chip:
    textColor: '{colors.dim}'
    rounded: '{rounded.md}'
    padding: '1px 0.375rem'
    typography: '{typography.chip}'
  chip-playing:
    backgroundColor: '{colors.field-green}'
    textColor: '{colors.field-green-ink}'
  outline-tag:
    rounded: '{rounded.sm}'
    padding: '0 0.375rem'
    typography: '{typography.chip}'
  rail-item-current:
    backgroundColor: '{colors.raised}'
    textColor: '{colors.bone}'
    rounded: '{rounded.md}'
    height: '2rem'
  dialog:
    backgroundColor: '{colors.void}'
    rounded: '{rounded.xl}'
  dialog-footer:
    backgroundColor: '{colors.sunken}'
  tooltip:
    backgroundColor: '{colors.raised}'
    textColor: '{colors.bone}'
    rounded: '{rounded.md}'
---

# Design System: Praetorium

## Overview

**Creative North Star:** "The Table Reference"

- A dense reference read mid-game on a phone in dim light: contrast goes to information, chrome stays quiet. Dark only.
- Lists are hairline rows on the page, not a card per item; a raised panel is the exception that marks something apart, and What's new's stories are cards with a picture.
- Sentence case and moderate weights throughout, keywords aside; the display face is kept for real headings and figures.

**Key Characteristics:**

- Slate ground, chalk ink, one field-green accent.
- Rounded corners, flat edges: no bevels, corner brackets or dashed rails.
- State reads by weight and words as well as colour: a full green bar or outline for current, a hairline for what is ahead, a strike for discarded.

## Colors

- Code names: Field Green is `parchment` (`primary` and `ring` in generated components), Side A Red also `destructive`, Map Green `achieved`, Signal Amber `discarded`, Unread Yellow `unread`, Chart Blue `info`, Admin Violet `admin`, Supporter Gold `supporter`, Custom Gold `custom`, Saved Gold `saved`; Void is the page, Panel `panel`, Runner `runner`.
- One job per colour, always paired with a label or form: Field Green action, selection, focus and current; Side A/B red and blue the two sides (red also danger, destructive actions, input errors and, as its one exception, the feedback bug), which a battle and its battle-list card repaint in each side's first player's colour, with every name in its own player's colour (`PlayerTint`) and a side's score and top rule in a blend through all its players' colours, the same colour every player's name wears outside battles through `nameColour` (`src/core/playerColours.ts`: a fixed palette whose neighbours differ in lightness or chroma as well as hue, kept clear of amber, gold and Bone; each colour has a text form readable on Panel and a fill, deep under Bone ink where the text form is too light to carry it, through `side-a-fill` and `side-a-ink`; the player's choice or one from their id, with any player moved off a colour whose family someone seated earlier already holds, or that protanopia, deuteranopia or tritanopia would make look the same as one); Map Green achieved, best and success, deeper and more saturated than Field Green so a result never reads as a control; Amber warnings and discarded, never a step still to do (Bone says what comes next); Unread Yellow only the marks for something new to read (notifications, feedback replies, What’s new); Rust losses, which red-green colour blindness pulls close to Map Green, so a won, drawn or lost mark also carries its letter, word or form; Chart Blue links, secondary information and what a bonus changes; violet and Supporter Gold role marks; Custom Gold what a player customised for narrative play (a changed figure or save, a changed stepper, the Custom tag) and, while customise mode is on, the mode itself (the pane's top edge, its Done, a written ability's edge and the dotted line under each figure to tap), Supporter Gold's value under its own name and never beside a role mark, with a figure a bonus also changes staying Chart Blue; Saved Gold, the same value again, only the filled bookmark of a list the player saved; `measure-*` the terrain board's distances, one per thing measured from, in hues the board itself never uses.
- Force dispositions each wear one colour wherever they appear, chosen or tagged (`dispositionTone` in `src/client/components/rosterSetup.ts`): Take and Hold Map Green, Purge the Foe red (`purge`), Disruption blue (`disruption`), Reconnaissance violet, Priority Assets amber. `purge` and `disruption` hold the stock side values under their own names, so a battle that repaints its sides leaves them alone.
- Faction icons are one flat fill in the faction's colour (`src/core/factionColours.ts`), never outlined: a colour too dark to read on Void is brightened in the table, keeping its hue.
- Unit keywords are Field Green text on a faint green chip, faction keywords apart from the unit's own (`Keyword.tsx`).
- What's new tints each app area with its own muted hue (`area-*`), on the area's icon and name only, used nowhere else.
- Achievement medals carry their own bronze, silver, gold and platinum metals (`AchievementBadge.tsx`), used elsewhere only for the unit picker's top finishes trophy, bronze, silver or gold by how many of a faction's top finishes take the unit; a medal not yet earned is the same medal in grey.
- Neutrals: Void page and dialogs; Masthead the page header band; Panel parts and menus; Raised tooltips, popovers, tab lists, hover and current nav items, disabled primary; Sunken dialog action strips and phone bars; Edge hairlines and row dividers; Runner input, chip and tooltip borders and scrollbars, Runner Hi hovered scrollbars and pending line segments.

**The One Green Rule.** Field Green marks only what acts or is current: the primary action, selection, focus, the current tab or phase, unit keywords. Never decoration. A player's green side colour is not Field Green: its fill is deep under Bone ink or a saturated lime, never the pale green of an action.

**The Labelled Red Rule.** Red is Side A, Purge the Foe and danger, so a danger state always carries its words or icon, never colour alone. The bug that opens feedback is red too, so it is found at a glance; nothing else borrows it.

## Typography

**Display Font:** Barlow 600/700 (with ui-sans-serif)
**Body Font:** Sofia Sans Semi Condensed Variable (with ui-sans-serif)
**Code Font:** Martian Mono Variable, for pasted list text, codes and keys only

- Display: h1–h3 in Barlow 700, sentence case, untracked, balanced. Page titles 1.875rem, 2.25rem from `sm`; a battle side's player name 1.25rem.
- Rubric: a section heading, Barlow 600 at 1.125rem in Bone, with its count beside it in Faint (`SectionHeading`).
- Below body size a heading or rubric drops to Sofia Sans 600, because Barlow reads heavy small (`text-sm` and under).
- Label: a field, fact or group name is a muted sentence-case line, `text-xs` Dim (`Fact`), not tracked capitals.
- Keyword: a unit or faction keyword and a weapon ability are in full capitals wherever they show, as the Core Rules print them, untracked and never small capitals: INFANTRY, [RAPID FIRE 1] (`keywordCapitals`). Core abilities, army rules and the names of units, weapons and Detachments keep their own case, and so does a word that is no keyword ("transport capacity").
- Figure: scores, CP and totals read across the table, Barlow 700 with tabular figures; any number that changes during a game uses tabular figures (`readout`).
- Small sizes: `text-xs` 0.8125rem, `text-2xs` 0.75rem (chips and tags), `text-3xs` 0.7222rem; nothing smaller.
- Players may raise the 18px root to 20px or 22px; every rem scales.

## Layout

- Desktop from 860px: a sticky navigation rail (12.25rem, folding to 4.25rem) on the left with section names over plain links, the current link on a Raised fill with its icon in Field Green, and at its foot a strip of icons (a red bug for feedback, Discord and GitHub in their brand colours, a quiet fold) over the account and bell; every icon stands on one centre line, so folding moves none of them sideways: the groups close up over their headings while the strip and bell glide into the column; content in one centred column (64rem max, 0.75rem gutter, 1rem from `sm`).
- Below 860px: a compact 3rem header and a solid 4rem bottom tab bar (Rosters, Battles, Factions, Friends, More; Friends shows the faces of friends from the latest battles, and reads Friends & groups where that fits, which no upright phone does) whose open tab carries a 3px Field Green bar along its top edge; a dialog, confirmation, searched list or form is a sheet over those tabs that swipes down to close, with a handle and no X (`Dialog sheet`, `Popover sheet`): `fit`, as tall as what it holds, or `tall`, one height with its buttons pinned, where that changes with a choice, such as New battle. A menu, short pick list or small panel opens beside what was pressed, with rows tall enough for a finger. A battle prompt waiting on an answer minimizes to a bar instead. Only search, at the top of the screen, and the name prompt, which nothing closes, are not sheets.
- The native app stands its tabs as a 5rem column from 1024px, the open tab on a Raised plate.
- Every top-level page opens with `PageHeader`: a Masthead band, the navigation's black, with an Edge bottom rule, title and description with actions beside them, and tabs on that rule. Behind the words (`HeaderArt`), very faint: the armies the page is showing, as emblems in a low glow of their colours (where a page lists armies or what fielded them, the most common largest and rarer ones fading behind it, a tie going to the latest; both sides in the simulator; a few on Factions; the faction or roster a page is about), else the page's icon. A player's, friend's or group's page keeps its people's colours as the glow behind their armies, and a mission or mission pack glows in its force dispositions'. A page with no colour of its own glows in Field Green, never in an invented one.
- A friend's or group's page is laid out as a faction's is: `PageHeader` with their avatars, the armies they play and a glow of their colours, New battle and the menu beside the name, a `BackLink` to Friends, then sections of hairline rows. Nothing folds: a battle is a line for each side over the two factions' faint marks (`BattleRow`). A part there means something waits on the reader, such as a list to seal or a friend request, and nothing else gets one.
- A form asks with the smallest control that shows the answer: `Segments` where the options fit one row, explaining only the one chosen; `PeoplePicker` for a friend, group or opponent, the likeliest first in a row of faces to swipe, with a search at its front once there are more than 12; and `FieldRows` for settings most players leave alone, each a line with its value at the right. **New battle** opens on the battle itself: a group's games are rows under it, each a screen of its own with Back, and settings fold behind one line that says how they are set. Battle size and chess clock are the same rows (`PickRows`) everywhere, opened from `SetupPicker` where they are one field of several. `Choice` cards are for options that each need explaining before one is picked.
- A signed-in player's first page is Home, at `/`: the game being played or the last roster they worked on, or every faction for a player with neither, over a few of what each other page holds. The logo is its only link, with no tab or sidebar row. Visitors get the welcome page there. Battles holds theirs as cards (`BattleCard`), games in progress first. What waits on the player is under the bell on every page (`ToDoList`): it stays until it is done, and only what presses counts on the bell.
- Lists are rows divided by Edge hairlines (`divide-y divide-edge`, `border-y border-edge`) on the page itself; a group of rows may sit in one part when it needs to stand apart, never one part per row and never a part inside a part.
- Battle: from `lg` the two sides stand as columns beside the scoreboard, each under a 2px top rule in its side's colour. The playing side leads with its stratagems outside the command phase and with its missions in it; CP sits in the "Stratagems" heading beside them. Each section heading stands on a Raised strip (`PANEL_BAND`), its rows in line with its words, so a heading reads as a label and the underlined names as what to press. The other side's column is compact, names and totals only. Below `lg` the turn bar is pinned above the tab bar and the page ends with its height to spare.
- Wide data scrolls sideways in its own region, first column and header sticky.
- Touch fields stay at least 16px, or iOS zooms.

## Elevation & Depth

- Mostly flat: tone steps and 1px hairlines carry structure. Parts lift by a soft drop; overlays lift further.

- **Part** (`inset 0 1px 0 rgb(255 255 255 / 0.03), 0 10px 28px -12px rgb(0 0 0 / 0.7)`): a raised panel at rest.
- **Lifted** (`0 28px 70px -20px rgb(0 0 0 / 0.8), 0 2px 8px rgb(0 0 0 / 0.35)`): dialogs, menus, selects, popovers.
- **Tooltip** (`0 12px 32px rgb(0 0 0 / 0.45)`): tooltips only.

## Shapes

- Corners are soft and edges plain: tags 5.4px, chips and tooltips 7.2px, controls 9px, parts and overlays 12.6px.
- Round shapes are reserved: part tags, avatars, status dots, scrollbar thumbs.
- Full-screen phone dialogs are square.
- Roster and battle cards are square ruled rows: a rule above and below in their armies' colours, no sides, stacked with `card-stack` so neighbours share one rule. A battle card is Home's scoreboard at card size: the score large in the middle, a side at each end, and between them each army's emblem, very faint.

## Motion

- Motion settles: `--ease-settle`, fast in, no overshoot, exits faster than entrances.
- A line that becomes current (a tab's underline, the open phone tab's bar, a `now` line segment) draws out from its start, 280ms.
- A discarded mission card's strike inks in.
- A score, command point or roster points figure that changes rises into place, 260ms, keyed on its value.
- Battle events that arrive while the log is open slide in at its top; the ones it opened with stay still.
- A medal, in the message that it was earned, is crossed once by light, clipped to its frame.
- Overlays fade and lift 160ms, dialogs 220ms; a full-screen phone dialog rises from below instead of scaling. Disclosures fade their content in, 160ms.
- A new page crossfades 180ms; a filter or search that rewrites the address swaps in place.
- No loops, no load choreography, no bounce. Reduced motion removes all of it.

## Components

- **Buttons:** one Field Green primary per surface, 2rem high, `lg` corners; disabled primary drops to Raised and Faint, never faded field green. Focus is a 2px Field Green outline offset 2px.
- **Links:** look like links: underlined, in Chart Blue or the surrounding text. Breadcrumbs and back links take `quiet-link`, a faint bottom rule in the text's colour that firms up on hover.
- **Row links:** a person, group or other row that opens a page ends in a faint chevron, since a phone has no hover to show it.
- **Section headings:** `SectionHeading`, a rubric with its count, an optional icon before it and an optional detail or action at the right.
- **Page states:** `PageState` for every loading, empty and unavailable screen or panel: a Faint icon, a heading, one Dim line, an optional action.
- **Disclosures:** every `<details>` and Collapsible opens with `DisclosureChevron` before its label, pointing right while shut and turned 90° once open.
- **Parts:** the `part` utility (Panel fill, Edge hairline, `xl` corners, part shadow) for the few raised things: a home feature panel, an organiser section. A list of rows, such as the leaderboard or a roster's units, is ruled instead: hairlines above, below and between, no frame.
- **Page tabs:** `PageTabsList` and `PageLinkTabs`: Dim labels with counts on an Edge baseline, the current tab in Bone over a 3px Field Green underline.
- **Line segments:** rails of phases, rounds and readiness: `done` a full bar, `now` a full bar in Field Green (or `--line-colour`), `todo` a hairline, `off` a faded hairline; `--line-blend` runs a team side's colours through them.
- **Chips:** every datasheet name is followed by its points chip: Runner border, Dim sentence-case label, tabular figures; a game in play is a filled Field Green chip.
- **Outline tags:** `OUTLINE_TAG`, a small `sm`-cornered outlined tag for a state or rule a list carries; `dispositionTag` colours it for its force disposition.
- **Part tags:** a small Bone lozenge for a rank, a round or a table, ghost-ringed when not yet placed. Seats carry no tag; their side's colour says whose they are.
- **Inputs:** Runner border; Field Green ring on focus; errors take a Side A Red border plus a message naming the problem and fix.
- **Dialogs:** a lifted part with a Sunken action strip; may tint its edge for the side it belongs to.
- **Page header:** a faction page may carry its colour as a 3px top edge.
- **Mission cards:** each scoring window and each action is a row, timing as the heading, VP as a figure with no box; battle and setup reuse the same card.
- **Matchup table:** best cells get a 2px Achieved Green inset outline.

## Do's and Don'ts

### Do

- **Do** carry state by weight and words as well as colour.
- **Do** give a list's rows hairline dividers and let the page be their ground.
- **Do** theme scrollbars (Runner), caret and selection (Field Green).

### Don't

- **Don't** add a light theme.
- **Don't** use Field Green beyond action, selection, focus, current, keywords and success, or side colours beyond the sides.
- **Don't** set headings or labels in tracked capitals, or put an eyebrow label above a heading; a label names a field or group in muted sentence case, or is itself the heading.
- **Don't** wrap each list item in its own card, or nest a part inside a part.
- **Don't** draw bevels, corner brackets, dashed or doubled rules, or runner rails with gates.
- **Don't** mark a part's side or state with a coloured side stripe; a side column takes its colour as a top rule.
