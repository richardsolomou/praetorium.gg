# Combat simulation

Engine: `src/core/combat*.ts`; server: `src/server/combat*.ts`; every entry point goes through `resolveCombatRequest`.

- Simulation never saves rosters, spends resources, or sends battle commands.
- Never cache roster documents, account data, partial runs, or failures in the shared answer cache.
- Other players' rosters open only through `sharedRoster` or `openSealedEventRoster`.
- Effects compile from source clauses, never card names. Unsupported mechanics refuse calculation rather than approximate.
- Compute exact distributions; never add phase probabilities or average damage. Timeouts and heuristic searches must not claim an exact optimum.
- Roster grades place a list among the percentiles in `src/core/rosterGradeCalibration.ts`. Rebuild them with `just rosters-calibrate build` after changing a grade measure, a reference unit, or how lists are drawn; never edit the table by hand.
- A defender stands on the lines its sheet's `defence` holds, where it has them (`defendingSheet`), and its models on those lines by `defenceProfileIds` (`defendingCarrier`). Only the defender's target and a battle's frozen wounds read either, so every other characteristic a combatant shows stays its sheet's own. Allocation groups follow those lines' printed order, and a model whose line prints no Toughness, Save or Wounds is left out of the target.
- A list's army rules, and its bought Detachments' rules and Stratagems, come from VS Data's records (`src/shared/detachmentRecords.ts`), each read by its record's combat facts. A record VS Data marks as taking no part in combat, or whose every fact is of a kind no fight reads, is left out (`actsOutsideCombat`); any other without a reading, and one with no facts, is listed as not calculated, as is each placement a record reads nothing for (`withUnreadPlacements`), and a Stratagem placement whose readings are all empty where its record states effects elsewhere: none falls back to a card's words. A Detachment's Stratagem fights in the phases its record's effects reach (`recordedPhases`), not the phase its card is used in.
- A unit fights under the Detachments its list buys alone (`foughtList`, over `boughtDetachmentIds`): its projection, attachment checks, loadout search and prepared selections read them, so one the list only holds gives nothing. A caller fielding many units of one list filters it once and takes `foughtCombatant`. A simulation naming a Detachment the list can't take is refused (`detachmentId`). The list's own legality check still reads the list as stored.
