/**
 * Owner of a pin: the human user or the AI agent.
 */
export type PinOwner = 'human' | 'agent';

/**
 * Lifecycle state of a pin.
 * - `open`: the pin is active.
 * - `resolvedDeclared`: the agent has declared the pin handled.
 *   This is a state change only; the pin is not removed.
 */
export type PinStatus = 'open' | 'resolvedDeclared';

/**
 * Reason a label was retired. Currently only anchor loss is modelled.
 */
export type RetireReason = 'anchor-gone';

/**
 * Upper bounds enforced wherever text enters the pin layer from
 * outside the ledger's own writer (ops files, on-disk ledgers,
 * note input). They keep a single planted or malformed input from
 * bloating every snapshot or making anchor matching scan absurd
 * inputs, while staying far above anything the extension itself
 * can produce: a tree has at most 10,000 nodes (the parsers'
 * MAX_NODES), so a real anchor path never exceeds that many
 * segments and a real file never carries more live pins.
 * The extension's own writes respect the same bounds (note input
 * is refused beyond MAX_NOTE_LENGTH), so a ledger the extension
 * wrote is never rejected by these checks on reload.
 */
export const MAX_NOTE_LENGTH = 1000;
export const MAX_ANCHOR_PATH_SEGMENTS = 10000;
export const MAX_LEDGER_PINS = 10000;
export const MAX_LEDGER_RETIRED = 10000;

/**
 * A single pin anchoring a label to a node in a document tree.
 */
export interface LabelPin {
  /** Display label issued from the ledger sequence (A, B, ..., AA, ...). */
  label: string;
  /**
   * Anchor path. The first element identifies the file (stored as the
   * workspace-relative path); the remaining elements mirror the tail of
   * StructNode.path for the target node.
   */
  path: string[];
  /** Occurrence index among nodes sharing the same anchor path (0-based). */
  occurrence: number;
  /** Who placed the pin. */
  owner: PinOwner;
  /** Current lifecycle state. */
  status: PinStatus;
  /** Optional free-form note attached to the pin. */
  note?: string;
  /** ISO 8601 timestamp of when the pin was created. */
  createdAt: string;
  /** ISO 8601 timestamp of the last update. */
  updatedAt: string;
}

/**
 * Record of a label that was retired. A retired label is never
 * reissued within the same ledger; that guarantee comes from the
 * monotonic nextLabelIndex (issuance never consults these records),
 * not from the records themselves. Records are kept so the snapshot
 * can report which labels are gone; beyond MAX_LEDGER_RETIRED the
 * oldest records are pruned (see retirePin).
 */
export interface RetiredLabel {
  /** The retired display label. */
  label: string;
  /** Why the label was retired. */
  reason: RetireReason;
  /** ISO 8601 timestamp of when the label was retired. */
  retiredAt: string;
}

/**
 * Per-file ledger of pins and retired labels.
 */
export interface LabelLedger {
  /** Ledger format version. Currently always 1. */
  version: 1;
  /** Workspace-relative path of the target file. */
  file: string;
  /** Source format of the target file (e.g. 'markdown'). */
  format: string;
  /** Next label sequence index to issue. Monotonically increasing. */
  nextLabelIndex: number;
  /** Active pins. */
  pins: LabelPin[];
  /** Retired labels (informational; the oldest are pruned beyond MAX_LEDGER_RETIRED). */
  retired: RetiredLabel[];
}
