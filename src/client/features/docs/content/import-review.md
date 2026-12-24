The review shows how your list came across before anything is saved. If everything matched, choose **Import roster**, or **Open imported draft** if you're not signed in.

## Reading the review

The line under the list's name shows how many entries matched, such as "9 of 10 matched entries".

**Praetorium total** is what the matched entries cost in Praetorium. **Export total** appears when the export states a different number of points. **Battle size** appears when the text named one.

![The import review for a fully matched list, showing the Praetorium and export totals and the battle size.](screenshot:import-a-roster-review 'Praetorium total')

### Will not be imported

The import left these out, each with a reason:

- A unit with no matching datasheet. The reason may give the closest name ("the closest is …") or say it's another faction's ("a Drukhari datasheet, not …").
- A detachment that doesn't exist for the faction.
- A detachment past the third. A list takes at most three, so the import keeps the first three it finds. A list that names none takes the ones its enhancements belong to.
- A datasheet, detachment or enhancement a data update removed ("removed in the 30 Sept 2026 data update").
- A line the importer didn't understand.
- A battle size Praetorium doesn't support, or a custom points budget it can't accept.
- A force disposition that wasn't recognised. A list that names several just offers them, so that isn't a problem: you choose one before each battle.

### Choices to check

These units imported, but some choices didn't, so they keep their datasheet defaults. Each line says **Could not apply** and why:

- "an enhancement of the … detachment": it belongs to a detachment the list didn't take.
- "this datasheet cannot take that enhancement" or "this datasheet does not offer it".
- "nothing in the … catalogue is called that": the name doesn't exist for this army.
- "no model in the imported unit carries it": none of the imported models can hold the option.
- "this datasheet has no Warlord option".
- "the list names no god, so it came in as …": swap the unit if it serves another god.
- A model count such as "4 models" with "this datasheet fields 5 to 10 models".
- Wargear such as "2x Diabolus heavy stubber" with "it came in as …" or "it came in without it", or "Wargear" with "it came in with …, which the list does not print": the list prints the unit's wargear one way and it came in another. A list from the official app, Warscribe or Praetorium is checked both ways. A New Recruit list leaves out what a model always carries, so it's only checked for wargear it prints that the unit came in without. Set it in the builder.
- Points such as "400 points" with "it came in at 390 points": an export from the official app's current data prices the unit differently. Only an export from the app data Praetorium's points come from is checked; once a field manual changes the app's points, as one can before the app catches up, no unit is. Check its wargear and enhancement. A unit you take more than once is checked by the total of its copies, since the app can print a later copy's cost on an earlier one.
- An attachment that couldn't be made. See [Characters and attachments](/docs/import-matching#characters-and-attachments).

### Exported from older app data

The official app prints its data version at the bottom of an export. If that's older than Praetorium's and something didn't match, the review says so. Export the list again from the app.

### Accepting

If anything's listed, the button reads **Import anyway**. Missing units are left out and unmatched wargear uses the datasheet defaults, so check those units in the builder.

![The import review listing Canoptek Gardener under Will not be imported and the Chronomancer under Choices to check.](screenshot:import-a-roster-shortfall 'Import anyway, below the two lists')

**Edit pasted text** (or **Edit code**) lets you fix the text and try again. **Cancel** closes without importing.

## Points don't match the export

The two totals differ when the export predates a points change, or when something didn't match and was left out or fell back to defaults. When an export from the official app carries points the current field manual has since changed, the review says so under the totals. Praetorium's figure is the one it checks and uses in battles. See [Data updates](/data-updates) for recent changes.
