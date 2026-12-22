# Local corrections

- Paths start at the materialized root (`battlemaster/`); edition patches under `editions/<id>/<source>/`. Applied in filename order.
- The snapshot holds no BSData tree, so nothing corrects definitions here: report what VS Data lacks to VS Data. The definition patches left with the tree.
- Check: `pnpm catalogue:materialize --source battlemaster` (fails if upstream changes a patched area).
- Keep patches minimal with verified provenance.
- A correction that adds rules text beyond a single quoted sentence is a commit on a fork branch of its source, pinned in `composition.json`.
- Leave edition copies of root patches unchanged when advancing sources.

## Provenance

- `terrain-labels`, `terrain-areas`: diagrams linked from [GDC layouts](https://github.com/game-datacards/datasources/blob/36825f5b1fca082b53475844469a4ed295a097dd/11th/gdc/layouts/layouts.json) (build 1008, the December 2026 Event Companion's revision) and 40kdc `link_group`; in a diagram a plain eye joins two footprints and a crossed-out eye keeps them apart.
- `terrain-objective-codes`: the Priority Assets vs Priority Assets Layout A map on page 51 of the [December 2026 Event Companion](https://assets.warhammer-community.com/eng_09-12_warhammer40k_event_companion-nhuujbdwr1-bkjc4crzf4.pdf#page=51) prints as central objectives the two markers Battlemaster codes as expansion (`n`).
- `terrain-positions`: the [December 2026 Event Companion](https://assets.warhammer-community.com/eng_09-12_warhammer40k_event_companion-nhuujbdwr1-bkjc4crzf4.pdf) v1.4 maps. Each tilted footprint moves, rotation kept, so the corner the map measures on both axes sits at its printed distances: Purge the Foe vs Purge the Foe Layout A (page 24) LongLine Tower, Purge the Foe vs Reconnaissance Layout C (page 32) and Purge the Foe vs Priority Assets Layout C (page 35) Triangle AB Corner, the inner corner on page 32, Disruption vs Disruption Layout A (page 36) Triangle AB Corner 02, and Disruption vs Disruption Layouts B and C (pages 37 and 38) ShortLine Barrier, whose two printed corners give one distance each. The unmeasured twin of each mirrors its partner through the board's centre. The second printed corner of the page 24 tower and the page 32 triangle sits 0.1″ and 0.2″ off, a rotation about 1° from Battlemaster's.
- `combat-patrol`: the Layout A, B and C deployment maps the [GDC Combat Patrol rules](https://github.com/game-datacards/datasources/blob/ebcd0cbedb197fd8246b7cff580fde3625c6f3f1/11th/gdc/core/combat_patrol.json) print (Determine Deployment), turned into Battlemaster's landscape frame: map x is 30 − board y and map y is board x. Zones and territories follow the printed 11″ and 16″ measurements and 1″ grid; objectives name the terrain under each home and expansion marker; Layout C's AB and GH ruins move 3″ along the long edge and 1″ along the short one to the printed 2″ and 11″ corner measurements.
