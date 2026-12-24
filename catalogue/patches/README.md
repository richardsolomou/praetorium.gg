# Local corrections

- Patches live under `catalogue/patches/<source>/`, with paths from the materialized root, and edition patches under `editions/<id>/<source>/`. Applied in filename order.
- The snapshot holds no BSData tree or Battlemaster terrain, so nothing corrects definitions or battlefields here: report what VS Data lacks to VS Data. The definition patches left with the tree, and the terrain ones with Battlemaster.
- Check: `pnpm catalogue:materialize --source <source>` (fails if upstream changes a patched area).
- Keep patches minimal with verified provenance.
- A correction that adds rules text beyond a single quoted sentence is a commit on a fork branch of its source, pinned in `composition.json`.
- Leave edition copies of root patches unchanged when advancing sources.
