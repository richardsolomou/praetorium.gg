---
'praetorium.gg': patch
---

[assistant] The reference API has a version 2 at `/api/reference/v2`, which AI assistant tools follow: it leaves out a datasheet's and a Detachment's `provenance.definitions` and `provenance.datacards`, and no answer's `revisions` names the upstream catalogue or datacards any more. Version 1 still answers, with a datasheet's `provenance.datacards` now null.
