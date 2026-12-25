/** A step only the player can take, such as reconnecting or reviewing a conflict: shown, never reported as a fault. */
export class OfflineRefusal extends Error {}

/** The rules version retired since the download, so the army's units show what the list recorded. */
export class RetiredRulesVersion extends OfflineRefusal {}
