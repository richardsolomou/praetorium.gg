# Local corrections

- Paths start at the materialized root (`battlemaster/`). Applied in filename order.
- Check: `pnpm catalogue:materialize --source battlemaster` (fails if upstream changes a patched area).
- Keep patches minimal with verified provenance.
- Datasheets, points and construction are VS Data's: correct them there, not here.

## Provenance

- `terrain-labels`, `terrain-areas`: the published terrain diagrams for each layout, and 40kdc `link_group`.
- `combat-patrol`: the Layout A, B and C deployment maps the Combat Patrol rules print (Determine Deployment), turned into Battlemaster's landscape frame: map x is 30 − board y and map y is board x. Zones and territories follow the printed 11″ and 16″ measurements and 1″ grid; objectives name the terrain under each home and expansion marker; Layout C's AB and GH ruins move 3″ along the long edge and 1″ along the short one to the printed 2″ and 11″ corner measurements.
