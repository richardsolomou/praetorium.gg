/** A step only the player can take on this device, such as reconnecting or reviewing a sync conflict: shown, never reported as a fault. */
export class OfflineRefusal extends Error {}

/** A battle army's rules version this device's download no longer carries, as it retired since: its units show what the list recorded. */
export class RetiredRulesVersion extends OfflineRefusal {}
