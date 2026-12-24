# Client review rules

- A change to a screen's readiness or gating condition, or to a multi-step flow, needs a test that renders the screen or dialog (such as `Tracker` or `PlanDeploymentDialog`) through its main path and every recovery path (such as both "Use the updated layout" and "Clear battlefield"), not only a child component or hook. Child-level tests have let a stale gate keep Start battle enabled and reopened stale-layout protection in plan dialogs.
- Production behavior added after the first review round needs that screen-level test in the same change. Late recovery paths were the ones that shipped with only child-level coverage.
