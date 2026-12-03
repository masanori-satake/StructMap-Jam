import { StructNode } from '../model';
import { findAnchorNode, resolveAnchor } from './anchor';
import { isValidLabel } from './labelSequence';
import { addPin, declareResolved, findPin, removePin } from './ledger';
import { LabelLedger, MAX_ANCHOR_PATH_SEGMENTS, MAX_LEDGER_PINS, MAX_NOTE_LENGTH } from './types';

/**
 * Operations an agent may request through the ops inbox. The set is
 * deliberately limited to the three operations the skill is allowed
 * to perform (spec 3.2):
 *
 * - `pin.add`: add the agent's own pin at an anchor taken from the
 *   snapshot. The label is issued by the extension; an op cannot
 *   specify one.
 * - `pin.removeOwn`: remove a pin the agent itself placed.
 * - `pin.declareResolved`: declare a human's pin handled. This is a
 *   state change only; the pin stays.
 *
 * There is intentionally no operation that removes a human's pin.
 */
export type AgentOp =
  | {
      op: 'pin.add';
      /** Workspace-relative path of the target file. */
      file: string;
      /** Full anchor path; the first element must equal `file`. */
      path: string[];
      /** Occurrence index among nodes sharing the anchor path. */
      occurrence: number;
      /** Optional free-form note. */
      note?: string;
    }
  | {
      op: 'pin.removeOwn';
      /** Workspace-relative path of the target file. */
      file: string;
      /** Label of the agent's own pin to remove. */
      label: string;
    }
  | {
      op: 'pin.declareResolved';
      /** Workspace-relative path of the target file. */
      file: string;
      /** Label of the human's pin to declare handled. */
      label: string;
    };

/**
 * Outcome of applying an agent op.
 * - `applied`: the ledger was changed as requested.
 * - `failed`: the request could not be carried out (missing anchor,
 *   missing pin, duplicate, exhausted label sequence, pin limit).
 * - `rejected`: the request violated the ownership rules and was
 *   refused without touching the ledger.
 */
export type OpOutcome =
  | { result: 'applied'; label: string }
  | {
      result: 'failed';
      reason:
        | 'anchor-not-found'
        | 'not-pinnable'
        | 'already-pinned'
        | 'pin-not-found'
        | 'label-exhausted'
        | 'pin-limit';
    }
  | { result: 'rejected'; reason: 'ownership' | 'not-a-human-pin' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Drops a leading U+FEFF byte order mark, if present. Ops files
 * written by Windows tools — notably PowerShell's
 * `Set-Content -Encoding UTF8`, which always emits a BOM — start
 * with one, and JSON.parse rejects it. The mark carries no meaning
 * for JSON, so it is removed before parsing.
 */
function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Parses the text of an ops file into an AgentOp. Returns undefined
 * for anything that is not a well-formed op of the three supported
 * kinds, including unknown op names (an op the extension does not
 * support is never partially interpreted).
 */
export function parseAgentOp(text: string): AgentOp | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(stripBom(text));
  } catch {
    return undefined;
  }
  if (!isRecord(raw)) {
    return undefined;
  }
  if (typeof raw.file !== 'string' || raw.file.length === 0) {
    return undefined;
  }
  if (raw.op === 'pin.add') {
    if (!isStringArray(raw.path) || raw.path.length === 0 || raw.path[0] !== raw.file) {
      return undefined;
    }
    if (raw.path.length > MAX_ANCHOR_PATH_SEGMENTS) {
      return undefined;
    }
    if (!isNonNegativeInteger(raw.occurrence)) {
      return undefined;
    }
    if (
      raw.note !== undefined &&
      (typeof raw.note !== 'string' || raw.note.length > MAX_NOTE_LENGTH)
    ) {
      return undefined;
    }
    const op: AgentOp = {
      op: 'pin.add',
      file: raw.file,
      path: [...raw.path],
      occurrence: raw.occurrence,
    };
    if (raw.note !== undefined) {
      op.note = raw.note;
    }
    return op;
  }
  if (raw.op === 'pin.removeOwn' || raw.op === 'pin.declareResolved') {
    if (!isValidLabel(raw.label)) {
      return undefined;
    }
    return { op: raw.op, file: raw.file, label: raw.label };
  }
  return undefined;
}

function samePath(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((segment, i) => segment === b[i]);
}

function applyAdd(
  ledger: LabelLedger,
  root: StructNode,
  op: Extract<AgentOp, { op: 'pin.add' }>,
  now: Date
): OpOutcome {
  const duplicate = ledger.pins.some(
    (pin) => pin.occurrence === op.occurrence && samePath(pin.path, op.path)
  );
  if (duplicate) {
    return { result: 'failed', reason: 'already-pinned' };
  }
  if (!resolveAnchor(root, op.path, op.occurrence)) {
    const existing = findAnchorNode(root, op.path, op.occurrence);
    if (existing) {
      // The anchor position exists but is the root or a range
      // summary node, neither of which can carry a pin.
      return { result: 'failed', reason: 'not-pinnable' };
    }
    return { result: 'failed', reason: 'anchor-not-found' };
  }
  try {
    const pin = addPin(
      ledger,
      { path: op.path, occurrence: op.occurrence, owner: 'agent', note: op.note },
      now
    );
    return { result: 'applied', label: pin.label };
  } catch (error) {
    if (error instanceof RangeError) {
      // addPin refuses without mutating the ledger both when the
      // label sequence is exhausted and when the ledger already
      // holds the maximum number of pins; report which bound hit.
      return ledger.pins.length >= MAX_LEDGER_PINS
        ? { result: 'failed', reason: 'pin-limit' }
        : { result: 'failed', reason: 'label-exhausted' };
    }
    throw error;
  }
}

/**
 * Applies an agent op to a ledger, validating against the current
 * tree. The ledger is mutated only when the outcome is `applied`;
 * failed and rejected ops leave it untouched.
 *
 * Ownership is enforced here, in the extension, regardless of what
 * the requesting side intended: an op that would remove a human's
 * pin is rejected, and `pin.declareResolved` is accepted only for
 * human pins (the agent closes its own pins by removing them).
 */
export function applyAgentOp(
  ledger: LabelLedger,
  root: StructNode,
  op: AgentOp,
  now: Date = new Date()
): OpOutcome {
  switch (op.op) {
    case 'pin.add':
      return applyAdd(ledger, root, op, now);
    case 'pin.removeOwn': {
      const pin = findPin(ledger, op.label);
      if (!pin) {
        return { result: 'failed', reason: 'pin-not-found' };
      }
      if (pin.owner !== 'agent') {
        return { result: 'rejected', reason: 'ownership' };
      }
      removePin(ledger, op.label);
      return { result: 'applied', label: op.label };
    }
    case 'pin.declareResolved': {
      const pin = findPin(ledger, op.label);
      if (!pin) {
        return { result: 'failed', reason: 'pin-not-found' };
      }
      if (pin.owner !== 'human') {
        return { result: 'rejected', reason: 'not-a-human-pin' };
      }
      declareResolved(ledger, op.label, now);
      return { result: 'applied', label: op.label };
    }
  }
}
