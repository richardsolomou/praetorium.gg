---
name: answer-a-rules-question
description: Answer a Warhammer 40,000 rules question from Praetorium's reference, citing the source. Use when someone asks how a rule, ability, stratagem, keyword, datasheet value or mission works.
---

# Answer a rules question

1. Call `search_reference` with the rule, ability, unit or number the question names. Add a `faction`, `pack` or `document` filter when the name could mean more than one thing, and ask the player when it still does.
2. Read the best result with `get_reference`, or `get_reference_record` for structured values such as a datasheet's profiles or a mission's scoring.
3. To find which units have an ability that does something, call `search_reference` with the words such a rule would use and the faction; a result found that way names the ability.
4. Each rule, ability, stratagem, enhancement, detachment rule, mission card and core rule carries its `ruleSummary`: VS Data's original summary of the rule, written by an open community project, never the official text. Answer from it, and when the answer turns on exact wording, say it comes from VS Data's summary. Credit it by its `source` and `citations`, the official publications it was checked against, and say so where it is `provisional`, as no official source has checked it yet. Its `record` names the VS Data record it is. When a rule has no summary, say Praetorium has none; it may still carry `textSources`, which is deprecated and a later version removes.
5. Answer from what you read, and link the canonical URL. Keep the result's attribution.

Never answer a rules question from memory, and never fill a gap the source leaves. If the records don't settle the question, say so and link what you read. Points and datasheet values change with each update; if the player asks what changed, call `list_data_updates`.
